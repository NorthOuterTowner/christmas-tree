// 手势解读：把每一帧的识别结果转换成"散开/聚合"指令，并更新 HandMotion（拨动速度、捏、食指朝上）
// 与摄像头、模型加载无关，纯逻辑，便于单独调整手势规则。
import type { GestureRecognizerResult, NormalizedLandmark } from '@mediapipe/tasks-vision';
import { CONFIG } from '../config';
import type { HandMotion, SceneState } from '../types';

export const createHandMotion = (): HandMotion => ({
  velAz: 0, velPolar: 0,
  active: false, pinch: false, point: false,
});

// 一帧的解读结果：gesture 为要切换到的形态（没有则为 null），status 为调试信息（没有则为 null）
export type FrameOutcome = { gesture: SceneState | null; status: string | null };

const dist = (a: NormalizedLandmark, b: NormalizedLandmark) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

export const createHandTracker = (motion: HandMotion, onHandActive: (active: boolean) => void) => {
  const {
    motionWindowMs, minTravel, maxJump, maxFrameGapMs, rotateGain, tiltGain, classifyScore,
    pinchEnter, pinchExit, pinchIndexReach, pointScore, pointEnterMs, pointExitMs,
  } = CONFIG.gesture;

  // Pointing_Up 去抖：持续出现 pointEnterMs 才置为 true，持续消失 pointExitMs 才置为 false
  let pointSince = 0; let pointLostSince = 0;
  const updatePoint = (raw: boolean) => {
    const now = performance.now();
    if (raw) {
      pointLostSince = 0;
      if (!pointSince) pointSince = now;
      if (!motion.point && now - pointSince >= pointEnterMs) motion.point = true;
    } else {
      pointSince = 0;
      if (motion.point) {
        if (!pointLostSince) pointLostSince = now;
        if (now - pointLostSince >= pointExitMs) { motion.point = false; pointLostSince = 0; }
      }
    }
  };

  // "捏"：拇指尖(4)与食指尖(8)贴近，且食指没有蜷进掌心（排除握拳）；带迟滞，避免边界抖动
  const detectPinch = (landmarks: NormalizedLandmark[]) => {
    const handSize = dist(landmarks[0], landmarks[9]); // 手腕 → 中指根
    if (handSize < 1e-4) return false;
    const tipRatio = dist(landmarks[4], landmarks[8]) / handSize;
    const indexReach = dist(landmarks[8], landmarks[0]) / handSize;
    if (indexReach < pinchIndexReach) return false;
    return motion.pinch ? tipRatio < pinchExit : tipRatio < pinchEnter;
  };

  // ---------- "拨动"视角 ----------
  // 记录最近 motionWindowMs 内每一帧的掌心位置，用窗口首尾的位移计算手速：
  //   - 手连续出现满一个窗口才开始拨动，在窗口内出现又离开的手不算
  //   - 相邻两帧位移过大（识别跳变）或间隔过长（丢帧）时，视为不连续，从这一帧重新开始记录
  //   - 窗口内位移小于 minTravel 视为抖动，不拨动
  // 样本存在固定长度的环形数组中，不在每帧创建新对象
  const SAMPLE_CAP = 256;
  const sampleT = new Float64Array(SAMPLE_CAP);
  const sampleX = new Float64Array(SAMPLE_CAP);
  const sampleY = new Float64Array(SAMPLE_CAP);
  let head = 0;            // 最旧样本的下标
  let count = 0;           // 样本数
  let runSince = 0;        // 这一段连续运动开始的时间（ms），0 表示没有在记录

  const clearSamples = () => { head = 0; count = 0; runSince = 0; };
  const sampleAt = (i: number) => (head + i) % SAMPLE_CAP;

  const pushSample = (t: number, x: number, y: number) => {
    if (count > 0) {
      const last = sampleAt(count - 1);
      const jump = Math.hypot(x - sampleX[last], y - sampleY[last]);
      if (jump > maxJump || t - sampleT[last] > maxFrameGapMs) clearSamples();
    }
    if (count === 0) runSince = t;
    if (count === SAMPLE_CAP) { head = (head + 1) % SAMPLE_CAP; count--; }
    const i = sampleAt(count);
    sampleT[i] = t; sampleX[i] = x; sampleY[i] = y;
    count++;
    // 丢掉窗口以外的旧样本，但至少保留一个早于窗口起点的样本，使窗口首尾跨度接近 motionWindowMs
    while (count > 2 && sampleT[sampleAt(1)] <= t - motionWindowMs) { head = (head + 1) % SAMPLE_CAP; count--; }
  };

  // 扣除抖动阈值后的位移（保留方向）
  const overTravel = (d: number) => Math.sign(d) * Math.max(0, Math.abs(d) - minTravel);

  // 手正在拨动时，视角至少以手速对应的角速度转动；手停下或变慢时不减速，交给惯性和摩擦
  const drive = (current: number, target: number) => {
    if (target === 0) return current;
    if (Math.sign(target) !== Math.sign(current) || Math.abs(target) > Math.abs(current)) return target;
    return current;
  };

  const trackHandMotion = (landmarks: NormalizedLandmark[]) => {
    // 掌心：手腕(0) + 食指根(5) + 小指根(17) 的平均位置，比单个关键点更稳定
    const x = (landmarks[0].x + landmarks[5].x + landmarks[17].x) / 3;
    const y = (landmarks[0].y + landmarks[5].y + landmarks[17].y) / 3;
    const now = performance.now();
    pushSample(now, x, y);
    if (!motion.active) { motion.active = true; onHandActive(true); }

    // 捏住照片 / 展示便签时不拨动视角，保证内容静止展示
    if (motion.pinch || motion.point) return;
    // 连续出现不满一个窗口：还不算拨动
    if (count < 2 || now - runSince < motionWindowMs) return;

    const first = sampleAt(0);
    const span = (now - sampleT[first]) / 1000;
    if (span <= 0) return;
    const vx = overTravel(x - sampleX[first]) / span;
    const vy = overTravel(y - sampleY[first]) / span;
    // 摄像头原始画面未镜像：用户手向左拨 → 原始 x 增大 → 相机向右绕行 → 树向左转
    motion.velAz = drive(motion.velAz, vx * rotateGain);
    // 用户手向上拨 → y 减小 → 极角减小 → 视角抬高
    motion.velPolar = drive(motion.velPolar, vy * tiltGain);
  };

  // 手离开画面：清除记录（不满一个窗口的运动作废），保留角速度，让树按惯性继续转完
  const resetHandMotion = () => {
    clearSamples();
    motion.pinch = false; // 手离开画面等同于松开，照片飞回星空
    if (motion.active) { motion.active = false; onHandActive(false); }
  };

  // 处理一帧识别结果
  // 优先级：捏 > 食指朝上 > 张开手掌 / 握拳
  const processFrame = (results: GestureRecognizerResult): FrameOutcome => {
    if (results.gestures.length === 0) {
      resetHandMotion();
      updatePoint(false); // 手离开画面：超过 pointExitMs 后便签飞回
      return { gesture: null, status: 'AI READY: NO HAND' };
    }

    const { categoryName: name, score } = results.gestures[0][0];
    const landmarks = results.landmarks[0] as NormalizedLandmark[] | undefined;
    if (landmarks) motion.pinch = detectPinch(landmarks);
    // 捏优先：捏的时候不认 Pointing_Up
    updatePoint(!motion.pinch && name === 'Pointing_Up' && score > pointScore);

    let outcome: FrameOutcome = { gesture: null, status: null };
    if (motion.pinch) {
      // 捏的时候忽略张开/握拳分类，防止被误识别后触发散开或聚合
      outcome = { gesture: null, status: 'DETECTED: PINCH' };
    } else if (motion.point) {
      outcome = { gesture: null, status: 'DETECTED: Pointing_Up' };
    } else if (score > classifyScore) {
      const gesture = name === 'Open_Palm' ? 'CHAOS' : name === 'Closed_Fist' ? 'FORMED' : null;
      outcome = { gesture, status: `DETECTED: ${name}` };
    }

    if (landmarks) trackHandMotion(landmarks);
    return outcome;
  };

  return { processFrame };
};

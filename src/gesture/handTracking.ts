// 手势解读：把每一帧的识别结果转换成"散开/聚合"指令，并更新 HandMotion（拨动速度、捏、食指朝上）
// 与摄像头、模型加载无关，纯逻辑，便于单独调整手势规则。
import type { GestureRecognizerResult, NormalizedLandmark } from '@mediapipe/tasks-vision';
import { CONFIG } from '../config';
import type { HandMotion, SceneState } from '../types';

export const createHandMotion = (): HandMotion => ({
  lastX: null, lastY: null, lastT: 0,
  handVx: 0, handVy: 0,
  velAz: 0, velPolar: 0,
  active: false, pinch: false, point: false,
});

// 一帧的解读结果：gesture 为要切换到的形态（没有则为 null），status 为调试信息（没有则为 null）
export type FrameOutcome = { gesture: SceneState | null; status: string | null };

const dist = (a: NormalizedLandmark, b: NormalizedLandmark) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

export const createHandTracker = (motion: HandMotion, onHandActive: (active: boolean) => void) => {
  const {
    flickThreshold, rotateAccel, tiltAccel, smoothing, classifyScore,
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

  // 超出阈值的那部分速度（保留方向），慢速移动返回 0
  const overThreshold = (v: number) => Math.sign(v) * Math.max(0, Math.abs(v) - flickThreshold);

  // "拨动"：根据手掌的瞬时速度给树施加角加速度，而不是让树跟随手的位置
  const trackHandMotion = (landmarks: NormalizedLandmark[]) => {
    // 掌心：手腕(0) + 食指根(5) + 小指根(17) 的平均位置，比单个关键点更稳定
    const x = (landmarks[0].x + landmarks[5].x + landmarks[17].x) / 3;
    const y = (landmarks[0].y + landmarks[5].y + landmarks[17].y) / 3;
    const now = performance.now();

    if (motion.lastX === null || motion.lastY === null) {
      // 手刚出现：只记录初始位置，不产生拨动
      motion.handVx = 0; motion.handVy = 0;
    } else {
      const dt = (now - motion.lastT) / 1000;
      if (dt > 0 && dt < 0.25) { // 间隔过长（丢帧）时不计算速度，避免误判为快速拨动
        // 平滑手掌瞬时速度，抑制识别抖动
        motion.handVx += ((x - motion.lastX) / dt - motion.handVx) * smoothing;
        motion.handVy += ((y - motion.lastY) / dt - motion.handVy) * smoothing;
      }
      // 捏住照片 / 展示便签时不拨动视角，保证内容静止展示
      if (dt > 0 && dt < 0.25 && !motion.pinch && !motion.point) {
        // 角加速度 ∝ 手速：拨得越快，树加速越猛；手停下后由惯性和摩擦接管
        // 摄像头原始画面未镜像：用户手向左拨 → 原始 x 增大 → 相机向右绕行 → 树向左转
        motion.velAz += overThreshold(motion.handVx) * rotateAccel * dt;
        // 用户手向上拨 → y 减小 → 极角减小 → 视角抬高
        motion.velPolar += overThreshold(motion.handVy) * tiltAccel * dt;
      }
    }
    motion.lastX = x; motion.lastY = y; motion.lastT = now;
    if (!motion.active) { motion.active = true; onHandActive(true); }
  };

  // 手离开画面：只清除追踪状态，保留角速度，让树按惯性继续转完
  const resetHandMotion = () => {
    motion.lastX = null; motion.lastY = null;
    motion.handVx = 0; motion.handVy = 0;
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

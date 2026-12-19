// 性能日志：记录启动和交互事件，并每隔 CONFIG.perf.intervalMs 汇总一次统计
// （帧率、帧间隔、场景每帧的 JS 耗时、绘制命令数、手势识别耗时与延迟、长任务、JS 内存、系统 CPU 利用率）。
//
// 输出位置：
//   - 浏览器控制台，每行以 [perf] 开头（开发者工具 F12 → Console）
//   - 开发模式下同时发给开发服务器，写入项目根目录 perf-logs/<页面打开时间>.log；
//     开发服务器在回复中附带系统 CPU 利用率，写进下一次统计（见 vite.config.ts 的 perf-log 插件）
//
// CONFIG.perf.enabled 为 false 时各函数直接返回，不占用性能。
// 逐帧调用的函数（perfFrame、perfRecognize）只累加数字，不创建对象
import { CONFIG } from '../config';

const { enabled, intervalMs, longFrameMs } = CONFIG.perf;
// 与 vite.config.ts 中的 PERF_LOG_ENDPOINT 保持一致
const ENDPOINT = '/__perf-log';

// 页面打开以来的秒数（performance.now() 从页面开始加载时计时）
const stamp = () => `+${(performance.now() / 1000).toFixed(2)}s`;
const ms = (v: number) => v.toFixed(1);

// ---------- 输出 ----------
const pad2 = (n: number) => String(n).padStart(2, '0');
const sessionId = (() => {
  const d = new Date();
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`;
})();
let pending: string[] = [];
let remoteOk = import.meta.env.DEV; // 开发服务器写文件失败一次后不再尝试
let systemCpu: { avg: number; maxCore: number; memUsed: number } | null = null;

const emit = (kind: string, text: string) => {
  const line = `[${stamp()}] ${kind}：${text}`;
  console.info(`[perf] ${line}`);
  if (remoteOk) pending.push(line);
};

const flush = () => {
  if (!remoteOk || pending.length === 0) return;
  const body = JSON.stringify({ session: sessionId, lines: pending });
  pending = [];
  fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })
    .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((data: { cpu?: number; maxCore?: number; memUsed?: number }) => {
      if (typeof data.cpu === 'number' && typeof data.maxCore === 'number' && typeof data.memUsed === 'number') {
        systemCpu = { avg: data.cpu, maxCore: data.maxCore, memUsed: data.memUsed };
      }
    })
    .catch(() => { remoteOk = false; });
};

// ---------- 对外接口 ----------

// 记录一条事件，例如"摄像头已打开"
export const perfEvent = (text: string) => {
  if (!enabled) return;
  emit('事件', text);
};

// 当前状态，附在每条统计后面，方便对照"卡的时候在做什么"
const context = { state: '-', hand: false, pinch: false, point: false };
export const perfContext = (patch: Partial<typeof context>) => {
  if (!enabled) return;
  Object.assign(context, patch);
};

// 每帧统计（由 scene/PerfMonitor.tsx 调用）
const FRAME_CAP = 4096;
const frameIntervals = new Float32Array(FRAME_CAP);
let frames = 0;
let slowFrames = 0;
let sceneMsSum = 0; let sceneMsMax = 0;
let callsSum = 0; let callsMax = 0;
let trianglesSum = 0; let pointsSum = 0;
let renderMemory = { geometries: 0, textures: 0, programs: 0 };

// interval：与上一帧的间隔；sceneMs：本帧 R3F 更新场景并提交绘制的 JS 耗时；calls / triangles / points：本帧的绘制量
export const perfFrame = (interval: number, sceneMs: number, calls: number, triangles: number, points: number) => {
  if (!enabled) return;
  // 页面隐藏时浏览器暂停渲染，恢复后的第一帧间隔很长，不计入
  if (interval > 0 && interval < 1000) {
    if (frames < FRAME_CAP) frameIntervals[frames] = interval;
    if (interval > longFrameMs) slowFrames++;
  }
  frames++;
  sceneMsSum += sceneMs; if (sceneMs > sceneMsMax) sceneMsMax = sceneMs;
  callsSum += calls; if (calls > callsMax) callsMax = calls;
  trianglesSum += triangles; pointsSum += points;
};
export const perfRenderMemory = (geometries: number, textures: number, programs: number) => {
  if (!enabled) return;
  renderMemory = { geometries, textures, programs };
};

// 手势识别一次的耗时和延迟（由 GestureController 调用）。
// duration：识别本身的耗时，在识别线程中，不占用主线程；latency：从截取画面到结果回到主线程的时间
let recCount = 0; let recMsSum = 0; let recMsMax = 0; let recLatencySum = 0; let recLatencyMax = 0;
export const perfRecognize = (duration: number, latency: number) => {
  if (!enabled) return;
  recCount++; recMsSum += duration; if (duration > recMsMax) recMsMax = duration;
  recLatencySum += latency; if (latency > recLatencyMax) recLatencyMax = latency;
};

// 摄像头送来一帧新画面（由 GestureController 调用）：统计摄像头实际每秒送来几帧。
// 识别次数低于这个数，说明有画面因为识别没做完而被跳过
let camFrames = 0;
export const perfCameraFrame = () => {
  if (!enabled) return;
  camFrames++;
};

// ---------- 定时汇总 ----------
let longTaskCount = 0; let longTaskMs = 0; let longTaskMax = 0;
let windowStart = performance.now();

type MemoryInfo = { usedJSHeapSize: number; totalJSHeapSize: number };

const report = () => {
  const now = performance.now();
  const elapsed = now - windowStart;
  if (elapsed <= 0) return;
  const parts: string[] = [];

  if (frames > 0) {
    const n = Math.min(frames, FRAME_CAP);
    const sorted = Array.from(frameIntervals.subarray(0, n)).filter(v => v > 0).sort((a, b) => a - b);
    const avg = sorted.length ? sorted.reduce((s, v) => s + v, 0) / sorted.length : 0;
    const p95 = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : 0;
    const max = sorted.length ? sorted[sorted.length - 1] : 0;
    parts.push(`帧率 ${(frames / (elapsed / 1000)).toFixed(1)}`);
    parts.push(`帧间隔 平均 ${ms(avg)} / 95% ${ms(p95)} / 最长 ${ms(max)} ms`);
    parts.push(`慢帧(>${longFrameMs}ms) ${slowFrames}`);
    parts.push(`场景JS 平均 ${ms(sceneMsSum / frames)} / 最长 ${ms(sceneMsMax)} ms`);
    parts.push(`绘制命令 平均 ${Math.round(callsSum / frames)} / 最多 ${callsMax}`);
    parts.push(`三角形 ${Math.round(trianglesSum / frames / 1000)}k 点 ${Math.round(pointsSum / frames / 1000)}k`);
    parts.push(`显存对象 几何体 ${renderMemory.geometries} 纹理 ${renderMemory.textures} 着色器 ${renderMemory.programs}`);
  } else {
    parts.push('3D 场景未渲染');
  }

  if (recCount > 0) {
    parts.push(`手势识别 ${(recCount / (elapsed / 1000)).toFixed(1)} 次/秒 耗时 平均 ${ms(recMsSum / recCount)} / 最长 ${ms(recMsMax)} ms`);
    parts.push(`识别延迟 平均 ${ms(recLatencySum / recCount)} / 最长 ${ms(recLatencyMax)} ms`);
  }
  if (camFrames > 0) parts.push(`摄像头 ${(camFrames / (elapsed / 1000)).toFixed(1)} 帧/秒`);

  // 主线程上已测量部分的占用：场景每帧的 JS。手势识别在独立线程中，不计入；React、CSS 动画、音频解码等也不在其中
  const measured = sceneMsSum;
  parts.push(`主线程(已测部分) ${Math.round((measured / elapsed) * 100)}%`);
  parts.push(`长任务 ${longTaskCount} 个 共 ${Math.round(longTaskMs)} ms 最长 ${Math.round(longTaskMax)} ms`);

  const memory = (performance as Performance & { memory?: MemoryInfo }).memory;
  if (memory) parts.push(`JS内存 ${Math.round(memory.usedJSHeapSize / 1048576)} MB`);
  if (systemCpu) {
    parts.push(`系统CPU ${systemCpu.avg}%（最忙的核 ${systemCpu.maxCore}%）`);
    parts.push(`系统内存 ${systemCpu.memUsed}%`);
  }

  const flags = [context.hand ? '有手' : '无手'];
  if (context.pinch) flags.push('捏');
  if (context.point) flags.push('食指朝上');
  parts.push(`状态 ${context.state} ${flags.join(' ')}`);

  emit('统计', parts.join(' | '));

  frames = 0; slowFrames = 0;
  sceneMsSum = 0; sceneMsMax = 0; callsSum = 0; callsMax = 0; trianglesSum = 0; pointsSum = 0;
  recCount = 0; recMsSum = 0; recMsMax = 0; recLatencySum = 0; recLatencyMax = 0;
  camFrames = 0;
  longTaskCount = 0; longTaskMs = 0; longTaskMax = 0;
  windowStart = now;
};

// ---------- 启动 ----------
const init = () => {
  const nav = navigator as Navigator & { deviceMemory?: number };
  emit('环境', [
    `设备像素比 ${window.devicePixelRatio}`,
    `窗口 ${window.innerWidth}×${window.innerHeight}`,
    `屏幕 ${screen.width}×${screen.height}`,
    `CPU 逻辑核心 ${nav.hardwareConcurrency ?? '未知'}`,
    nav.deviceMemory ? `内存 ≥${nav.deviceMemory} GB` : '内存 未知',
    `开发模式 ${import.meta.env.DEV ? '是' : '否'}`,
    nav.userAgent,
  ].join(' | '));

  // 长任务：主线程连续占用超过 50ms 的任务（浏览器自动记录），通常对应肉眼可见的卡顿
  let observer: PerformanceObserver | null = null;
  if (typeof PerformanceObserver !== 'undefined' && PerformanceObserver.supportedEntryTypes?.includes('longtask')) {
    observer = new PerformanceObserver(list => {
      for (const entry of list.getEntries()) {
        longTaskCount++; longTaskMs += entry.duration;
        if (entry.duration > longTaskMax) longTaskMax = entry.duration;
      }
    });
    observer.observe({ type: 'longtask', buffered: true });
  } else {
    emit('环境', '浏览器不支持长任务统计');
  }

  const timer = window.setInterval(() => { report(); flush(); }, intervalMs);

  let resizeTimer = 0;
  const onResize = () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      perfEvent(`窗口大小改变：${window.innerWidth}×${window.innerHeight}，设备像素比 ${window.devicePixelRatio}`);
    }, 300);
  };
  const onVisibility = () => perfEvent(document.hidden ? '页面隐藏（浏览器会暂停渲染）' : '页面恢复显示');
  // 关闭或刷新页面时，把还没发出的日志一次发完
  const onPageHide = () => {
    if (!remoteOk || pending.length === 0) return;
    navigator.sendBeacon(ENDPOINT, new Blob([JSON.stringify({ session: sessionId, lines: pending })], { type: 'application/json' }));
    pending = [];
  };
  window.addEventListener('resize', onResize);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', onPageHide);

  // 开发模式修改本文件后模块会重新执行，先清掉旧的定时器和监听
  import.meta.hot?.dispose(() => {
    window.clearInterval(timer);
    window.clearTimeout(resizeTimer);
    observer?.disconnect();
    window.removeEventListener('resize', onResize);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pagehide', onPageHide);
  });
};

if (enabled) init();

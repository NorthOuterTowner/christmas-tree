// 手势识别线程（Web Worker）：在独立线程中运行 MediaPipe GestureRecognizer。
// 主线程每拿到一帧摄像头画面，就转成 ImageBitmap 发过来；这里识别完把结果发回去。
// 识别期间主线程照常渲染 3D 场景，不再等待识别完成。消息格式见 gestureWorkerProtocol.ts
import { FilesetResolver, GestureRecognizer } from '@mediapipe/tasks-vision';
import type { GestureWorkerRequest, GestureWorkerResponse } from './gestureWorkerProtocol';

type WorkerScope = {
  postMessage: (message: GestureWorkerResponse) => void;
  onmessage: ((event: MessageEvent<GestureWorkerRequest>) => void) | null;
  importScripts: (...urls: string[]) => void;
  ModuleFactory?: unknown;
};
const scope = self as unknown as WorkerScope;
const post = (message: GestureWorkerResponse) => scope.postMessage(message);
const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

// MediaPipe 在 Worker 中用 importScripts 加载运行时脚本（vision_wasm_internal.js），
// 但本线程是 module worker（Vite 开发模式只支持这种），调用 importScripts 会报错。
// 因此先自行下载脚本并在全局作用域执行（脚本会定义全局的 ModuleFactory），再把 importScripts 换成空函数
const preloadLoader = async (url: string) => {
  const res = await fetch(url);
  const text = await res.text();
  // 文件不存在时开发服务器和 Tauri 会返回 index.html
  if (!res.ok || text.trimStart().startsWith('<')) throw new Error(`无法读取 ${url}`);
  (0, eval)(text); // 间接 eval：在全局作用域执行，var ModuleFactory 成为全局变量
  if (!scope.ModuleFactory) throw new Error('MediaPipe 运行时脚本没有定义 ModuleFactory');
  scope.importScripts = () => { /* 已预先加载 */ };
};

let recognizer: GestureRecognizer | null = null;
let closed = false;

const init = async (wasmDir: string, modelPath: string) => {
  const start = performance.now();
  const vision = await FilesetResolver.forVisionTasks(wasmDir);
  const create = async (delegate: 'GPU' | 'CPU') => {
    // 每次创建都会消耗掉全局的 ModuleFactory，所以每次都要重新加载脚本
    await preloadLoader(vision.wasmLoaderPath);
    return GestureRecognizer.createFromOptions(vision, {
      baseOptions: { modelAssetPath: modelPath, delegate },
      runningMode: 'VIDEO',
      numHands: 1,
    });
  };
  // GPU 模式在 Worker 中需要 OffscreenCanvas 上的 WebGL2；不支持时改用 CPU
  let delegate: 'GPU' | 'CPU' = 'GPU';
  let gpuError: string | undefined;
  try {
    recognizer = await create('GPU');
  } catch (err) {
    gpuError = errorText(err);
    delegate = 'CPU';
    recognizer = await create('CPU');
  }
  if (closed) { recognizer.close(); recognizer = null; return; }
  post({ type: 'ready', delegate, loadMs: performance.now() - start, gpuError });
};

// 识别一帧并把结果发回主线程。时间戳用本线程的 performance.now()：MediaPipe 视频模式要求逐帧递增
let lastTimestamp = 0;
const recognize = (image: ImageBitmap, since: number) => {
  if (!recognizer) return;
  try {
    const start = performance.now();
    const timestamp = Math.max(start, lastTimestamp + 0.001);
    lastTimestamp = timestamp;
    const r = recognizer.recognizeForVideo(image, timestamp);
    const recognizeMs = performance.now() - start;
    post({
      type: 'result',
      result: { gestures: r.gestures, landmarks: r.landmarks, worldLandmarks: r.worldLandmarks, handedness: r.handedness, handednesses: r.handednesses },
      since,
      recognizeMs,
    });
  } catch (err) {
    post({ type: 'error', message: errorText(err) });
  }
};

scope.onmessage = (event) => {
  const msg = event.data;
  if (msg.type === 'init') {
    init(msg.wasmDir, msg.modelPath).catch(err => post({ type: 'error', message: errorText(err) }));
  } else if (msg.type === 'frame') {
    recognize(msg.bitmap, msg.sentAt);
    msg.bitmap.close();
  } else if (msg.type === 'close') {
    closed = true;
    recognizer?.close();
    recognizer = null;
  }
};

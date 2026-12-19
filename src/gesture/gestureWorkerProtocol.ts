// 主线程（GestureController.tsx）与手势识别线程（gestureWorker.ts）之间的消息格式
// 时间统一用"绝对时间" performance.timeOrigin + performance.now()（毫秒）：两个线程的 performance.now() 起点不同，不能直接相减
import type { GestureRecognizerResult } from '@mediapipe/tasks-vision';

export type GestureWorkerRequest =
  // 加载运行时和模型；wasmDir、modelPath 与 config.ts 中的 MEDIAPIPE_WASM_DIR、GESTURE_MODEL_PATH 相同
  | { type: 'init'; wasmDir: string; modelPath: string }
  // 识别一帧摄像头画面。sentAt 为主线程截取画面时的绝对时间
  | { type: 'frame'; bitmap: ImageBitmap; sentAt: number }
  | { type: 'close' };

export type GestureWorkerResponse =
  // delegate：实际使用的计算方式。GPU 初始化失败时改用 CPU
  | { type: 'ready'; delegate: 'GPU' | 'CPU'; loadMs: number; gpuError?: string }
  // since：主线程截取这一帧画面的绝对时间；
  // recognizeMs：识别本身的耗时（在识别线程中，不占用主线程）
  | { type: 'result'; result: GestureRecognizerResult; since: number; recognizeMs: number }
  | { type: 'error'; message: string };

export const absoluteNow = () => performance.timeOrigin + performance.now();

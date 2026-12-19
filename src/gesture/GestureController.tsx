// 手势识别：打开摄像头，把每帧画面交给识别线程（gestureWorker.ts）识别，并在调试模式下显示摄像头画面和手部关键点
// 手势规则（捏、食指朝上、拨动等）见 handTracking.ts
import { useEffect, useLayoutEffect, useRef } from 'react';
import type { MutableRefObject, PointerEvent as ReactPointerEvent } from 'react';
import { GestureRecognizer, DrawingUtils } from '@mediapipe/tasks-vision';
import type { GestureRecognizerResult } from '@mediapipe/tasks-vision';
import { CONFIG, GESTURE_MODEL_PATH, MEDIAPIPE_WASM_DIR } from '../config';
import { perfCameraFrame, perfEvent, perfRecognize } from '../lib/perfLog';
import type { HandMotion, SceneState } from '../types';
import { absoluteNow } from './gestureWorkerProtocol';
import type { GestureWorkerRequest, GestureWorkerResponse } from './gestureWorkerProtocol';
import { createHandTracker } from './handTracking';
import './cameraFrame.css';

type Props = {
  onGesture: (state: SceneState) => void;
  handMotion: MutableRefObject<HandMotion>;
  onHandActive: (active: boolean) => void;
  onStatus: (status: string) => void;
  debugMode: boolean;
};

export const GestureController = ({ onGesture, handMotion, onHandActive, onStatus, debugMode }: Props) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // 切换调试画面、回调变化时不重新初始化：模型和摄像头只在挂载时加载一次，识别循环通过 ref 读取最新值。
  // （以前 debugMode 在 effect 依赖里，每次打开调试画面都会重新加载模型、再开一路摄像头，
  //  旧的识别循环也没有停掉，多个循环同时运行，画面因此变卡）
  const latest = useRef({ onGesture, onStatus, debugMode });
  useLayoutEffect(() => {
    latest.current = { onGesture, onStatus, debugMode };
  });

  useEffect(() => {
    let cancelled = false;
    let stream: MediaStream | null = null;
    let requestRef = 0;
    let lastVideoTime = -1;
    let lastFrameCount = -1;
    let counterAliveAt = -Infinity; // totalVideoFrames 最近一次增长的时间（视频元素不显示时浏览器可能不统计）
    const COUNTER_STALE_MS = 200;
    let lastStatus = '';
    let drawing: DrawingUtils | null = null;
    let debugWasOn = false;
    let firstRecognized = false;
    const tracker = createHandTracker(handMotion.current, onHandActive);

    // 状态文字只在变化时更新，避免每个识别帧都触发 App 重新渲染
    const setStatus = (s: string) => {
      if (s === lastStatus) return;
      lastStatus = s;
      latest.current.onStatus(s);
    };

    // 识别在独立线程（gestureWorker.ts）中进行，主线程只负责截取画面、发送和处理结果。
    // 同一时间只有一帧在识别：识别期间摄像头送来的新画面只记一个标记，
    // 上一帧的结果回来后立即截取当前最新的画面发送，不排队积压旧画面。
    // （试过让识别线程用 MediaStreamTrackProcessor 直接读摄像头流，测试中本应用读到第一帧后就不再出帧，没有采用）
    const worker = new Worker(new URL('./gestureWorker.ts', import.meta.url), { type: 'module' });
    const send = (msg: GestureWorkerRequest, transfer: Transferable[] = []) => worker.postMessage(msg, transfer);
    let busy = false;
    let frameWaiting = false;

    const sendFrame = () => {
      const video = videoRef.current;
      if (cancelled || busy || !frameWaiting || !video || video.videoWidth === 0) return;
      busy = true;
      frameWaiting = false;
      const sentAt = absoluteNow();
      // createImageBitmap 由浏览器在后台复制画面，不阻塞主线程
      createImageBitmap(video)
        .then(bitmap => {
          if (cancelled) { bitmap.close(); return; }
          send({ type: 'frame', bitmap, sentAt }, [bitmap]);
        })
        .catch(() => { busy = false; });
    };

    const handleResult = (results: GestureRecognizerResult, since: number, recognizeMs: number) => {
      const video = videoRef.current;
      if (!video) return;
      // 延迟：从拿到画面到结果回到主线程（含识别、传输和排队），反映手势反应有多快
      const latency = absoluteNow() - since;
      perfRecognize(recognizeMs, latency);
      if (!firstRecognized) {
        firstRecognized = true;
        perfEvent(`手势：首次识别完成，识别 ${Math.round(recognizeMs)} ms，延迟 ${Math.round(latency)} ms，视频画面 ${video.videoWidth}×${video.videoHeight}`);
      }
      drawDebug(results);
      const aspect = video.videoHeight > 0 ? video.videoWidth / video.videoHeight : 1;
      const { gesture, status } = tracker.processFrame(results, aspect);
      if (gesture) latest.current.onGesture(gesture);
      if (latest.current.debugMode && status) setStatus(status);
    };

    const fail = (message: string) => {
      if (cancelled) return;
      setStatus(`ERROR: ${message || 'MODEL FAILED'}`);
      perfEvent(`手势：启动失败 ${message}`);
    };

    let ready = false;
    worker.onmessage = (event: MessageEvent<GestureWorkerResponse>) => {
      if (cancelled) return;
      const msg = event.data;
      if (msg.type === 'ready') {
        ready = true;
        perfEvent(`手势：模型加载完成，用时 ${Math.round(msg.loadMs)} ms（识别线程，${msg.delegate} 模式）`);
        if (msg.gpuError) perfEvent(`手势：GPU 模式初始化失败，已改用 CPU：${msg.gpuError}`);
        startCamera();
      } else if (msg.type === 'result') {
        busy = false;
        handleResult(msg.result, msg.since, msg.recognizeMs);
        sendFrame();
      } else if (msg.type === 'error') {
        if (!ready) { fail(msg.message); return; }
        busy = false; // 单帧识别出错：跳过这一帧
        perfEvent(`手势：识别出错 ${msg.message}`);
      }
    };
    worker.onerror = (event) => {
      event.preventDefault();
      fail(event.message || '识别线程出错');
    };

    const setup = () => {
      setStatus("DOWNLOADING AI...");
      perfEvent('手势：开始在识别线程中加载 MediaPipe 运行时和模型');
      send({ type: 'init', wasmDir: MEDIAPIPE_WASM_DIR, modelPath: GESTURE_MODEL_PATH });
    };

    const startCamera = async () => {
      try {
        setStatus("REQUESTING CAMERA...");
        if (!navigator.mediaDevices?.getUserMedia) {
          setStatus("ERROR: CAMERA PERMISSION DENIED");
          return;
        }
        // 帧率尽量高（摄像头不支持时自动取最接近的值，通常是 30），分辨率保持 640×480：
        // 模型内部会先缩小画面再识别，更高的分辨率只会增加复制画面的开销
        const { width, height, frameRate } = CONFIG.gesture.camera;
        const s = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: width }, height: { ideal: height }, frameRate: { ideal: frameRate } },
        });
        if (cancelled) { s.getTracks().forEach(t => t.stop()); return; }
        stream = s;
        const track = s.getVideoTracks()[0];
        const cam = track?.getSettings();
        perfEvent(`摄像头：已打开 ${track?.label || '未知设备'} | 分辨率 ${cam?.width ?? '?'}×${cam?.height ?? '?'} | 帧率设定 ${cam?.frameRate ?? '?'}（请求 ${frameRate}）`);
        // 3 秒后报告用哪种方式判断新画面，便于核对"摄像头 帧/秒"是否可信
        window.setTimeout(() => {
          if (!cancelled) perfEvent(performance.now() - counterAliveAt < COUNTER_STALE_MS ? '摄像头：按已显示帧数判断新画面' : '摄像头：浏览器没有统计视频帧数，按播放时间判断新画面（"摄像头 帧/秒"会偏高，含重复画面）');
        }, 3000);
        if (videoRef.current) {
          videoRef.current.srcObject = s;
          videoRef.current.play().catch(() => { /* autoplay 属性会在可以播放时自动开始 */ });
          setStatus("AI READY: SHOW HAND");
          requestRef = requestAnimationFrame(predictWebcam);
        }
      } catch (err) {
        fail((err instanceof Error && err.message) || String(err));
      }
    };

    // 调试模式：在摄像头画面上绘制手部骨架。
    // 画布尺寸只在变化时设置（每次设置 width / height 都会重新分配画布并清空），DrawingUtils 复用同一个
    const drawDebug = (results: GestureRecognizerResult) => {
      const video = videoRef.current; const canvas = canvasRef.current;
      if (!video || !canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      if (!latest.current.debugMode) {
        // 关闭调试画面后只清一次
        if (debugWasOn) { ctx.clearRect(0, 0, canvas.width, canvas.height); debugWasOn = false; }
        return;
      }
      debugWasOn = true;
      if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
        canvas.width = video.videoWidth; canvas.height = video.videoHeight;
        drawing = null;
      }
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      drawing ??= new DrawingUtils(ctx);
      for (const landmarks of results.landmarks ?? []) {
        drawing.drawConnectors(landmarks, GestureRecognizer.HAND_CONNECTIONS, { color: "#FFD700", lineWidth: 2 });
        drawing.drawLandmarks(landmarks, { color: "#FF0000", lineWidth: 1 });
      }
    };

    const predictWebcam = () => {
      if (cancelled) return;
      const video = videoRef.current;
      // 只在摄像头送来新的一帧时识别：屏幕刷新率（60~144Hz）通常高于摄像头帧率（30fps），
      // 每次刷新都识别会把同一帧画面重复识别，白白占用 GPU，还会让新画面等重复的识别做完。
      // 判断"新的一帧"优先用 totalVideoFrames（视频元素已显示的帧数，每来一帧加 1）。
      // currentTime 对摄像头画面是随时间连续增长的，几乎每次刷新都会变，只在 totalVideoFrames 不可用时使用
      // 帧数超过 COUNTER_STALE_MS 不变（例如浏览器不统计隐藏的视频），改回按 currentTime 判断，保证识别不会停下
      if (video && video.videoWidth > 0) {
        const now = performance.now();
        const frames = video.getVideoPlaybackQuality?.().totalVideoFrames ?? 0;
        const counterMoved = frames !== lastFrameCount;
        if (counterMoved && lastFrameCount >= 0) counterAliveAt = now;
        const isNew = now - counterAliveAt < COUNTER_STALE_MS ? counterMoved : video.currentTime !== lastVideoTime;
        lastFrameCount = frames;
        lastVideoTime = video.currentTime;
        if (isNew) {
          perfCameraFrame(); // 性能日志：统计每秒有几帧新画面
          frameWaiting = true;
          sendFrame();
        }
      }
      requestRef = requestAnimationFrame(predictWebcam);
    };

    setup();
    return () => {
      cancelled = true;
      cancelAnimationFrame(requestRef);
      stream?.getTracks().forEach(t => t.stop());
      send({ type: 'close' });
      worker.terminate();
    };
  }, [handMotion, onHandActive]);

  // 调试画面默认在左上角，可以按住拖动（位置在隐藏后保留）。
  // 拖动时直接修改元素的 translate，不经过 React 渲染；translate 只触发合成，不重新布局，
  // 也不影响摄像头画面和识别。用 translate 而不是 transform：出现动画会占用 transform
  const frameRef = useRef<HTMLDivElement>(null);
  const drag = useRef({ x: 0, y: 0, pointerX: 0, pointerY: 0, startX: 0, startY: 0, minX: 0, maxX: 0, minY: 0, maxY: 0 });

  // 限制在窗口内：根据当前位置算出可移动的范围
  const updateBounds = (el: HTMLElement) => {
    const d = drag.current;
    const rect = el.getBoundingClientRect();
    const left = rect.left - d.x;   // 不平移时的位置
    const top = rect.top - d.y;
    d.minX = -left; d.maxX = window.innerWidth - left - rect.width;
    d.minY = -top; d.maxY = window.innerHeight - top - rect.height;
  };
  const applyOffset = (el: HTMLElement, x: number, y: number) => {
    const d = drag.current;
    d.x = Math.min(Math.max(x, d.minX), Math.max(d.minX, d.maxX));
    d.y = Math.min(Math.max(y, d.minY), Math.max(d.minY, d.maxY));
    el.style.translate = `${d.x}px ${d.y}px`;
  };

  // 显示时恢复上次拖到的位置（窗口变小时收回窗口内）；隐藏时不平移，1px 的 video 留在左上角
  useLayoutEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    if (!debugMode) { el.style.translate = ''; return; }
    el.style.translate = `${drag.current.x}px ${drag.current.y}px`;
    updateBounds(el);
    applyOffset(el, drag.current.x, drag.current.y);
  }, [debugMode]);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!debugMode || e.button !== 0) return;
    const el = e.currentTarget;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    el.classList.add('is-dragging');
    const d = drag.current;
    d.pointerX = e.clientX; d.pointerY = e.clientY;
    d.startX = d.x; d.startY = d.y;
    updateBounds(el);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (!el.hasPointerCapture(e.pointerId)) return;
    const d = drag.current;
    applyOffset(el, d.startX + e.clientX - d.pointerX, d.startY + e.clientY - d.pointerY);
  };
  const endDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.classList.remove('is-dragging');
  };

  // 外面套一层圣诞外框（样式在 cameraFrame.css）。
  // 不显示时 video 仍需留在页面中（1px、透明），摄像头画面才会持续更新、供识别使用
  return (
    <div
      ref={frameRef}
      className={debugMode ? 'camera-frame is-visible' : 'camera-frame'}
      aria-hidden="true"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onLostPointerCapture={endDrag}
    >
      <div className="camera-frame__lights">
        {Array.from({ length: CAMERA_FRAME_BULBS }, (_, i) => <span key={i} className="camera-frame__bulb" />)}
      </div>
      <div className="camera-frame__screen">
        <video ref={videoRef} className="camera-frame__video" playsInline muted autoPlay />
        <canvas ref={canvasRef} className="camera-frame__canvas" />
      </div>
      <Holly className="camera-frame__holly camera-frame__holly--tl" />
      <Holly className="camera-frame__holly camera-frame__holly--br" />
    </div>
  );
};

// 外框顶部的彩灯数量
const CAMERA_FRAME_BULBS = 9;

// 外框角上的冬青：三片叶子和三颗红果（SVG 绘制）
const Holly = ({ className }: { className: string }) => (
  <svg className={className} viewBox="0 0 60 44" focusable="false">
    <path d="M30 24 C22 10 8 8 3 14 C9 14 9 19 14 19 C10 22 13 27 8 29 C16 33 25 30 30 24 Z" fill="#2f6b2a" stroke="#173d16" strokeWidth="1" />
    <path d="M30 24 C38 10 52 8 57 14 C51 14 51 19 46 19 C50 22 47 27 52 29 C44 33 35 30 30 24 Z" fill="#3a7d32" stroke="#173d16" strokeWidth="1" />
    <path d="M30 24 C26 30 26 38 30 43 C34 38 34 30 30 24 Z" fill="#2a5f25" stroke="#173d16" strokeWidth="1" />
    <path d="M30 24 C21 20 12 17 6 15 M30 24 C39 20 48 17 54 15" stroke="#7fb36a" strokeWidth="0.8" fill="none" opacity="0.7" />
    <circle cx="26" cy="24" r="4.2" fill="#c41e2a" stroke="#6e0a12" strokeWidth="0.8" />
    <circle cx="34" cy="24" r="4.2" fill="#d42a35" stroke="#6e0a12" strokeWidth="0.8" />
    <circle cx="30" cy="19" r="4.2" fill="#b8161f" stroke="#6e0a12" strokeWidth="0.8" />
    <circle cx="24.8" cy="22.8" r="1.2" fill="#fff" opacity="0.75" />
    <circle cx="32.8" cy="22.8" r="1.2" fill="#fff" opacity="0.75" />
    <circle cx="28.8" cy="17.8" r="1.2" fill="#fff" opacity="0.75" />
  </svg>
);

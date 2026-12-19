// 手势识别：加载 MediaPipe 模型、打开摄像头、逐帧识别，并在调试模式下显示摄像头画面和手部关键点
// 手势规则（捏、食指朝上、拨动等）见 handTracking.ts
import { useEffect, useLayoutEffect, useRef } from 'react';
import type { MutableRefObject, PointerEvent as ReactPointerEvent } from 'react';
import { GestureRecognizer, FilesetResolver, DrawingUtils } from '@mediapipe/tasks-vision';
import type { GestureRecognizerResult } from '@mediapipe/tasks-vision';
import { GESTURE_MODEL_PATH, MEDIAPIPE_WASM_DIR } from '../config';
import { perfEvent, perfRecognize } from '../lib/perfLog';
import type { HandMotion, SceneState } from '../types';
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
    let gestureRecognizer: GestureRecognizer | null = null;
    let stream: MediaStream | null = null;
    let requestRef = 0;
    let lastVideoTime = -1;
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

    const setup = async () => {
      setStatus("DOWNLOADING AI...");
      try {
        perfEvent('手势：开始加载 MediaPipe 运行时和模型');
        const loadStart = performance.now();
        const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_DIR);
        const recognizer = await GestureRecognizer.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: GESTURE_MODEL_PATH,
            delegate: "GPU"
          },
          runningMode: "VIDEO",
          numHands: 1
        });
        if (cancelled) { recognizer.close(); return; }
        gestureRecognizer = recognizer;
        perfEvent(`手势：模型加载完成，用时 ${Math.round(performance.now() - loadStart)} ms（GPU 模式）`);
        setStatus("REQUESTING CAMERA...");
        if (!navigator.mediaDevices?.getUserMedia) {
          setStatus("ERROR: CAMERA PERMISSION DENIED");
          return;
        }
        const s = await navigator.mediaDevices.getUserMedia({ video: true });
        if (cancelled) { s.getTracks().forEach(t => t.stop()); return; }
        stream = s;
        const track = s.getVideoTracks()[0];
        const cam = track?.getSettings();
        perfEvent(`摄像头：已打开 ${track?.label || '未知设备'} | 分辨率 ${cam?.width ?? '?'}×${cam?.height ?? '?'} | 帧率设定 ${cam?.frameRate ?? '?'}`);
        if (videoRef.current) {
          videoRef.current.srcObject = s;
          videoRef.current.play().catch(() => { /* autoplay 属性会在可以播放时自动开始 */ });
          setStatus("AI READY: SHOW HAND");
          requestRef = requestAnimationFrame(predictWebcam);
        }
      } catch (err) {
        if (!cancelled) setStatus(`ERROR: ${(err instanceof Error && err.message) || 'MODEL FAILED'}`);
        perfEvent(`手势：启动失败 ${(err instanceof Error && err.message) || String(err)}`);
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
      // 以前每次刷新都识别一次，同一帧画面被重复识别，白白占用 GPU
      if (gestureRecognizer && video && video.videoWidth > 0 && video.currentTime !== lastVideoTime) {
        lastVideoTime = video.currentTime;
        const recStart = performance.now();
        const results = gestureRecognizer.recognizeForVideo(video, recStart);
        const recMs = performance.now() - recStart;
        perfRecognize(recMs);
        if (!firstRecognized) {
          firstRecognized = true;
          perfEvent(`手势：首次识别完成，用时 ${Math.round(recMs)} ms，视频画面 ${video.videoWidth}×${video.videoHeight}`);
        }
        drawDebug(results);
        const aspect = video.videoHeight > 0 ? video.videoWidth / video.videoHeight : 1;
        const { gesture, status } = tracker.processFrame(results, aspect);
        if (gesture) latest.current.onGesture(gesture);
        if (latest.current.debugMode && status) setStatus(status);
      }
      requestRef = requestAnimationFrame(predictWebcam);
    };

    setup();
    return () => {
      cancelled = true;
      cancelAnimationFrame(requestRef);
      stream?.getTracks().forEach(t => t.stop());
      gestureRecognizer?.close();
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

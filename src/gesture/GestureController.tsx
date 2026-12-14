// 手势识别：加载 MediaPipe 模型、打开摄像头、逐帧识别，并在调试模式下显示摄像头画面和手部关键点
// 手势规则（捏、食指朝上、拨动等）见 handTracking.ts
import { useEffect, useRef } from 'react';
import type { MutableRefObject } from 'react';
import { GestureRecognizer, FilesetResolver, DrawingUtils } from '@mediapipe/tasks-vision';
import type { GestureRecognizerResult } from '@mediapipe/tasks-vision';
import { GESTURE_MODEL_PATH, MEDIAPIPE_WASM_DIR } from '../config';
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

  useEffect(() => {
    let gestureRecognizer: GestureRecognizer;
    let requestRef: number;
    const tracker = createHandTracker(handMotion.current, onHandActive);

    const setup = async () => {
      onStatus("DOWNLOADING AI...");
      try {
        const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_DIR);
        gestureRecognizer = await GestureRecognizer.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: GESTURE_MODEL_PATH,
            delegate: "GPU"
          },
          runningMode: "VIDEO",
          numHands: 1
        });
        onStatus("REQUESTING CAMERA...");
        if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
          const stream = await navigator.mediaDevices.getUserMedia({ video: true });
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            videoRef.current.play();
            onStatus("AI READY: SHOW HAND");
            predictWebcam();
          }
        } else {
          onStatus("ERROR: CAMERA PERMISSION DENIED");
        }
      } catch (err) {
        onStatus(`ERROR: ${(err instanceof Error && err.message) || 'MODEL FAILED'}`);
      }
    };

    // 调试模式：在摄像头画面上绘制手部骨架
    const drawDebug = (results: GestureRecognizerResult) => {
      const video = videoRef.current; const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (!video || !canvas || !ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (!debugMode) return;
      canvas.width = video.videoWidth; canvas.height = video.videoHeight;
      if (results.landmarks) for (const landmarks of results.landmarks) {
        const drawingUtils = new DrawingUtils(ctx);
        drawingUtils.drawConnectors(landmarks, GestureRecognizer.HAND_CONNECTIONS, { color: "#FFD700", lineWidth: 2 });
        drawingUtils.drawLandmarks(landmarks, { color: "#FF0000", lineWidth: 1 });
      }
    };

    const predictWebcam = () => {
      if (gestureRecognizer && videoRef.current && canvasRef.current) {
        if (videoRef.current.videoWidth > 0) {
          const results = gestureRecognizer.recognizeForVideo(videoRef.current, Date.now());
          drawDebug(results);
          const { gesture, status } = tracker.processFrame(results);
          if (gesture) onGesture(gesture);
          if (debugMode && status) onStatus(status);
        }
        requestRef = requestAnimationFrame(predictWebcam);
      }
    };
    setup();
    return () => cancelAnimationFrame(requestRef);
  }, [onGesture, handMotion, onHandActive, onStatus, debugMode]);

  // 调试画面在左上角，外面套一层圣诞外框（样式在 cameraFrame.css）。
  // 不显示时 video 仍需留在页面中（1px、透明），摄像头画面才会持续更新、供识别使用
  return (
    <div className={debugMode ? 'camera-frame is-visible' : 'camera-frame'} aria-hidden="true">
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

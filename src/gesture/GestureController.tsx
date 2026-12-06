// 手势识别：加载 MediaPipe 模型、打开摄像头、逐帧识别，并在调试模式下显示摄像头画面和手部关键点
// 手势规则（捏、食指朝上、拨动等）见 handTracking.ts
import { useEffect, useRef } from 'react';
import type { MutableRefObject } from 'react';
import { GestureRecognizer, FilesetResolver, DrawingUtils } from '@mediapipe/tasks-vision';
import type { GestureRecognizerResult } from '@mediapipe/tasks-vision';
import { GESTURE_MODEL_PATH, MEDIAPIPE_WASM_DIR } from '../config';
import type { HandMotion, SceneState } from '../types';
import { createHandTracker } from './handTracking';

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

  return (
    <>
      <video ref={videoRef} style={{ opacity: debugMode ? 0.6 : 0, position: 'fixed', top: 0, right: 0, width: debugMode ? '320px' : '1px', zIndex: debugMode ? 100 : -1, pointerEvents: 'none', transform: 'scaleX(-1)' }} playsInline muted autoPlay />
      <canvas ref={canvasRef} style={{ position: 'fixed', top: 0, right: 0, width: debugMode ? '320px' : '1px', height: debugMode ? 'auto' : '1px', zIndex: debugMode ? 101 : -1, pointerEvents: 'none', transform: 'scaleX(-1)' }} />
    </>
  );
};

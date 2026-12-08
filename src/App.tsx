// 应用入口：组合 3D 场景、手势识别和界面覆盖层
//
// 目录结构：
//   config.ts               资源路径、视觉与手势参数（调效果一般只改这里）
//   types.ts                共享类型
//   scene/                  3D 场景：Experience 组合各部分（树叶、照片、装饰、彩灯、星星、便签）
//   gesture/                手势识别：GestureController 负责摄像头与模型，handTracking 负责手势规则
//   hooks/                  照片加载、音频解锁
//   lib/                    资源请求、音频、树形采样、便签/语音条绘制
//   ui/                     DEBUG 按钮、AI 状态
import { useState, useRef } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { GestureController } from './gesture/GestureController';
import { createHandMotion } from './gesture/handTracking';
import { useAudioUnlock } from './hooks/useAudioUnlock';
import { useLetter } from './hooks/useLetter';
import { Experience } from './scene/Experience';
import type { HandMotion, SceneState } from './types';
import { AiStatus, DebugButton } from './ui/Hud';
import { ScrollLetter } from './ui/ScrollLetter';

export default function GrandTreeApp() {
  const [sceneState, setSceneState] = useState<SceneState>('CHAOS');
  const handMotion = useRef<HandMotion>(createHandMotion());
  const [handActive, setHandActive] = useState(false);
  const [aiStatus, setAiStatus] = useState("INITIALIZING...");
  const [debugMode, setDebugMode] = useState(false);
  useAudioUnlock();
  const letter = useLetter();   // public/letter.json 不存在或没有正文时为 null，不显示卷轴信

  return (
    <div style={{ width: '100vw', height: '100vh', backgroundColor: '#000', position: 'relative', overflow: 'hidden' }}>
      <div style={{ width: '100%', height: '100%', position: 'absolute', top: 0, left: 0, zIndex: 1 }}>
        <Canvas dpr={[1, 2]} gl={{ toneMapping: THREE.ReinhardToneMapping }} shadows>
          <Experience sceneState={sceneState} handMotion={handMotion} handActive={handActive} />
        </Canvas>
      </div>
      <GestureController onGesture={setSceneState} handMotion={handMotion} onHandActive={setHandActive} onStatus={setAiStatus} debugMode={debugMode} />

      <DebugButton active={debugMode} onToggle={() => setDebugMode(d => !d)} />
      <AiStatus status={aiStatus} />
      {letter && <ScrollLetter letter={letter} />}
    </div>
  );
}

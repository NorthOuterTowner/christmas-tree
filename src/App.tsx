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
import { useCallback, useEffect, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { GestureController } from './gesture/GestureController';
import { createHandMotion } from './gesture/handTracking';
import { useAmbience } from './hooks/useAmbience';
import { useAudioUnlock } from './hooks/useAudioUnlock';
import { useLetter } from './hooks/useLetter';
import { usePhotos } from './hooks/usePhotos';
import { usePreventPageZoom } from './hooks/usePreventPageZoom';
import { usePerfEvent } from './hooks/usePerfEvent';
import { CONFIG } from './config';
import { perfContext } from './lib/perfLog';
import { Experience } from './scene/Experience';
import { PerfMonitor } from './scene/PerfMonitor';
import { SceneReady } from './scene/SceneReady';
import { SceneWarmup } from './scene/SceneWarmup';
import type { HandMotion, SceneState } from './types';
import { AiStatus, DebugButton, ScrollShortcuts } from './ui/Hud';
import { Fireworks } from './ui/Fireworks';
import { ScrollLetter } from './ui/ScrollLetter';
import { LETTER_MENUS, PANEL_CONTENT } from './lib/letterGuide';
import type { LetterMenuAction } from './lib/letterGuide';

export default function GrandTreeApp() {
  const [sceneState, setSceneState] = useState<SceneState>('CHAOS');
  const handMotion = useRef<HandMotion>(createHandMotion());
  const [handActive, setHandActive] = useState(false);
  const [aiStatus, setAiStatus] = useState("INITIALIZING...");
  const [debugMode, setDebugMode] = useState(false);
  useAudioUnlock();
  usePreventPageZoom(); // 桌面端只缩放 3D 场景，不缩放整个页面
  // 读取中为 undefined；public/letter.json 不存在或没有正文时为 null，不显示卷轴信
  const letter = useLetter();

  // 分阶段启动，参数见 CONFIG.startup：
  //   1. 只显示卷轴信，背景放烟花（CONFIG.fireworks.durationMs），等烟花放完、卷轴展开完成；
  //      卷轴展开完成后开始在后台加载照片
  //   2. 烟花淡出，同时挂载 3D 场景（照片已加载好）。先预热（SceneWarmup：后台编译着色器、逐帧上传纹理），
  //      期间不渲染；预热完成后开始渲染，画布先保持透明，渲染满若干帧后淡入
  //   3. 场景淡入后再加载手势识别模型
  // 没有信时不放烟花，直接从第 2 步开始
  const [letterSettled, setLetterSettled] = useState(false);
  const [fireworksDone, setFireworksDone] = useState(false);
  const [sceneWarm, setSceneWarm] = useState(false);
  const [sceneVisible, setSceneVisible] = useState(false);
  const [gestureStarted, setGestureStarted] = useState(false);
  const photosEnabled = letter === null || letterSettled;
  const photos = usePhotos(photosEnabled);
  // 保险：照片迟迟加载不完时，最多等 CONFIG.startup.photoWaitMs 就先创建场景
  const [photoWaitOver, setPhotoWaitOver] = useState(false);
  useEffect(() => {
    if (!photosEnabled) return;
    const t = window.setTimeout(() => setPhotoWaitOver(true), CONFIG.startup.photoWaitMs);
    return () => window.clearTimeout(t);
  }, [photosEnabled]);
  const sceneStarted = (letter === null || (letterSettled && fireworksDone)) && (photos.ready || photoWaitOver);
  const onSceneWarm = useCallback(() => setSceneWarm(true), []);
  const onLetterSettled = useCallback(() => setLetterSettled(true), []);
  const onFireworksDone = useCallback(() => setFireworksDone(true), []);
  const onSceneReady = useCallback(() => setSceneVisible(true), []);

  // 背景音（暴风雪、圣诞音乐）在烟花结束后随即开始；没有信时没有烟花，直接开始。
  // 暴风雪只在树聚合时有声音
  useAmbience(letter === null || fireworksDone, sceneState === 'FORMED');

  // 当前显示的卷轴：letter 为左侧的信，features / devlog 为右侧卷轴，null 为都不显示。
  // 点击卷轴末尾的按钮时先记下去向，等当前卷轴收起后再展开目标卷轴；
  // 点 × 或"关闭卷轴"时没有去向，之后可以用底部的快捷按钮重新展开
  const [activeScroll, setActiveScroll] = useState<LetterMenuAction | null>('letter');
  // 没有信时，信件卷轴视为不显示
  const shownScroll = activeScroll === 'letter' && !letter ? null : activeScroll;
  const pendingScroll = useRef<LetterMenuAction | null>(null);
  const onMenuAction = useCallback((action: LetterMenuAction) => {
    pendingScroll.current = action;
  }, []);
  const onScrollClosed = useCallback(() => {
    setActiveScroll(pendingScroll.current);
    pendingScroll.current = null;
  }, []);

  // 保险：万一没有收到卷轴展开结束的通知，到时间也开始加载场景
  useEffect(() => {
    if (!letter) return;
    const { delayMs, unrollMs } = CONFIG.letter;
    const t = window.setTimeout(onLetterSettled, delayMs + unrollMs + CONFIG.startup.letterTimeoutMs);
    return () => window.clearTimeout(t);
  }, [letter, onLetterSettled]);

  useEffect(() => {
    if (!sceneVisible) return;
    const t = window.setTimeout(() => setGestureStarted(true), CONFIG.startup.gestureDelayMs);
    return () => window.clearTimeout(t);
  }, [sceneVisible]);

  // 性能日志：启动各阶段、树的形态、卷轴、摄像头画面的切换（见 lib/perfLog.ts）
  usePerfEvent(letter === undefined ? null : letter ? '启动：卷轴信已读取，开始展开卷轴和播放烟花' : '启动：没有卷轴信，跳过烟花');
  usePerfEvent(letterSettled ? '启动：卷轴展开完成' : null);
  usePerfEvent(fireworksDone ? '启动：烟花结束' : null);
  usePerfEvent(sceneStarted ? `启动：开始创建 3D 场景${photos.ready ? '' : '（照片还没加载完，先创建场景）'}` : null);
  usePerfEvent(sceneVisible ? `启动：3D 场景已渲染 ${CONFIG.startup.sceneReadyFrames} 帧，开始淡入` : null);
  usePerfEvent(gestureStarted ? '启动：开始加载手势识别' : null);
  usePerfEvent(`树：${sceneState === 'FORMED' ? '聚合' : '散开'}`);
  usePerfEvent(`卷轴：${shownScroll === null ? '全部收起' : `显示 ${shownScroll}`}`);
  usePerfEvent(gestureStarted ? `摄像头画面：${debugMode ? '显示' : '隐藏'}` : null);
  useEffect(() => { perfContext({ state: sceneState }); }, [sceneState]);

  return (
    <div style={{ width: '100vw', height: '100vh', backgroundColor: '#000', position: 'relative', overflow: 'hidden' }}>
      <div
        style={{
          width: '100%', height: '100%', position: 'absolute', top: 0, left: 0, zIndex: 1,
          opacity: sceneVisible ? 1 : 0,
          transition: `opacity ${CONFIG.startup.sceneFadeMs}ms ease-out`
        }}
      >
        {sceneStarted && (
          <Canvas dpr={[1, 2]} gl={{ toneMapping: THREE.ReinhardToneMapping }} shadows frameloop={sceneWarm ? 'always' : 'never'}>
            <Experience sceneState={sceneState} handMotion={handMotion} handActive={handActive} photos={photos} />
            {!sceneWarm && <SceneWarmup onDone={onSceneWarm} />}
            <SceneReady frames={CONFIG.startup.sceneReadyFrames} onReady={onSceneReady} />
            {CONFIG.perf.enabled && <PerfMonitor />}
          </Canvas>
        )}
      </div>
      {/* 开场烟花：只在有信时播放，放完后自行淡出、移除 */}
      {letter && <Fireworks onDone={onFireworksDone} />}
      {gestureStarted && (
        <GestureController onGesture={setSceneState} handMotion={handMotion} onHandActive={setHandActive} onStatus={setAiStatus} debugMode={debugMode} />
      )}

      {/* 摄像头按钮和 AI 状态属于手势识别环节：等烟花放完、场景淡入、开始加载手势识别时才出现 */}
      {gestureStarted && (
        <>
          <DebugButton active={debugMode} onToggle={() => setDebugMode(d => !d)}>
            {shownScroll === null && <ScrollShortcuts hasLetter={!!letter} onOpen={setActiveScroll} />}
          </DebugButton>
          <AiStatus status={aiStatus} />
        </>
      )}
      {/* 同一时间只显示一个卷轴；每次切换都重新挂载，播放展开动画 */}
      {letter && shownScroll === 'letter' && (
        <ScrollLetter
          letter={letter}
          menu={LETTER_MENUS.letter}
          onSettled={onLetterSettled}
          onMenuAction={onMenuAction}
          onClosed={onScrollClosed}
        />
      )}
      {/* 两份说明是应用自带的，没有信时也能从底部按钮打开 */}
      {shownScroll !== null && shownScroll !== 'letter' && (
        <ScrollLetter
          key={shownScroll}
          letter={PANEL_CONTENT[shownScroll]}
          side="right"
          variant="panel"
          menu={LETTER_MENUS[shownScroll]}
          onMenuAction={onMenuAction}
          onClosed={onScrollClosed}
        />
      )}
    </div>
  );
}

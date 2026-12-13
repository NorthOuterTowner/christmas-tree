// 便签 / 语音条：伸出食指（Pointing_Up）时随机一条从星空飞到面前，放下后飞回
import { useEffect, useMemo, useRef } from 'react';
import type { MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { MathUtils } from 'three';
import { CONFIG, NOTE_DIR, VOICE_DIR } from '../config';
import { loadManifest, loadNoteText } from '../lib/assets';
import { getAudioContext, getAudioOutput, loadAudioBuffer, peekAudioContext } from '../lib/audio';
import { drawNote, drawVoice } from '../lib/messageCanvas';
import type { HandMotion } from '../types';

type MessageItem = { kind: 'note' | 'voice'; url: string };
type PlayingAudio = { source: AudioBufferSourceNode; analyser: AnalyserNode; startAt: number; duration: number; ended: boolean };

// 便签 / 语音列表：页面启动时读取文件夹清单得到（用 ref 保存，供渲染循环读取最新值）
const useMessagePool = () => {
  const poolRef = useRef<MessageItem[]>([]);
  useEffect(() => {
    let cancelled = false;
    Promise.all([loadManifest(NOTE_DIR), loadManifest(VOICE_DIR)]).then(([notes, voices]) => {
      if (cancelled) return;
      poolRef.current = [
        ...notes.map(url => ({ kind: 'note' as const, url })),
        ...voices.map(url => ({ kind: 'voice' as const, url })),
      ];
    });
    return () => { cancelled = true; };
  }, []);
  return poolRef;
};

export const MessageCard = ({ handMotion }: { handMotion: MutableRefObject<HandMotion> }) => {
  const groupRef = useRef<THREE.Group>(null);
  const noteMeshRef = useRef<THREE.Mesh>(null);
  const voiceMeshRef = useRef<THREE.Mesh>(null);
  const cfg = CONFIG.messages;
  const poolRef = useMessagePool();

  // 两块画布分别作为便签、语音条的贴图
  const canvases = useMemo(() => {
    const note = document.createElement('canvas'); note.width = 768; note.height = 768;
    const voice = document.createElement('canvas'); voice.width = 1024; voice.height = 256;
    const noteTex = new THREE.CanvasTexture(note); noteTex.colorSpace = THREE.SRGBColorSpace;
    const voiceTex = new THREE.CanvasTexture(voice); voiceTex.colorSpace = THREE.SRGBColorSpace;
    return { note, voice, noteTex, voiceTex };
  }, []);

  const st = useRef({
    showing: false,        // 是否处于"展示中"（食指朝上）
    visible: false,        // 是否可见（包括飞回途中）
    kind: 'note' as MessageItem['kind'],
    lastUrl: '',
    token: 0,              // 每次展示/收回自增，用于丢弃过期的异步加载结果
    appear: 0,             // 出现程度 0~1（控制透明度和缩放）
    startPos: new THREE.Vector3(),
    currentPos: new THREE.Vector3(),
    audio: null as PlayingAudio | null,
    voiceError: false,
    freq: new Uint8Array(128),
  });
  const tmp = useMemo(() => ({ forward: new THREE.Vector3(), focusPos: new THREE.Vector3() }), []);

  const stopAudio = () => {
    const a = st.current.audio;
    if (a) { try { a.source.stop(); } catch { /* 已经停止 */ } a.source.disconnect(); a.analyser.disconnect(); }
    st.current.audio = null;
  };

  useEffect(() => () => {
    stopAudio();
    canvases.noteTex.dispose(); canvases.voiceTex.dispose();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvases]);

  const showNote = (url: string, token: number) => {
    drawNote(canvases.note, '…'); canvases.noteTex.needsUpdate = true;
    loadNoteText(url)
      .then(text => text || '（空白便签）')
      .catch(() => `没有找到 ${decodeURIComponent(url)}`)
      .then(text => {
        if (token !== st.current.token) return;
        drawNote(canvases.note, text); canvases.noteTex.needsUpdate = true;
      });
  };

  const playVoice = (url: string, token: number) => {
    const ctx = getAudioContext();
    ctx.resume().catch(() => { /* 用户尚未与页面交互，等点击后再出声 */ });
    loadAudioBuffer(url).then(buffer => {
      if (token !== st.current.token) return;
      const source = ctx.createBufferSource(); source.buffer = buffer;
      const analyser = ctx.createAnalyser(); analyser.fftSize = 256; analyser.smoothingTimeConstant = 0.7;
      // 分析器在总音量之前：静音时语音条的波形仍会跳动
      source.connect(analyser); analyser.connect(getAudioOutput('voice'));
      const audio: PlayingAudio = { source, analyser, startAt: ctx.currentTime, duration: buffer.duration, ended: false };
      source.onended = () => { audio.ended = true; };
      source.start();
      st.current.audio = audio;
    }).catch(() => {
      if (token === st.current.token) st.current.voiceError = true;
    });
  };

  const show = (camera: THREE.Camera) => {
    const s = st.current;
    const pool = poolRef.current;
    if (pool.length === 0) return; // 文件夹为空或清单还没读到
    // 随机挑一条，尽量不和上一次重复
    let item = pool[Math.floor(Math.random() * pool.length)];
    if (pool.length > 1 && item.url === s.lastUrl) item = pool[(pool.indexOf(item) + 1) % pool.length];
    s.lastUrl = item.url;

    const token = ++s.token;
    s.kind = item.kind; s.showing = true; s.visible = true; s.appear = 0;
    s.voiceError = false;
    stopAudio();

    // 起点：星空中的随机位置
    s.startPos.randomDirection().multiplyScalar(40 + Math.random() * 15);
    s.currentPos.copy(s.startPos);
    groupRef.current?.quaternion.copy(camera.quaternion);

    if (item.kind === 'note') showNote(item.url, token);
    else playVoice(item.url, token);
  };

  const hide = () => {
    st.current.showing = false;
    st.current.token++; // 作废还没完成的加载
    stopAudio();
  };

  // 语音条每帧重绘（音柱随声音跳动）
  const redrawVoice = (time: number) => {
    const s = st.current;
    const a = s.audio; const ctx = peekAudioContext();
    let progress = 0; let playing = false; let duration = 0;
    if (a && ctx) {
      duration = a.duration;
      progress = a.ended ? 1 : MathUtils.clamp((ctx.currentTime - a.startAt) / a.duration, 0, 1);
      playing = !a.ended && ctx.state === 'running';
      if (playing) a.analyser.getByteFrequencyData(s.freq);
    }
    drawVoice(canvases.voice, {
      time, progress, duration, playing,
      locked: !!a && !!ctx && ctx.state !== 'running' && !a.ended,
      error: s.voiceError,
      freq: playing ? s.freq : null,
    });
    canvases.voiceTex.needsUpdate = true;
  };

  useFrame((stateObj, delta) => {
    const group = groupRef.current; if (!group) return;
    const s = st.current;
    const camera = stateObj.camera;
    const dt = Math.min(delta, 0.1);

    // 食指朝上出现 → 随机展示一条；放下 → 飞回星空
    const want = handMotion.current.point;
    if (want && !s.showing) show(camera);
    else if (!want && s.showing) hide();

    if (!s.visible) { group.visible = false; return; }
    group.visible = true;

    const k = 1 - Math.exp(-cfg.speed * dt);
    if (s.showing) {
      camera.getWorldDirection(tmp.forward);
      tmp.focusPos.copy(camera.position).addScaledVector(tmp.forward, cfg.distance);
      s.currentPos.lerp(tmp.focusPos, k);
      group.quaternion.slerp(camera.quaternion, k); // 正面朝向用户
    } else {
      s.currentPos.lerp(s.startPos, k * 0.6);
    }
    group.position.copy(s.currentPos);

    s.appear = MathUtils.damp(s.appear, s.showing ? 1 : 0, cfg.speed, dt);
    group.scale.setScalar(0.2 + 0.8 * s.appear);
    if (!s.showing && s.appear < 0.02) { s.visible = false; group.visible = false; return; }

    const isNote = s.kind === 'note';
    if (noteMeshRef.current) {
      noteMeshRef.current.visible = isNote;
      (noteMeshRef.current.material as THREE.MeshBasicMaterial).opacity = s.appear;
    }
    if (voiceMeshRef.current) {
      voiceMeshRef.current.visible = !isNote;
      (voiceMeshRef.current.material as THREE.MeshBasicMaterial).opacity = s.appear;
    }
    if (!isNote) redrawVoice(stateObj.clock.elapsedTime);
  });

  const tint = new THREE.Color(cfg.brightness, cfg.brightness, cfg.brightness);
  return (
    <group ref={groupRef} visible={false}>
      <mesh ref={noteMeshRef} scale={[cfg.noteSize, cfg.noteSize, 1]} renderOrder={1000}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial map={canvases.noteTex} color={tint} transparent opacity={0} toneMapped={false} depthTest={false} depthWrite={false} />
      </mesh>
      <mesh ref={voiceMeshRef} scale={[cfg.voiceWidth, cfg.voiceWidth / 4, 1]} renderOrder={1000}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial map={canvases.voiceTex} color={tint} transparent opacity={0} toneMapped={false} depthTest={false} depthWrite={false} />
      </mesh>
    </group>
  );
};

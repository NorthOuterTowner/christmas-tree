// 音频：共享一个 AudioContext，并缓存解码后的音频
// AudioContext 需要用户在页面上点击/按键后才能出声（浏览器自动播放策略），见 hooks/useAudioUnlock.ts
// 所有声音都连到总音量节点（getAudioOutput），右下角的音量控制通过 setMasterVolume 调节
import { CONFIG } from '../config';
import { isHtmlContentType, looksLikeHtmlBytes } from './assets';

let audioCtx: AudioContext | null = null;
let masterGain: GainNode | null = null;

// 音量状态。AudioContext 创建前也可以调节，创建时按当前状态设置总音量
let volume = CONFIG.volume.initial;
let muted = false;
const effectiveVolume = () => (muted ? 0 : volume);

// 获取（必要时创建）AudioContext
export const getAudioContext = () => {
  if (!audioCtx) {
    audioCtx = new AudioContext();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = effectiveVolume();
    masterGain.connect(audioCtx.destination);
  }
  return audioCtx;
};

// 只读取已存在的 AudioContext，不会创建（渲染循环中使用）
export const peekAudioContext = () => audioCtx;

// 声音的输出端：连到这里而不是 ctx.destination，音量控制才会生效
export const getAudioOutput = (): AudioNode => {
  getAudioContext();
  return masterGain as GainNode;
};

export const getVolumeState = () => ({ volume, muted });

// 设置总音量。用很短的过渡改变增益，避免音量突变时出现爆音
export const setMasterVolume = (nextVolume: number, nextMuted: boolean) => {
  volume = Math.min(1, Math.max(0, nextVolume));
  muted = nextMuted;
  if (audioCtx && masterGain) masterGain.gain.setTargetAtTime(effectiveVolume(), audioCtx.currentTime, 0.015);
};

const audioBufferCache = new Map<string, Promise<AudioBuffer>>();

export const loadAudioBuffer = (url: string) => {
  let p = audioBufferCache.get(url);
  if (!p) {
    p = fetch(url)
      .then(r => { if (!r.ok || isHtmlContentType(r)) throw new Error(`${url} ${r.status}`); return r.arrayBuffer(); })
      .then(buf => {
        if (looksLikeHtmlBytes(new Uint8Array(buf))) throw new Error(`${url} not found`); // 回退的 index.html
        return getAudioContext().decodeAudioData(buf);
      });
    p.catch(() => audioBufferCache.delete(url)); // 失败不缓存，下次重试
    audioBufferCache.set(url, p);
  }
  return p;
};

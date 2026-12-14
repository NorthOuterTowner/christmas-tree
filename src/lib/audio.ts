// 音频：共享一个 AudioContext，缓存解码后的音频，并维护音量设置
// AudioContext 需要用户在页面上点击/按键后才能出声（浏览器自动播放策略），见 hooks/useAudioUnlock.ts
//
// 声音的连接（每一级都是一个增益节点，增益相乘）：
//   声音 → 淡入淡出（各声音自己的增益）→ 分类比例（getAudioOutput(分类)）→ 总音量 → 扬声器
//   总音量和分类比例保存的是滑块位置，写入增益节点前经 sliderToGain 换算：
//   振幅 = 原始振幅 × 淡入淡出 × gain(分类比例) × gain(总音量)（静音时为 0）
//   听到的响度 ≈ 分类比例 × 总音量（两者都按听感换算，相乘后仍按听感相乘）
// 音量设置的默认值在 CONFIG.volume；界面调节和保存到设置文件见 lib/userSettings.ts
import { CONFIG } from '../config';
import { isHtmlContentType, looksLikeHtmlBytes } from './assets';

export type AudioChannel = keyof typeof CONFIG.volume.channels;

export interface VolumeSettings {
  master: number;                          // 总音量 0~1
  muted: boolean;                          // 是否静音，与总音量分开保存
  channels: Record<AudioChannel, number>;  // 各类声音的比例 0~1
}

export const AUDIO_CHANNELS = Object.keys(CONFIG.volume.channels) as AudioChannel[];

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

// 滑块位置 → 增益。人耳感受到的响度约与振幅的 0.6 次方成正比（Stevens 幂定律），
// 增益取滑块位置的 1/0.6 ≈ 1.67 次方，滑块调到一半时听起来约为一半响（约 -10 dB）
export const sliderToGain = (v: number) => (v <= 0 ? 0 : Math.pow(clamp01(v), CONFIG.volume.curve));
// 增益 → 滑块位置（读取旧版设置文件时换算用）
export const gainToSlider = (g: number) => (g <= 0 ? 0 : Math.pow(clamp01(g), 1 / CONFIG.volume.curve));

export const defaultVolumeSettings = (): VolumeSettings => ({
  master: CONFIG.volume.master,
  muted: CONFIG.volume.muted,
  channels: { ...CONFIG.volume.channels }
});

let audioCtx: AudioContext | null = null;
let masterGain: GainNode | null = null;
const channelGains = new Map<AudioChannel, GainNode>();

// 当前的音量设置。每次修改都换成新对象，界面通过 subscribeVolume / getVolumeSettings 读取（useSyncExternalStore）
let settings: VolumeSettings = defaultVolumeSettings();
const listeners = new Set<() => void>();

// 设置中存的是滑块位置，写入增益节点前换算成增益
const masterLevel = () => (settings.muted ? 0 : sliderToGain(settings.master));
const channelGain = (c: AudioChannel) => sliderToGain(settings.channels[c]);

// 获取（必要时创建）AudioContext
export const getAudioContext = () => {
  if (!audioCtx) {
    audioCtx = new AudioContext();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = masterLevel();
    masterGain.connect(audioCtx.destination);
  }
  return audioCtx;
};

// 只读取已存在的 AudioContext，不会创建（渲染循环中使用）
export const peekAudioContext = () => audioCtx;

// 声音的输出端：连到这里而不是 ctx.destination，总音量和分类比例才会生效
export const getAudioOutput = (channel: AudioChannel): AudioNode => {
  const ctx = getAudioContext();
  let node = channelGains.get(channel);
  if (!node) {
    node = ctx.createGain();
    node.gain.value = channelGain(channel);
    node.connect(masterGain as GainNode);
    channelGains.set(channel, node);
  }
  return node;
};

export const getVolumeSettings = () => settings;

export const subscribeVolume = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

// 应用新的音量设置（不保存，保存由 lib/userSettings.ts 负责）。
// 增益用很短的过渡改变，避免音量突变时出现爆音
export const setVolumeSettings = (next: VolumeSettings) => {
  const channels = { ...settings.channels };
  for (const c of AUDIO_CHANNELS) channels[c] = clamp01(next.channels[c] ?? channels[c]);
  settings = { master: clamp01(next.master), muted: next.muted, channels };
  if (audioCtx && masterGain) {
    const t = audioCtx.currentTime;
    masterGain.gain.setTargetAtTime(masterLevel(), t, 0.015);
    channelGains.forEach((node, c) => node.gain.setTargetAtTime(channelGain(c), t, 0.015));
  }
  listeners.forEach(fn => fn());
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

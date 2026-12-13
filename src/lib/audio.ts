// 音频：共享一个 AudioContext，并缓存解码后的音频
// AudioContext 需要用户在页面上点击/按键后才能出声（浏览器自动播放策略），见 hooks/useAudioUnlock.ts
//
// 声音的连接：声音 → 分类增益（getAudioOutput(分类)）→ 总音量 → 扬声器
//   总音量由右下角的喇叭控制（setMasterVolume）
//   分类增益：blizzard / music / voice 的比例在声音设置弹窗中调节（setChannelLevel），effects（烟花、羊皮纸）固定为 1
import { CONFIG } from '../config';
import { isHtmlContentType, looksLikeHtmlBytes } from './assets';

export type AudioChannel = 'blizzard' | 'music' | 'voice' | 'effects';
export type AdjustableChannel = Exclude<AudioChannel, 'effects'>;

let audioCtx: AudioContext | null = null;
let masterGain: GainNode | null = null;
const channelGains = new Map<AudioChannel, GainNode>();
const channelLevels: Record<AdjustableChannel, number> = { ...CONFIG.volume.channels };
const channelLevel = (channel: AudioChannel) => (channel === 'effects' ? 1 : channelLevels[channel]);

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

// 声音的输出端：连到这里而不是 ctx.destination，总音量和分类比例才会生效
export const getAudioOutput = (channel: AudioChannel = 'effects'): AudioNode => {
  const ctx = getAudioContext();
  let node = channelGains.get(channel);
  if (!node) {
    node = ctx.createGain();
    node.gain.value = channelLevel(channel);
    node.connect(masterGain as GainNode);
    channelGains.set(channel, node);
  }
  return node;
};

export const getChannelLevels = () => ({ ...channelLevels });

// 设置某类声音的比例（0~1）
export const setChannelLevel = (channel: AdjustableChannel, level: number) => {
  channelLevels[channel] = Math.min(1, Math.max(0, level));
  const node = channelGains.get(channel);
  if (audioCtx && node) node.gain.setTargetAtTime(channelLevels[channel], audioCtx.currentTime, 0.015);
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

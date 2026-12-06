// 音频：共享一个 AudioContext，并缓存解码后的音频
// AudioContext 需要用户在页面上点击/按键后才能出声（浏览器自动播放策略），见 hooks/useAudioUnlock.ts
import { isHtmlContentType, looksLikeHtmlBytes } from './assets';

let audioCtx: AudioContext | null = null;

// 获取（必要时创建）AudioContext
export const getAudioContext = () => {
  if (!audioCtx) audioCtx = new AudioContext();
  return audioCtx;
};

// 只读取已存在的 AudioContext，不会创建（渲染循环中使用）
export const peekAudioContext = () => audioCtx;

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

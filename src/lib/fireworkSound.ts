// 开场烟花的音效：按烟花的时间轴播放 CONFIG.fireworks.sounds 中的音频
//
// 时间轴从调用 startFireworksSound 时开始计算（与烟花画面同时开始）。
// 音频加载完、且 AudioContext 处于 running 时才开始播放，并从时间轴的当前位置接着放（跳过已经过去的部分），
// 因此加载慢一点或浏览器拦截了自动播放、用户点击页面后才解锁时，声音仍与烟花画面同步
import { CONFIG } from '../config';
import { getAudioContext, getAudioOutput, loadAudioBuffer } from './audio';
import { loadUserSettings } from './userSettings';

// 返回停止函数：fadeMs 为淡出时长，默认立即停止。可以重复调用，只有第一次生效
export const startFireworksSound = () => {
  const { sounds, durationMs } = CONFIG.fireworks;
  const startedAt = performance.now();
  const ctx = getAudioContext();
  // 这段烟花自己的增益节点，用于整体淡出；之后接到"烟花"分类，受总音量和烟花比例影响
  const output = ctx.createGain();
  output.connect(getAudioOutput('fireworks'));
  const sources: AudioBufferSourceNode[] = [];
  let buffers: (AudioBuffer | null)[] | null = null;
  let scheduled = false;
  let stopped = false;

  const schedule = () => {
    if (stopped || scheduled || !buffers || ctx.state !== 'running') return;
    const elapsed = (performance.now() - startedAt) / 1000;
    // 烟花已经放完才解锁：不再补放
    if (elapsed >= durationMs / 1000) return;
    scheduled = true;
    const now = ctx.currentTime;
    sounds.forEach((sound, i) => {
      const buffer = buffers?.[i];
      if (!buffer) return;
      // 第 r 遍在时间轴上从 delay + r × 时长 开始，首尾相接
      for (let r = 0; r < sound.repeat; r++) {
        const segStart = sound.delayMs / 1000 + r * buffer.duration;
        if (segStart + buffer.duration <= elapsed) continue;  // 这一遍已经过去
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(output);
        source.start(now + Math.max(0, segStart - elapsed), Math.max(0, elapsed - segStart));
        sources.push(source);
      }
    });
  };

  // 浏览器拦截自动播放时 AudioContext 为 suspended，用户首次点击或按键后（useAudioUnlock）变为 running
  ctx.addEventListener('statechange', schedule);
  ctx.resume().catch(() => { /* 用户尚未与页面交互，等解锁后再播放 */ });

  // 某个音频缺失或解码失败时跳过它，不影响另一个。
  // 同时等用户设置读完（最多约 1 秒），避免保存的是静音时开头先响一下
  Promise.all([
    Promise.all(sounds.map(s => loadAudioBuffer(s.url).catch(() => null))),
    loadUserSettings()
  ]).then(([list]) => {
    buffers = list;
    schedule();
  });

  return (fadeMs = 0) => {
    if (stopped) return;
    stopped = true;
    ctx.removeEventListener('statechange', schedule);
    const t = ctx.currentTime;
    const end = t + fadeMs / 1000;
    output.gain.cancelScheduledValues(t);
    output.gain.setValueAtTime(output.gain.value, t);
    output.gain.linearRampToValueAtTime(0, end);
    sources.forEach(s => {
      try { s.stop(end); } catch { /* 已经停止 */ }
    });
    window.setTimeout(() => {
      sources.forEach(s => s.disconnect());
      output.disconnect();
    }, fadeMs + 200);
  };
};

// 背景音与卷轴音效，参数见 CONFIG.sounds：
//   暴风雪：循环播放；树聚合时淡入到正常音量，散开后逐渐降到 0
//   圣诞音乐：循环播放，开始时淡入
//   羊皮纸：卷轴展开 / 收起时播放，动画结束时淡出
// 暴风雪和圣诞音乐只启动一次，之后一直播放。
// 音量 = 总音量 × 设置弹窗中该类声音的比例（lib/audio.ts），这里的增益只负责淡入淡出
import { CONFIG } from '../config';
import { getAudioContext, getAudioOutput, loadAudioBuffer } from './audio';

// 从当前值线性过渡到 target
const rampTo = (param: AudioParam, target: number, seconds: number) => {
  const t = getAudioContext().currentTime;
  param.cancelScheduledValues(t);
  param.setValueAtTime(param.value, t);
  param.linearRampToValueAtTime(target, t + Math.max(0.01, seconds));
};

// 提前加载并解码，开始播放时可以立即出声
export const preloadSounds = () => {
  const { blizzard, music, parchment } = CONFIG.sounds;
  [blizzard.url, music.url, parchment.url].forEach(url => {
    loadAudioBuffer(url).catch(() => { /* 播放时再重试 */ });
  });
};

// ---------- 背景音 ----------
let ambienceStarted = false;
let blizzardWanted = false;                 // 树是否处于聚合状态
let blizzardGain: GainNode | null = null;   // 暴风雪开始播放后才有值

// 循环播放：增益从 0 开始，音频开始播放时调用 onStart 设置淡入。加载失败时跳过，不出声
const startLoop = (url: string, channel: 'blizzard' | 'music', onStart: (gain: GainNode) => void) => {
  const ctx = getAudioContext();
  loadAudioBuffer(url).then(buffer => {
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(getAudioOutput(channel));
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(gain);
    source.start();
    onStart(gain);
  }).catch(() => console.warn(`[sounds] 加载失败，已跳过：${url}`));
};

// 开始播放暴风雪和圣诞音乐，重复调用无效。
// 浏览器拦截自动播放时 AudioContext 处于暂停状态，时间不走，用户点击或按键解锁后才从头播放并淡入
export const startAmbience = () => {
  if (ambienceStarted) return;
  ambienceStarted = true;
  const { blizzard, music } = CONFIG.sounds;
  getAudioContext().resume().catch(() => { /* 用户尚未与页面交互，解锁后出声 */ });
  startLoop(blizzard.url, 'blizzard', gain => {
    blizzardGain = gain;
    if (blizzardWanted) rampTo(gain.gain, 1, blizzard.fadeInMs / 1000);
  });
  startLoop(music.url, 'music', gain => rampTo(gain.gain, 1, music.fadeInMs / 1000));
};

// 树聚合时暴风雪淡入到正常音量，散开时逐渐降到 0。暴风雪还没开始播放时只记下状态
export const setBlizzardActive = (active: boolean) => {
  if (active === blizzardWanted) return;
  blizzardWanted = active;
  if (!blizzardGain) return;
  const { fadeInMs, fadeOutMs } = CONFIG.sounds.blizzard;
  rampTo(blizzardGain.gain, active ? 1 : 0, (active ? fadeInMs : fadeOutMs) / 1000);
};

// ---------- 羊皮纸 ----------
type Playing = { gain: GainNode; source: AudioBufferSourceNode };
let parchmentPlaying: Playing | null = null;

const fadeOut = ({ gain, source }: Playing, seconds: number) => {
  rampTo(gain.gain, 0, seconds);
  try { source.stop(getAudioContext().currentTime + seconds); } catch { /* 已经停止 */ }
};

// 卷轴动画开始时调用，durationMs 为动画时长：从头播放，动画结束时淡出（音频比动画短时自然结束）。
// 音频加载晚了就从对应位置开始，保持与动画同步
export const playParchment = (durationMs: number) => {
  const ctx = getAudioContext();
  // 声音还没解锁时不排队：否则会在之后用户点击的那一刻才响，和卷轴动画对不上
  if (ctx.state !== 'running') return;
  const { url, fadeMs } = CONFIG.sounds.parchment;
  // 这里的增益只负责淡出，音量由"羊皮纸"分类的比例决定
  const level = 1;
  const fade = fadeMs / 1000;
  const requested = ctx.currentTime;
  const end = requested + durationMs / 1000;
  loadAudioBuffer(url).then(buffer => {
    const late = ctx.currentTime - requested;
    if (late >= durationMs / 1000 || late >= buffer.duration) return;
    // 上一次还没放完（例如展开途中就收起）：先淡出，避免两段叠在一起
    if (parchmentPlaying) fadeOut(parchmentPlaying, fade);
    const gain = ctx.createGain();
    gain.gain.value = level;
    gain.connect(getAudioOutput('parchment'));
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(gain);
    source.start(0, late);
    gain.gain.setValueAtTime(level, end);
    gain.gain.linearRampToValueAtTime(0, end + fade);
    source.stop(end + fade);
    const playing: Playing = { gain, source };
    parchmentPlaying = playing;
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
      if (parchmentPlaying === playing) parchmentPlaying = null;
    };
  }).catch(() => console.warn(`[sounds] 加载失败，已跳过：${url}`));
};

// Canvas 绘制：文字便签 / 语音条（作为 MessageCard 的贴图）

const NOTE_FONT = '"KaiTi", "STKaiti", "楷体", "Songti SC", serif';
const INK = '#4E342E';

const roundRectPath = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
};

// 按字符折行（适合中文），保留原文中的换行
const wrapText = (ctx: CanvasRenderingContext2D, text: string, maxWidth: number) => {
  const lines: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    let line = '';
    for (const ch of Array.from(para)) {
      const test = line + ch;
      if (line && ctx.measureText(test).width > maxWidth) { lines.push(line); line = ch; }
      else line = test;
    }
    lines.push(line);
  }
  return lines;
};

// 便签：暖黄色纸张 + 顶部胶带 + 横线 + 自动缩放字号的文字
export const drawNote = (canvas: HTMLCanvasElement, text: string) => {
  const ctx = canvas.getContext('2d'); if (!ctx) return;
  const S = canvas.width;
  ctx.clearRect(0, 0, S, S);

  // 纸张（带阴影）
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 8;
  roundRectPath(ctx, 28, 36, S - 56, S - 64, 14);
  const paper = ctx.createLinearGradient(0, 0, 0, S);
  paper.addColorStop(0, '#FFF8C4'); paper.addColorStop(1, '#FFE98A');
  ctx.fillStyle = paper; ctx.fill();
  ctx.restore();

  // 横线
  ctx.strokeStyle = 'rgba(141, 110, 99, 0.18)'; ctx.lineWidth = 2;
  for (let y = 150; y < S - 60; y += 64) { ctx.beginPath(); ctx.moveTo(70, y); ctx.lineTo(S - 70, y); ctx.stroke(); }

  // 顶部胶带
  ctx.save();
  ctx.translate(S / 2, 40); ctx.rotate(-0.04);
  ctx.fillStyle = 'rgba(211, 47, 47, 0.55)';
  ctx.fillRect(-90, -22, 180, 44);
  ctx.restore();

  // 文字：从大字号开始，放不下就逐步缩小
  const pad = 80; const maxW = S - pad * 2; const maxH = S - 200;
  let size = 64; let lines: string[] = [];
  for (; size >= 26; size -= 4) {
    ctx.font = `${size}px ${NOTE_FONT}`;
    lines = wrapText(ctx, text, maxW);
    if (lines.length * size * 1.5 <= maxH) break;
  }
  size = Math.max(size, 26);
  const lh = size * 1.5;
  const maxLines = Math.max(1, Math.floor(maxH / lh));
  if (lines.length > maxLines) {
    lines = lines.slice(0, maxLines);
    lines[maxLines - 1] = lines[maxLines - 1].slice(0, -1) + '…';
  }
  ctx.font = `${size}px ${NOTE_FONT}`;
  ctx.fillStyle = INK; ctx.textBaseline = 'middle';
  const single = lines.length === 1;
  ctx.textAlign = single ? 'center' : 'left';
  const startY = S / 2 + 20 - ((lines.length - 1) * lh) / 2;
  lines.forEach((l, i) => ctx.fillText(l, single ? S / 2 : pad, startY + i * lh));
};

export type VoiceDrawState = {
  time: number;          // 动画时间（秒）
  progress: number;      // 播放进度 0~1
  duration: number;      // 时长（秒），0 表示还在加载
  playing: boolean;
  locked: boolean;       // 浏览器尚未允许出声
  error: boolean;        // 文件加载失败
  freq: Uint8Array | null; // 实时频谱（播放中）
};

// 语音条：金色胶囊 + 喇叭波纹动画 + 随声音跳动的音柱 + 时长
const VOICE_BARS = 32;
export const drawVoice = (canvas: HTMLCanvasElement, s: VoiceDrawState) => {
  const ctx = canvas.getContext('2d'); if (!ctx) return;
  const W = canvas.width; const H = canvas.height; const cy = H / 2;
  ctx.clearRect(0, 0, W, H);

  // 胶囊底
  const pillH = H - 80;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 20; ctx.shadowOffsetY = 6;
  roundRectPath(ctx, 16, 40, W - 32, pillH, pillH / 2);
  const bg = ctx.createLinearGradient(0, 40, 0, 40 + pillH);
  bg.addColorStop(0, '#FFE082'); bg.addColorStop(1, '#FFC107');
  ctx.fillStyle = bg; ctx.fill();
  ctx.restore();

  // 喇叭 + 波纹（播放时三道波纹依次亮起）
  const ix = 110;
  ctx.fillStyle = INK;
  ctx.beginPath(); ctx.arc(ix, cy, 11, 0, Math.PI * 2); ctx.fill();
  const phase = s.playing ? (Math.floor(s.time * 3) % 3) + 1 : 3;
  ctx.strokeStyle = INK; ctx.lineWidth = 9; ctx.lineCap = 'round';
  for (let k = 1; k <= 3; k++) {
    ctx.globalAlpha = k <= phase ? 1 : 0.25;
    ctx.beginPath(); ctx.arc(ix, cy, 10 + k * 18, -Math.PI / 4, Math.PI / 4); ctx.stroke();
  }
  ctx.globalAlpha = 1;

  const left = 210; const right = W - 210;
  if (s.locked || s.error) {
    // 提示文字代替音柱
    ctx.font = `bold 44px sans-serif`; ctx.fillStyle = INK;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(s.error ? '语音加载失败' : '点击屏幕任意处开启声音', (left + right) / 2, cy);
  } else {
    // 音柱：播放中取实时频谱，加载中轻微起伏，播完后平静
    const step = (right - left) / VOICE_BARS; const bw = step * 0.55;
    for (let i = 0; i < VOICE_BARS; i++) {
      let level: number;
      if (s.playing && s.freq) {
        const bin = Math.floor((i / VOICE_BARS) * s.freq.length * 0.6);
        level = 0.12 + (s.freq[bin] / 255) * 0.88;
      } else if (s.duration === 0) {
        level = 0.2 + 0.15 * Math.sin(s.time * 4 + i * 0.6);
      } else {
        level = 0.12;
      }
      const h = Math.max(12, level * pillH * 0.75);
      ctx.fillStyle = i / VOICE_BARS < s.progress ? INK : 'rgba(78, 52, 46, 0.35)';
      roundRectPath(ctx, left + i * step, cy - h / 2, bw, h, bw / 2);
      ctx.fill();
    }
  }

  // 时长
  ctx.font = `bold 56px sans-serif`; ctx.fillStyle = INK;
  ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  ctx.fillText(s.duration > 0 ? `${Math.max(1, Math.round(s.duration))}″` : '…', W - 70, cy);
};

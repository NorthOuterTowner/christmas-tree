// 雪花贴图：在 Canvas 上画一个六角雪花（六条主枝，每条带两对侧枝），只使用 alpha 通道
import * as THREE from 'three';

const SIZE = 128;

export const createSnowflakeTexture = () => {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE; canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const arm = SIZE * 0.42; // 主枝长度；加上光晕后仍在内切圆以内，旋转采样时不会被裁掉
    const line = (x1: number, y1: number, x2: number, y2: number) => {
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    };
    ctx.translate(SIZE / 2, SIZE / 2);
    ctx.strokeStyle = '#FFFFFF'; ctx.fillStyle = '#FFFFFF'; ctx.lineCap = 'round';
    ctx.shadowColor = 'rgba(255, 255, 255, 0.8)'; ctx.shadowBlur = 6;

    for (let i = 0; i < 6; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 3);
      ctx.lineWidth = 5;
      line(0, 0, 0, -arm);
      // 侧枝：[在主枝上的位置比例, 长度比例]
      ctx.lineWidth = 3.5;
      for (const [at, len] of [[0.35, 0.22], [0.62, 0.16]]) {
        const y = -arm * at; const l = arm * len * 0.7;
        line(0, y, -l, y - l);
        line(0, y, l, y - l);
      }
      ctx.restore();
    }
    ctx.beginPath(); ctx.arc(0, 0, 6, 0, Math.PI * 2); ctx.fill();
  }
  return new THREE.CanvasTexture(canvas);
};

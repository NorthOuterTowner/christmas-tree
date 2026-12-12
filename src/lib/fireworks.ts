// 开场烟花的随机编排：每次调用都重新随机每朵烟花的位置、颜色、大小和时间
// 所有烟花的升空 + 炸开都在 durationMs 内结束，因此到时间淡出时不会截断正在播放的烟花
import { CONFIG } from '../config';

export interface FireworkParticle {
  angle: number;     // 飞散方向（度，0 为正上方，顺时针）
  distance: number;  // 飞散距离（像素）
  length: number;    // 火花拖尾长度（像素）
  hue: number;
  glitter: boolean;  // 头部闪烁的金属火花
}

export interface FireworkBurst {
  x: number;         // 炸开位置（vw）
  y: number;         // 炸开位置（vh）
  start: number;     // 升空开始时间（毫秒）
  rise: number;      // 升空时间（毫秒）
  life: number;      // 火花飞散时间（毫秒）
  drop: number;      // 火花整体受重力下坠的距离（像素）
  hue: number;       // 主色，用于升空拖尾和闪光
  particles: FireworkParticle[];
}

const between = ([min, max]: [number, number]) => min + Math.random() * (max - min);
const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];

// 一圈火花：方向大致均匀，带一点随机偏差，距离有远有近，看起来不像规整的圆
const ring = (count: number, radius: number, hues: number[], glitterRatio: number, lengthScale: number) => {
  const offset = Math.random() * 360;
  return Array.from({ length: count }, (_, i): FireworkParticle => ({
    angle: offset + (i / count) * 360 + (Math.random() - 0.5) * (240 / count),
    distance: radius * (0.78 + Math.random() * 0.27),
    length: (10 + Math.random() * 14) * lengthScale,
    hue: hues[i % hues.length],
    glitter: Math.random() < glitterRatio
  }));
};

export const createFireworksShow = (): FireworkBurst[] => {
  const cfg = CONFIG.fireworks;
  // 最后一朵升空的最晚时间：保证它在 durationMs 之前炸完
  const span = cfg.durationMs - cfg.rise[1] - cfg.life[1] - 100;
  const bursts: FireworkBurst[] = [];

  for (let i = 0; i < cfg.bursts; i++) {
    // 按时间均匀分段，每段内随机，避免烟花扎堆或长时间空白
    const slot = span / cfg.bursts;
    const start = Math.max(0, i * slot + Math.random() * slot * 1.1);
    const radius = between(cfg.radius);
    const main = pick(cfg.hues);
    // 约一半的烟花是双色：外圈两种颜色交替
    const outerHues = Math.random() < 0.5 ? [main, pick(cfg.hues)] : [main];
    const particles = ring(Math.round(between(cfg.particles)), radius, outerHues, Math.random() < 0.35 ? 0.6 : 0.1, 1);
    // 约一半带内圈：较小、较亮的金色或白色火花
    if (Math.random() < 0.5) {
      const innerHue = Math.random() < 0.5 ? 45 : main;
      particles.push(...ring(10 + Math.floor(Math.random() * 6), radius * 0.45, [innerHue], 0.5, 0.6));
    }
    bursts.push({
      x: between(cfg.x),
      y: between(cfg.y),
      start: Math.min(start, span),
      rise: between(cfg.rise),
      life: between(cfg.life),
      drop: 24 + Math.random() * 30,
      hue: main,
      particles
    });
  }
  return bursts;
};

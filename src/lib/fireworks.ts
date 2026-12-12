// 开场烟花的随机编排：每次调用都重新随机每朵烟花的类型、位置、颜色、大小和时间
// 所有烟花的升空 + 炸开都在 durationMs 内结束，因此到时间淡出时不会截断正在播放的烟花
//
// 形态按真实烟花的物理近似：
//   火花在空中是向四面八方均匀飞出的一个球，屏幕上看到的是它的投影：
//   朝向镜头或背离镜头的火花离中心近、移动慢、拖尾短，侧面的火花离中心远、拖尾长，因此外缘最密
//   空气阻力让火花先快后慢；重力对所有火花相同，整朵烟花一起越落越快
import { CONFIG } from '../config';

export interface FireworkParticle {
  angle: number;     // 飞散方向（度，0 为正上方，顺时针）
  distance: number;  // 飞散距离（像素）
  length: number;    // 拖尾长度（像素），与投影后的速度成正比
  hue: number;
  lifeScale: number; // 本火花熄灭时间相对整朵烟花的比例，火花不会同时熄灭
  glitter: boolean;  // 头部闪烁的金属火花
}

export type FireworkKind = 'peony' | 'ring' | 'willow';

export interface FireworkBurst {
  kind: FireworkKind;
  x: number;         // 炸开位置（vw）
  y: number;         // 炸开位置（vh）
  start: number;     // 升空开始时间（毫秒）
  rise: number;      // 升空时间（毫秒）
  life: number;      // 火花飞散时间（毫秒）
  drop: number;      // 整朵烟花受重力下坠的距离（像素）
  hue: number;       // 主色，用于升空拖尾、闪光和余晖
  particles: FireworkParticle[];
}

const between = ([min, max]: [number, number]) => min + Math.random() * (max - min);
const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];

// 把屏幕平面上的位移 (x, y)（y 向下）换成 CSS 中的方向和距离
const toPolar = (x: number, y: number) => ({
  angle: (Math.atan2(x, -y) * 180) / Math.PI,
  distance: Math.hypot(x, y)
});

interface ShellOptions {
  count: number;
  radius: number;
  hues: number[];
  glitterRatio: number;
  trail: number;     // 最长拖尾（像素）
}

// 球形（牡丹型）：在单位球面上均匀取点再投影到屏幕
const sphere = ({ count, radius, hues, glitterRatio, trail }: ShellOptions): FireworkParticle[] =>
  Array.from({ length: count }, (_, i) => {
    const z = Math.random() * 2 - 1;
    const phi = Math.random() * Math.PI * 2;
    const r = Math.sqrt(1 - z * z);        // 投影后到中心的距离（0~1）
    const speed = radius * (0.92 + Math.random() * 0.16);
    const { angle, distance } = toPolar(Math.cos(phi) * r * speed, Math.sin(phi) * r * speed);
    return {
      angle,
      distance,
      length: Math.max(3, trail * r),
      hue: hues[i % hues.length],
      lifeScale: 0.72 + Math.random() * 0.33,
      glitter: Math.random() < glitterRatio
    };
  });

// 环形：火花在空间中排成一个圆环，环面随机倾斜，屏幕上是一个斜着的椭圆
const tiltedRing = ({ count, radius, hues, glitterRatio, trail }: ShellOptions): FireworkParticle[] => {
  const tilt = Math.acos(Math.random() * 0.85);  // 环面与屏幕的夹角
  const spin = Math.random() * Math.PI;           // 椭圆长轴的方向
  return Array.from({ length: count }, (_, i) => {
    const t = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.08;
    const ex = Math.cos(t) * radius;
    const ey = Math.sin(t) * Math.cos(tilt) * radius;
    const x = ex * Math.cos(spin) - ey * Math.sin(spin);
    const y = ex * Math.sin(spin) + ey * Math.cos(spin);
    const { angle, distance } = toPolar(x, y);
    return {
      angle,
      distance,
      length: Math.max(3, (trail * distance) / radius),
      hue: hues[i % hues.length],
      lifeScale: 0.85 + Math.random() * 0.15,
      glitter: Math.random() < glitterRatio
    };
  });
};

export const createFireworksShow = (): FireworkBurst[] => {
  const cfg = CONFIG.fireworks;
  const bursts: FireworkBurst[] = [];
  // 发射时间按时长均匀分段，每段内随机，避免扎堆或长时间空白
  // 燃烧时间更长的柳树型如果排得太晚，会在下面按 latest 提前
  const slot = (cfg.durationMs - cfg.rise[1] - cfg.life[1]) / cfg.bursts;

  for (let i = 0; i < cfg.bursts; i++) {
    const roll = Math.random();
    const kind: FireworkKind = roll < 0.6 ? 'peony' : roll < 0.8 ? 'ring' : 'willow';
    const radius = between(cfg.radius);
    const main = kind === 'willow' ? 42 : pick(cfg.hues);
    const count = Math.round(between(cfg.particles));
    let particles: FireworkParticle[];
    let life = between(cfg.life);
    let drop = 40 + Math.random() * 30;

    if (kind === 'peony') {
      // 约一半是双色；约一半带一个更小、颜色不同的内芯
      const hues = Math.random() < 0.5 ? [main, pick(cfg.hues)] : [main];
      particles = sphere({ count, radius, hues, glitterRatio: Math.random() < 0.3 ? 0.5 : 0.08, trail: 26 });
      if (Math.random() < 0.5) {
        particles.push(...sphere({ count: Math.round(count * 0.35), radius: radius * 0.42, hues: [Math.random() < 0.5 ? 50 : pick(cfg.hues)], glitterRatio: 0.3, trail: 12 }));
      }
    } else if (kind === 'ring') {
      particles = tiltedRing({ count: Math.round(count * 0.7), radius, hues: [main], glitterRatio: 0.1, trail: 20 });
    } else {
      // 柳树型：金色火花飞得不远，拖尾长，燃烧时间长，下坠明显，像垂下的柳条
      particles = sphere({ count, radius: radius * 0.8, hues: [42, 36], glitterRatio: 0.35, trail: 34 });
      life *= 1.4;
      drop *= 2.6;
    }

    const rise = between(cfg.rise);
    // 保证这一朵在 durationMs 之前放完
    const latest = cfg.durationMs - rise - life - 100;
    bursts.push({
      kind,
      x: between(cfg.x),
      y: between(cfg.y),
      start: Math.max(0, Math.min(i * slot + Math.random() * slot * 1.2, latest)),
      rise,
      life,
      drop,
      hue: main,
      particles
    });
  }
  return bursts;
};

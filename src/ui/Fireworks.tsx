// 开场烟花：有卷轴信时铺满背景，放满 CONFIG.fireworks.durationMs 后淡出并移除。
// 全部用 CSS 动画绘制（样式在 fireworks.css），只改 transform / opacity，由合成线程执行，不影响卷轴动画。
// 每次挂载都重新随机编排（lib/fireworks.ts），同时播放烟花音效（lib/fireworkSound.ts）
import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { CONFIG } from '../config';
import { startFireworksSound } from '../lib/fireworkSound';
import { createFireworksShow } from '../lib/fireworks';
import './fireworks.css';

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// onDone：烟花放完、开始淡出时调用，App 据此开始加载 3D 场景
export const Fireworks = ({ onDone }: { onDone: () => void }) => {
  const [bursts] = useState(createFireworksShow);
  const [reduced] = useState(prefersReducedMotion);
  const [fading, setFading] = useState(false);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    // 系统设置了减少动态效果时不放烟花，直接进入场景
    if (reduced) {
      onDone();
      setGone(true);
      return;
    }
    const { durationMs, fadeMs } = CONFIG.fireworks;
    // 音效与画面同时开始；放完时随画面一起淡出
    const stopSound = startFireworksSound();
    const t1 = window.setTimeout(() => {
      setFading(true);
      stopSound(fadeMs);
      onDone();
    }, durationMs);
    const t2 = window.setTimeout(() => setGone(true), durationMs + fadeMs);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      stopSound();
    };
  }, [onDone, reduced]);

  if (gone) return null;

  return (
    <div
      className={fading ? 'fireworks is-fading' : 'fireworks'}
      style={{ '--fw-fade': `${CONFIG.fireworks.fadeMs}ms` } as CSSProperties}
      aria-hidden="true"
    >
      {bursts.map((b, i) => (
        <div
          key={i}
          className={`fw-burst fw-burst--${b.kind}`}
          style={{
            '--x': `${b.x}vw`,
            '--y': `${b.y}vh`,
            '--h': b.hue,
            '--t': `${b.start}ms`,
            '--rise': `${b.rise}ms`,
            '--life': `${b.life}ms`,
            '--drop': `${b.drop}px`
          } as CSSProperties}
        >
          <span className="fw-trail" />
          <span className="fw-flash" />
          <span className="fw-glow" />
          <span className="fw-explode">
            {b.particles.map((p, j) => (
              <span
                key={j}
                className={p.glitter ? 'fw-p is-glitter' : 'fw-p'}
                style={{
                  '--a': `${p.angle}deg`,
                  '--d': `${p.distance}px`,
                  '--len': `${p.length}px`,
                  '--ph': p.hue,
                  '--pl': `${b.life * p.lifeScale}ms`
                } as CSSProperties}
              />
            ))}
          </span>
        </div>
      ))}
    </div>
  );
};

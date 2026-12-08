// 启动时左侧展开的羊皮纸卷轴信：上卷轴固定，信纸带着下卷轴从上往下展开；点击 × 或按 Esc 收起后移除
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { CONFIG } from '../config';
import './scrollLetter.css';

type Phase = 'open' | 'closing' | 'closed';

export const ScrollLetter = () => {
  const [phase, setPhase] = useState<Phase>('open');
  const { delayMs, unrollMs, width, maxHeightVh, title, paragraphs, signature, date } = CONFIG.letter;
  const contentRef = useRef<HTMLDivElement>(null);
  // 信纸展开后的实际高度。按内容高度展开，展开 / 收起的速度才均匀（用 max-height 上限会出现停顿）
  const [paperHeight, setPaperHeight] = useState<number | null>(null);

  useLayoutEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    const measure = () => setPaperHeight(el.offsetHeight);
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  // Esc 收起
  useEffect(() => {
    if (phase !== 'open') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPhase('closing');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase]);

  if (phase === 'closed') return null;

  // 时间与尺寸通过 CSS 变量传给样式表
  const vars = {
    '--letter-delay': `${delayMs}ms`,
    '--letter-unroll': `${unrollMs}ms`,
    '--letter-roll': `${unrollMs / 2}ms`,
    '--letter-width': `${width}px`,
    '--letter-max-height': `${maxHeightVh}vh`,
    '--letter-height': `${paperHeight ?? 0}px`
  } as CSSProperties;

  const classes = ['scroll-letter'];
  if (paperHeight !== null) classes.push('is-ready');   // 量出高度后才开始展开动画
  if (phase === 'closing') classes.push('is-closing');

  return (
    <aside
      className={classes.join(' ')}
      style={vars}
      role="dialog"
      aria-label={title}
    >
      <div className="scroll-letter__rod">
        <button
          type="button"
          className="scroll-letter__close"
          onClick={() => setPhase('closing')}
          aria-label="关闭信件"
        >
          ×
        </button>
      </div>

      <div
        className="scroll-letter__paper"
        onAnimationEnd={(e) => {
          // 只响应信纸自身的收起动画
          if (e.target === e.currentTarget && phase === 'closing') setPhase('closed');
        }}
      >
        <div ref={contentRef} className="scroll-letter__content">
          <h2 className="scroll-letter__title">{title}</h2>
          {paragraphs.map((p, i) => (
            <p key={i} className="scroll-letter__text">{p}</p>
          ))}
          <p className="scroll-letter__signature">{signature}</p>
          <p className="scroll-letter__date">{date}</p>
        </div>
      </div>

      <div className="scroll-letter__rod scroll-letter__rod--bottom" />
    </aside>
  );
};

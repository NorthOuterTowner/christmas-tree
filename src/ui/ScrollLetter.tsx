// 启动时左侧展开的羊皮卷信（西幻风格）：上端卷边固定，信纸带着下端的纸卷从上往下展开；点击 × 或按 Esc 收起后移除
//
// 结构：上卷边 → 信纸（毛边、污渍、首字下沉、火漆印）→ 下纸卷
//   卷边和纸卷都是羊皮纸自己卷成的，不用木轴；两端用 SVG 画出纸卷的螺旋截面
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { CONFIG } from '../config';
import './scrollLetter.css';

type Phase = 'open' | 'closing' | 'closed';

// 纸卷的螺旋截面：按左端绘制，右端通过 CSS 镜像。preserveAspectRatio="none" 让它随纸卷粗细一起缩放
const CurlEnd = ({ side }: { side: 'left' | 'right' }) => (
  <svg
    className={`scroll-letter__curl-end scroll-letter__curl-end--${side}`}
    viewBox="0 0 16 30"
    preserveAspectRatio="none"
    aria-hidden="true"
    focusable="false"
  >
    <ellipse cx="8" cy="15" rx="6.4" ry="14.2" fill="#c9a66b" stroke="#7a5426" strokeWidth="0.6" />
    <ellipse cx="8" cy="15" rx="5.6" ry="13" fill="#e4cc96" />
    {/* 一圈圈卷起来的纸层 */}
    <path
      d="M8 15 A0.9 2 0 0 1 8 19 A1.35 3 0 0 1 8 13 A1.8 4 0 0 1 8 21 A2.25 5 0 0 1 8 11 A2.7 6 0 0 1 8 23 A3.15 7 0 0 1 8 9 A3.6 8 0 0 1 8 25 A4.05 9 0 0 1 8 7 A4.5 10 0 0 1 8 27 A4.95 11 0 0 1 8 5"
      fill="none"
      stroke="#8a6232"
      strokeWidth="0.55"
      strokeLinecap="round"
      vectorEffect="non-scaling-stroke"
    />
    {/* 螺旋中心的空洞 */}
    <ellipse cx="8" cy="15.6" rx="0.7" ry="1.4" fill="#5a3a18" />
  </svg>
);

// 卷边 / 纸卷
const Curl = ({ position, children }: { position: 'top' | 'bottom'; children?: ReactNode }) => (
  <div className={`scroll-letter__curl scroll-letter__curl--${position}`}>
    <CurlEnd side="left" />
    <CurlEnd side="right" />
    {children}
  </div>
);

// 标题下的花饰分隔线
const Flourish = () => (
  <svg className="scroll-letter__flourish" viewBox="0 0 200 16" aria-hidden="true" focusable="false">
    <g fill="none" stroke="#7a4a1e" strokeLinecap="round">
      <path d="M8 8 C40 8 60 8 84 8" strokeWidth="0.8" />
      <path d="M116 8 C140 8 160 8 192 8" strokeWidth="0.8" />
      {/* 两侧的涡卷 */}
      <path d="M84 8 C88 2 94 3 93 7 C92 10 88 9 89 7" strokeWidth="1" />
      <path d="M116 8 C112 2 106 3 107 7 C108 10 112 9 111 7" strokeWidth="1" />
      <path d="M84 8 C88 14 94 13 93 9" strokeWidth="0.7" />
      <path d="M116 8 C112 14 106 13 107 9" strokeWidth="0.7" />
    </g>
    {/* 中间的冬青：两片叶子和三颗果子 */}
    <path d="M100 8 C96 3 91 4 92 6 C94 6 94 8 96 8 C94 9 95 11 93 11 C95 13 98 11 100 8 Z" fill="#3f5a2a" />
    <path d="M100 8 C104 3 109 4 108 6 C106 6 106 8 104 8 C106 9 105 11 107 11 C105 13 102 11 100 8 Z" fill="#3f5a2a" />
    <circle cx="98.6" cy="6.8" r="1.5" fill="#9e1b1b" />
    <circle cx="101.4" cy="6.8" r="1.5" fill="#9e1b1b" />
    <circle cx="100" cy="9.2" r="1.5" fill="#b52222" />
    <circle cx="8" cy="8" r="1" fill="#7a4a1e" />
    <circle cx="192" cy="8" r="1" fill="#7a4a1e" />
  </svg>
);

// 落款旁的红色火漆印，压着两条丝带，印面是一朵雪花
const WaxSeal = () => (
  <svg className="scroll-letter__seal" viewBox="0 0 60 62" aria-hidden="true" focusable="false">
    <defs>
      <radialGradient id="scroll-letter-wax" cx="0.4" cy="0.35" r="0.75">
        <stop offset="0" stopColor="#e2545b" />
        <stop offset="0.45" stopColor="#a91c28" />
        <stop offset="1" stopColor="#5e0a12" />
      </radialGradient>
    </defs>
    {/* 丝带 */}
    <path d="M23 36 L14 59 L19.5 55 L22.5 60.5 L29 39 Z" fill="#6e1420" />
    <path d="M37 36 L46 59 L40.5 55 L37.5 60.5 L31 39 Z" fill="#7d1a26" />
    <path d="M24.5 38 L17 57" stroke="#a83a46" strokeWidth="0.6" opacity="0.6" />
    {/* 蜡滴：边缘不规则，像蜡油淌开 */}
    <path
      d="M30 6.5 C36 5.5 41 8.5 45 12 C50 15.5 52.5 21 51.5 27.5 C53.5 33 50 39 45.5 43 C41.5 47.5 35.5 50 29 49 C23 50.5 17 47.5 13 43.5 C8.5 39.5 7.5 33.5 8.5 27 C7.5 21 10.5 15 15.5 11.5 C19.5 8.5 24.5 6 30 6.5 Z"
      fill="url(#scroll-letter-wax)"
    />
    {/* 压印的圆环 */}
    <circle cx="30" cy="28" r="13.5" fill="#8f1620" opacity="0.55" />
    <circle cx="30" cy="28" r="13.5" fill="none" stroke="#5a0a10" strokeWidth="1.3" />
    <circle cx="30.5" cy="28.6" r="13.5" fill="none" stroke="#f08a8a" strokeWidth="0.5" opacity="0.4" />
    {/* 雪花印面：先画暗色凹痕，再错开一点画亮边，做出浮雕感 */}
    <g strokeLinecap="round">
      <g stroke="#f09a9a" strokeWidth="0.7" opacity="0.45" transform="translate(0.5 0.6)">
        <path d="M30 19 V37 M22.2 23.5 L37.8 32.5 M22.2 32.5 L37.8 23.5" />
      </g>
      <g stroke="#4e0810" strokeWidth="1.5">
        <path d="M30 19 V37 M22.2 23.5 L37.8 32.5 M22.2 32.5 L37.8 23.5" />
        <path d="M27.6 20.8 L30 23 L32.4 20.8 M27.6 35.2 L30 33 L32.4 35.2" strokeWidth="1" />
        <path d="M22.6 26.6 L25.6 25.8 L24.6 22.8 M35.4 33.2 L34.4 30.2 L37.4 29.4" strokeWidth="1" />
        <path d="M24.6 33.2 L25.6 30.2 L22.6 29.4 M37.4 26.6 L34.4 25.8 L35.4 22.8" strokeWidth="1" />
      </g>
    </g>
    {/* 蜡面高光 */}
    <ellipse cx="21" cy="16" rx="5" ry="2.4" fill="#fff" opacity="0.28" transform="rotate(-30 21 16)" />
  </svg>
);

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
      <Curl position="top">
        <button
          type="button"
          className="scroll-letter__close"
          onClick={() => setPhase('closing')}
          aria-label="关闭信件"
        >
          ×
        </button>
      </Curl>

      <div
        className="scroll-letter__paper"
        onAnimationEnd={(e) => {
          // 只响应信纸自身的收起动画
          if (e.target === e.currentTarget && phase === 'closing') setPhase('closed');
        }}
      >
        <div ref={contentRef} className="scroll-letter__content">
          <h2 className="scroll-letter__title">{title}</h2>
          <Flourish />
          {paragraphs.map((p, i) => (
            <p key={i} className="scroll-letter__text">{p}</p>
          ))}
          <div className="scroll-letter__closing">
            <WaxSeal />
            <div className="scroll-letter__sign">
              <p className="scroll-letter__signature">{signature}</p>
              <p className="scroll-letter__date">{date}</p>
            </div>
          </div>
        </div>
      </div>

      <Curl position="bottom" />
    </aside>
  );
};

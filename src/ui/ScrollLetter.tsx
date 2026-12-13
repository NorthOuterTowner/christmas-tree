// 启动时左侧展开的羊皮卷信（西幻风格）：上端卷边固定，信纸带着下端纸卷从上往下展开；点击 × 或按 Esc 收起后移除
//
// 信纸和卷边都用 SVG 滤镜生成羊皮纸：
//   起伏（噪声高度图打光）→ 斑驳 → 霉斑 → 不规则的焦边，再整体做一次位移扭曲得到毛边
// 卷边没有木轴和端盖，是羊皮纸自己卷成的：轮廓有起伏，外层纸边横贯卷边，两端露出几道错开的纸层
// 展开动画：外层（overflow: hidden）从上方向下平移，内层同时反向平移，信纸本身不动，
// 看起来是裁剪窗口从上往下打开；下端纸卷同步向下平移。全程只改 transform，由合成线程执行，
// 不受主线程繁忙影响；SVG 本身不变，滤镜只计算一次
//
// 多页：右下角的 ◀ ▶（或方向键）翻页。信纸高度按最高的一页计算，翻页时卷轴大小不变
//   所有页排在同一张长羊皮纸上；两道卷边不动，整卷纸在两者之间滚动一页的高度：
//   前进：纸面上移，当前页卷进上端卷边，下一页从下端纸卷里放出来
//   回退：纸面下移，上一页从上端卷边里放出来，当前页卷回下端纸卷
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, UIEvent } from 'react';
import { CONFIG } from '../config';
import { useLetterPages } from '../hooks/useLetterPages';
import type { LetterContent } from '../lib/letter';
import type { LetterMenuAction, LetterMenuItem } from '../lib/letterGuide';
import { paraClassName } from '../lib/letterPages';
import type { LetterBlock, ScrollVariant } from '../lib/letterPages';
import { createRollShape, createSeamLines, getScrollLayout } from '../lib/parchment';
import { playParchment } from '../lib/sounds';
import './scrollLetter.css';

type Phase = 'open' | 'closing' | 'closed';

// 裁剪层被滚动时复位
const resetScroll = (e: UIEvent<HTMLDivElement>) => {
  e.currentTarget.scrollTop = 0;
  e.currentTarget.scrollLeft = 0;
};

// 羊皮纸滤镜。burn 为焦边向内渗透的宽度，rough 为毛边扭曲幅度，roughY 为滤镜区域上下额外留出的比例
const PaperFilters = ({ id, seed, burn, rough, roughY }: { id: string; seed: number; burn: number; rough: number; roughY: number }) => (
  <>
    <filter id={`${id}-paper`} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
      {/* 起伏：低频噪声当作高度图，斜上方打光，得到皮纸的凹凸和褶皱 */}
      <feTurbulence type="fractalNoise" baseFrequency="0.016" numOctaves={5} seed={seed} result="relief" />
      <feDiffuseLighting in="relief" surfaceScale={1.8} diffuseConstant={1.16} lightingColor="#fff7e4" result="light">
        <feDistantLight azimuth={225} elevation={60} />
      </feDiffuseLighting>
      <feBlend in="SourceGraphic" in2="light" mode="multiply" result="lit" />
      {/* 斑驳：大块的深浅不均 */}
      <feTurbulence type="fractalNoise" baseFrequency="0.007" numOctaves={3} seed={seed + 7} result="blotch" />
      <feColorMatrix in="blotch" values="0 0 0 0 0.42  0 0 0 0 0.25  0 0 0 0 0.08  0 0 0 1.5 -0.6" result="stain" />
      {/* 霉斑：零星的褐色小点 */}
      <feTurbulence type="fractalNoise" baseFrequency="0.05" numOctaves={2} seed={seed + 13} result="speck" />
      <feColorMatrix in="speck" values="0 0 0 0 0.45  0 0 0 0 0.26  0 0 0 0 0.09  0 0 0 3 -2.3" result="fox" />
      {/* 焦边：边缘向内渐变的焦黄，宽度随斑驳噪声变化，不是一圈均匀的阴影 */}
      <feGaussianBlur in="SourceAlpha" stdDeviation={burn} result="soft" />
      <feComposite in="SourceAlpha" in2="soft" operator="out" result="rim" />
      <feComposite in="rim" in2="blotch" operator="arithmetic" k1={2.4} result="rimNoisy" />
      <feFlood floodColor="#5c300c" />
      <feComposite in2="rimNoisy" operator="in" result="burnt" />
      {/* 最外沿一道细的深色纸边 */}
      <feGaussianBlur in="SourceAlpha" stdDeviation={1.4} result="soft2" />
      <feComposite in="SourceAlpha" in2="soft2" operator="out" result="edge" />
      <feFlood floodColor="#3a1c05" floodOpacity={0.75} />
      <feComposite in2="edge" operator="in" result="edgeLine" />
      <feMerge result="all">
        <feMergeNode in="lit" />
        <feMergeNode in="stain" />
        <feMergeNode in="fox" />
        <feMergeNode in="burnt" />
        <feMergeNode in="edgeLine" />
      </feMerge>
      <feComposite in="all" in2="SourceAlpha" operator="in" />
    </filter>
    {/* 毛边：用噪声扭曲整个形状，边缘变得参差，直线变得略有起伏 */}
    <filter
      id={`${id}-rough`}
      x="-5%"
      y={`${-roughY * 100}%`}
      width="110%"
      height={`${100 + roughY * 200}%`}
      colorInterpolationFilters="sRGB"
    >
      <feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves={4} seed={seed + 3} result="warp" />
      <feDisplacementMap in="SourceGraphic" in2="warp" scale={rough} xChannelSelector="R" yChannelSelector="G" />
    </filter>
  </>
);

// 上端卷边 / 下端纸卷，分三层：
//   1. 底层 SVG：卷的轮廓（毛边、焦边）和投在信纸上的阴影，静止不动
//   2. 卷面（roll-surface）：纸纹、斑驳和每转一圈经过一次的纸边线，画在一条长纸纹上。
//      翻页或展开时整条纸纹平移，卷面上的痕迹随之移动，看起来卷在转动
//   3. 顶层 SVG：圆柱的明暗、两端加深和端头的纸层线。光照方向不变，所以明暗不随转动移动
// scale 为卷的粗细比例：翻页时纸从一端卷到另一端，上端变粗、下端变细（只改 transform）
// span：翻页的总滚动距离（页数 - 1）× 页高；travel：展开时卷相对信纸滚过的距离（只有下端纸卷有）
const Roll = ({ kind, seed, scale, span, travel }: {
  kind: 'top' | 'bottom';
  seed: number;
  scale: number;
  span: number;
  travel: number;
}) => {
  const { width, curl, paperColor } = CONFIG.letter;
  const layout = getScrollLayout(width, curl);
  const m = curl.margin;
  const d = kind === 'top' ? curl.top : curl.bottom;
  const y0 = kind === 'top' ? layout.topY0 : layout.bottomY0;
  const svgW = layout.stageWidth;
  const svgH = kind === 'top' ? layout.topSvgHeight : layout.bottomSvgHeight;
  const id = `scroll-letter-${kind}`;
  const lipAt = kind === 'top' ? 0.64 : 0.34;
  // 卷边比信纸稍宽：外层纸绕在卷上，端头略微鼓出
  const shape = useMemo(
    () => createRollShape(m - 3, m + width + 3, y0, d, lipAt, seed),
    [m, width, y0, d, lipAt, seed]
  );

  // 卷面范围：去掉两端的圆头，上下各让出一点给轮廓的毛边（卷面上下边缘会淡出）
  const surface = { left: m + ROLL_SURFACE_INSET, top: y0 + 1.5, width: width - ROLL_SURFACE_INSET * 2, height: d - 3 };
  // 纸纹条：比卷面长出 span + travel，上下再各留 ROLL_TEX_MARGIN，避开纸纹自身的焦边。
  // 静止在第一页、完全展开时，纸纹条的 [span + margin, span + margin + 卷面高] 这一段对准卷面
  const texTop = span + ROLL_TEX_MARGIN;
  const texH = surface.height + span + travel + ROLL_TEX_MARGIN * 2;
  // 纸边线：第一页时与原设计的位置相同，之后每隔一圈周长（π × 直径）一条
  const seams = useMemo(() => {
    const circumference = Math.PI * d;
    const first = y0 + d * lipAt - surface.top + texTop;
    const ys: number[] = [];
    for (let y = first - Math.floor(first / circumference) * circumference; y < texH; y += circumference) ys.push(y);
    return createSeamLines(2, surface.width - 2, ys, d * 0.14, seed + 101);
  }, [d, y0, lipAt, surface.top, surface.width, texTop, texH, seed]);

  return (
    <div
      className={`scroll-letter__roll scroll-letter__roll--${kind}`}
      style={{
        width: svgW,
        height: svgH,
        // 以卷的中线为原点缩放，变粗变细时仍压在信纸边缘上
        transformOrigin: `50% ${y0 + d / 2}px`,
        transform: `scaleY(${scale})`
      }}
      aria-hidden="true"
    >
      <svg className="scroll-letter__roll-base" width={svgW} height={svgH} viewBox={`0 0 ${svgW} ${svgH}`} focusable="false">
        <defs>
          <PaperFilters id={id} seed={seed} burn={3.5} rough={3} roughY={0.25} />
          {/* 卷边的明暗：上方受光、中上一道高光、下方背光 */}
          <linearGradient id={`${id}-shade`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#3a1e06" stopOpacity={0.45} />
            <stop offset="0.17" stopColor="#fff5da" stopOpacity={0.5} />
            <stop offset="0.36" stopColor="#fff5da" stopOpacity={0} />
            <stop offset="0.68" stopColor="#4a2808" stopOpacity={0.18} />
            <stop offset="1" stopColor="#2e1604" stopOpacity={0.62} />
          </linearGradient>
          {/* 端头颜色更深 */}
          <linearGradient id={`${id}-ends`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#4a2606" stopOpacity={0.5} />
            <stop offset="0.04" stopColor="#4a2606" stopOpacity={0} />
            <stop offset="0.96" stopColor="#4a2606" stopOpacity={0} />
            <stop offset="1" stopColor="#4a2606" stopOpacity={0.5} />
          </linearGradient>
          <filter id={`${id}-blur`} x="-10%" y="-150%" width="120%" height="400%">
            <feGaussianBlur stdDeviation={3} />
          </filter>
          <filter id={`${id}-blur-sm`} x="-5%" y="-200%" width="110%" height="500%">
            <feGaussianBlur stdDeviation={0.7} />
          </filter>
        </defs>

        {/* 卷边投在信纸上的阴影：上端卷边投在下方，下端纸卷投在上方 */}
        {kind === 'top' ? (
          <rect x={m} y={y0 + d - 5} width={width} height={9} fill="#2e1604" opacity={0.5} filter={`url(#${id}-blur)`} />
        ) : (
          <rect x={m} y={y0 - 3} width={width} height={7} fill="#2e1604" opacity={0.35} filter={`url(#${id}-blur)`} />
        )}

        <g filter={`url(#${id}-rough)`}>
          <path d={shape.body} fill={paperColor} filter={`url(#${id}-paper)`} />
        </g>
      </svg>

      {/* 卷面：外层 unwind 负责展开 / 收起时的转动，内层纸纹条负责翻页时的转动 */}
      <div className="scroll-letter__roll-surface" style={surface}>
        <div className="scroll-letter__roll-unwind">
          <svg
            className="scroll-letter__roll-tex"
            width={surface.width}
            height={texH}
            viewBox={`0 0 ${surface.width} ${texH}`}
            style={{ top: -texTop }}
            focusable="false"
          >
            {/* 滤镜定义在底层 SVG 中，同一文档内可以跨 SVG 引用 */}
            <rect width={surface.width} height={texH} fill={paperColor} filter={`url(#${id}-paper)`} />
            {seams.map((p, i) => (
              <g key={i}>
                <path d={p} fill="none" stroke="#2e1604" strokeOpacity={0.45} strokeWidth={2.2} transform="translate(0 1.3)" filter={`url(#${id}-blur-sm)`} />
                <path d={p} fill="none" stroke="#fff4d6" strokeOpacity={0.8} strokeWidth={0.8} strokeLinecap="round" />
              </g>
            ))}
          </svg>
        </div>
      </div>

      <svg className="scroll-letter__roll-shade" width={svgW} height={svgH} viewBox={`0 0 ${svgW} ${svgH}`} focusable="false">
        <g filter={`url(#${id}-rough)`}>
          <path d={shape.body} fill={`url(#${id}-shade)`} />
          <path d={shape.body} fill={`url(#${id}-ends)`} />
          {shape.layers.map((p, i) => (
            <path
              key={i}
              d={p}
              fill="none"
              stroke="#5a3210"
              strokeOpacity={i < 2 ? 0.5 : 0.3}
              strokeWidth={0.7}
              strokeLinecap="round"
            />
          ))}
        </g>
      </svg>
    </div>
  );
};

// 卷面距卷身两端的内缩距离，避开 SVG 画的圆头
const ROLL_SURFACE_INSET = 2;
// 纸纹条上下多留的长度，避开纸纹滤镜在纸纹条边缘产生的焦边
const ROLL_TEX_MARGIN = 16;

// 平铺的信纸，高度与信的内容一致。整封信的所有页排在这一张长纸上，翻页时整张纸移动
const Sheet = ({ height, id }: { height: number; id: string }) => {
  const { width, curl, paperColor } = CONFIG.letter;
  const svgW = width + curl.margin * 2;
  return (
    <svg
      className="scroll-letter__sheet"
      width={svgW}
      height={height}
      viewBox={`0 0 ${svgW} ${height}`}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <PaperFilters id={id} seed={5} burn={16} rough={7} roughY={0.03} />
      </defs>
      <g filter={`url(#${id}-rough)`}>
        <rect x={curl.margin} y={0} width={width} height={height} fill={paperColor} filter={`url(#${id}-paper)`} />
      </g>
    </svg>
  );
};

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

// 标题 + 花饰分隔线
const Heading = ({ text, measureKey }: { text: string; measureKey?: string }) => (
  <div className="scroll-letter__heading" data-measure={measureKey}>
    <h2 className="scroll-letter__title">{text}</h2>
    <Flourish />
  </div>
);

// 火漆印 + 落款
const Closing = ({ letter, measure }: { letter: LetterContent; measure?: boolean }) => (
  <div className="scroll-letter__closing" data-measure={measure ? 'closing' : undefined}>
    <WaxSeal />
    <div className="scroll-letter__sign">
      {letter.signature && <p className="scroll-letter__signature">{letter.signature}</p>}
      {letter.date && <p className="scroll-letter__date">{letter.date}</p>}
    </div>
  </div>
);

// 最后一页的按钮组。disabled 用于翻页动画中的那张纸和测量容器，避免被点击或被 Tab 选中
// "关闭卷轴"直接调用 onClose，与右上角 × 是同一个函数；其余按钮先记下去向再收起
const Menu = ({ items, onAction, onClose, disabled, measure }: {
  items: LetterMenuItem[];
  onAction?: (a: LetterMenuItem['action']) => void;
  onClose?: () => void;
  disabled?: boolean;
  measure?: boolean;
}) => (
  <div className="scroll-letter__menu" data-measure={measure ? 'menu' : undefined}>
    {items.map(item => (
      <button
        key={item.action}
        type="button"
        className="scroll-letter__menu-btn"
        // 鼠标点击时不让按钮获得焦点：按钮在 overflow: hidden 的裁剪窗口里，
        // 获得焦点后浏览器可能为了让它可见而滚动裁剪窗口，收起时纸面会错位。键盘操作不受影响
        onMouseDown={e => e.preventDefault()}
        onClick={() => (item.action === 'close' ? onClose?.() : onAction?.(item.action))}
        disabled={disabled}
        tabIndex={disabled ? -1 : undefined}
      >
        {item.label}
      </button>
    ))}
  </div>
);

// 分页后的一页：由标题、段落、落款、按钮组几种内容块组成
const PageBody = ({ letter, blocks, menu, onAction, onClose, inert }: {
  letter: LetterContent;
  blocks: LetterBlock[];
  menu: LetterMenuItem[];
  onAction?: (a: LetterMenuItem['action']) => void;
  onClose?: () => void;
  inert?: boolean;
}) => (
  <>
    {blocks.map((b, i) => {
      if (b.kind === 'title') return <Heading key={i} text={b.text} />;
      if (b.kind === 'closing') return <Closing key={i} letter={letter} />;
      if (b.kind === 'menu') return <Menu key={i} items={menu} onAction={onAction} onClose={onClose} disabled={inert} />;
      return <p key={i} className={paraClassName(b)}>{b.text}</p>;
    })}
  </>
);

// 只有按钮组的那一页，按钮在页面中垂直居中
const isMenuPage = (blocks: LetterBlock[]) => blocks.length === 1 && blocks[0].kind === 'menu';

// 翻页三角共用的羊皮纸色渐变：上亮下暗，与卷边的明暗一致
const TriangleDefs = () => (
  <svg className="scroll-letter__pager-defs" width="0" height="0" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="scroll-letter-tri" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#fbefcb" />
        <stop offset="0.45" stopColor="#e6cb8f" />
        <stop offset="1" stopColor="#b88f4e" />
      </linearGradient>
    </defs>
  </svg>
);

// 翻页按钮里的三角：羊皮纸色填充，深褐色细描边，否则在纸面上看不清
const Triangle = ({ dir }: { dir: 'left' | 'right' }) => (
  <svg viewBox="0 0 12 12" aria-hidden="true" focusable="false">
    <path
      d={dir === 'left' ? 'M8.8 1.4 L2.2 6 L8.8 10.6 Z' : 'M3.2 1.4 L9.8 6 L3.2 10.6 Z'}
      fill="url(#scroll-letter-tri)"
      stroke="#7a5426"
      strokeWidth={0.8}
      strokeLinejoin="round"
    />
  </svg>
);

// side：卷轴在屏幕左侧还是右侧；variant：letter 为带落款和按钮页的信，panel 为只有正文的说明
// onSettled：卷轴展开完成或被关闭时调用（只调用一次），App 据此开始加载 3D 场景
// onMenuAction：点击最后一页的按钮时调用，卷轴随即收起
// onClosed：卷轴收起动画结束、从页面移除时调用
export const ScrollLetter = ({ letter, side = 'left', variant = 'letter', menu, onSettled, onMenuAction, onClosed }: {
  letter: LetterContent;
  side?: 'left' | 'right';
  variant?: ScrollVariant;
  menu: LetterMenuItem[];   // 最后一页的按钮
  onSettled?: () => void;
  onMenuAction?: (action: LetterMenuAction) => void;
  onClosed?: () => void;
}) => {
  const [phase, setPhase] = useState<Phase>('open');
  useEffect(() => {
    if (phase === 'closed') onClosed?.();
  }, [phase, onClosed]);
  const settledRef = useRef(false);
  const settle = useCallback(() => {
    if (settledRef.current) return;
    settledRef.current = true;
    onSettled?.();
  }, [onSettled]);
  const close = useCallback(() => {
    setPhase('closing');
    settle();
  }, [settle]);
  const [page, setPage] = useState(0);
  const [turning, setTurning] = useState(false);   // 正在滚动翻页
  const { delayMs, unrollMs, pageTurnMs, width, maxHeightVh, curl } = CONFIG.letter;
  const title = letter.pages[0].title;
  const layout = getScrollLayout(width, curl);
  const contentRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  // 按信纸的最大高度自动分页：内容放不下时接到下一页，不再出现滚动条
  const pages = useLetterPages(letter, measureRef, maxHeightVh, variant);
  // 前往其他卷轴：先通知 App 记下去向，再按 × 的方式收起；App 在收起结束（onClosed）后展开目标卷轴。
  // "关闭卷轴"不经过这里，直接用 close（与 × 相同）
  const onMenu = useCallback((action: LetterMenuItem['action']) => {
    if (phase !== 'open' || action === 'close') return;
    onMenuAction?.(action);
    close();
  }, [phase, onMenuAction, close]);
  const pageCount = pages?.length ?? 0;
  // 信纸展开后的实际高度（所有页叠在同一格中，取最高的一页），信纸 SVG 和展开距离都按它计算。
  // 字体加载完成后高度可能变化，因此持续观察
  const [paperHeight, setPaperHeight] = useState<number | null>(null);

  // 分好页之后才测量：分页前内容为空，量到的只有内边距，若以此开始动画，高度随后改变会让纸卷跳动
  const hasPages = pages !== null;
  useLayoutEffect(() => {
    const el = contentRef.current;
    if (!el || !hasPages) return;
    const measure = () => setPaperHeight(el.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasPages]);

  // 窗口变小、页数变少时，当前页不超过最后一页
  useEffect(() => {
    if (pageCount > 0 && page > pageCount - 1) setPage(pageCount - 1);
  }, [page, pageCount]);


  // 翻页：两道卷边不动，整卷纸在两者之间滚动一页（CSS transition），滚动中忽略新的翻页
  const turn = useCallback((dir: 1 | -1) => {
    if (turning || phase !== 'open') return;
    const target = page + dir;
    if (target < 0 || target >= pageCount) return;
    setTurning(true);
    setPage(target);
  }, [turning, phase, page, pageCount]);

  // 保险：万一没有收到 transitionend（例如页面切到后台），到时间也结束翻页状态，避免按钮一直不可用
  useEffect(() => {
    if (!turning) return;
    const t = window.setTimeout(() => setTurning(false), pageTurnMs + 200);
    return () => window.clearTimeout(t);
  }, [turning, pageTurnMs]);

  // Esc 收起，← → 翻页
  useEffect(() => {
    if (phase !== 'open') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowLeft') turn(-1);
      else if (e.key === 'ArrowRight') turn(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, turn, close]);

  if (phase === 'closed') return null;

  const h = paperHeight ?? 0;
  const hasPager = pageCount > 1;
  // 读到第几页：0 为第一页，1 为最后一页。纸从下端纸卷放出、卷进上端卷边，上端随之变粗、下端变细
  const progress = pageCount > 1 ? page / (pageCount - 1) : 0;
  const topScale = 1 + curl.windGrow * progress;
  const bottomScale = 1 - curl.windGrow * progress;
  // 翻完所有页时卷面转过的总长度
  const windSpan = Math.max(0, pageCount - 1) * h;
  // 时间与尺寸通过 CSS 变量传给样式表
  const vars = {
    '--letter-delay': `${delayMs}ms`,
    '--letter-unroll': `${unrollMs}ms`,
    '--letter-roll': `${unrollMs / 2}ms`,
    '--letter-margin': `${curl.margin}px`,
    '--letter-max-height': `${maxHeightVh}vh`,
    '--letter-height': `${h}px`,
    '--stage-width': `${layout.stageWidth}px`,
    '--stage-height': `${layout.sheetTop + h + layout.bottomBelow}px`,
    '--sheet-top': `${layout.sheetTop}px`,
    '--bottom-top': `${layout.bottomTop}px`,
    '--close-top': `${layout.topY0 + curl.top / 2}px`,
    // 翻页按钮放在下端纸卷和它的阴影之上
    '--pager-bottom': `${layout.bottomBelow + layout.rollAboveEdge + curl.shadow * 0.6}px`,
    '--page-turn': `${pageTurnMs}ms`,
    // 卷面纸纹的平移：纸面与卷面不打滑，纸移动多少，卷面就转过多少。
    // 纸在卷的背面经过，因此看得到的卷正面与纸的移动方向相反：纸上移时卷面纹理下移
    '--wind-offset': `${page * h}px`
  } as CSSProperties;
  const contentClass = hasPager ? 'scroll-letter__content has-pager' : 'scroll-letter__content';

  const classes = ['scroll-letter', `scroll-letter--${side}`];
  if (pages !== null && paperHeight !== null) classes.push('is-ready');   // 分好页、量出高度后才开始展开动画
  if (phase === 'closing') classes.push('is-closing');

  return (
    <aside className={classes.join(' ')} style={vars} role="dialog" aria-label={title ?? '信件'}>
      <div
        className="scroll-letter__sheet-wrap"
        // 展开 / 收起动画真正开始时（展开带延迟）播放羊皮纸音效，动画结束时淡出
        onAnimationStart={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.animationName === 'scroll-letter-reveal') playParchment(unrollMs);
          else if (e.animationName === 'scroll-letter-hide') playParchment(unrollMs / 2);
        }}
        onAnimationEnd={(e) => {
          // 只响应外层自身的动画（内层反向平移的动画也会冒泡到这里）
          if (e.target !== e.currentTarget) return;
          if (e.animationName === 'scroll-letter-reveal') settle();
          else if (e.animationName === 'scroll-letter-hide') setPhase('closed');
        }}
      >
        {/* 两层裁剪：sheet-clip 随外层移动，负责收起 / 展开时从下往上裁掉信纸；
            sheet-inner 在屏幕上不动，只露出两道卷边之间的这一页，长纸上的其他页不会露出来。
            两者都不应被滚动（翻页靠 transform），键盘聚焦等原因让它们滚动时立即复位 */}
        <div className="scroll-letter__sheet-clip" onScroll={resetScroll}>
        <div className="scroll-letter__sheet-inner" onScroll={resetScroll}>
          {/* 整卷纸：一张 页数 × 页高 的长羊皮纸，各页内容从上到下依次排在上面。
              当前页对准两道卷边之间的窗口；翻页时整卷纸上移 / 下移一页，纸面的斑驳随纸一起移动，
              不会因为换了一张纸而突变 */}
          <div
            className="scroll-letter__paper"
            style={{ transform: `translateY(${-page * h}px)` }}
            onTransitionEnd={(e) => {
              if (e.target === e.currentTarget && e.propertyName === 'transform') setTurning(false);
            }}
          >
            {h > 0 && pageCount > 0 && <Sheet height={h * pageCount} id="scroll-letter-sheet" />}
            {pages?.map((blocks, i) => (
              <div key={i} className={`${contentClass} scroll-letter__content--page`}>
                <div className={isMenuPage(blocks) ? 'scroll-letter__page-body scroll-letter__page--menu' : 'scroll-letter__page-body'}>
                  {/* 非当前页的按钮不可点、不可聚焦 */}
                  <PageBody letter={letter} blocks={blocks} menu={menu} onAction={onMenu} onClose={close} inert={i !== page || turning} />
                </div>
              </div>
            ))}
          </div>

          {/* 测量用：所有页叠在同一格中（不可见），高度等于最高的一页，即信纸高度 */}
          <div ref={contentRef} className={`${contentClass} scroll-letter__height-probe`} aria-hidden="true">
            <div className="scroll-letter__pages">
              {pages?.map((blocks, i) => (
                <div key={i} className="scroll-letter__page">
                  <PageBody letter={letter} blocks={blocks} menu={menu} inert />
                </div>
              ))}
            </div>
          </div>
        </div>
        </div>

        {/* 下端纸卷和信纸露出的边缘由同一个 transform 驱动 */}
        <Roll kind="bottom" seed={42} scale={bottomScale} span={windSpan} travel={h} />
      </div>

      {/* 分页用的隐藏测量容器：与信纸同宽同样式，放着各页标题和落款，段落由 useLetterPages 临时插入测量 */}
      <div ref={measureRef} className="scroll-letter__content scroll-letter__measure" aria-hidden="true">
        {letter.pages.map((p, i) => p.title && <Heading key={i} text={p.title} measureKey={`title-${i}`} />)}
        <Closing letter={letter} measure />
        <Menu items={menu} disabled measure />
      </div>

      <Roll kind="top" seed={17} scale={topScale} span={windSpan} travel={0} />

      <button type="button" className="scroll-letter__close" onClick={close} aria-label="关闭信件">
        ×
      </button>

      {hasPager && (
        <nav className="scroll-letter__pager" aria-label="翻页">
          <TriangleDefs />
          <button type="button" className="scroll-letter__page-btn" onClick={() => turn(-1)} disabled={page === 0} aria-label="上一页">
            <Triangle dir="left" />
          </button>
          <span className="scroll-letter__page-no" aria-live="polite">
            {page + 1} / {pageCount}
          </span>
          <button
            type="button"
            className="scroll-letter__page-btn"
            onClick={() => turn(1)}
            disabled={page === pageCount - 1}
            aria-label="下一页"
          >
            <Triangle dir="right" />
          </button>
        </nav>
      )}
    </aside>
  );
};

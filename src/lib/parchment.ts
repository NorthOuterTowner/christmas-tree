// 羊皮卷的几何：卷边的轮廓 / 纸边 / 纸层路径，以及卷边与信纸的相对位置
// 单位为像素。轮廓带有用种子生成的轻微起伏，同样的种子每次画出同样的形状

// 可复现的伪随机数（线性同余）
const createRandom = (seed: number) => {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
};

const f = (n: number) => n.toFixed(2);

// 一条横向的纸边线：略微倾斜（tiltAmp 为两端高度差的上限），沿途有细小的起伏，用二次曲线连成平滑的折线
const seamLine = (x0: number, x1: number, y: number, tiltAmp: number, rnd: () => number) => {
  const segments = Math.max(4, Math.round((x1 - x0) / 14));
  const tilt = (rnd() - 0.5) * tiltAmp;
  const pts: [number, number][] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    pts.push([x0 + (x1 - x0) * t, y + tilt * (t - 0.5) * 2 + (rnd() - 0.5) * 1.4]);
  }
  let path = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i][0] + pts[i + 1][0]) / 2;
    const my = (pts[i][1] + pts[i + 1][1]) / 2;
    path += ` Q${f(pts[i][0])} ${f(pts[i][1])} ${f(mx)} ${f(my)}`;
  }
  const last = pts[pts.length - 1];
  return `${path} L${f(last[0])} ${f(last[1])}`;
};

// 卷面上的一组纸边线（每转一圈经过一次），用于卷的转动纹理。每条线的倾斜和起伏都不同
export const createSeamLines = (x0: number, x1: number, ys: number[], tiltAmp: number, seed: number): string[] => {
  const rnd = createRandom(seed);
  return ys.map(y => seamLine(x0, x1, y, tiltAmp, rnd));
};

export interface RollShape {
  body: string;      // 卷边整体轮廓
  lip: string;       // 最外一层纸的边缘，横贯卷边
  layers: string[];  // 两端错开的纸层边缘，偶数项靠外、奇数项靠内
}

/**
 * 生成一段卷边的路径
 * @param x0 / x1 卷边左右端
 * @param y0 卷边顶部
 * @param d  卷边粗细
 * @param lipAt 外层纸边所在高度（占粗细的比例）
 */
export const createRollShape = (x0: number, x1: number, y0: number, d: number, lipAt: number, seed: number): RollShape => {
  const rnd = createRandom(seed);
  const jitter = (amount: number) => (rnd() - 0.5) * amount;
  const w = x1 - x0;
  const top = y0 + 1;
  const bottom = y0 + d - 1;

  // 轮廓：上下边缘略有起伏，两端是稍微鼓出的圆头，粗细左右不完全一致
  const leftBulge = 0.4 + rnd() * 0.8;
  const rightBulge = 0.4 + rnd() * 0.8;
  const body = [
    `M${f(x0 + 2.5)} ${f(top + 0.6)}`,
    `C${f(x0 + w * 0.3)} ${f(top - 0.6 + jitter(1.6))} ${f(x0 + w * 0.7)} ${f(top + 0.5 + jitter(1.6))} ${f(x1 - 2.5)} ${f(top + 0.3)}`,
    `C${f(x1 + rightBulge)} ${f(y0 + d * 0.26)} ${f(x1 + rightBulge)} ${f(y0 + d * 0.74)} ${f(x1 - 1.8)} ${f(bottom)}`,
    `C${f(x0 + w * 0.68)} ${f(bottom + 0.8 + jitter(1.6))} ${f(x0 + w * 0.32)} ${f(bottom - 0.3 + jitter(1.6))} ${f(x0 + 2)} ${f(bottom - 0.2)}`,
    `C${f(x0 - leftBulge)} ${f(y0 + d * 0.72)} ${f(x0 - leftBulge)} ${f(y0 + d * 0.28)} ${f(x0 + 2.5)} ${f(top + 0.6)}`,
    'Z'
  ].join(' ');

  // 外层纸边：略微倾斜，沿途有细小的起伏
  const lip = seamLine(x0 + 4, x1 - 4, y0 + d * lipAt, d * 0.14, rnd);

  // 两端的纸层：卷起来的每一圈不会完全对齐，端头能看到几道错开的边
  const layers: string[] = [];
  for (const offset of [2.6, 5.4]) {
    for (const side of [-1, 1] as const) {
      const x = side < 0 ? x0 + offset : x1 - offset;
      const bow = 1.2 * -side;  // 端头的弧度朝外
      layers.push(
        `M${f(x + jitter(0.8))} ${f(top + 1.8)} C${f(x + bow)} ${f(y0 + d * 0.35)} ${f(x + bow)} ${f(y0 + d * 0.68)} ${f(x + jitter(0.8))} ${f(bottom - 1.4)}`
      );
    }
  }

  return { body, lip, layers };
};

// 卷边与信纸的相对位置。上端卷边固定在顶部，信纸从卷边下方伸出；下端纸卷压在信纸展开的边缘上
export interface ScrollLayout {
  stageWidth: number;
  topY0: number;          // 上端卷边在其 SVG 中的顶部位置
  topSvgHeight: number;
  sheetTop: number;       // 信纸顶部（藏在上端卷边后面）
  bottomY0: number;       // 下端纸卷在其 SVG 中的顶部位置（上方留给阴影）
  bottomSvgHeight: number;
  bottomTop: number;      // 未展开时下端纸卷 SVG 的位置
  bottomBelow: number;    // 下端纸卷超出信纸边缘的部分
  rollAboveEdge: number;  // 下端纸卷盖住信纸底部的高度
}

export const getScrollLayout = (
  width: number,
  curl: { top: number; bottom: number; margin: number; shadow: number }
): ScrollLayout => {
  const topY0 = 2;
  const bottomY0 = curl.shadow;
  const bottomSvgHeight = bottomY0 + curl.bottom + 3;
  // 信纸从上端卷边约一半的位置伸出；下端纸卷的中线略低于信纸展开的边缘
  const sheetTop = topY0 + curl.top * 0.55;
  const rollAboveEdge = curl.bottom * 0.45;
  return {
    stageWidth: width + curl.margin * 2,
    topY0,
    topSvgHeight: topY0 + curl.top + curl.shadow,
    sheetTop,
    bottomY0,
    bottomSvgHeight,
    bottomTop: sheetTop - bottomY0 - rollAboveEdge,
    bottomBelow: bottomSvgHeight - bottomY0 - rollAboveEdge,
    rollAboveEdge
  };
};

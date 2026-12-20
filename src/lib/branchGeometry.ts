// 冷杉枝条的程序化造型：几何体与针叶贴图。
// 枝条沿 +X 方向伸出，长度为 1（枝根在原点，枝尖在 x = 1），实际长度由实例矩阵的缩放决定。
// 由三片面片组成（一片水平、两片绕枝条轴倾斜），截面呈星形，从各个方向看都有厚度
import * as THREE from 'three';

const SEGMENTS = 8; // 沿枝条的分段数，用于弯曲

// 枝条的弯曲：先向下垂，末端微微上翘（冷杉枝条的典型姿态）。x 为沿枝条的位置（0~1），返回 y 方向的偏移
export const branchBend = (x: number) => -0.14 * x * x + 0.6 * Math.max(0, x - 0.75) ** 2;

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// 枝条半宽沿枝条的变化：枝根收窄、中段最宽、往枝尖逐渐变窄
const widthAt = (x: number) => (0.35 + 0.65 * smoothstep(0, 0.2, x)) * (1 - 0.45 * x);

// halfWidth：最宽处的半宽；cardTilt：两片斜面片的倾角；baseColor / tipColor：枝根和枝尖的顶点颜色。
// 顶点属性 aAlong 为沿枝条的位置（0 枝根，1 枝尖），溶解效果用它让枝尖先消失
export const createBranchGeometry = (halfWidth: number, cardTilt: number, baseColor: THREE.Color, tipColor: THREE.Color) => {
  const tilts = [0, cardTilt, -cardTilt];
  const positions: number[] = []; const uvs: number[] = []; const colors: number[] = []; const along: number[] = [];
  const indices: number[] = [];
  const color = new THREE.Color();

  tilts.forEach((tilt, card) => {
    const start = card * (SEGMENTS + 1) * 2;
    for (let i = 0; i <= SEGMENTS; i++) {
      const x = i / SEGMENTS;
      const hw = halfWidth * widthAt(x);
      const y0 = branchBend(x);
      color.copy(baseColor).lerp(tipColor, Math.pow(x, 0.8));
      for (const side of [-1, 1]) {
        // 面片宽度方向绕枝条轴（X）旋转 tilt
        positions.push(x, y0 + side * hw * Math.sin(tilt), side * hw * Math.cos(tilt));
        uvs.push(x, (side + 1) / 2);
        colors.push(color.r, color.g, color.b);
        along.push(x);
      }
    }
    for (let i = 0; i < SEGMENTS; i++) {
      const a = start + i * 2; const b = a + 1; const c = a + 2; const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
  });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('aAlong', new THREE.Float32BufferAttribute(along, 1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
};

// 针叶贴图：横向为沿枝条方向（左为枝根、右为枝尖），纵向为枝条宽度。
// 底层是一片半透明的暗色衬底（针叶之间的阴影，也让贴图缩小到远处时不至于变得稀疏透明），
// 上面是几百根斜向枝尖的浅灰色针叶。颜色由材质的实例颜色和顶点颜色决定，贴图只提供明暗和形状
export const createNeedleTexture = () => {
  const W = 512; const H = 192; const mid = H / 2;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // 衬底：沿枝条收窄的轮廓
    ctx.fillStyle = 'rgba(70, 70, 70, 0.5)';
    ctx.beginPath();
    ctx.moveTo(0, mid);
    for (let px = 0; px <= W; px += 8) ctx.lineTo(px, mid - H * 0.42 * widthAt(px / W));
    for (let px = W; px >= 0; px -= 8) ctx.lineTo(px, mid + H * 0.42 * widthAt(px / W));
    ctx.closePath();
    ctx.fill();

    // 针叶：两侧各一排，斜向枝尖，越靠近枝尖越短
    ctx.lineCap = 'round';
    ctx.lineWidth = 3;
    const perSide = 140;
    for (const side of [-1, 1]) {
      for (let i = 0; i < perSide; i++) {
        const xn = (i / perSide) * 0.97 + Math.random() * 0.01;
        const len = H * 0.46 * widthAt(xn) * (0.75 + Math.random() * 0.35);
        const angle = (40 + Math.random() * 20) * (Math.PI / 180);
        const x = xn * W;
        const v = Math.round(170 + Math.random() * 85);
        ctx.strokeStyle = `rgb(${v}, ${v}, ${v})`;
        ctx.beginPath();
        ctx.moveTo(x, mid);
        ctx.lineTo(x + Math.cos(angle) * len, mid + side * Math.sin(angle) * len);
        ctx.stroke();
      }
    }

    // 主枝：中间一道偏暗的细线
    ctx.strokeStyle = 'rgb(90, 80, 70)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, mid);
    ctx.lineTo(W * 0.97, mid);
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
};

// 树干：上细下粗的圆柱，以原点为中心、沿 Y 轴。aAlong 统一为 0.5（溶解时不分先后，只按噪声）
export const createTrunkGeometry = (topRadius: number, bottomRadius: number, height: number) => {
  const geometry = new THREE.CylinderGeometry(topRadius, bottomRadius, height, 12, 1);
  const count = geometry.getAttribute('position').count;
  geometry.setAttribute('aAlong', new THREE.Float32BufferAttribute(new Float32Array(count).fill(0.5), 1));
  return geometry;
};

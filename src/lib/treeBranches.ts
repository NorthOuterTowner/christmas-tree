// 冷杉枝条的排布：每根枝条从树干上长出，向外伸出并下垂，枝尖落在 CONFIG.tree 的轮廓上。
// 排布在页面打开时随机生成一次并缓存，枝条（scene/TreeBranches.tsx）和树叶粒子（scene/Foliage.tsx）共用，
// 保证枝尖嫩芽粒子落在枝尖上。坐标为树的局部坐标（与 Foliage 相同，中心在原点）
import * as THREE from 'three';
import { CONFIG } from '../config';
import { branchBend } from './branchGeometry';
import { pick, treeRadiusAt } from './treeShape';

export type Branch = {
  matrix: THREE.Matrix4;  // 实例矩阵：位置为枝根（在树干上），朝向含下垂和扭转，缩放为枝条长度
  color: THREE.Color;     // 实例颜色：已含高度、朝向主光源、主枝 / 短枝的明暗
  fill: boolean;          // 是否为填空的短枝
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// 枝尖所在的高度比例：按表面积均匀（与 getTreeSurfacePosition 相同），并避开树尖（交给树顶五角星）
const sampleHeight = () => {
  let t = Math.random();
  while (Math.random() * CONFIG.tree.radius > treeRadiusAt(t)) t = Math.random();
  return Math.min(t, 0.97);
};

const createBranches = (): Branch[] => {
  const b = CONFIG.branches;
  const h = CONFIG.tree.height;
  const palette = b.palette.map(c => new THREE.Color(c));
  const light = new THREE.Vector2(b.lightDir[0], b.lightDir[1]).normalize();
  const X = new THREE.Vector3(1, 0, 0); const Y = new THREE.Vector3(0, 1, 0); const Z = new THREE.Vector3(0, 0, 1);
  const qYaw = new THREE.Quaternion(); const qPitch = new THREE.Quaternion(); const qRoll = new THREE.Quaternion();
  const tipDir = new THREE.Vector3(); const origin = new THREE.Vector3(); const scale = new THREE.Vector3();

  const make = (fill: boolean): Branch => {
    const t = sampleHeight();
    const reach = fill ? lerp(b.fillReach[0], b.fillReach[1], Math.random()) : 0.95 + Math.random() * 0.08;
    const radius = Math.max(0.25, treeRadiusAt(t) * reach);
    const yaw = Math.random() * Math.PI * 2;
    const pitch = lerp(b.pitchTop, b.pitchBottom, 1 - t) + (Math.random() - 0.5) * 2 * b.pitchJitter;
    // 先绕自身轴扭转，再向下倾斜（绕 Z 轴，正的俯角使 +X 向下），最后绕树干转到 yaw 方向
    qRoll.setFromAxisAngle(X, (Math.random() - 0.5) * 2 * b.roll);
    qPitch.setFromAxisAngle(Z, -pitch);
    qYaw.setFromAxisAngle(Y, yaw);
    const q = new THREE.Quaternion().copy(qYaw).multiply(qPitch).multiply(qRoll);

    // 枝尖方向（长度为 1 时）。按水平距离 = 轮廓半径求出枝条长度，再倒推出枝根在树干上的高度
    tipDir.set(1, branchBend(1), 0).applyQuaternion(q);
    const horizontal = Math.max(1e-3, Math.hypot(tipDir.x, tipDir.z));
    const length = radius / horizontal;
    const tipY = t * h - h / 2;
    origin.set(0, tipY - tipDir.y * length, 0);
    const matrix = new THREE.Matrix4().compose(origin, q, scale.setScalar(length));

    const facing = (tipDir.x * light.x + tipDir.z * light.y) / horizontal;
    const shade = (fill ? b.fillShade : 1) * lerp(b.heightShade[0], b.heightShade[1], t) * (1 + b.lightFacing * facing);
    const color = pick(palette).clone().multiplyScalar(shade);
    return { matrix, color, fill };
  };

  const branches: Branch[] = [];
  for (let i = 0; i < b.count; i++) branches.push(make(false));
  for (let i = 0; i < b.fillCount; i++) branches.push(make(true));
  return branches;
};

let cached: { all: Branch[]; main: Branch[] } | null = null;

export const getBranches = () => {
  if (!cached) {
    const all = createBranches();
    cached = { all, main: all.filter(br => !br.fill) };
  }
  return cached.all;
};

// 在随机一根主枝上取一点（树的局部坐标），写入 out。
// alongMin ~ alongMax 为沿枝条的位置范围（0 枝根，1 枝尖），横向在枝条宽度内随机，再加 jitter 范围的随机偏移
export const sampleOnBranch = (out: THREE.Vector3, alongMin: number, alongMax: number, jitter: number) => {
  getBranches();
  const branch = pick(cached!.main);
  const x = lerp(alongMin, alongMax, Math.random());
  const hw = CONFIG.branches.halfWidth;
  out.set(x, branchBend(x) + (Math.random() - 0.5) * hw, (Math.random() - 0.5) * 2 * hw).applyMatrix4(branch.matrix);
  out.x += (Math.random() - 0.5) * 2 * jitter;
  out.y += (Math.random() - 0.5) * 2 * jitter;
  out.z += (Math.random() - 0.5) * 2 * jitter;
  return out;
};

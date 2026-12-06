// 树形与散开位置的随机采样
import * as THREE from 'three';
import { CONFIG } from '../config';

// 树的轮廓：高度比例 t（0 为底部，1 为顶端）处的半径
// 整体是圆锥；分层时每层底部最宽、向上收窄 tierDepth，层与层交界处形成枝叶下垂的轮廓
export const treeRadiusAt = (t: number) => {
  const { radius, tiers, tierDepth } = CONFIG.tree;
  const cone = radius * (1 - t);
  if (tiers <= 0) return cone;
  const u = (t * tiers) % 1; // 在当前层中的位置：0 为层底，接近 1 为层顶
  return cone * (1 - tierDepth * u);
};

// 树体内部随机一点：树叶粒子使用
// 高度按体积均匀（截面积与半径平方成正比），否则树尖会过于拥挤；
// 半径偏向表面（shellBias < 0.5），因为树心的粒子被外层挡住，看不见
// 返回位置和 shell（0 为中轴，1 为表面），shell 用于给外层粒子加浅色嫩尖
export const getTreeVolumePosition = () => {
  const h = CONFIG.tree.height; const maxRadius = CONFIG.tree.radius;
  let t = Math.random();
  while (Math.random() * maxRadius * maxRadius > treeRadiusAt(t) ** 2) t = Math.random();
  const shell = Math.pow(Math.random(), CONFIG.foliage.shellBias);
  const r = treeRadiusAt(t) * shell;
  const theta = Math.random() * Math.PI * 2;
  const position: [number, number, number] = [r * Math.cos(theta), t * h - h / 2, r * Math.sin(theta)];
  return { position, shell };
};

// 树表面随机一点：半径先乘 radiusScale，再向外扩 radiusOffset（照片、彩灯挂在表面略外侧，装饰略内侧）
// 按表面积均匀分布：某一高度的周长与该处半径成正比，用拒绝采样让单位面积上的数量大致相同，
// 否则每个高度的数量相同，树尖会比底部拥挤得多
export const getTreeSurfacePosition = (radiusScale = 1, radiusOffset = 0) => {
  const h = CONFIG.tree.height;
  const radiusAt = (t: number) => treeRadiusAt(t) * radiusScale + radiusOffset;
  const maxRadius = CONFIG.tree.radius * radiusScale + radiusOffset; // 轮廓半径的上限
  let t = Math.random();
  while (Math.random() * maxRadius > radiusAt(t)) t = Math.random();
  const y = t * h - h / 2;
  const radius = radiusAt(t);
  const theta = Math.random() * Math.PI * 2;
  return new THREE.Vector3(radius * Math.cos(theta), y, radius * Math.sin(theta));
};

// 以原点为中心、边长为 size 的立方体内随机一点：散开状态的位置
export const randomInCube = (size: number) =>
  new THREE.Vector3((Math.random() - 0.5) * size, (Math.random() - 0.5) * size, (Math.random() - 0.5) * size);

// 随机欧拉角（各轴 0~π）
export const randomEuler = () =>
  new THREE.Euler(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);

// 从数组中随机取一项
export const pick = <T,>(items: readonly T[]) => items[Math.floor(Math.random() * items.length)];

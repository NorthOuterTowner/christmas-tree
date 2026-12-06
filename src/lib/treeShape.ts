// 树形与散开位置的随机采样
import * as THREE from 'three';
import { CONFIG } from '../config';

// 树体（圆锥）内部随机一点：树叶粒子使用
export const getTreeVolumePosition = (): [number, number, number] => {
  const h = CONFIG.tree.height; const rBase = CONFIG.tree.radius;
  const y = (Math.random() * h) - (h / 2); const normalizedY = (y + (h / 2)) / h;
  const currentRadius = rBase * (1 - normalizedY); const theta = Math.random() * Math.PI * 2;
  const r = Math.random() * currentRadius;
  return [r * Math.cos(theta), y, r * Math.sin(theta)];
};

// 树表面随机一点：半径先乘 radiusScale，再向外扩 radiusOffset（照片、彩灯挂在表面略外侧，装饰略内侧）
// 按表面积均匀分布：某一高度的周长与该处半径成正比，用拒绝采样让单位面积上的数量大致相同，
// 否则每个高度的数量相同，树尖会比底部拥挤得多
export const getTreeSurfacePosition = (radiusScale = 1, radiusOffset = 0) => {
  const h = CONFIG.tree.height;
  const radiusAt = (t: number) => CONFIG.tree.radius * (1 - t) * radiusScale + radiusOffset; // t：0 为底部，1 为顶端
  const maxRadius = radiusAt(0);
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

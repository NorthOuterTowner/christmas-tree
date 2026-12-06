// 圣诞装饰的程序化造型：礼物盒、彩球、糖果棒
// 每种装饰把同一材质的部件合并成一个几何体，减少绘制调用：礼物盒 2 个、彩球 2 个、糖果棒 1 个
// 几何体均以原点为中心、"向上"为 +Y，挂放姿态在 ChristmasElements.tsx 中设置
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CONFIG } from '../config';

// 合并多个部件，合并后释放部件本身
const mergeParts = (parts: THREE.BufferGeometry[]) => {
  const merged = mergeGeometries(parts) ?? new THREE.BufferGeometry();
  parts.forEach(p => p.dispose());
  return merged;
};

// --- 礼物盒：盒体 + 十字丝带 + 蝴蝶结 ---
export const createGiftGeometries = () => {
  const size = 0.8; const half = size / 2;
  const band = 0.16;          // 丝带宽度
  const wrap = size + 0.02;   // 丝带略大于盒体，避免与盒面重叠闪烁

  const box = new THREE.BoxGeometry(size, size, size);

  // 两条互相垂直的薄板穿过盒体，露在盒面上就是十字丝带
  const ribbonX = new THREE.BoxGeometry(band, wrap, wrap);
  const ribbonZ = new THREE.BoxGeometry(wrap, wrap, band);
  // 蝴蝶结：左右两个倾斜的圆环 + 中间的结
  const loopL = new THREE.TorusGeometry(0.14, 0.04, 8, 16);
  loopL.rotateZ(0.6); loopL.translate(-0.13, half + 0.1, 0);
  const loopR = new THREE.TorusGeometry(0.14, 0.04, 8, 16);
  loopR.rotateZ(-0.6); loopR.translate(0.13, half + 0.1, 0);
  const knot = new THREE.SphereGeometry(0.07, 10, 8);
  knot.translate(0, half + 0.03, 0);

  return { box, ribbon: mergeParts([ribbonX, ribbonZ, loopL, loopR, knot]) };
};

// --- 彩球：球体 + 金属挂扣 + 挂环 ---
export const createBaubleGeometries = () => {
  const radius = 0.5;
  const ball = new THREE.SphereGeometry(radius, 24, 16);
  const cap = new THREE.CylinderGeometry(0.12, 0.14, 0.14, 12);
  cap.translate(0, radius + 0.04, 0);
  const hook = new THREE.TorusGeometry(0.07, 0.02, 6, 12);
  hook.translate(0, radius + 0.17, 0);
  return { ball, cap: mergeParts([cap, hook]) };
};

// --- 糖果棒：直杆 + 顶部半圆弯钩的管子 ---
export const createCaneGeometry = () => {
  const bottom = -0.6; const top = 0.3; const hookRadius = 0.2;
  const points: THREE.Vector3[] = [];
  for (let i = 0; i <= 6; i++) points.push(new THREE.Vector3(0, bottom + (top - bottom) * (i / 6), 0));
  // 半圆弯钩：从直杆顶端向上绕到另一侧
  for (let i = 1; i <= 12; i++) {
    const a = Math.PI - Math.PI * (i / 12);
    points.push(new THREE.Vector3(hookRadius + hookRadius * Math.cos(a), top + hookRadius * Math.sin(a), 0));
  }
  points.push(new THREE.Vector3(hookRadius * 2, top - 0.12, 0)); // 弯钩末端略微下垂
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const geo = new THREE.TubeGeometry(curve, 64, 0.08, 10, false);
  geo.center();
  return geo;
};

// 糖果棒条纹贴图：斜向红白条纹。管子的 UV 沿长度方向为 u、绕圆周为 v，斜纹贴上去就是螺旋
const CANE_STRIPE_REPEAT = 8; // 沿长度方向重复的次数（每次两条红纹）
export const createCandyStripeTexture = () => {
  const size = 128; const stripe = size / 4;
  const canvas = document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext('2d');
  const [red, white] = CONFIG.colors.candyColors;
  if (ctx) {
    ctx.fillStyle = white; ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = red;
    // 每条斜纹在垂直方向正好错开一整个宽度，上下、左右拼接都无缝
    for (let x = -size; x < size * 2; x += stripe * 2) {
      ctx.beginPath();
      ctx.moveTo(x, 0); ctx.lineTo(x + stripe, 0);
      ctx.lineTo(x + stripe + size, size); ctx.lineTo(x + size, size);
      ctx.closePath(); ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(CANE_STRIPE_REPEAT, 1);
  tex.anisotropy = 4;
  return tex;
};

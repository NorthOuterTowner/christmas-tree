// 冷杉枝条和树干：聚合时构成实心的冷杉，散开时从枝尖开始一块块溶解消失，树叶粒子同时飞散成绿色星云。
// 1100 根枝条合并为一个 InstancedMesh（一次绘制命令）；溶解在着色器中计算，每帧只更新一个进度值。
// 溶解的方法：每个像素算一个噪声值，低于门槛就不画（alpha 测试），门槛随散开逐渐升高
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { MathUtils } from 'three';
import { CONFIG } from '../config';
import { createBranchGeometry, createNeedleTexture, createTrunkGeometry } from '../lib/branchGeometry';
import { createInstancedMesh } from '../lib/instancedMaterial';
import { getBranches } from '../lib/treeBranches';
import type { SceneState } from '../types';

// 与 Foliage.tsx 着色器中的缓动相同，保证溶解与粒子移动同步
const cubicInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 0.5 * Math.pow(2 * t - 2, 3) + 1);
const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
// 粒子聚合进度（缓动后）在 DISSOLVE_RANGE 之间时枝条溶解 / 长出：粒子离开枝条时枝条消失，粒子到位时枝条长满
const DISSOLVE_RANGE: [number, number] = [0.35, 0.9];
const WARMUP_FRAMES = 3; // 初始为散开状态，枝条不可见；先画几帧让着色器编译好，首次聚合时不卡顿

const dissolveGlsl = `
uniform float uDissolve; uniform float uDissolveScale; uniform float uTipFirst;
uniform vec3 uEdgeColor; uniform float uEdgeWidth;
varying vec3 vDissolvePos; varying float vAlong;
float dHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float dNoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(dHash(i), dHash(i + vec3(1.0, 0.0, 0.0)), f.x), mix(dHash(i + vec3(0.0, 1.0, 0.0)), dHash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(dHash(i + vec3(0.0, 0.0, 1.0)), dHash(i + vec3(1.0, 0.0, 1.0)), f.x), mix(dHash(i + vec3(0.0, 1.0, 1.0)), dHash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
    f.z);
}`;

type DissolveUniforms = {
  uDissolve: { value: number }; uDissolveScale: { value: number }; uTipFirst: { value: number };
  uEdgeColor: { value: THREE.Color }; uEdgeWidth: { value: number };
};

// 给 MeshStandardMaterial 加上溶解效果。tint 为 true 时自发光再乘上顶点颜色和实例颜色（枝条用）
const addDissolve = (material: THREE.MeshStandardMaterial, uniforms: DissolveUniforms, tint: boolean) => {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aAlong;\nvarying vec3 vDissolvePos;\nvarying float vAlong;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  vAlong = aAlong;
  vDissolvePos = transformed;
  #ifdef USE_INSTANCING
    vDissolvePos = (instanceMatrix * vec4(transformed, 1.0)).xyz;
  #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${dissolveGlsl}`)
      .replace('#include <alphatest_fragment>', `#include <alphatest_fragment>
  // 枝尖（vAlong 接近 1）的门槛值小，先消失、后长出
  float dissolveKey = (1.0 - vAlong) * uTipFirst + dNoise(vDissolvePos * uDissolveScale) * (1.0 - uTipFirst);
  if (dissolveKey < uDissolve) discard;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  ${tint ? 'totalEmissiveRadiance *= vColor;' : ''}
  totalEmissiveRadiance += uEdgeColor * (1.0 - smoothstep(0.0, uEdgeWidth, dissolveKey - uDissolve)) * step(0.001, uDissolve);`);
  };
  // 两种材质的着色器不同，但 onBeforeCompile 的源码相同，需要区分缓存
  material.customProgramCacheKey = () => `tree-dissolve-${tint ? 'tint' : 'plain'}`;
  return material;
};

export const TreeBranches = ({ state }: { state: SceneState }) => {
  const progress = useRef(0);
  const frames = useRef(0);

  const parts = useMemo(() => {
    const b = CONFIG.branches;
    const { height } = CONFIG.tree;
    const edge = new THREE.Color(b.dissolveEdge.color).multiplyScalar(b.dissolveEdge.intensity);
    const uniforms: DissolveUniforms = {
      uDissolve: { value: 1 }, uDissolveScale: { value: b.dissolveScale }, uTipFirst: { value: b.dissolveTipFirst },
      uEdgeColor: { value: edge }, uEdgeWidth: { value: b.dissolveEdge.width },
    };

    // 枝条：顶点颜色由暗到亮（枝根 → 枝尖），实例颜色提供每根枝条的色调和明暗
    const baseColor = new THREE.Color(b.baseShade, b.baseShade, b.baseShade);
    const geometry = createBranchGeometry(b.halfWidth, b.cardTilt, baseColor, new THREE.Color(b.tipTint));
    const texture = createNeedleTexture();
    const branchMaterial = addDissolve(new THREE.MeshStandardMaterial({
      map: texture, emissiveMap: texture, alphaTest: b.alphaTest, side: THREE.DoubleSide, vertexColors: true,
      color: '#ffffff', emissive: '#ffffff', emissiveIntensity: b.brightness, roughness: 0.85, metalness: 0,
    }), uniforms, true);
    const branches = getBranches();
    const mesh = createInstancedMesh(geometry, branchMaterial, branches.length);
    branches.forEach((br, i) => { mesh.setMatrixAt(i, br.matrix); mesh.setColorAt(i, br.color); });
    mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage); // 枝条不动，只上传一次

    // 树干：底部露出 below，其余藏在枝条里
    const t = b.trunk;
    const trunkGeometry = createTrunkGeometry(t.topRadius, t.bottomRadius, t.height);
    const trunkMaterial = addDissolve(new THREE.MeshStandardMaterial({
      color: t.color, emissive: t.color, emissiveIntensity: t.brightness, roughness: 0.95, metalness: 0,
    }), uniforms, false);
    const trunk = new THREE.Mesh(trunkGeometry, trunkMaterial);
    trunk.position.y = -height / 2 - t.below + t.height / 2;

    return { mesh, geometry, texture, branchMaterial, trunk, trunkGeometry, trunkMaterial, uniforms };
  }, []);

  useEffect(() => () => {
    parts.mesh.dispose();
    parts.geometry.dispose(); parts.trunkGeometry.dispose();
    parts.branchMaterial.dispose(); parts.trunkMaterial.dispose();
    parts.texture.dispose();
  }, [parts]);

  useFrame((_, delta) => {
    // 与 Foliage.tsx 的 uProgress 用同样的方式和速度变化，两者同步
    progress.current = MathUtils.damp(progress.current, state === 'FORMED' ? 1 : 0, CONFIG.foliage.morphSpeed, delta);
    const dissolve = 1 - smoothstep(DISSOLVE_RANGE[0], DISSOLVE_RANGE[1], cubicInOut(progress.current));
    parts.uniforms.uDissolve.value = dissolve;
    if (frames.current < WARMUP_FRAMES) frames.current++;
    const visible = dissolve < 0.999 || frames.current < WARMUP_FRAMES; // 完全溶解后不再绘制
    parts.mesh.visible = visible;
    parts.trunk.visible = visible;
  });

  return (
    <>
      <primitive object={parts.mesh} />
      <primitive object={parts.trunk} />
    </>
  );
};

// 冷杉枝条：聚合时构成实心的冷杉；散开时一边向外飘散，一边逐渐化成淡绿色的光、一块块碎成光点消失，
// 树叶粒子同时飞散成绿色星云。聚合时反过来，枝条从外面飘回并长出。
// 1100 根枝条合并为一个 InstancedMesh（一次绘制命令）；飘散和溶解都在着色器中计算，每帧只更新进度和时间。
// 溶解的方法：每个像素算一个噪声值，低于门槛就不画（alpha 测试），门槛随散开逐渐升高
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { MathUtils } from 'three';
import { CONFIG } from '../config';
import { createBranchGeometry, createNeedleTexture } from '../lib/branchGeometry';
import { createInstancedMesh } from '../lib/instancedMaterial';
import { getBranches } from '../lib/treeBranches';
import type { SceneState } from '../types';

// 缓动：开始和结束慢、中间快（与 Foliage.tsx 着色器中的相同）
const cubicInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 0.5 * Math.pow(2 * t - 2, 3) + 1);
const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// 三维值噪声，输出 0~1。顶点着色器（飘散的方向和扰动）与片元着色器（溶解）都用
const noiseGlsl = `
float dHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float dNoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(dHash(i), dHash(i + vec3(1.0, 0.0, 0.0)), f.x), mix(dHash(i + vec3(0.0, 1.0, 0.0)), dHash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(dHash(i + vec3(0.0, 0.0, 1.0)), dHash(i + vec3(1.0, 0.0, 1.0)), f.x), mix(dHash(i + vec3(0.0, 1.0, 1.0)), dHash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
    f.z);
}`;

type DissolveUniforms = {
  uDissolve: { value: number }; uTime: { value: number }; uDriftAmount: { value: number };
  uDissolveScale: { value: number }; uTipFirst: { value: number };
  uEdgeColor: { value: THREE.Color }; uEdgeWidth: { value: number }; uGlowMix: { value: number };
};

// 给枝条材质加上飘散和溶解，并让自发光乘上顶点颜色和实例颜色
const addDissolve = (material: THREE.MeshStandardMaterial, uniforms: DissolveUniforms) => {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute float aAlong;
varying vec3 vDissolvePos; varying float vAlong;
uniform float uDriftAmount; uniform float uTime;
${noiseGlsl}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  vAlong = aAlong;
  vDissolvePos = transformed;
  #ifdef USE_INSTANCING
    vDissolvePos = (instanceMatrix * vec4(transformed, 1.0)).xyz;
  #endif`)
      // 与 three.js 的 project_vertex 相同，只是在实例变换之后、视图变换之前加上飘散的位移
      .replace('#include <project_vertex>', `
  vec4 mvPosition = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    mvPosition = instanceMatrix * mvPosition;
  #endif
  // 散开时向外飘散：沿离开树干的方向、略向上，越靠近枝尖飘得越远，并随时间轻轻打转。
  // uDriftAmount 为当前飘出的距离，先于溶解开始，枝条先明显飘开、再在半路化成光点
  float driftAmount = uDriftAmount;
  float dn = dNoise(vDissolvePos * 0.7);
  vec3 radial = normalize(vec3(mvPosition.x, 0.0, mvPosition.z) + vec3(1e-4, 0.0, 0.0));
  vec3 swirl = vec3(sin(uTime * 0.9 + dn * 6.2831), cos(uTime * 0.7 + dn * 6.2831), sin(uTime * 0.8 + dn * 12.566));
  mvPosition.xyz += (radial * (0.5 + dn) * (0.4 + 0.6 * vAlong) + vec3(0.0, 0.25 + 0.5 * dn, 0.0) + swirl * 0.2) * driftAmount;
  mvPosition = modelViewMatrix * mvPosition;
  gl_Position = projectionMatrix * mvPosition;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uDissolve; uniform float uDissolveScale; uniform float uTipFirst;
uniform vec3 uEdgeColor; uniform float uEdgeWidth; uniform float uGlowMix;
varying vec3 vDissolvePos; varying float vAlong;
${noiseGlsl}`)
      .replace('#include <alphatest_fragment>', `#include <alphatest_fragment>
  // 枝尖（vAlong 接近 1）的门槛值小，先消失、后长出。两种尺度的噪声叠加，边缘碎成细小的光点
  float dissolveNoise = 0.65 * dNoise(vDissolvePos * uDissolveScale) + 0.35 * dNoise(vDissolvePos * uDissolveScale * 4.0);
  float dissolveKey = (1.0 - vAlong) * uTipFirst + dissolveNoise * (1.0 - uTipFirst);
  if (dissolveKey < uDissolve) discard;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  totalEmissiveRadiance *= vColor;
  // 溶解过程中，剩下的枝条逐渐化成淡绿色的光；正在消失的边缘最亮
  totalEmissiveRadiance = mix(totalEmissiveRadiance, uEdgeColor, uDissolve * uGlowMix);
  totalEmissiveRadiance += uEdgeColor * (1.0 - smoothstep(0.0, uEdgeWidth, dissolveKey - uDissolve)) * step(0.001, uDissolve);`);
  };
  material.customProgramCacheKey = () => 'tree-branches-dissolve';
  return material;
};

export const TreeBranches = ({ state }: { state: SceneState }) => {
  const progress = useRef(0);

  const parts = useMemo(() => {
    const b = CONFIG.branches;
    const edge = new THREE.Color(b.dissolveEdge.color).multiplyScalar(b.dissolveEdge.intensity);
    const uniforms: DissolveUniforms = {
      uDissolve: { value: 1 }, uTime: { value: 0 }, uDriftAmount: { value: b.drift },
      uDissolveScale: { value: b.dissolveScale }, uTipFirst: { value: b.dissolveTipFirst },
      uEdgeColor: { value: edge }, uEdgeWidth: { value: b.dissolveEdge.width }, uGlowMix: { value: b.dissolveEdge.glowMix },
    };

    // 顶点颜色由暗到亮（枝根 → 枝尖），实例颜色提供每根枝条的色调和明暗
    const baseColor = new THREE.Color(b.baseShade, b.baseShade, b.baseShade);
    const geometry = createBranchGeometry(b.halfWidth, b.cardTilt, baseColor, new THREE.Color(b.tipTint));
    const texture = createNeedleTexture();
    const material = addDissolve(new THREE.MeshStandardMaterial({
      map: texture, emissiveMap: texture, alphaTest: b.alphaTest, side: THREE.DoubleSide, vertexColors: true,
      color: '#ffffff', emissive: '#ffffff', emissiveIntensity: b.brightness, roughness: 0.85, metalness: 0,
    }), uniforms);
    const branches = getBranches();
    const mesh = createInstancedMesh(geometry, material, branches.length);
    branches.forEach((br, i) => { mesh.setMatrixAt(i, br.matrix); mesh.setColorAt(i, br.color); });
    mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage); // 枝条本身不动（飘散在着色器中计算），只上传一次
    return { mesh, geometry, texture, material, uniforms };
  }, []);

  useEffect(() => () => {
    parts.mesh.dispose();
    parts.geometry.dispose();
    parts.material.dispose();
    parts.texture.dispose();
  }, [parts]);

  useFrame((stateObj, delta) => {
    const b = CONFIG.branches;
    // 枝条有自己的进度，比树叶粒子（CONFIG.foliage.morphSpeed）慢：散开时粒子先飞出，枝条在后面慢慢飘散、化成光；
    // 聚合时粒子先到，枝条随后长出
    progress.current = MathUtils.damp(progress.current, state === 'FORMED' ? 1 : 0, b.dissolveSpeed, delta);
    // leave：离开树的程度（0 在树上，1 完全散开）。飘散先开始，溶解随后开始：
    // 散开时枝条先向外飘，飘到半路才碎成光点；聚合时先在外面长出，再飘回树上
    const leave = 1 - cubicInOut(progress.current);
    const dissolve = smoothstep(b.dissolveRange[0], b.dissolveRange[1], leave);
    parts.uniforms.uDissolve.value = dissolve;
    parts.uniforms.uDriftAmount.value = b.drift * smoothstep(b.driftRange[0], b.driftRange[1], leave);
    parts.uniforms.uTime.value = stateObj.clock.elapsedTime;
    // 完全溶解后不再绘制。着色器已在 SceneWarmup 中预编译，首次聚合重新显示时不会卡顿
    parts.mesh.visible = dissolve < 0.999;
  });

  return <primitive object={parts.mesh} />;
};

// 树叶粒子：散开时从树上各自沿离开树干的方向向外飞散，成为绿色星云；聚合时飞回树上，与枝条（TreeBranches.tsx）一起构成冷杉。
// 聚合后分三组：枝尖嫩芽（落在枝尖）、金色光点（落在枝叶间）、内部粒子（藏在枝条里，被枝条挡住）。
// 每个粒子有自己的颜色、大小和明暗起伏；粒子画成中心亮、边缘柔和的光点，叠加混合后呈现柔和的辉光
import { useMemo, useRef } from 'react';
import { useFrame, extend } from '@react-three/fiber';
import { shaderMaterial } from '@react-three/drei';
import * as THREE from 'three';
import { MathUtils } from 'three';
import { CONFIG } from '../config';
import { sampleOnBranch } from '../lib/treeBranches';
import { getTreeVolumePosition, pick } from '../lib/treeShape';
import type { SceneState } from '../types';

const FoliageMaterial = shaderMaterial(
  {
    uTime: 0, uProgress: 0, uSize: CONFIG.foliage.size, uBrightness: CONFIG.foliage.brightness,
    uChaosSize: CONFIG.foliage.chaosSize, uChaosGlow: CONFIG.foliage.chaosGlow,
  },
  `uniform float uTime; uniform float uProgress; uniform float uSize; uniform float uChaosSize; uniform float uChaosGlow;
  attribute vec3 aTargetPos; attribute float aRandom; attribute vec3 aColor; attribute float aSize; attribute float aTwinkle; attribute float aGlow;
  varying vec3 vColor;
  // 后半段的底数 2t - 2 为负数，GLSL 的 pow 对负底数结果未定义（部分显卡返回 NaN），改用连乘
  float cubicInOut(float t) { float u = 2.0 * t - 2.0; return t < 0.5 ? 4.0 * t * t * t : 0.5 * u * u * u + 1.0; }
  void main() {
    vec3 noise = vec3(sin(uTime * 1.5 + position.x), cos(uTime + position.y), sin(uTime * 1.5 + position.z)) * 0.15;
    float t = cubicInOut(uProgress);
    vec3 finalPos = mix(position, aTargetPos + noise, t);
    vec4 mvPosition = modelViewMatrix * vec4(finalPos, 1.0);
    // 大小：在树上时为各组自己的大小（枝尖嫩芽较小）；飞出去、成为星云时放大 uChaosSize 倍，远处也能看清
    float sizeFactor = mix(uChaosSize * max(aSize, 1.0), aSize, t);
    gl_PointSize = (uSize * sizeFactor * (1.0 + aRandom)) / -mvPosition.z;
    gl_Position = projectionMatrix * mvPosition;
    // 明暗起伏：每个粒子的频率和相位不同；散开时为星云的亮度，聚合后变为各组自己的亮度（aGlow）
    float twinkle = 1.0 + aTwinkle * sin(uTime * (2.0 + aRandom * 3.0) + aRandom * 6.2831);
    vColor = aColor * twinkle * mix(uChaosGlow, aGlow, t);
  }`,
  `uniform float uBrightness; varying vec3 vColor;
  void main() {
    float d = distance(gl_PointCoord, vec2(0.5)); if (d > 0.5) discard;
    float glow = smoothstep(0.5, 0.0, d); // 中心亮、边缘柔和
    gl_FragColor = vec4(vColor * uBrightness * (0.4 + glow), glow);
  }`
);
extend({ FoliageMaterial });

export const Foliage = ({ state }: { state: SceneState }) => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const materialRef = useRef<any>(null);
  const attributes = useMemo(() => {
    const count = CONFIG.counts.foliage;
    const f = CONFIG.foliage;
    const palette = f.palette.map(c => new THREE.Color(c));
    const tip = new THREE.Color(f.tipColor);
    const glint = new THREE.Color(f.glintColor);
    const color = new THREE.Color();

    const positions = new Float32Array(count * 3); const targetPositions = new Float32Array(count * 3);
    const randoms = new Float32Array(count); const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count); const twinkles = new Float32Array(count); const glows = new Float32Array(count);
    const target = new THREE.Vector3();

    for (let i = 0; i < count; i++) {
      randoms[i] = Math.random();

      const roll = Math.random();
      if (roll < f.glintRatio) {
        // 暖金色光点：落在枝叶间，更大、闪烁更明显
        sampleOnBranch(target, 0.5, 1, 0.15);
        color.copy(glint); sizes[i] = f.glintSize; twinkles[i] = f.glintTwinkle; glows[i] = 1;
      } else if (roll < f.glintRatio + f.tipRatio) {
        // 枝尖嫩芽：落在枝条末端附近，浅绿色，淡淡发亮
        sampleOnBranch(target, 0.75, 1.02, 0.08);
        color.copy(pick(palette)).lerp(tip, 0.7); sizes[i] = f.tipSize; twinkles[i] = f.twinkle; glows[i] = f.tipGlow;
      } else {
        // 内部：藏在枝条里，被枝条挡住；散开时和其他粒子一起成为星云
        const { position: [tx, ty, tz], shell } = getTreeVolumePosition();
        target.set(tx, ty, tz);
        color.copy(pick(palette)).lerp(tip, shell * shell * f.tipMix); sizes[i] = 1; twinkles[i] = f.twinkle; glows[i] = f.innerGlow;
      }
      targetPositions[i*3] = target.x; targetPositions[i*3+1] = target.y; targetPositions[i*3+2] = target.z;

      // 星云中的位置：从树上的位置沿离开树干的方向向外推出一段，再加随机偏移。
      // 散开时每个粒子都从树上直线向外飞，形成"向外飘散"的感觉，而不是飞向随机的方向、穿过树身
      const [burstMin, burstMax] = f.burst;
      let rx = target.x; let rz = target.z;
      const r = Math.hypot(rx, rz);
      if (r < 1e-3) { const a = Math.random() * Math.PI * 2; rx = Math.cos(a); rz = Math.sin(a); } else { rx /= r; rz /= r; }
      const push = burstMin + Math.random() * (burstMax - burstMin);
      const j = f.burstJitter;
      positions[i*3] = target.x + rx * push + (Math.random() - 0.5) * 2 * j;
      positions[i*3+1] = target.y + push * f.burstRise + (Math.random() - 0.5) * 2 * j;
      positions[i*3+2] = target.z + rz * push + (Math.random() - 0.5) * 2 * j;
      colors[i*3] = color.r; colors[i*3+1] = color.g; colors[i*3+2] = color.b;
    }
    return { positions, targetPositions, randoms, colors, sizes, twinkles, glows };
  }, []);

  useFrame((rootState, delta) => {
    if (materialRef.current) {
      materialRef.current.uTime = rootState.clock.elapsedTime;
      const targetProgress = state === 'FORMED' ? 1 : 0;
      materialRef.current.uProgress = MathUtils.damp(materialRef.current.uProgress, targetProgress, CONFIG.foliage.morphSpeed, delta);
    }
  });

  return (
    <points>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[attributes.positions, 3]} />
        <bufferAttribute attach="attributes-aTargetPos" args={[attributes.targetPositions, 3]} />
        <bufferAttribute attach="attributes-aRandom" args={[attributes.randoms, 1]} />
        <bufferAttribute attach="attributes-aColor" args={[attributes.colors, 3]} />
        <bufferAttribute attach="attributes-aSize" args={[attributes.sizes, 1]} />
        <bufferAttribute attach="attributes-aTwinkle" args={[attributes.twinkles, 1]} />
        <bufferAttribute attach="attributes-aGlow" args={[attributes.glows, 1]} />
      </bufferGeometry>
      {/* @ts-ignore */}
      <foliageMaterial ref={materialRef} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
    </points>
  );
};

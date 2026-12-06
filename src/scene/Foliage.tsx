// 树叶粒子：散开时分布在球体内，聚合时飞到树形内部
// 每个粒子有自己的颜色（几种绿色随机，外层偏浅绿，少量暖金色光点）、大小和明暗起伏；
// 粒子画成中心亮、边缘柔和的光点，叠加混合后呈现柔和的辉光
import { useMemo, useRef } from 'react';
import { useFrame, extend } from '@react-three/fiber';
import { shaderMaterial } from '@react-three/drei';
import * as THREE from 'three';
import { MathUtils } from 'three';
import * as random from 'maath/random';
import { CONFIG } from '../config';
import { getTreeVolumePosition, pick } from '../lib/treeShape';
import type { SceneState } from '../types';

const FoliageMaterial = shaderMaterial(
  { uTime: 0, uProgress: 0, uSize: CONFIG.foliage.size, uBrightness: CONFIG.foliage.brightness },
  `uniform float uTime; uniform float uProgress; uniform float uSize;
  attribute vec3 aTargetPos; attribute float aRandom; attribute vec3 aColor; attribute float aSize; attribute float aTwinkle;
  varying vec3 vColor;
  float cubicInOut(float t) { return t < 0.5 ? 4.0 * t * t * t : 0.5 * pow(2.0 * t - 2.0, 3.0) + 1.0; }
  void main() {
    vec3 noise = vec3(sin(uTime * 1.5 + position.x), cos(uTime + position.y), sin(uTime * 1.5 + position.z)) * 0.15;
    float t = cubicInOut(uProgress);
    vec3 finalPos = mix(position, aTargetPos + noise, t);
    vec4 mvPosition = modelViewMatrix * vec4(finalPos, 1.0);
    gl_PointSize = (uSize * aSize * (1.0 + aRandom)) / -mvPosition.z;
    gl_Position = projectionMatrix * mvPosition;
    // 明暗起伏：每个粒子的频率和相位不同；散开时整体偏暗，聚合后变亮
    float twinkle = 1.0 + aTwinkle * sin(uTime * (2.0 + aRandom * 3.0) + aRandom * 6.2831);
    vColor = aColor * twinkle * mix(0.3, 1.0, t);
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
    const sizes = new Float32Array(count); const twinkles = new Float32Array(count);
    const spherePoints = random.inSphere(new Float32Array(count * 3), { radius: 25 }) as Float32Array;

    for (let i = 0; i < count; i++) {
      positions[i*3] = spherePoints[i*3]; positions[i*3+1] = spherePoints[i*3+1]; positions[i*3+2] = spherePoints[i*3+2];
      const { position: [tx, ty, tz], shell } = getTreeVolumePosition();
      targetPositions[i*3] = tx; targetPositions[i*3+1] = ty; targetPositions[i*3+2] = tz;
      randoms[i] = Math.random();

      if (Math.random() < f.glintRatio) {
        // 暖金色光点：更大、闪烁更明显
        color.copy(glint); sizes[i] = f.glintSize; twinkles[i] = f.glintTwinkle;
      } else {
        // 绿色：随机取一种，越靠外越偏向浅绿嫩尖
        color.copy(pick(palette)).lerp(tip, shell * shell * f.tipMix); sizes[i] = 1; twinkles[i] = f.twinkle;
      }
      colors[i*3] = color.r; colors[i*3+1] = color.g; colors[i*3+2] = color.b;
    }
    return { positions, targetPositions, randoms, colors, sizes, twinkles };
  }, []);

  useFrame((rootState, delta) => {
    if (materialRef.current) {
      materialRef.current.uTime = rootState.clock.elapsedTime;
      const targetProgress = state === 'FORMED' ? 1 : 0;
      materialRef.current.uProgress = MathUtils.damp(materialRef.current.uProgress, targetProgress, 1.5, delta);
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
      </bufferGeometry>
      {/* @ts-ignore */}
      <foliageMaterial ref={materialRef} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
    </points>
  );
};

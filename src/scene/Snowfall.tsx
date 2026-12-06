// 下雪：雪粒（细小柔光点）和雪花（六角形贴图，边飘边转）
// 下落、飘动、循环都在着色器中计算，每帧只更新几个 uniform；只在树聚合时出现，散开时淡出
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { MathUtils } from 'three';
import { CONFIG } from '../config';
import { createSnowflakeTexture } from '../lib/snowflakeTexture';
import type { SceneState } from '../types';

type LayerConfig = { count: number; size: number; maxSize: number; fallSpeed: number; sway: number; spin: number };

// position 存放初始位置（方框内均匀分布），着色器按时间下落，并在跟随镜头的方框内取模循环：
// 雪落到方框底部会回到顶部，镜头移动后落在方框外的雪会出现在另一侧
const vertexShader = `
uniform float uTime; uniform float uSize; uniform float uMaxSize;
uniform float uFall; uniform float uSway; uniform float uSpin;
uniform vec3 uCenter; uniform vec3 uBox; uniform float uEdge;
attribute vec3 aParams; // x：下落速度倍数，y：相位（0~2π），z：大小倍数
varying float vAlpha; varying float vAngle;
void main() {
  vec3 fallen = position - vec3(0.0, uTime * uFall * aParams.x, 0.0);
  vec3 local = mod(fallen - uCenter + uBox * 0.5, uBox); // 方框内的坐标（0 ~ uBox）
  float swayT = uTime * (0.5 + aParams.x * 0.5) + aParams.y;
  vec3 p = uCenter - uBox * 0.5 + local + vec3(sin(swayT) * uSway, 0.0, cos(swayT * 0.8) * uSway * 0.6);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = min(uSize * aParams.z / -mv.z, uMaxSize);
  gl_Position = projectionMatrix * mv;
  // 方框边缘附近淡入淡出，循环到另一侧时不会突然出现
  vec3 edge = smoothstep(0.0, uEdge, local) * smoothstep(0.0, uEdge, uBox - local);
  vAlpha = edge.x * edge.y * edge.z;
  // 旋转方向和速度由相位决定，各不相同
  vAngle = aParams.y + uTime * uSpin * (aParams.y / 3.14159 - 1.0);
}`;

const grainFragment = `
uniform float uOpacity; uniform float uBrightness;
varying float vAlpha;
void main() {
  float d = distance(gl_PointCoord, vec2(0.5)); if (d > 0.5) discard;
  float a = smoothstep(0.5, 0.1, d) * vAlpha * uOpacity;
  gl_FragColor = vec4(vec3(uBrightness), a);
}`;

const flakeFragment = `
uniform float uOpacity; uniform float uBrightness; uniform sampler2D uMap;
varying float vAlpha; varying float vAngle;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float s = sin(vAngle); float co = cos(vAngle);
  vec2 uv = vec2(co * c.x - s * c.y, s * c.x + co * c.y) + 0.5;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) discard;
  float a = texture2D(uMap, uv).a * vAlpha * uOpacity;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vec3(uBrightness), a);
}`;

// center 为两层雪共用的方框中心，每帧在 useFrame 中更新
const createLayer = (cfg: LayerConfig, map: THREE.Texture | null, center: THREE.Vector3) => {
  const { boxSize, boxHeight, edgeFade, brightness } = CONFIG.snow;
  const positions = new Float32Array(cfg.count * 3);
  const params = new Float32Array(cfg.count * 3);
  for (let i = 0; i < cfg.count; i++) {
    positions[i*3] = Math.random() * boxSize; positions[i*3+1] = Math.random() * boxHeight; positions[i*3+2] = Math.random() * boxSize;
    params[i*3] = 0.7 + Math.random() * 0.6; params[i*3+1] = Math.random() * Math.PI * 2; params[i*3+2] = 0.5 + Math.random();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aParams', new THREE.BufferAttribute(params, 3));

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uOpacity: { value: 0 }, uBrightness: { value: brightness },
      uSize: { value: cfg.size }, uMaxSize: { value: cfg.maxSize },
      uFall: { value: cfg.fallSpeed }, uSway: { value: cfg.sway }, uSpin: { value: cfg.spin },
      uCenter: { value: center }, uBox: { value: new THREE.Vector3(boxSize, boxHeight, boxSize) }, uEdge: { value: edgeFade },
      uMap: { value: map },
    },
    vertexShader,
    fragmentShader: map ? flakeFragment : grainFragment,
    transparent: true,
    depthWrite: false,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false; // 实际位置在着色器中计算，几何体自带的包围球不准确
  points.visible = false;
  return points;
};

export const Snowfall = ({ state }: { state: SceneState }) => {
  const opacity = useRef(0);
  const forward = useMemo(() => new THREE.Vector3(), []);
  const layers = useMemo(() => {
    const texture = createSnowflakeTexture();
    const center = new THREE.Vector3();
    return {
      texture, center,
      grains: createLayer(CONFIG.snow.grains, null, center),
      flakes: createLayer(CONFIG.snow.flakes, texture, center),
    };
  }, []);

  useEffect(() => () => {
    for (const p of [layers.grains, layers.flakes]) { p.geometry.dispose(); (p.material as THREE.Material).dispose(); }
    layers.texture.dispose();
  }, [layers]);

  useFrame((stateObj, delta) => {
    opacity.current = MathUtils.damp(opacity.current, state === 'FORMED' ? 1 : 0, CONFIG.snow.fadeSpeed, Math.min(delta, 0.1));
    const visible = opacity.current > 0.005; // 完全淡出后不再绘制
    if (visible) {
      // 方框中心放在镜头前方，雪始终围绕镜头所在的位置
      const camera = stateObj.camera;
      camera.getWorldDirection(forward);
      layers.center.copy(camera.position).addScaledVector(forward, CONFIG.snow.forwardOffset);
    }
    for (const p of [layers.grains, layers.flakes]) {
      p.visible = visible;
      if (!visible) continue;
      const u = (p.material as THREE.ShaderMaterial).uniforms;
      u.uTime.value = stateObj.clock.elapsedTime;
      u.uOpacity.value = opacity.current;
    }
  });

  return (
    <>
      <primitive object={layers.grains} />
      <primitive object={layers.flakes} />
    </>
  );
};

// 极光：围绕树的一圈环形光幕，只在树聚合时出现，散开时淡出。
// 形状、褶皱、竖直光线、颜色和亮段漂移都在着色器中计算，每帧只更新时间和淡入程度两个 uniform。
// 亮度上限低于 Bloom 阈值，不会被光晕放大
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { MathUtils } from 'three';
import { CONFIG } from '../config';
import type { SceneState } from '../types';

// 三维 simplex 噪声（Ashima Arts / Stefan Gustavson，MIT 许可），输出约 -1 ~ 1
const noiseGlsl = `
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }
float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(
    i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0)) + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}
// 光带上横向位置 u（0~1 绕一圈）对应的单位圆坐标：噪声按圆周取样，首尾相接处没有接缝
vec2 ringAt(float u) { float a = u * 6.2831853; return vec2(cos(a), sin(a)); }
`;

// 顶点：沿半径方向前后摆动，形成光幕的褶皱；越往上摆得越大
const vertexShader = `
uniform float uTime; uniform float uRadius; uniform float uWave; uniform float uWaveSpeed;
varying vec2 vUv;
${noiseGlsl}
void main() {
  vUv = uv;
  float w = snoise(vec3(ringAt(uv.x) * 2.0, uTime * uWaveSpeed)) * uWave * (0.4 + 0.6 * uv.y);
  vec3 p = position;
  p.xz *= 1.0 + w / uRadius;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

// 片元：vUv.y 为光带内的高度（0 底部，1 顶部）
//   亮段：低频噪声决定哪几段亮，随时间缓慢漂移
//   下边缘：位置略有起伏，边缘以下迅速变暗，以上按指数衰减
//   光线：只随横向位置变化的高频噪声，形成一道道竖条
//   颜色：从下边缘到顶部依次为 uLow → uMid → uHigh
const fragmentShader = `
uniform float uTime; uniform float uOpacity; uniform float uIntensity; uniform float uMax;
uniform float uFalloff; uniform float uPatchScale; uniform float uCoverage; uniform float uRayScale; uniform float uDrift;
uniform vec3 uLow; uniform vec3 uMid; uniform vec3 uHigh;
varying vec2 vUv;
${noiseGlsl}
void main() {
  vec2 ring = ringAt(vUv.x);
  float t = uTime * uDrift;
  float patches = smoothstep(uCoverage, uCoverage + 0.35, snoise(vec3(ring * uPatchScale, t)) * 0.5 + 0.5);
  if (patches <= 0.0) discard;

  float h = vUv.y;
  float edge = 0.12 + snoise(vec3(ring * 4.0, t * 1.5)) * 0.05;
  float below = smoothstep(edge - 0.06, edge, h);
  float above = exp(-max(h - edge, 0.0) * uFalloff);
  float topFade = 1.0 - smoothstep(0.8, 1.0, h);

  float rays = snoise(vec3(ring * uRayScale, t * 4.0)) * 0.5 + 0.5;
  rays = 0.35 + 0.65 * rays * rays;

  float k = clamp((h - edge) / (1.0 - edge), 0.0, 1.0);
  vec3 color = mix(mix(uLow, uMid, k * 2.0), mix(uMid, uHigh, k * 2.0 - 1.0), step(0.5, k));

  float intensity = below * above * topFade * rays * patches * uIntensity * uOpacity;
  gl_FragColor = vec4(min(color * intensity, vec3(uMax)), 1.0);
}`;

export const Aurora = ({ state }: { state: SceneState }) => {
  const opacity = useRef(0);

  const mesh = useMemo(() => {
    const cfg = CONFIG.aurora;
    // 无顶无底的圆柱侧面：uv.x 绕一圈 0~1，uv.y 从底部 0 到顶部 1
    const geometry = new THREE.CylinderGeometry(cfg.radius, cfg.radius, cfg.height, cfg.segments, 12, true);
    geometry.translate(0, cfg.bottom + cfg.height / 2, 0);
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 }, uOpacity: { value: 0 },
        uRadius: { value: cfg.radius }, uWave: { value: cfg.wave }, uWaveSpeed: { value: cfg.waveSpeed },
        uIntensity: { value: cfg.intensity }, uMax: { value: cfg.maxBrightness }, uFalloff: { value: cfg.falloff },
        uPatchScale: { value: cfg.patchScale }, uCoverage: { value: cfg.coverage },
        uRayScale: { value: cfg.rayScale }, uDrift: { value: cfg.drift },
        uLow: { value: new THREE.Color(cfg.colors.low) },
        uMid: { value: new THREE.Color(cfg.colors.mid) },
        uHigh: { value: new THREE.Color(cfg.colors.high) },
      },
      vertexShader,
      fragmentShader,
      transparent: true,
      blending: THREE.AdditiveBlending, // 只把背后调亮，星星能从极光里透出来
      depthWrite: false,                // 不挡住任何东西；depthTest 保留，树会挡住极光
      side: THREE.DoubleSide,           // 镜头在圆柱内部，看到的是内侧面
    });
    const m = new THREE.Mesh(geometry, material);
    m.frustumCulled = false; // 顶点在着色器中摆动，几何体自带的包围球不准确
    m.visible = false;
    return m;
  }, []);

  useEffect(() => () => {
    mesh.geometry.dispose();
    (mesh.material as THREE.Material).dispose();
  }, [mesh]);

  useFrame((stateObj, delta) => {
    opacity.current = MathUtils.damp(opacity.current, state === 'FORMED' ? 1 : 0, CONFIG.aurora.fadeSpeed, Math.min(delta, 0.1));
    mesh.visible = opacity.current > 0.005; // 完全淡出后不再绘制
    if (!mesh.visible) return;
    const u = (mesh.material as THREE.ShaderMaterial).uniforms;
    u.uTime.value = stateObj.clock.elapsedTime;
    u.uOpacity.value = opacity.current;
  });

  return <primitive object={mesh} />;
};

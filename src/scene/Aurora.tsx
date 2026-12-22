// 极光：按真实极光的结构逐像素计算，各个方向的天空（包括头顶）都可能出现，只在树聚合时出现，散开时淡出。
//
// 真实极光是高空中的一层光幕：下边缘离地约 100 公里，清晰、最亮；向上延伸到 200~300 公里，逐渐变淡；
// 从平面上看是一条条弯折、大致沿东西方向延伸的光弧，光幕上有一道道竖直的光线（沿地磁场线）。
// 从地面看，远处的光弧被透视压在地平线附近，近处的高挂在天上，头顶正上方的光线会向天顶汇聚。
//
// 实现分两步：
//   1. 极光分布图（mapMaterial）：一张二维图，记录极光层在水平面上每一点的亮度（R）、下边缘高度的起伏（G）、
//      弥散光（B）。每隔 mapInterval 帧渲染一次到 renderTarget
//   2. 天空（skyMaterial）：一个大球，每个像素沿视线从极光下边缘到上边缘取样 steps 次，
//      每个取样点按视线与该高度的水平面的交点去查分布图，再按高度上色、累加。
//      同一个水平位置在各个高度的亮度相同，从侧面看就是一道道竖直的光线
//
// 坐标：以极光下边缘的高度为 1，水平距离用同一单位。极光离镜头极远，只按视线方向计算，镜头移动时没有视差。
// 叠加混合、不写深度：不遮挡树，星星能透出来；亮度按亮度和单通道上限整体缩放，低于 Bloom 阈值，不改变色相
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { MathUtils } from 'three';
import { CONFIG } from '../config';
import { useDisplaySettings } from '../hooks/useDisplaySettings';
import { usePerfEvent } from '../hooks/usePerfEvent';
import type { SceneState } from '../types';

// 分布图的非线性映射：水平面上的点 p ↔ 图上的坐标 uv。
// q = p / (|p| + k)：头顶附近（|p| 小于 k）分到大部分像素，远处（靠近地平线）压缩，图的边缘对应无穷远
const mappingGlsl = `
uniform float uFocus;
vec2 planeToUv(vec2 p) { return p / (length(p) + uFocus) * 0.5 + 0.5; }
vec2 uvToPlane(vec2 uv) { vec2 q = uv * 2.0 - 1.0; float r = min(length(q), 0.999); return q * (uFocus / (1.0 - r)); }
`;

// 二维值噪声和分形噪声，输出 0~1。哈希不用 sin，坐标很大时也不会失真
const noiseGlsl = `
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float s = 0.0; float a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; }
  return s / 0.9375;
}
`;

// ---------- 1. 极光分布图 ----------
const mapVertex = `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// 光弧用噪声场的等值线生成：等值线天然弯曲、绵延、曲折，经过域扭曲后还会大幅弯折、卷曲。
// 光弧的宽度按平面上的距离计算（|n - 等值| / |∇n|），而不是按噪声值的差：
// 按噪声值的差计算时，噪声的值大多集中在等值附近，光弧会盖住大半个天空；
// 按平面距离计算后，光弧的宽度固定，多少由噪声的频率（arcScale，决定等值线之间的间距）和暗区比例（coverage）决定
const mapFragment = `
uniform float uTime; uniform float uSpeed; uniform float uRaySpeed;
uniform float uArcScale; uniform float uArcStretch; uniform float uWarp; uniform float uWarpScale;
uniform float uWidth; uniform float uSecondary; uniform float uRayScale; uniform float uCoverage;
varying vec2 vUv;
${mappingGlsl}
${noiseGlsl}
void main() {
  vec2 p = uvToPlane(vUv);
  float t = uTime * uSpeed;
  // 光弧大致沿东西方向（x）延伸：x 方向压缩后，噪声的等值线在 x 方向拉长
  vec2 a = vec2(p.x * uArcStretch, p.y);
  // 域扭曲：用两组低频噪声把坐标扭一下，光弧因此大幅弯折、卷曲，像真实极光的褶皱和涡旋
  vec2 w = vec2(fbm(a * uWarpScale + vec2(t * 0.3, 0.0)), fbm(a * uWarpScale + vec2(5.2, 1.3) - t * 0.2));
  vec2 b = a + (w - 0.5) * uWarp;
  float n = fbm(b * uArcScale + vec2(0.0, t * 0.15));
  // 噪声在平面上的梯度：分布图逐像素渲染，用相邻像素之差（dFdx / dFdy）除以相邻像素在平面上的距离
  float texelToPlane = 0.5 * (length(dFdx(p)) + length(dFdy(p)));
  float grad = max(length(vec2(dFdx(n), dFdy(n))) / max(texelToPlane, 1e-6), 1e-4);
  // 到等值线的平面距离：主光弧在 0.5，次一级的光弧在 0.62（出现得少、更暗）
  float d1 = abs(n - 0.5) / grad;
  float d2 = abs(n - 0.62) / grad;
  // 宽度沿光弧变化：有的地方宽而散，有的地方窄而亮
  float width = uWidth * (0.6 + 0.8 * vnoise(b * 0.8 + t));
  float arcs = exp(-(d1 * d1) / (width * width)) + uSecondary * exp(-(d2 * d2) / (width * width * 0.6));
  // 竖直光线：平面上的细噪声，随时间移动、闪动。光幕很薄，沿光幕看过去亮度起伏，
  // 同一水平位置在各个高度亮度相同，从侧面看就是一道道竖直的光线
  float rays = vnoise(p * uRayScale + vec2(-uTime * uRaySpeed, uTime * uRaySpeed * 0.3));
  rays = 0.35 + 0.65 * rays * rays;
  // 明暗分区：大尺度的低频噪声让一部分天空的光弧亮、一部分暗，光弧断断续续，不会铺满天空
  // （变量名不用 patch：它是 GLSL ES 3.00 的保留字）
  float lit = smoothstep(uCoverage, uCoverage + 0.25, fbm(p * 0.12 + vec2(t * 0.05, -t * 0.03)));
  // 下边缘高度的起伏：光幕底部不是一条水平线
  float edge = fbm(b * 1.5 + t * 0.4);
  // 弥散光：光弧周围更宽、更淡的一层光
  float haze = exp(-(d1 * d1) / (width * width * 16.0)) * lit;
  gl_FragColor = vec4(min(arcs * rays * lit, 1.5), edge, haze, 1.0);
}`;

// ---------- 2. 天空 ----------
const skyVertex = `
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const skyFragment = `
uniform sampler2D uMap; uniform float uOpacity;
uniform float uThickness; uniform float uMaxPath; uniform float uHorizonFade;
uniform float uEdgeSharpness; uniform float uEdgeVariation; uniform float uFalloff;
uniform vec3 uEdgeColor; uniform vec3 uBodyColor; uniform vec3 uTopColor; uniform vec3 uHazeColor;
uniform float uSaturation; uniform float uIntensity; uniform float uMax; uniform float uMaxChannel;
varying vec3 vWorld;
${mappingGlsl}
// 交错梯度噪声：每个像素的取样起点错开一点，把取样间隔造成的分层打散成细颗粒
float ign(vec2 c) { return fract(52.9829189 * fract(dot(c, vec2(0.06711056, 0.00583715)))); }
void main() {
  // 视线方向：从镜头出发。只按方向计算，极光像在无穷远处，镜头移动时没有视差
  vec3 dir = normalize(vWorld - cameraPosition);
  // 地平线以下没有极光。直接返回黑色（叠加混合下黑色不改变画面）
  if (dir.y < 0.01) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  float invY = 1.0 / dir.y;
  float jitter = ign(gl_FragCoord.xy);
  vec3 sum = vec3(0.0);
  for (int i = 0; i < STEPS; i++) {
    // h：在极光层中的高度（0 下边缘所在的高度，1 顶部）
    float h = (float(i) + jitter) / float(STEPS);
    float alt = 1.0 + h * uThickness;
    // 视线与这个高度的水平面的交点
    vec2 p = dir.xz * (alt * invY);
    vec4 m = texture2D(uMap, planeToUv(p));
    // 竖直方向的亮度：下边缘（高度随 m.g 起伏）以下没有光；下边缘清晰、最亮，向上按指数变淡；顶部柔化
    float above = h - m.g * uEdgeVariation;
    float profile = smoothstep(0.0, uEdgeSharpness, above) * exp(-max(above, 0.0) * uFalloff) * (1.0 - smoothstep(0.85, 1.0, h));
    // 颜色随离下边缘的高度变化：下边缘淡青白 → 光幕青绿 → 上部淡紫
    vec3 color = mix(uEdgeColor, uBodyColor, smoothstep(0.0, 0.12, above));
    color = mix(color, uTopColor, smoothstep(0.25, 0.75, above));
    // 弥散光衰减得更慢，颜色偏蓝
    float hazeProfile = smoothstep(0.0, 0.1, above) * exp(-max(above, 0.0) * uFalloff * 0.5);
    sum += color * (m.r * profile) + uHazeColor * (m.b * hazeProfile * 0.4);
  }
  // 每次取样代表的路程：视线越斜，穿过极光层的路程越长（地平线附近更密、更亮），最多按 uMaxPath 倍计
  float path = min(invY, uMaxPath) * uThickness / float(STEPS);
  // 地平线附近淡出：被大气遮挡，也被透视压得过密
  float horizon = smoothstep(0.01, uHorizonFade, dir.y);
  vec3 outColor = sum * path * horizon * uIntensity * uOpacity;
  // 饱和度：稍微向灰度收一点，绿色柔和、不刺眼
  float lum = dot(outColor, vec3(0.2126, 0.7152, 0.0722));
  outColor = max(mix(vec3(lum), outColor, uSaturation), vec3(0.0));
  // 亮度限制：整体缩放，保持色相。两个上限取较小者：
  //   uMax：亮度上限，保证低于 Bloom 阈值
  //   uMaxChannel：单个颜色通道的上限，紫色、蓝色亮度权重低，只按亮度限制时会比绿色浓得多
  lum = dot(outColor, vec3(0.2126, 0.7152, 0.0722));
  float peak = max(max(outColor.r, outColor.g), outColor.b);
  float scale = min(1.0, min(uMax / max(lum, 1e-5), uMaxChannel / max(peak, 1e-5)));
  gl_FragColor = vec4(outColor * scale, 1.0);
}`;

type QualityPreset = { steps: number; mapSize: number; mapInterval: number };

// 画质由用户在设置弹窗中选择（lib/displaySettings.ts）。不显示时不创建任何资源；
// 切换画质时以 key 重新挂载 AuroraSky，旧的分布图、材质随卸载释放，新的从淡入开始
export const Aurora = ({ state }: { state: SceneState }) => {
  const quality = useDisplaySettings().aurora;
  usePerfEvent(`极光：画质 ${quality}`);
  if (quality === 'off') return null;
  return <AuroraSky key={quality} state={state} preset={CONFIG.aurora.quality[quality]} />;
};

const AuroraSky = ({ state, preset }: { state: SceneState; preset: QualityPreset }) => {
  const gl = useThree(s => s.gl);
  const opacity = useRef(0);
  const frame = useRef(0);

  const parts = useMemo(() => {
    const cfg = CONFIG.aurora;

    // 极光分布图：单独的场景，一个铺满画面的平面，用正交相机渲染到 renderTarget
    const renderTarget = new THREE.WebGLRenderTarget(preset.mapSize, preset.mapSize, {
      type: THREE.HalfFloatType, // 半精度浮点：暗处的渐变不会出现色阶
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping,
      depthBuffer: false, generateMipmaps: false,
    });
    const mapMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 }, uFocus: { value: cfg.mapFocus },
        uSpeed: { value: cfg.speed }, uRaySpeed: { value: cfg.raySpeed },
        uArcScale: { value: cfg.arcScale }, uArcStretch: { value: cfg.arcStretch },
        uWarp: { value: cfg.warp }, uWarpScale: { value: cfg.warpScale },
        uWidth: { value: cfg.width }, uSecondary: { value: cfg.secondary },
        uRayScale: { value: cfg.rayScale }, uCoverage: { value: cfg.coverage },
      },
      vertexShader: mapVertex,
      fragmentShader: mapFragment,
      depthTest: false, depthWrite: false,
    });
    const mapGeometry = new THREE.PlaneGeometry(2, 2);
    const mapScene = new THREE.Scene();
    const mapQuad = new THREE.Mesh(mapGeometry, mapMaterial);
    mapQuad.frustumCulled = false;
    mapScene.add(mapQuad);
    const mapCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    // 天空：包住整个场景的大球，从内侧看
    const skyGeometry = new THREE.SphereGeometry(cfg.domeRadius, 48, 24);
    const skyMaterial = new THREE.ShaderMaterial({
      defines: { STEPS: Math.max(4, Math.round(preset.steps)) },
      uniforms: {
        uMap: { value: renderTarget.texture }, uOpacity: { value: 0 }, uFocus: { value: cfg.mapFocus },
        uThickness: { value: cfg.thickness }, uMaxPath: { value: cfg.maxPath }, uHorizonFade: { value: cfg.horizonFade },
        uEdgeSharpness: { value: cfg.edgeSharpness }, uEdgeVariation: { value: cfg.edgeVariation }, uFalloff: { value: cfg.falloff },
        uEdgeColor: { value: new THREE.Color(cfg.colors.edge) },
        uBodyColor: { value: new THREE.Color(cfg.colors.body) },
        uTopColor: { value: new THREE.Color(cfg.colors.top) },
        uHazeColor: { value: new THREE.Color(cfg.colors.haze) },
        uSaturation: { value: cfg.saturation }, uIntensity: { value: cfg.intensity },
        uMax: { value: cfg.maxBrightness }, uMaxChannel: { value: cfg.maxChannel },
      },
      vertexShader: skyVertex,
      fragmentShader: skyFragment,
      transparent: true,
      blending: THREE.AdditiveBlending, // 只把背后调亮，星星能从极光里透出来
      depthWrite: false,                // 不挡住任何东西
      depthTest: true,                  // 树会挡住极光
      side: THREE.BackSide,             // 镜头在球内，画内侧面
    });
    const sky = new THREE.Mesh(skyGeometry, skyMaterial);
    sky.visible = false;

    return { renderTarget, mapMaterial, mapGeometry, mapScene, mapCamera, skyGeometry, skyMaterial, sky };
  }, [preset]);

  // 分布图的场景不在 R3F 的场景里，SceneWarmup 预编译不到：挂载时（场景还没开始渲染）先编译一次，
  // 首次聚合时不会因为编译着色器卡一下
  useEffect(() => {
    gl.compile(parts.mapScene, parts.mapCamera);
  }, [gl, parts]);

  useEffect(() => () => {
    parts.renderTarget.dispose();
    parts.mapMaterial.dispose(); parts.mapGeometry.dispose();
    parts.skyMaterial.dispose(); parts.skyGeometry.dispose();
  }, [parts]);

  useFrame((stateObj, delta) => {
    opacity.current = MathUtils.damp(opacity.current, state === 'FORMED' ? 1 : 0, CONFIG.aurora.fadeSpeed, Math.min(delta, 0.1));
    const visible = opacity.current > 0.005; // 完全淡出后不再绘制，也不再更新分布图
    parts.sky.visible = visible;
    if (!visible) { frame.current = 0; return; }
    parts.skyMaterial.uniforms.uOpacity.value = opacity.current;

    // 每隔 mapInterval 帧更新一次分布图；刚出现时（frame 为 0）立即更新
    if (frame.current % Math.max(1, preset.mapInterval) === 0) {
      parts.mapMaterial.uniforms.uTime.value = stateObj.clock.elapsedTime;
      const previous = gl.getRenderTarget();
      gl.setRenderTarget(parts.renderTarget);
      gl.render(parts.mapScene, parts.mapCamera);
      gl.setRenderTarget(previous);
    }
    frame.current++;
  });

  return <primitive object={parts.sky} />;
};

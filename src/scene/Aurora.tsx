// 极光：围绕树的一圈环形光幕，只在树聚合时出现，散开时淡出。
// 视觉模型：上缘一道清晰的亮带，光幕从亮带向下垂落、逐渐变淡，底部柔和消散；
// 光幕上有一道道随高度弯曲、翻卷、长短不一、成束聚拢的竖条（帘褶），整片光幕蜿蜒起伏；
// 三层半径、高度、图案不同的光幕前后交错，打破单层光幕的整齐感；
// 颜色从底部青绿、中段绿、上缘黄绿到顶部局部紫红。
// 全部在着色器中计算，每帧只更新 uTime 和 uOpacity。叠加混合、不写深度：不遮挡树，星星能透出来。
// 亮度按亮度整体缩放到 maxBrightness 以下（低于 Bloom 阈值），不改变色相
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
// 光幕上横向位置 u（0~1 绕一圈）对应的单位圆坐标：噪声按圆周取样，首尾相接处没有接缝
vec2 ringAt(float u) { float a = u * 6.2831853; return vec2(cos(a), sin(a)); }
`;

// 顶点：沿径向（离开树的水平方向）前后摆动，幅度单位为世界坐标，与光幕半径无关。
//   低频大褶皱：整片光幕缓慢起伏，形成几道大的弯折
//   高频小褶皱：相位随高度错开，同一列上下摆动不一致，形成翻卷
//   越往上摆动越大，底部较稳
const vertexShader = `
uniform float uTime; uniform float uWave; uniform float uWaveSpeed; uniform float uSeed;
varying vec2 vUv;
varying vec3 vPos;
${noiseGlsl}
void main() {
  vUv = uv;
  vec3 radial = normalize(vec3(position.x, 0.0, position.z));
  vec2 ring = ringAt(uv.x);
  float t = uTime * uWaveSpeed + uSeed; // uSeed：每层光幕的褶皱图案不同
  float big = snoise(vec3(ring * 1.6, t));
  float small = snoise(vec3(ring * 7.0 + uv.y * 1.5, t * 2.3));
  float sway = (big * 0.75 + small * 0.25) * uWave * (0.25 + 0.75 * uv.y);
  vec3 p = position + radial * sway;
  vPos = p;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

// 片元：vUv.y 为光幕内的高度 h（0 底部，1 顶部）
const fragmentShader = `
uniform float uTime; uniform float uOpacity; uniform float uIntensity; uniform float uMax;
uniform float uFalloff; uniform float uEdge; uniform float uCurl;
uniform float uPatchScale; uniform float uCoverage; uniform float uRayScale; uniform float uDrift;
uniform float uWarp; uniform float uSeed;
uniform float uMaxChannel; uniform float uTipAmount; uniform float uSaturation;
uniform vec3 uLow; uniform vec3 uMid; uniform vec3 uHigh; uniform vec3 uTip; uniform vec3 uHaze;
varying vec2 vUv;
varying vec3 vPos;
${noiseGlsl}
void main() {
  float t = uTime * uDrift + uSeed; // uSeed：每层光幕的亮段、帘褶、亮带起伏都不同
  float h = vUv.y;
  // 横向扭曲（域扭曲）：先用低频噪声把横向位置扭一下，再计算下面的图案。
  // 竖条因此成束聚拢、蛇形弯曲、疏密不均，不再等间距排列；扭曲量随高度和时间变化
  float warp = snoise(vec3(ringAt(vUv.x) * 2.2, h * 1.2 + t * 0.6)) * uWarp;
  vec2 ring = ringAt(vUv.x + warp);

  // 亮段：两层噪声（大段 + 碎段）决定一圈中哪里亮，随时间缓慢漂移，边界参差不齐。
  // 直接乘进强度；几乎为 0 时提前返回黑色（叠加混合下黑色不改变画面），省去后面的噪声计算，不用 discard
  float patchNoise = snoise(vec3(ring * uPatchScale, t)) * 0.7 + snoise(vec3(ring * uPatchScale * 2.7, t * 1.7)) * 0.3;
  float patches = smoothstep(uCoverage, uCoverage + 0.35, patchNoise * 0.5 + 0.5);
  if (patches < 0.002) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }

  // 上缘亮带的高度：大起伏 + 小起伏，亮带忽高忽低、有折角，不是一条平滑的波浪线
  float topEdge = uEdge + snoise(vec3(ring * 2.5, t * 1.3)) * 0.09 + snoise(vec3(ring * 9.0, t * 2.1)) * 0.04;
  float d = topEdge - h; // 大于 0 在亮带下方，小于 0 在亮带上方

  // 帘褶：两种粗细的竖条叠加，高度都参与噪声相位（且方向相反），竖条随高度弯曲、交叉、翻卷；
  // 提高对比度（pow 2.2），亮的竖条更亮、暗的更暗，形成粗细不一的光束
  float f1 = snoise(vec3(ring * uRayScale + h * uCurl, t * 1.6));
  float f2 = snoise(vec3(ring * uRayScale * 2.7 - h * uCurl * 1.7, t * 2.4));
  // 先限制在 0~1：simplex 噪声偶尔略超出 ±1，folds 会变成很小的负数，而 pow 的底数为负时结果未定义，
  // 多数显卡返回 NaN。NaN 像素在屏幕上是纯黑，经过 Bloom 的多级模糊还会扩散成大块黑斑
  float folds = clamp(0.5 + 0.5 * (0.65 * f1 + 0.35 * f2), 0.0, 1.0);
  folds = 0.2 + 0.8 * pow(folds, 2.2);
  // 光束成团：更低频的噪声让一部分竖条整体更亮，亮度不均匀
  float clump = 0.6 + 0.4 * snoise(vec3(ring * uRayScale * 0.15, t * 0.9));
  // 长短不一：另一层低频噪声改变每段帘子向下垂落的长度（衰减快慢）
  float rayLength = smoothstep(0.2, 0.8, snoise(vec3(ring * uRayScale * 0.35, t * 0.8)) * 0.5 + 0.5);
  float falloff = uFalloff * mix(1.8, 0.6, rayLength);

  // 上亮下垂：亮带以下按指数向下衰减；亮带以上快速柔化
  float hang = d >= 0.0 ? exp(-d * falloff) : 1.0 - smoothstep(0.0, 0.18, -d);
  // 上缘亮带：贴着 topEdge 的一道窄而亮的带子，亮度也随帘褶起伏
  float band = exp(-d * d / 0.0012) * (0.5 + 0.5 * folds);
  // 底部柔和消散、顶部柔化，几何体的上下边都看不到硬边
  float bottomFade = smoothstep(0.0, 0.22, h);
  float topFade = 1.0 - smoothstep(0.92, 1.0, h);
  // 体积感：越靠近上缘光幕越"厚"，越往下越薄、越透
  float thickness = mix(0.55, 1.0, smoothstep(0.0, topEdge, h));

  // 颜色四段：底部蓝 → 中段青绿 → 上缘亮带淡青白 → 亮带以上局部淡紫。按到上缘的相对高度过渡，并加少量噪声轻微调色。
  // 淡紫从亮带上方一段距离才开始（k > 1.05），只出现在已经变暗的柔化区，不与最亮的亮带混色
  // （绿色和紫色在亮处混合会变成灰蓝、灰紫，显得阴森）；只在部分区段出现（tipMask），强度由 uTipAmount 控制
  float k = h / max(topEdge, 1e-3) + snoise(vec3(ring * 2.0, h * 2.0 + t)) * 0.06;
  vec3 color = uLow;
  color = mix(color, uMid, smoothstep(0.15, 0.55, k));
  color = mix(color, uHigh, smoothstep(0.75, 1.0, k));
  float tipMask = smoothstep(0.45, 0.85, snoise(vec3(ring * 1.2, t * 0.7)) * 0.5 + 0.5);
  color = mix(color, uTip, smoothstep(1.05, 1.3, k) * tipMask * uTipAmount);
  // 饱和度：稍微向灰度收一点，避免荧光色那种刺眼、发"毒"的绿
  color = mix(vec3(dot(color, vec3(0.2126, 0.7152, 0.0722))), color, uSaturation);

  // 弥散光：竖条之间一层没有条纹的淡光，衰减更慢，光幕不会只剩一根根光柱。
  // 弥散光用偏蓝的颜色（uHaze），绿色的光束浮在一层蓝色的光晕上，像真实极光照片里绿光周围的蓝色天光；
  // 只有绿色、周围一片漆黑时，看起来像夜视仪或荧光，显得阴森
  float diffuse = (d >= 0.0 ? exp(-d * falloff * 0.5) : hang) * 0.3;
  vec3 hazeColor = mix(uHaze, color, 0.25);

  float envelope = bottomFade * topFade * thickness * patches * uIntensity * uOpacity;
  vec3 outColor = (color * (hang * folds * clump + band * 0.8) + hazeColor * diffuse * clump) * envelope;
  // 亮度限制：整体缩放，保持色相（逐通道截断会让绿色偏黄、紫色偏蓝）。两个上限取较小者：
  //   uMax：亮度上限，保证低于 Bloom 阈值
  //   uMaxChannel：单个颜色通道的上限。紫色、蓝色的亮度权重低，只按亮度限制时它们能比绿色"浓"好几倍，
  //   出现一团刺眼的紫光；加上这一条后，紫色不会比绿色更显眼
  float lum = dot(outColor, vec3(0.2126, 0.7152, 0.0722));
  float peak = max(max(outColor.r, outColor.g), outColor.b);
  float scale = min(1.0, min(uMax / max(lum, 1e-5), uMaxChannel / max(peak, 1e-5)));
  gl_FragColor = vec4(outColor * scale, 1.0);
}`;

export const Aurora = ({ state }: { state: SceneState }) => {
  const opacity = useRef(0);

  const parts = useMemo(() => {
    const cfg = CONFIG.aurora;
    // 无顶无底的圆柱侧面：uv.x 绕一圈 0~1，uv.y 从底部 0 到顶部 1。几何体以 y = 0 为中心，
    // 各层光幕共用，用 mesh 的缩放和位置得到不同的半径、高度
    const geometry = new THREE.CylinderGeometry(cfg.radius, cfg.radius, cfg.height, cfg.segments, 12, true);
    // 每帧变化的 uniform 由各层共用同一个对象，每帧只需更新这两个值
    const shared = { uTime: { value: 0 }, uOpacity: { value: 0 } };
    const totalGain = cfg.layers.reduce((s, l) => s + l.gain, 0);

    const meshes = cfg.layers.map(layer => {
      const material = new THREE.ShaderMaterial({
        uniforms: {
          ...shared,
          uSeed: { value: layer.seed },
          uWave: { value: cfg.wave }, uWaveSpeed: { value: cfg.waveSpeed }, uWarp: { value: cfg.warp },
          uIntensity: { value: cfg.intensity * layer.gain },
          // 亮度上限按 gain 分给各层，几层重叠处的总亮度也不超过 maxBrightness（低于 Bloom 阈值）
          uMax: { value: cfg.maxBrightness * layer.gain / totalGain },
          uMaxChannel: { value: cfg.maxChannel * layer.gain / totalGain },
          uTipAmount: { value: cfg.tipAmount }, uSaturation: { value: cfg.saturation },
          uFalloff: { value: cfg.falloff }, uEdge: { value: cfg.edge }, uCurl: { value: cfg.curl },
          uPatchScale: { value: cfg.patchScale }, uCoverage: { value: cfg.coverage },
          uRayScale: { value: cfg.rayScale }, uDrift: { value: cfg.drift },
          uLow: { value: new THREE.Color(cfg.colors.low) },
          uMid: { value: new THREE.Color(cfg.colors.mid) },
          uHigh: { value: new THREE.Color(cfg.colors.high) },
          uTip: { value: new THREE.Color(cfg.colors.tip) },
          uHaze: { value: new THREE.Color(cfg.colors.haze) },
        },
        vertexShader,
        fragmentShader,
        transparent: true,
        blending: THREE.AdditiveBlending, // 只把背后调亮，星星能从极光里透出来
        depthWrite: false,                // 不挡住任何东西
        depthTest: true,                  // 树会挡住极光
        side: THREE.DoubleSide,           // 镜头在圆柱内部，看到的是内侧面
      });
      const m = new THREE.Mesh(geometry, material);
      const height = cfg.height * layer.height;
      m.scale.set(layer.radius, layer.height, layer.radius);
      m.position.y = cfg.bottom + layer.bottom + height / 2;
      m.frustumCulled = false; // 顶点在着色器中摆动，几何体自带的包围球不准确
      m.visible = false;
      return m;
    });
    return { geometry, meshes, shared };
  }, []);

  useEffect(() => () => {
    parts.geometry.dispose();
    parts.meshes.forEach(m => (m.material as THREE.Material).dispose());
  }, [parts]);

  useFrame((stateObj, delta) => {
    opacity.current = MathUtils.damp(opacity.current, state === 'FORMED' ? 1 : 0, CONFIG.aurora.fadeSpeed, Math.min(delta, 0.1));
    const visible = opacity.current > 0.005; // 完全淡出后不再绘制
    for (const m of parts.meshes) m.visible = visible;
    if (!visible) return;
    parts.shared.uTime.value = stateObj.clock.elapsedTime;
    parts.shared.uOpacity.value = opacity.current;
  });

  return (
    <>
      {parts.meshes.map((m, i) => <primitive key={i} object={m} />)}
    </>
  );
};

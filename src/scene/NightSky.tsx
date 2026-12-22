// 夜空背景：包住整个场景的大球（从内侧看），颜色从地平线的深蓝渐变到天顶的近黑色，地平线以下逐渐压暗。
// 极光、星星都画在这层底色之上，绿色的光嵌在蓝色的夜空里，不再像浮在一片漆黑中的荧光。
// 颜色固定，不随时间变化，没有逐帧更新；不写深度，不遮挡任何东西
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { CONFIG } from '../config';

const vertexShader = `
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const fragmentShader = `
uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uNadir;
uniform float uGlowHeight; uniform float uDither;
varying vec3 vWorld;
// 屏幕坐标的伪随机数，用于抖动
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void main() {
  // 视线方向从镜头出发：地平线就是镜头所在的高度（视线水平的方向），与极光（Aurora.tsx）一致
  float y = normalize(vWorld - cameraPosition).y;
  // 地平线以上：地平线最亮，往天顶逐渐变暗（uGlowHeight 为地平线光晕的高度）
  vec3 color = mix(uHorizon, uZenith, pow(smoothstep(0.0, uGlowHeight, y), 0.7));
  // 地平线以下：逐渐压暗，看不到明显的分界线
  color = mix(uNadir, color, smoothstep(-0.35, 0.02, y));
  // 抖动：很暗的渐变在屏幕上会出现一圈圈色带，加一点极小的随机起伏把色带打散
  color += (hash12(gl_FragCoord.xy) - 0.5) * uDither;
  gl_FragColor = vec4(max(color, vec3(0.0)), 1.0);
}`;

export const NightSky = () => {
  const mesh = useMemo(() => {
    const s = CONFIG.sky;
    const geometry = new THREE.SphereGeometry(s.radius, 48, 24);
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uZenith: { value: new THREE.Color(s.zenith) },
        uHorizon: { value: new THREE.Color(s.horizon) },
        uNadir: { value: new THREE.Color(s.nadir) },
        uGlowHeight: { value: s.glowHeight },
        uDither: { value: s.dither },
      },
      vertexShader,
      fragmentShader,
      side: THREE.BackSide, // 镜头在球内，画内侧面
      depthWrite: false,    // 只作底色，不挡住星星、极光和树
    });
    return new THREE.Mesh(geometry, material);
  }, []);

  useEffect(() => () => {
    mesh.geometry.dispose();
    (mesh.material as THREE.Material).dispose();
  }, [mesh]);

  return <primitive object={mesh} />;
};

// 彩灯：聚合成树时闪烁发光，散开时熄灭
// 400 个彩灯合并为一个 InstancedMesh，一次绘制命令画完；闪烁在着色器中计算，CPU 每帧只更新位置
import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { CONFIG } from '../config';
import { createInstancedMesh } from '../lib/instancedMaterial';
import { getTreeSurfacePosition, pick, randomInCube } from '../lib/treeShape';
import type { SceneState } from '../types';

const LIGHT_SCALE = 0.15;      // 彩灯大小（球体半径 0.8 × 该值）
const MOVE_SPEED = 2.0;        // 聚合 / 散开时飞向目标位置的速度
const SETTLED_DIST_SQ = 1e-6;  // 所有彩灯离目标都小于该距离的平方时，不再更新位置

// 彩灯材质：自发光 = 实例颜色 × 亮度，亮度在 3~7 之间按各自的速度和相位起伏（与原来逐个设置 emissiveIntensity 相同）；
// uOn 为 0 时熄灭（散开状态）
const createLightMaterial = () => {
  const uniforms = { uTime: { value: 0 }, uOn: { value: 0 } };
  const material = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 1, toneMapped: false });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aTwinkle;\nvarying vec2 vTwinkle;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vTwinkle = aTwinkle;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uOn;\nvarying vec2 vTwinkle;')
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n  totalEmissiveRadiance *= vColor * (uOn * (3.0 + 4.0 * (sin(uTime * vTwinkle.x + vTwinkle.y) + 1.0) * 0.5));',
      );
  };
  return { material, uniforms };
};

export const FairyLights = ({ state }: { state: SceneState }) => {
  const count = CONFIG.counts.lights;

  const data = useMemo(() => {
    return new Array(count).fill(0).map(() => {
      const chaosPos = randomInCube(60);
      const targetPos = getTreeSurfacePosition(1, 0.3);
      const color = pick(CONFIG.colors.lights);
      const speed = 2 + Math.random() * 3;
      return { chaosPos, targetPos, color, speed, currentPos: chaosPos.clone(), timeOffset: Math.random() * 100 };
    });
  }, [count]);

  const lights = useMemo(() => {
    const geometry = new THREE.SphereGeometry(0.8, 8, 8);
    // 每个彩灯的闪烁速度和相位
    const twinkle = new Float32Array(count * 2);
    data.forEach((d, i) => { twinkle[i * 2] = d.speed; twinkle[i * 2 + 1] = d.timeOffset; });
    geometry.setAttribute('aTwinkle', new THREE.InstancedBufferAttribute(twinkle, 2));
    const { material, uniforms } = createLightMaterial();
    const mesh = createInstancedMesh(geometry, material, count);
    const color = new THREE.Color();
    const matrix = new THREE.Matrix4().makeScale(LIGHT_SCALE, LIGHT_SCALE, LIGHT_SCALE);
    data.forEach((d, i) => {
      mesh.setColorAt(i, color.set(d.color));
      matrix.setPosition(d.currentPos);
      mesh.setMatrixAt(i, matrix);
    });
    return { mesh, geometry, material, uniforms, matrix };
  }, [count, data]);
  useEffect(() => () => { lights.geometry.dispose(); lights.material.dispose(); lights.mesh.dispose(); }, [lights]);

  useFrame((stateObj, delta) => {
    const isFormed = state === 'FORMED';
    lights.uniforms.uTime.value = stateObj.clock.elapsedTime;
    lights.uniforms.uOn.value = isFormed ? 1 : 0;

    const k = Math.min(1, delta * MOVE_SPEED);
    const { mesh, matrix } = lights;
    let moving = false;
    for (let i = 0; i < data.length; i++) {
      const d = data[i];
      const target = isFormed ? d.targetPos : d.chaosPos;
      if (d.currentPos.distanceToSquared(target) < SETTLED_DIST_SQ) continue;
      moving = true;
      d.currentPos.lerp(target, k);
      matrix.setPosition(d.currentPos);
      mesh.setMatrixAt(i, matrix);
    }
    if (moving) mesh.instanceMatrix.needsUpdate = true;
  });

  return <primitive object={lights.mesh} />;
};

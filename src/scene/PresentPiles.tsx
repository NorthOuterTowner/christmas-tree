// 树底的礼物堆：几堆大小不一的礼物盒，大的在下、小的叠在上面，位置固定（CONFIG.presents）。
// 聚合时落在树底；散开时和其他装饰一样飞到空中翻滚。
// 盒体和丝带各合并为一个 InstancedMesh，颜色用实例颜色区分，共 2 次绘制命令
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { CONFIG } from '../config';
import { createInstancedMesh, tintEmissiveByInstanceColor } from '../lib/instancedMaterial';
import { createGiftGeometries } from '../lib/ornamentGeometry';
import { randomEuler, randomInCube } from '../lib/treeShape';
import type { SceneState } from '../types';

const GIFT_SIZE = 0.8; // createGiftGeometries 中盒体的边长，按它换算每个礼物盒的缩放

type Present = {
  homePos: THREE.Vector3; homeQuat: THREE.Quaternion; scale: THREE.Vector3;
  chaosPos: THREE.Vector3; currentPos: THREE.Vector3;
  rotation: THREE.Euler; quaternion: THREE.Quaternion;
  rotationSpeed: { x: number; y: number; z: number };
  color: string;
};

// 按配置算出每个礼物盒在树底的位置：放在地上的底面贴地，叠放的底面贴着下面那个盒子的顶面
const createPresents = (): Present[] => {
  const { floorY, piles } = CONFIG.presents;
  const { giftColors } = CONFIG.colors;
  const presents: Present[] = [];
  for (const pile of piles) {
    const centers: number[] = []; // 这一堆中每个盒子中心的高度
    pile.boxes.forEach((box, i) => {
      const [w, h, d] = box.size;
      const below = box.on !== undefined && box.on < i ? box.on : -1;
      const bottom = below >= 0 ? centers[below] + pile.boxes[below].size[1] / 2 : floorY;
      const y = bottom + h / 2;
      centers.push(y);
      const chaosPos = randomInCube(60);
      const rotation = randomEuler();
      presents.push({
        homePos: new THREE.Vector3(pile.x + box.dx, y, pile.z + box.dz),
        homeQuat: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), box.yaw),
        scale: new THREE.Vector3(w / GIFT_SIZE, h / GIFT_SIZE, d / GIFT_SIZE),
        chaosPos, currentPos: chaosPos.clone(),
        rotation, quaternion: new THREE.Quaternion().setFromEuler(rotation),
        rotationSpeed: { x: (Math.random() - 0.5) * 1.2, y: (Math.random() - 0.5) * 1.2, z: (Math.random() - 0.5) * 1.2 },
        color: giftColors[box.color % giftColors.length],
      });
    });
  }
  return presents;
};

export const PresentPiles = ({ state }: { state: SceneState }) => {
  const presents = useMemo(createPresents, []);

  const parts = useMemo(() => {
    const { gold, red } = CONFIG.colors;
    const gift = createGiftGeometries();
    // 与 ChristmasElements.tsx 的礼物盒相同：哑光包装纸 + 金属丝带，金色礼物盒配红丝带
    const tinted = (roughness: number, metalness: number, emissiveIntensity: number) =>
      tintEmissiveByInstanceColor(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness, metalness, emissive: '#ffffff', emissiveIntensity }));
    const boxMaterial = tinted(0.55, 0.1, 0.2);
    const ribbonMaterial = tinted(0.25, 0.85, 0.3);
    const box = createInstancedMesh(gift.box, boxMaterial, presents.length);
    const ribbon = createInstancedMesh(gift.ribbon, ribbonMaterial, presents.length);
    const color = new THREE.Color();
    presents.forEach((p, i) => {
      box.setColorAt(i, color.set(p.color));
      ribbon.setColorAt(i, color.set(p.color === gold ? red : gold));
    });
    return { gift, boxMaterial, ribbonMaterial, box, ribbon };
  }, [presents]);

  useEffect(() => () => {
    parts.box.dispose(); parts.ribbon.dispose();
    parts.gift.box.dispose(); parts.gift.ribbon.dispose();
    parts.boxMaterial.dispose(); parts.ribbonMaterial.dispose();
  }, [parts]);

  const matrix = useMemo(() => new THREE.Matrix4(), []);
  const wasFormed = useRef(false);

  useFrame((_, delta) => {
    const isFormed = state === 'FORMED';
    const dt = Math.min(delta, 0.1);
    const k = Math.min(1, dt * CONFIG.presents.flySpeed);
    const settle = Math.min(1, dt * CONFIG.decorations.settleSpeed);
    // 从聚合转为散开：从放在地上的姿态接着翻滚
    if (wasFormed.current && !isFormed) presents.forEach(p => p.rotation.setFromQuaternion(p.quaternion));
    wasFormed.current = isFormed;

    presents.forEach((p, i) => {
      p.currentPos.lerp(isFormed ? p.homePos : p.chaosPos, k);
      if (isFormed) {
        p.quaternion.slerp(p.homeQuat, settle);
      } else {
        p.rotation.x += dt * p.rotationSpeed.x; p.rotation.y += dt * p.rotationSpeed.y; p.rotation.z += dt * p.rotationSpeed.z;
        p.quaternion.setFromEuler(p.rotation);
      }
      matrix.compose(p.currentPos, p.quaternion, p.scale);
      parts.box.setMatrixAt(i, matrix);
      parts.ribbon.setMatrixAt(i, matrix);
    });
    parts.box.instanceMatrix.needsUpdate = true;
    parts.ribbon.instanceMatrix.needsUpdate = true;
  });

  return (
    <>
      <primitive object={parts.box} />
      <primitive object={parts.ribbon} />
    </>
  );
};

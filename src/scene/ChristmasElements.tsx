// 圣诞装饰：礼物盒（带丝带和蝴蝶结）、彩球（带挂扣）、糖果棒（带弯钩和红白条纹）
// 散开时在空中翻滚；聚合后停止翻滚，竖直挂在树上
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { CONFIG } from '../config';
import { createBaubleGeometries, createCandyStripeTexture, createCaneGeometry, createGiftGeometries } from '../lib/ornamentGeometry';
import { getTreeSurfacePosition, randomEuler, randomInCube } from '../lib/treeShape';
import type { SceneState } from '../types';

type Kind = 'gift' | 'bauble' | 'cane';
const KINDS: Kind[] = ['gift', 'bauble', 'cane'];

// 几何体、贴图和材质只创建一份，所有装饰共用
const createAssets = () => {
  const { giftColors, gold, red, white } = CONFIG.colors;
  const gift = createGiftGeometries();
  const bauble = createBaubleGeometries();
  const cane = createCaneGeometry();
  const stripe = createCandyStripeTexture();

  const metal = (color: string, roughness: number, emissiveIntensity: number) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.85, emissive: color, emissiveIntensity });

  return {
    gift, bauble, cane, stripe,
    // 礼物盒：哑光包装纸
    boxMaterials: giftColors.map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, metalness: 0.1, emissive: c, emissiveIntensity: 0.2 })),
    ribbonGold: metal(gold, 0.25, 0.3),
    ribbonRed: metal(red, 0.25, 0.3),  // 金色礼物盒配红丝带
    // 彩球：高金属度、低粗糙度，表面能映出环境贴图的反光
    baubleMaterials: giftColors.map(c => metal(c, 0.15, 0.25)),
    capMaterial: metal(gold, 0.3, 0.2),
    caneMaterial: new THREE.MeshStandardMaterial({ map: stripe, roughness: 0.35, metalness: 0, emissive: white, emissiveMap: stripe, emissiveIntensity: 0.2 }),
  };
};

type Assets = ReturnType<typeof createAssets>;

const disposeAssets = (a: Assets) => {
  [a.gift.box, a.gift.ribbon, a.bauble.ball, a.bauble.cap, a.cane].forEach(g => g.dispose());
  [...a.boxMaterials, ...a.baubleMaterials, a.ribbonGold, a.ribbonRed, a.capMaterial, a.caneMaterial].forEach(m => m.dispose());
  a.stripe.dispose();
};

export const ChristmasElements = ({ state }: { state: SceneState }) => {
  const count = CONFIG.counts.elements;
  const groupRef = useRef<THREE.Group>(null);
  const assets = useMemo(createAssets, []);
  useEffect(() => () => disposeAssets(assets), [assets]);

  const data = useMemo(() => {
    const { giftColors } = CONFIG.colors;
    return new Array(count).fill(0).map(() => {
      const chaosPos = randomInCube(60);
      const targetPos = getTreeSurfacePosition(0.95, 0);

      const kind = KINDS[Math.floor(Math.random() * KINDS.length)];
      const colorIndex = Math.floor(Math.random() * giftColors.length);
      const scale = kind === 'gift' ? 0.8 + Math.random() * 0.4
        : kind === 'bauble' ? 0.6 + Math.random() * 0.4
        : 0.7 + Math.random() * 0.3;

      // 挂在树上的姿态：竖直向上、随机朝向；糖果棒略微倾斜，看起来更自然
      const tilt = kind === 'cane' ? (Math.random() - 0.5) * 0.6 : 0;
      const hangQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.random() * Math.PI * 2, tilt));

      const rotationSpeed = { x: (Math.random()-0.5)*2.0, y: (Math.random()-0.5)*2.0, z: (Math.random()-0.5)*2.0 };
      return { kind, colorIndex, chaosPos, targetPos, scale, currentPos: chaosPos.clone(), chaosRotation: randomEuler(), rotationSpeed, hangQuat };
    });
  }, [count]);

  useFrame((_, delta) => {
    if (!groupRef.current) return;
    const isFormed = state === 'FORMED';
    const settle = Math.min(1, delta * CONFIG.decorations.settleSpeed);
    groupRef.current.children.forEach((child, i) => {
      const objData = data[i];
      const target = isFormed ? objData.targetPos : objData.chaosPos;
      objData.currentPos.lerp(target, delta * 1.5);
      child.position.copy(objData.currentPos);
      if (isFormed) {
        // 聚合：平滑转到挂放姿态后保持静止
        child.quaternion.slerp(objData.hangQuat, settle);
      } else {
        child.rotation.x += delta * objData.rotationSpeed.x; child.rotation.y += delta * objData.rotationSpeed.y; child.rotation.z += delta * objData.rotationSpeed.z;
      }
    });
  });

  const ribbonFor = (colorIndex: number) =>
    CONFIG.colors.giftColors[colorIndex] === CONFIG.colors.gold ? assets.ribbonRed : assets.ribbonGold;

  return (
    <group ref={groupRef}>
      {data.map((obj, i) => (
        <group key={i} scale={[obj.scale, obj.scale, obj.scale]} rotation={obj.chaosRotation}>
          {obj.kind === 'gift' && (
            <>
              <mesh geometry={assets.gift.box} material={assets.boxMaterials[obj.colorIndex]} />
              <mesh geometry={assets.gift.ribbon} material={ribbonFor(obj.colorIndex)} />
            </>
          )}
          {obj.kind === 'bauble' && (
            <>
              <mesh geometry={assets.bauble.ball} material={assets.baubleMaterials[obj.colorIndex]} />
              <mesh geometry={assets.bauble.cap} material={assets.capMaterial} />
            </>
          )}
          {obj.kind === 'cane' && <mesh geometry={assets.cane} material={assets.caneMaterial} />}
        </group>
      ))}
    </group>
  );
};

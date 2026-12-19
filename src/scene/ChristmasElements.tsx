// 圣诞装饰：礼物盒（带丝带和蝴蝶结）、彩球（带挂扣）、糖果棒（带弯钩和红白条纹）
// 散开时在空中翻滚；聚合后停止翻滚，竖直挂在树上
// 合并绘制：每种部件（盒体、丝带、彩球、挂扣、糖果棒）是一个 InstancedMesh，颜色用实例颜色区分，
// 200 个装饰共 5 次绘制命令；CPU 每帧计算各装饰的位置和朝向，写入实例矩阵
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { CONFIG } from '../config';
import { createInstancedMesh, tintEmissiveByInstanceColor } from '../lib/instancedMaterial';
import { createBaubleGeometries, createCandyStripeTexture, createCaneGeometry, createGiftGeometries } from '../lib/ornamentGeometry';
import { getTreeSurfacePosition, randomEuler, randomInCube } from '../lib/treeShape';
import type { SceneState } from '../types';

type Kind = 'gift' | 'bauble' | 'cane';
const KINDS: Kind[] = ['gift', 'bauble', 'cane'];

// 几何体、贴图和材质只创建一份。颜色不同的装饰共用一种材质（白色），颜色由实例颜色提供，
// 自发光也乘上实例颜色，效果与原来"每种颜色一份材质（color = emissive = 该颜色）"相同
const createAssets = () => {
  const { white } = CONFIG.colors;
  const gift = createGiftGeometries();
  const bauble = createBaubleGeometries();
  const cane = createCaneGeometry();
  const stripe = createCandyStripeTexture();

  const tinted = (roughness: number, metalness: number, emissiveIntensity: number) =>
    tintEmissiveByInstanceColor(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness, metalness, emissive: '#ffffff', emissiveIntensity }));

  return {
    gift, bauble, cane, stripe,
    boxMaterial: tinted(0.55, 0.1, 0.2),      // 礼物盒：哑光包装纸
    ribbonMaterial: tinted(0.25, 0.85, 0.3),  // 丝带：金属，金色礼物盒配红丝带，其余配金丝带
    baubleMaterial: tinted(0.15, 0.85, 0.25), // 彩球：高金属度、低粗糙度，表面能映出环境贴图的反光
    capMaterial: tinted(0.3, 0.85, 0.2),      // 挂扣：金色
    caneMaterial: new THREE.MeshStandardMaterial({ map: stripe, roughness: 0.35, metalness: 0, emissive: white, emissiveMap: stripe, emissiveIntensity: 0.2 }),
  };
};

type Assets = ReturnType<typeof createAssets>;

const disposeAssets = (a: Assets) => {
  [a.gift.box, a.gift.ribbon, a.bauble.ball, a.bauble.cap, a.cane].forEach(g => g.dispose());
  [a.boxMaterial, a.ribbonMaterial, a.baubleMaterial, a.capMaterial, a.caneMaterial].forEach(m => m.dispose());
  a.stripe.dispose();
};

export const ChristmasElements = ({ state }: { state: SceneState }) => {
  const count = CONFIG.counts.elements;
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
      // 当前朝向：rotation 用于散开时按各轴匀速翻滚，quaternion 用于聚合时平滑转到挂放姿态
      const rotation = randomEuler();
      const quaternion = new THREE.Quaternion().setFromEuler(rotation);
      return { kind, colorIndex, chaosPos, targetPos, scale, currentPos: chaosPos.clone(), rotation, quaternion, rotationSpeed, hangQuat };
    });
  }, [count]);

  // 按种类建立 InstancedMesh，记下每个装饰在各自 InstancedMesh 中的序号
  const meshes = useMemo(() => {
    const { giftColors, gold, red } = CONFIG.colors;
    const countOf = (kind: Kind) => data.filter(d => d.kind === kind).length;
    const gifts = countOf('gift'); const baubles = countOf('bauble'); const canes = countOf('cane');
    const m = {
      box: createInstancedMesh(assets.gift.box, assets.boxMaterial, gifts),
      ribbon: createInstancedMesh(assets.gift.ribbon, assets.ribbonMaterial, gifts),
      ball: createInstancedMesh(assets.bauble.ball, assets.baubleMaterial, baubles),
      cap: createInstancedMesh(assets.bauble.cap, assets.capMaterial, baubles),
      cane: createInstancedMesh(assets.cane, assets.caneMaterial, canes),
    };
    const color = new THREE.Color();
    const next = { gift: 0, bauble: 0, cane: 0 };
    const slots = data.map(d => {
      const slot = next[d.kind]++;
      const c = giftColors[d.colorIndex];
      if (d.kind === 'gift') {
        m.box.setColorAt(slot, color.set(c));
        m.ribbon.setColorAt(slot, color.set(c === gold ? red : gold)); // 金色礼物盒配红丝带
      } else if (d.kind === 'bauble') {
        m.ball.setColorAt(slot, color.set(c));
        m.cap.setColorAt(slot, color.set(gold));
      }
      return slot;
    });
    return { ...m, slots, list: Object.values(m) };
  }, [assets, data]);
  useEffect(() => () => meshes.list.forEach(mesh => mesh.dispose()), [meshes]);

  const tmp = useMemo(() => ({ matrix: new THREE.Matrix4(), scale: new THREE.Vector3() }), []);
  const wasFormed = useRef(false);

  useFrame((_, delta) => {
    const isFormed = state === 'FORMED';
    const settle = Math.min(1, delta * CONFIG.decorations.settleSpeed);
    // 从聚合转为散开：从当前的挂放姿态接着翻滚
    if (wasFormed.current && !isFormed) data.forEach(d => d.rotation.setFromQuaternion(d.quaternion));
    wasFormed.current = isFormed;

    for (let i = 0; i < data.length; i++) {
      const d = data[i];
      const target = isFormed ? d.targetPos : d.chaosPos;
      d.currentPos.lerp(target, delta * 1.5);
      if (isFormed) {
        // 聚合：平滑转到挂放姿态后保持静止
        d.quaternion.slerp(d.hangQuat, settle);
      } else {
        d.rotation.x += delta * d.rotationSpeed.x; d.rotation.y += delta * d.rotationSpeed.y; d.rotation.z += delta * d.rotationSpeed.z;
        d.quaternion.setFromEuler(d.rotation);
      }
      tmp.matrix.compose(d.currentPos, d.quaternion, tmp.scale.setScalar(d.scale));
      const slot = meshes.slots[i];
      if (d.kind === 'gift') { meshes.box.setMatrixAt(slot, tmp.matrix); meshes.ribbon.setMatrixAt(slot, tmp.matrix); }
      else if (d.kind === 'bauble') { meshes.ball.setMatrixAt(slot, tmp.matrix); meshes.cap.setMatrixAt(slot, tmp.matrix); }
      else meshes.cane.setMatrixAt(slot, tmp.matrix);
    }
    for (const mesh of meshes.list) mesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <group>
      {meshes.list.map((mesh, i) => <primitive key={i} object={mesh} />)}
    </group>
  );
};

// 圣诞装饰：礼物盒、彩球、糖果棒
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { CONFIG } from '../config';
import { getTreeSurfacePosition, pick, randomEuler, randomInCube } from '../lib/treeShape';
import type { SceneState } from '../types';

export const ChristmasElements = ({ state }: { state: SceneState }) => {
  const count = CONFIG.counts.elements;
  const groupRef = useRef<THREE.Group>(null);

  const boxGeometry = useMemo(() => new THREE.BoxGeometry(0.8, 0.8, 0.8), []);
  const sphereGeometry = useMemo(() => new THREE.SphereGeometry(0.5, 16, 16), []);
  const caneGeometry = useMemo(() => new THREE.CylinderGeometry(0.15, 0.15, 1.2, 8), []);

  const data = useMemo(() => {
    return new Array(count).fill(0).map(() => {
      const chaosPos = randomInCube(60);
      const targetPos = getTreeSurfacePosition(0.95, 0);

      // 0 = 礼物盒，1 = 彩球，2 = 糖果棒
      const type = Math.floor(Math.random() * 3);
      let color; let scale = 1;
      if (type === 0) { color = pick(CONFIG.colors.giftColors); scale = 0.8 + Math.random() * 0.4; }
      else if (type === 1) { color = pick(CONFIG.colors.giftColors); scale = 0.6 + Math.random() * 0.4; }
      else { color = Math.random() > 0.5 ? CONFIG.colors.red : CONFIG.colors.white; scale = 0.7 + Math.random() * 0.3; }

      const rotationSpeed = { x: (Math.random()-0.5)*2.0, y: (Math.random()-0.5)*2.0, z: (Math.random()-0.5)*2.0 };
      return { type, chaosPos, targetPos, color, scale, currentPos: chaosPos.clone(), chaosRotation: randomEuler(), rotationSpeed };
    });
  }, [count]);

  useFrame((_, delta) => {
    if (!groupRef.current) return;
    const isFormed = state === 'FORMED';
    groupRef.current.children.forEach((child, i) => {
      const mesh = child as THREE.Mesh;
      const objData = data[i];
      const target = isFormed ? objData.targetPos : objData.chaosPos;
      objData.currentPos.lerp(target, delta * 1.5);
      mesh.position.copy(objData.currentPos);
      mesh.rotation.x += delta * objData.rotationSpeed.x; mesh.rotation.y += delta * objData.rotationSpeed.y; mesh.rotation.z += delta * objData.rotationSpeed.z;
    });
  });

  const geometries = [boxGeometry, sphereGeometry, caneGeometry];
  return (
    <group ref={groupRef}>
      {data.map((obj, i) => (
        <mesh key={i} scale={[obj.scale, obj.scale, obj.scale]} geometry={geometries[obj.type]} rotation={obj.chaosRotation}>
          <meshStandardMaterial color={obj.color} roughness={0.3} metalness={0.4} emissive={obj.color} emissiveIntensity={0.2} />
        </mesh>
      ))}
    </group>
  );
};

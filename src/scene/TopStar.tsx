// 树顶五角星：金色立体星，有 top 照片时正反两面贴上照片
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Float } from '@react-three/drei';
import * as THREE from 'three';
import { CONFIG } from '../config';
import type { SceneState } from '../types';

const STAR_DEPTH = 0.4;
const STAR_BEVEL = 0.1;
// 照片面略微浮出金色星体表面，避免 Z-fighting
const PHOTO_OFFSET = STAR_DEPTH / 2 + STAR_BEVEL + 0.01;

const createStarShape = () => {
  const shape = new THREE.Shape();
  const outerRadius = 1.3; const innerRadius = 0.7; const points = 5;
  for (let i = 0; i < points * 2; i++) {
    const radius = i % 2 === 0 ? outerRadius : innerRadius;
    const angle = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
    if (i === 0) shape.moveTo(radius * Math.cos(angle), radius * Math.sin(angle));
    else shape.lineTo(radius * Math.cos(angle), radius * Math.sin(angle));
  }
  shape.closePath();
  return shape;
};

export const TopStar = ({ state, photo }: { state: SceneState; photo: THREE.Texture | null }) => {
  const groupRef = useRef<THREE.Group>(null);
  const starShape = useMemo(createStarShape, []);

  const starGeometry = useMemo(() => {
    const geo = new THREE.ExtrudeGeometry(starShape, {
      depth: STAR_DEPTH, // 增加一点厚度
      bevelEnabled: true, bevelThickness: STAR_BEVEL, bevelSize: STAR_BEVEL, bevelSegments: 3,
    });
    // 沿 Z 轴居中，便于在正反两面贴照片
    geo.translate(0, 0, -STAR_DEPTH / 2);
    return geo;
  }, [starShape]);

  // 星形照片面：UV 按星形外接正方形映射到 0~1，使照片完整铺满星形
  const photoGeometry = useMemo(() => {
    const geo = new THREE.ShapeGeometry(starShape);
    geo.computeBoundingBox();
    const box = geo.boundingBox!;
    const size = Math.max(box.max.x - box.min.x, box.max.y - box.min.y);
    const cx = (box.max.x + box.min.x) / 2; const cy = (box.max.y + box.min.y) / 2;
    const pos = geo.attributes.position; const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, (pos.getX(i) - cx) / size + 0.5, (pos.getY(i) - cy) / size + 0.5);
    }
    uv.needsUpdate = true;
    return geo;
  }, [starShape]);

  // 没有 top 照片时不创建照片材质，只显示金色五角星
  const photoMaterial = useMemo(() => photo ? new THREE.MeshStandardMaterial({
    map: photo,
    emissive: CONFIG.colors.white,
    emissiveMap: photo,
    emissiveIntensity: 1.0,
    roughness: 0.5,
    metalness: 0,
    side: THREE.FrontSide,
  }) : null, [photo]);
  useEffect(() => () => photoMaterial?.dispose(), [photoMaterial]);

  // 纯金材质
  const goldMaterial = useMemo(() => new THREE.MeshStandardMaterial({
    color: CONFIG.colors.gold,
    emissive: CONFIG.colors.gold,
    emissiveIntensity: 1.5, // 适中亮度，既发光又有质感
    roughness: 0.1,
    metalness: 1.0,
  }), []);

  useFrame((_, delta) => {
    if (groupRef.current) {
      groupRef.current.rotation.y += delta * 0.5;
      const targetScale = state === 'FORMED' ? 1 : 0;
      groupRef.current.scale.lerp(new THREE.Vector3(targetScale, targetScale, targetScale), delta * 3);
    }
  });

  return (
    <group ref={groupRef} position={[0, CONFIG.tree.height / 2 + 1.8, 0]}>
      <Float speed={2} rotationIntensity={0.2} floatIntensity={0.2}>
        <mesh geometry={starGeometry} material={goldMaterial} />
        {photoMaterial && (
          <>
            {/* 正面照片 */}
            <mesh geometry={photoGeometry} material={photoMaterial} position={[0, 0, PHOTO_OFFSET]} />
            {/* 背面照片（绕 Y 轴翻转，保证从背面看也是正向） */}
            <mesh geometry={photoGeometry} material={photoMaterial} position={[0, 0, -PHOTO_OFFSET]} rotation={[0, Math.PI, 0]} />
          </>
        )}
      </Float>
    </group>
  );
};

// 拍立得照片（双面）：挂在树上 / 散开漂浮；树散开时"捏"手势让一张照片飞到用户面前
import { useEffect, useMemo, useRef } from 'react';
import type { MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { MathUtils } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CONFIG } from '../config';
import { getTreeSurfacePosition, pick, randomEuler, randomInCube } from '../lib/treeShape';
import type { HandMotion, SceneState } from '../types';

type Props = {
  state: SceneState;
  handMotion: MutableRefObject<HandMotion>;
  textures: THREE.Texture[]; // 至少有一张；没有照片时由上层直接不渲染本组件
};

// 设置一张拍立得照片（正反两面在同一个网格中）的自发光强度
const setPhotoEmissive = (group: THREE.Object3D, value: number) => {
  const photoMesh = group.children[0] as THREE.Mesh | undefined;
  if (photoMesh?.material) (photoMesh.material as THREE.MeshStandardMaterial).emissiveIntensity = value;
};

// 把一面拍立得的平面复制一份翻到背面，与正面合并成一个几何体：正反两面一次绘制命令画完。
// offset 为正面在 +Z 方向的位置，背面在 -offset 处、朝向 -Z
const mergeFrontBack = (plane: THREE.PlaneGeometry, y: number, offset: number) => {
  const front = plane.clone().translate(0, y, offset);
  const back = plane.clone().rotateY(Math.PI).translate(0, y, -offset);
  const merged = mergeGeometries([front, back]) ?? front;
  if (merged !== front) front.dispose();
  back.dispose();
  plane.dispose();
  return merged;
};

// 读取图片本身的宽高比；读不到时按正方形处理
const getAspect = (texture: THREE.Texture) => {
  const img = texture.image as { naturalWidth?: number; naturalHeight?: number; width?: number; height?: number } | null;
  const w = img?.naturalWidth || img?.width || 1;
  const h = img?.naturalHeight || img?.height || 1;
  return w / h;
};

// 按照片比例生成卡片：照片区域与照片同比例（不拉伸、不裁切），相纸边框包住照片区域
// 卡片以原点为中心，照片区域偏上，下方留出拍立得较宽的白边。
// 照片在相纸前方 0.01，正反两面相距 0.03（与原来分开的正反两面位置相同）
const createCardGeometry = (aspect: number) => {
  const { photoArea, maxSide, margin, bottomMargin } = CONFIG.photos.card;
  let w = Math.sqrt(photoArea * aspect);
  let h = Math.sqrt(photoArea / aspect);
  const shrink = Math.min(1, maxSide / Math.max(w, h));
  w *= shrink; h *= shrink;
  return {
    photo: mergeFrontBack(new THREE.PlaneGeometry(w, h), (bottomMargin - margin) / 2, 0.015),
    border: mergeFrontBack(new THREE.PlaneGeometry(w + margin * 2, h + margin + bottomMargin), 0, 0.005),
  };
};

export const PhotoOrnaments = ({ state, handMotion, textures }: Props) => {
  const count = CONFIG.counts.ornaments;
  const groupRef = useRef<THREE.Group>(null);

  // 捏住时被选中飞到面前的照片下标（-1 表示没有）
  const focusIndex = useRef(-1);
  const lastFocusIndex = useRef(-1);
  // 复用的临时对象，避免每帧分配
  const tmp = useMemo(() => ({
    focusPos: new THREE.Vector3(),
    forward: new THREE.Vector3(),
    focusQuat: new THREE.Quaternion(),
    parentQuat: new THREE.Quaternion(),
    lookPos: new THREE.Vector3(),
  }), []);

  // 相纸边框的材质按颜色共用（照片的材质每张卡片一份，因为被捏住的那张要单独调亮度）
  const borderMaterials = useMemo(() => new Map(CONFIG.colors.borders.map(c =>
    [c, new THREE.MeshStandardMaterial({ color: c, roughness: 0.9, metalness: 0, side: THREE.FrontSide })] as const)), []);
  useEffect(() => () => borderMaterials.forEach(m => m.dispose()), [borderMaterials]);

  // 每张照片一套卡片几何体，同一张照片的多个拍立得共用
  const cards = useMemo(() => textures.map(t => createCardGeometry(getAspect(t))), [textures]);
  useEffect(() => () => cards.forEach(c => { c.photo.dispose(); c.border.dispose(); }), [cards]);

  const data = useMemo(() => {
    return new Array(count).fill(0).map((_, i) => {
      const chaosPos = randomInCube(70);
      const targetPos = getTreeSurfacePosition(1, 0.5);

      const isBig = Math.random() < CONFIG.photos.bigRatio;
      const baseScale = isBig ? CONFIG.photos.bigScale : 0.8 + Math.random() * 0.6;
      const weight = 0.8 + Math.random() * 1.2;
      const borderColor = pick(CONFIG.colors.borders);

      const rotationSpeed = {
        x: (Math.random() - 0.5) * 1.0,
        y: (Math.random() - 0.5) * 1.0,
        z: (Math.random() - 0.5) * 1.0
      };
      const chaosRotation = randomEuler();

      return {
        chaosPos, targetPos, scale: baseScale, weight,
        textureIndex: i % textures.length,
        borderColor,
        currentPos: chaosPos.clone(),
        currentScale: baseScale,
        currentEmissive: CONFIG.photos.emissive,
        returning: false,
        chaosRotation,
        rotationSpeed,
        wobbleOffset: Math.random() * 10,
        wobbleSpeed: 0.5 + Math.random() * 0.5
      };
    });
  }, [textures, count]);

  useFrame((stateObj, delta) => {
    if (!groupRef.current) return;
    const isFormed = state === 'FORMED';
    const time = stateObj.clock.elapsedTime;
    const dt = Math.min(delta, 0.1);
    const focusCfg = CONFIG.focus;

    // --- 捏：仅在树散开时，从星空中挑一张照片飞到面前；松开后飞回 ---
    const wantFocus = !isFormed && handMotion.current.pinch;
    if (wantFocus && focusIndex.current === -1) {
      let idx = Math.floor(Math.random() * count);
      if (count > 1 && idx === lastFocusIndex.current) idx = (idx + 1) % count; // 避免连续两次是同一张
      focusIndex.current = idx;
      lastFocusIndex.current = idx;
    } else if (!wantFocus) {
      focusIndex.current = -1;
    }

    // 计算"用户面前"的目标位置与朝向（换算到本组的局部坐标系）
    const camera = stateObj.camera;
    if (focusIndex.current !== -1) {
      camera.getWorldDirection(tmp.forward);
      tmp.focusPos.copy(camera.position).addScaledVector(tmp.forward, focusCfg.distance);
      groupRef.current.worldToLocal(tmp.focusPos);
      // 照片正面 (+Z) 朝向相机：取相机朝向，并抵消父级旋转
      groupRef.current.getWorldQuaternion(tmp.parentQuat).invert();
      tmp.focusQuat.copy(tmp.parentQuat).multiply(camera.quaternion);
    }

    groupRef.current.children.forEach((group, i) => {
      const objData = data[i];
      const isFocused = i === focusIndex.current;

      // 缩放与自发光：被选中的照片放大并降低亮度，其余恢复原状
      const targetScale = isFocused ? focusCfg.scale : objData.scale;
      const targetEmissive = isFocused ? focusCfg.emissive : CONFIG.photos.emissive;
      objData.currentScale = MathUtils.damp(objData.currentScale, targetScale, focusCfg.speed, dt);
      group.scale.setScalar(objData.currentScale);
      if (Math.abs(objData.currentEmissive - targetEmissive) > 1e-3) {
        objData.currentEmissive = MathUtils.damp(objData.currentEmissive, targetEmissive, focusCfg.speed, dt);
        setPhotoEmissive(group, objData.currentEmissive);
      }

      if (isFocused) {
        objData.returning = true; // 松开后标记为"飞回中"
        // 飞到面前，正向静止展示
        const k = 1 - Math.exp(-focusCfg.speed * dt);
        objData.currentPos.lerp(tmp.focusPos, k);
        group.position.copy(objData.currentPos);
        group.quaternion.slerp(tmp.focusQuat, k);
        return;
      }

      const target = isFormed ? objData.targetPos : objData.chaosPos;
      // 刚松开的照片以较快速度飞回星空中原来的位置，到位后恢复正常漂浮
      if (objData.returning && objData.currentPos.distanceToSquared(target) < 1) objData.returning = false;
      const lerpSpeed = isFormed ? 0.8 * objData.weight : objData.returning ? focusCfg.speed * 0.5 : 0.5;
      objData.currentPos.lerp(target, Math.min(1, delta * lerpSpeed));
      group.position.copy(objData.currentPos);

      if (isFormed) {
        group.lookAt(tmp.lookPos.set(group.position.x * 2, group.position.y + 0.5, group.position.z * 2));

        const wobbleX = Math.sin(time * objData.wobbleSpeed + objData.wobbleOffset) * 0.05;
        const wobbleZ = Math.cos(time * objData.wobbleSpeed * 0.8 + objData.wobbleOffset) * 0.05;
        group.rotation.x += wobbleX;
        group.rotation.z += wobbleZ;
      } else {
        group.rotation.x += delta * objData.rotationSpeed.x;
        group.rotation.y += delta * objData.rotationSpeed.y;
        group.rotation.z += delta * objData.rotationSpeed.z;
      }
    });
  });

  // 一张拍立得 = 照片（正反两面合并）+ 相纸边框（正反两面合并），共 2 次绘制命令。
  // 照片网格必须是第一个子节点，setPhotoEmissive 依赖这个顺序
  return (
    <group ref={groupRef}>
      {data.map((obj, i) => {
        const texture = textures[obj.textureIndex];
        const card = cards[obj.textureIndex];
        return (
          <group key={i} scale={[obj.scale, obj.scale, obj.scale]} rotation={state === 'CHAOS' ? obj.chaosRotation : [0, 0, 0]}>
            <mesh geometry={card.photo}>
              <meshStandardMaterial
                map={texture}
                roughness={0.5} metalness={0}
                emissive={CONFIG.colors.white} emissiveMap={texture} emissiveIntensity={CONFIG.photos.emissive}
                side={THREE.FrontSide}
              />
            </mesh>
            <mesh geometry={card.border} material={borderMaterials.get(obj.borderColor)} />
          </group>
        );
      })}
    </group>
  );
};

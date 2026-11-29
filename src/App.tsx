import { useState, useMemo, useRef, useEffect, Suspense } from 'react';
import type { MutableRefObject } from 'react';
import { Canvas, useFrame, extend } from '@react-three/fiber';
import {
  OrbitControls,
  Environment,
  PerspectiveCamera,
  shaderMaterial,
  Float,
  Stars,
  Sparkles,
  useTexture
} from '@react-three/drei';
import { EffectComposer, Bloom, Vignette } from '@react-three/postprocessing';
import * as THREE from 'three';
import { MathUtils } from 'three';
import * as random from 'maath/random';
import { GestureRecognizer, FilesetResolver, DrawingUtils } from "@mediapipe/tasks-vision";

// --- 动态生成照片列表 (top.jpg + 1.jpg 到 31.jpg) ---
const TOTAL_NUMBERED_PHOTOS = 31;
// top.jpg 单独用于树顶五角星，树身只使用编号照片
const topPhotoPath = '/photos/top.jpg';
const bodyPhotoPaths = Array.from({ length: TOTAL_NUMBERED_PHOTOS }, (_, i) => `/photos/${i + 1}.jpg`);

// --- 视觉配置 ---
const CONFIG = {
  colors: {
    emerald: '#004225', // 纯正祖母绿
    gold: '#FFD700',
    silver: '#ECEFF1',
    red: '#D32F2F',
    green: '#2E7D32',
    white: '#FFFFFF',   // 纯白色
    warmLight: '#FFD54F',
    lights: ['#FF0000', '#00FF00', '#0000FF', '#FFFF00'], // 彩灯
    // 拍立得边框颜色池 (复古柔和色系)
    borders: ['#FFFAF0', '#F0E68C', '#E6E6FA', '#FFB6C1', '#98FB98', '#87CEFA', '#FFDAB9'],
    // 圣诞元素颜色
    giftColors: ['#D32F2F', '#FFD700', '#1976D2', '#2E7D32'],
    candyColors: ['#FF0000', '#FFFFFF']
  },
  counts: {
    foliage: 15000,
    ornaments: 300,   // 拍立得照片数量
    elements: 200,    // 圣诞元素数量
    lights: 400       // 彩灯数量
  },
  tree: { height: 22, radius: 9 }, // 树体尺寸
  photos: {
    top: topPhotoPath,   // 树顶五角星上的照片
    body: bodyPhotoPaths // 树身拍立得照片
  },
  gesture: {
    // "拨动"物理参数：手掌的瞬时速度越快，给树的角加速度越大；松手后靠惯性继续转动并逐渐减速
    // 速度单位：手掌速度为 画面宽(高)/秒，角速度为 弧度/秒
    flickThreshold: 0.6,     // 手掌速度低于此值视为慢移/抖动，不产生拨动（画面/秒）
    rotateAccel: 9,          // 水平拨动：角加速度 = 超出阈值的手速 × 该系数
    tiltAccel: 4,            // 上下拨动：角加速度 = 超出阈值的手速 × 该系数
    maxRotateSpeed: Math.PI * 2, // 水平最大角速度（约每秒一圈）
    maxTiltSpeed: Math.PI,       // 俯仰最大角速度
    friction: 1.8,           // 惯性衰减系数，越大停得越快
    smoothing: 0.5,          // 手速平滑系数 (0~1，越小越平滑)
    // "捏"手势判定：拇指尖与食指尖的距离 / 手掌尺寸（手腕到中指根）
    pinchEnter: 0.25,        // 小于该比值进入"捏"
    pinchExit: 0.4,          // 大于该比值退出"捏"（与进入阈值之间留出迟滞，防止抖动反复触发）
    pinchIndexReach: 0.9     // 食指尖到手腕距离 / 手掌尺寸需大于此值，用于排除握拳被误判为捏
  },
  focus: {
    // 捏住时飞到用户面前的照片
    distance: 14,            // 距离相机的距离
    scale: 5,                // 展示时的缩放
    emissive: 0.5,           // 展示时的自发光强度（近距离降低亮度，避免被 Bloom 冲白）
    speed: 4                 // 飞入/飞回的速度
  }
};

// --- 手部运动状态：由手势识别写入，由渲染循环消费（使用 ref 避免每帧触发 React 重渲染） ---
type HandMotion = {
  lastX: number | null;  // 上一帧手掌位置（摄像头原始坐标，0~1）
  lastY: number | null;
  lastT: number;         // 上一帧时间戳（ms）
  handVx: number;        // 平滑后的手掌速度（画面/秒）
  handVy: number;
  velAz: number;         // 当前水平角速度（弧度/秒）
  velPolar: number;      // 当前俯仰角速度（弧度/秒）
  active: boolean;       // 当前是否检测到手
  pinch: boolean;        // 当前是否处于"捏"的姿势
};

// --- Shader Material (Foliage) ---
const FoliageMaterial = shaderMaterial(
  { uTime: 0, uColor: new THREE.Color(CONFIG.colors.emerald), uProgress: 0 },
  `uniform float uTime; uniform float uProgress; attribute vec3 aTargetPos; attribute float aRandom;
  varying vec2 vUv; varying float vMix;
  float cubicInOut(float t) { return t < 0.5 ? 4.0 * t * t * t : 0.5 * pow(2.0 * t - 2.0, 3.0) + 1.0; }
  void main() {
    vUv = uv;
    vec3 noise = vec3(sin(uTime * 1.5 + position.x), cos(uTime + position.y), sin(uTime * 1.5 + position.z)) * 0.15;
    float t = cubicInOut(uProgress);
    vec3 finalPos = mix(position, aTargetPos + noise, t);
    vec4 mvPosition = modelViewMatrix * vec4(finalPos, 1.0);
    gl_PointSize = (60.0 * (1.0 + aRandom)) / -mvPosition.z;
    gl_Position = projectionMatrix * mvPosition;
    vMix = t;
  }`,
  `uniform vec3 uColor; varying float vMix;
  void main() {
    float r = distance(gl_PointCoord, vec2(0.5)); if (r > 0.5) discard;
    vec3 finalColor = mix(uColor * 0.3, uColor * 1.2, vMix);
    gl_FragColor = vec4(finalColor, 1.0);
  }`
);
extend({ FoliageMaterial });

// --- Helper: Tree Shape ---
const getTreePosition = () => {
  const h = CONFIG.tree.height; const rBase = CONFIG.tree.radius;
  const y = (Math.random() * h) - (h / 2); const normalizedY = (y + (h/2)) / h;
  const currentRadius = rBase * (1 - normalizedY); const theta = Math.random() * Math.PI * 2;
  const r = Math.random() * currentRadius;
  return [r * Math.cos(theta), y, r * Math.sin(theta)];
};

// --- Component: Foliage ---
const Foliage = ({ state }: { state: 'CHAOS' | 'FORMED' }) => {
  const materialRef = useRef<any>(null);
  const { positions, targetPositions, randoms } = useMemo(() => {
    const count = CONFIG.counts.foliage;
    const positions = new Float32Array(count * 3); const targetPositions = new Float32Array(count * 3); const randoms = new Float32Array(count);
    const spherePoints = random.inSphere(new Float32Array(count * 3), { radius: 25 }) as Float32Array;
    for (let i = 0; i < count; i++) {
      positions[i*3] = spherePoints[i*3]; positions[i*3+1] = spherePoints[i*3+1]; positions[i*3+2] = spherePoints[i*3+2];
      const [tx, ty, tz] = getTreePosition();
      targetPositions[i*3] = tx; targetPositions[i*3+1] = ty; targetPositions[i*3+2] = tz;
      randoms[i] = Math.random();
    }
    return { positions, targetPositions, randoms };
  }, []);
  useFrame((rootState, delta) => {
    if (materialRef.current) {
      materialRef.current.uTime = rootState.clock.elapsedTime;
      const targetProgress = state === 'FORMED' ? 1 : 0;
      materialRef.current.uProgress = MathUtils.damp(materialRef.current.uProgress, targetProgress, 1.5, delta);
    }
  });
  return (
    <points>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        <bufferAttribute attach="attributes-aTargetPos" args={[targetPositions, 3]} />
        <bufferAttribute attach="attributes-aRandom" args={[randoms, 1]} />
      </bufferGeometry>
      {/* @ts-ignore */}
      <foliageMaterial ref={materialRef} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
    </points>
  );
};

// --- Component: Photo Ornaments (Double-Sided Polaroid) ---
const PhotoOrnaments = ({ state, handMotion }: { state: 'CHAOS' | 'FORMED', handMotion: MutableRefObject<HandMotion> }) => {
  const textures = useTexture(CONFIG.photos.body);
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
  }), []);

  const borderGeometry = useMemo(() => new THREE.PlaneGeometry(1.2, 1.5), []);
  const photoGeometry = useMemo(() => new THREE.PlaneGeometry(1, 1), []);

  const data = useMemo(() => {
    return new Array(count).fill(0).map((_, i) => {
      const chaosPos = new THREE.Vector3((Math.random()-0.5)*70, (Math.random()-0.5)*70, (Math.random()-0.5)*70);
      const h = CONFIG.tree.height; const y = (Math.random() * h) - (h / 2);
      const rBase = CONFIG.tree.radius;
      const currentRadius = (rBase * (1 - (y + (h/2)) / h)) + 0.5;
      const theta = Math.random() * Math.PI * 2;
      const targetPos = new THREE.Vector3(currentRadius * Math.cos(theta), y, currentRadius * Math.sin(theta));

      const isBig = Math.random() < 0.2;
      const baseScale = isBig ? 2.2 : 0.8 + Math.random() * 0.6;
      const weight = 0.8 + Math.random() * 1.2;
      const borderColor = CONFIG.colors.borders[Math.floor(Math.random() * CONFIG.colors.borders.length)];

      const rotationSpeed = {
        x: (Math.random() - 0.5) * 1.0,
        y: (Math.random() - 0.5) * 1.0,
        z: (Math.random() - 0.5) * 1.0
      };
      const chaosRotation = new THREE.Euler(Math.random()*Math.PI, Math.random()*Math.PI, Math.random()*Math.PI);

      return {
        chaosPos, targetPos, scale: baseScale, weight,
        textureIndex: i % textures.length,
        borderColor,
        currentPos: chaosPos.clone(),
        currentScale: baseScale,
        currentEmissive: 1.0,
        returning: false,
        chaosRotation,
        rotationSpeed,
        wobbleOffset: Math.random() * 10,
        wobbleSpeed: 0.5 + Math.random() * 0.5
      };
    });
  }, [textures, count]);

  // 设置一张拍立得正反两面照片的自发光强度
  const setPhotoEmissive = (group: THREE.Object3D, value: number) => {
    for (const side of group.children) {
      const photoMesh = side.children[0] as THREE.Mesh | undefined;
      if (photoMesh?.material) (photoMesh.material as THREE.MeshStandardMaterial).emissiveIntensity = value;
    }
  };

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
      const targetEmissive = isFocused ? focusCfg.emissive : 1.0;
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
         const targetLookPos = new THREE.Vector3(group.position.x * 2, group.position.y + 0.5, group.position.z * 2);
         group.lookAt(targetLookPos);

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

  return (
    <group ref={groupRef}>
      {data.map((obj, i) => (
        <group key={i} scale={[obj.scale, obj.scale, obj.scale]} rotation={state === 'CHAOS' ? obj.chaosRotation : [0,0,0]}>
          {/* 正面 */}
          <group position={[0, 0, 0.015]}>
            <mesh geometry={photoGeometry}>
              <meshStandardMaterial
                map={textures[obj.textureIndex]}
                roughness={0.5} metalness={0}
                emissive={CONFIG.colors.white} emissiveMap={textures[obj.textureIndex]} emissiveIntensity={1.0}
                side={THREE.FrontSide}
              />
            </mesh>
            <mesh geometry={borderGeometry} position={[0, -0.15, -0.01]}>
              <meshStandardMaterial color={obj.borderColor} roughness={0.9} metalness={0} side={THREE.FrontSide} />
            </mesh>
          </group>
          {/* 背面 */}
          <group position={[0, 0, -0.015]} rotation={[0, Math.PI, 0]}>
            <mesh geometry={photoGeometry}>
              <meshStandardMaterial
                map={textures[obj.textureIndex]}
                roughness={0.5} metalness={0}
                emissive={CONFIG.colors.white} emissiveMap={textures[obj.textureIndex]} emissiveIntensity={1.0}
                side={THREE.FrontSide}
              />
            </mesh>
            <mesh geometry={borderGeometry} position={[0, -0.15, -0.01]}>
              <meshStandardMaterial color={obj.borderColor} roughness={0.9} metalness={0} side={THREE.FrontSide} />
            </mesh>
          </group>
        </group>
      ))}
    </group>
  );
};

// --- Component: Christmas Elements ---
const ChristmasElements = ({ state }: { state: 'CHAOS' | 'FORMED' }) => {
  const count = CONFIG.counts.elements;
  const groupRef = useRef<THREE.Group>(null);

  const boxGeometry = useMemo(() => new THREE.BoxGeometry(0.8, 0.8, 0.8), []);
  const sphereGeometry = useMemo(() => new THREE.SphereGeometry(0.5, 16, 16), []);
  const caneGeometry = useMemo(() => new THREE.CylinderGeometry(0.15, 0.15, 1.2, 8), []);

  const data = useMemo(() => {
    return new Array(count).fill(0).map(() => {
      const chaosPos = new THREE.Vector3((Math.random()-0.5)*60, (Math.random()-0.5)*60, (Math.random()-0.5)*60);
      const h = CONFIG.tree.height;
      const y = (Math.random() * h) - (h / 2);
      const rBase = CONFIG.tree.radius;
      const currentRadius = (rBase * (1 - (y + (h/2)) / h)) * 0.95;
      const theta = Math.random() * Math.PI * 2;

      const targetPos = new THREE.Vector3(currentRadius * Math.cos(theta), y, currentRadius * Math.sin(theta));

      const type = Math.floor(Math.random() * 3);
      let color; let scale = 1;
      if (type === 0) { color = CONFIG.colors.giftColors[Math.floor(Math.random() * CONFIG.colors.giftColors.length)]; scale = 0.8 + Math.random() * 0.4; }
      else if (type === 1) { color = CONFIG.colors.giftColors[Math.floor(Math.random() * CONFIG.colors.giftColors.length)]; scale = 0.6 + Math.random() * 0.4; }
      else { color = Math.random() > 0.5 ? CONFIG.colors.red : CONFIG.colors.white; scale = 0.7 + Math.random() * 0.3; }

      const rotationSpeed = { x: (Math.random()-0.5)*2.0, y: (Math.random()-0.5)*2.0, z: (Math.random()-0.5)*2.0 };
      return { type, chaosPos, targetPos, color, scale, currentPos: chaosPos.clone(), chaosRotation: new THREE.Euler(Math.random()*Math.PI, Math.random()*Math.PI, Math.random()*Math.PI), rotationSpeed };
    });
  }, [boxGeometry, sphereGeometry, caneGeometry]);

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

  return (
    <group ref={groupRef}>
      {data.map((obj, i) => {
        let geometry; if (obj.type === 0) geometry = boxGeometry; else if (obj.type === 1) geometry = sphereGeometry; else geometry = caneGeometry;
        return ( <mesh key={i} scale={[obj.scale, obj.scale, obj.scale]} geometry={geometry} rotation={obj.chaosRotation}>
          <meshStandardMaterial color={obj.color} roughness={0.3} metalness={0.4} emissive={obj.color} emissiveIntensity={0.2} />
        </mesh> )})}
    </group>
  );
};

// --- Component: Fairy Lights ---
const FairyLights = ({ state }: { state: 'CHAOS' | 'FORMED' }) => {
  const count = CONFIG.counts.lights;
  const groupRef = useRef<THREE.Group>(null);
  const geometry = useMemo(() => new THREE.SphereGeometry(0.8, 8, 8), []);

  const data = useMemo(() => {
    return new Array(count).fill(0).map(() => {
      const chaosPos = new THREE.Vector3((Math.random()-0.5)*60, (Math.random()-0.5)*60, (Math.random()-0.5)*60);
      const h = CONFIG.tree.height; const y = (Math.random() * h) - (h / 2); const rBase = CONFIG.tree.radius;
      const currentRadius = (rBase * (1 - (y + (h/2)) / h)) + 0.3; const theta = Math.random() * Math.PI * 2;
      const targetPos = new THREE.Vector3(currentRadius * Math.cos(theta), y, currentRadius * Math.sin(theta));
      const color = CONFIG.colors.lights[Math.floor(Math.random() * CONFIG.colors.lights.length)];
      const speed = 2 + Math.random() * 3;
      return { chaosPos, targetPos, color, speed, currentPos: chaosPos.clone(), timeOffset: Math.random() * 100 };
    });
  }, []);

  useFrame((stateObj, delta) => {
    if (!groupRef.current) return;
    const isFormed = state === 'FORMED';
    const time = stateObj.clock.elapsedTime;
    groupRef.current.children.forEach((child, i) => {
      const objData = data[i];
      const target = isFormed ? objData.targetPos : objData.chaosPos;
      objData.currentPos.lerp(target, delta * 2.0);
      const mesh = child as THREE.Mesh;
      mesh.position.copy(objData.currentPos);
      const intensity = (Math.sin(time * objData.speed + objData.timeOffset) + 1) / 2;
      if (mesh.material) { (mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = isFormed ? 3 + intensity * 4 : 0; }
    });
  });

  return (
    <group ref={groupRef}>
      {data.map((obj, i) => ( <mesh key={i} scale={[0.15, 0.15, 0.15]} geometry={geometry}>
          <meshStandardMaterial color={obj.color} emissive={obj.color} emissiveIntensity={0} toneMapped={false} />
        </mesh> ))}
    </group>
  );
};

// --- Component: Top Star (Gold 3D Star with top.jpg on both faces) ---
const STAR_DEPTH = 0.4;
const STAR_BEVEL = 0.1;
const TopStar = ({ state }: { state: 'CHAOS' | 'FORMED' }) => {
  const groupRef = useRef<THREE.Group>(null);
  const topTexture = useTexture(CONFIG.photos.top);

  const starShape = useMemo(() => {
    const shape = new THREE.Shape();
    const outerRadius = 1.3; const innerRadius = 0.7; const points = 5;
    for (let i = 0; i < points * 2; i++) {
      const radius = i % 2 === 0 ? outerRadius : innerRadius;
      const angle = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
      i === 0 ? shape.moveTo(radius*Math.cos(angle), radius*Math.sin(angle)) : shape.lineTo(radius*Math.cos(angle), radius*Math.sin(angle));
    }
    shape.closePath();
    return shape;
  }, []);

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

  const photoMaterial = useMemo(() => new THREE.MeshStandardMaterial({
    map: topTexture,
    emissive: CONFIG.colors.white,
    emissiveMap: topTexture,
    emissiveIntensity: 1.0,
    roughness: 0.5,
    metalness: 0,
    side: THREE.FrontSide,
  }), [topTexture]);

  // 照片面略微浮出金色星体表面，避免 Z-fighting
  const photoOffset = STAR_DEPTH / 2 + STAR_BEVEL + 0.01;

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
        {/* 正面照片 */}
        <mesh geometry={photoGeometry} material={photoMaterial} position={[0, 0, photoOffset]} />
        {/* 背面照片（绕 Y 轴翻转，保证从背面看也是正向） */}
        <mesh geometry={photoGeometry} material={photoMaterial} position={[0, 0, -photoOffset]} rotation={[0, Math.PI, 0]} />
      </Float>
    </group>
  );
};

// --- Main Scene Experience ---
const MIN_POLAR_ANGLE = Math.PI / 6;   // 视角最高（俯视）
const MAX_POLAR_ANGLE = Math.PI / 1.7; // 视角最低（仰视）

const Experience = ({ sceneState, handMotion, handActive }: { sceneState: 'CHAOS' | 'FORMED', handMotion: MutableRefObject<HandMotion>, handActive: boolean }) => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const controlsRef = useRef<any>(null);
  const spherical = useMemo(() => new THREE.Spherical(), []);
  const offset = useMemo(() => new THREE.Vector3(), []);

  useFrame((rootState, delta) => {
    const controls = controlsRef.current;
    if (!controls) return;
    const motion = handMotion.current;

    const { friction, maxRotateSpeed, maxTiltSpeed } = CONFIG.gesture;
    const dt = Math.min(delta, 0.1); // 防止切后台回来时 delta 过大导致跳变

    // 惯性：角速度按指数规律衰减
    const decay = Math.exp(-friction * dt);
    motion.velAz = MathUtils.clamp(motion.velAz * decay, -maxRotateSpeed, maxRotateSpeed);
    motion.velPolar = MathUtils.clamp(motion.velPolar * decay, -maxTiltSpeed, maxTiltSpeed);
    if (Math.abs(motion.velAz) < 1e-3) motion.velAz = 0;
    if (Math.abs(motion.velPolar) < 1e-3) motion.velPolar = 0;

    const dAz = motion.velAz * dt;
    const dPolar = motion.velPolar * dt;

    if (dAz !== 0 || dPolar !== 0) {
      const camera = rootState.camera;
      offset.copy(camera.position).sub(controls.target);
      spherical.setFromVector3(offset);
      spherical.theta += dAz;
      const nextPhi = spherical.phi + dPolar;
      // 撞到俯仰上下限时停止俯仰方向的惯性，避免"卡在边界上持续发力"
      if (nextPhi <= MIN_POLAR_ANGLE || nextPhi >= MAX_POLAR_ANGLE) motion.velPolar = 0;
      spherical.phi = MathUtils.clamp(nextPhi, MIN_POLAR_ANGLE, MAX_POLAR_ANGLE);
      spherical.makeSafe();
      offset.setFromSpherical(spherical);
      camera.position.copy(controls.target).add(offset);
      camera.lookAt(controls.target);
      controls.update();
    }
  });

  return (
    <>
      <PerspectiveCamera makeDefault position={[0, 8, 60]} fov={45} />
      <OrbitControls ref={controlsRef} enablePan={false} enableZoom={true} minDistance={30} maxDistance={120} autoRotate={!handActive && sceneState === 'FORMED'} autoRotateSpeed={0.3} minPolarAngle={MIN_POLAR_ANGLE} maxPolarAngle={MAX_POLAR_ANGLE} />

      <color attach="background" args={['#000300']} />
      <Stars radius={100} depth={50} count={5000} factor={4} saturation={0} fade speed={1} />
      <Environment preset="night" background={false} />

      <ambientLight intensity={0.4} color="#003311" />
      <pointLight position={[30, 30, 30]} intensity={100} color={CONFIG.colors.warmLight} />
      <pointLight position={[-30, 10, -30]} intensity={50} color={CONFIG.colors.gold} />
      <pointLight position={[0, -20, 10]} intensity={30} color="#ffffff" />

      <group position={[0, -6, 0]}>
        <Foliage state={sceneState} />
        <Suspense fallback={null}>
           <PhotoOrnaments state={sceneState} handMotion={handMotion} />
           <ChristmasElements state={sceneState} />
           <FairyLights state={sceneState} />
           <TopStar state={sceneState} />
        </Suspense>
        <Sparkles count={600} scale={50} size={8} speed={0.4} opacity={0.4} color={CONFIG.colors.silver} />
      </group>

      <EffectComposer>
        <Bloom luminanceThreshold={0.8} luminanceSmoothing={0.1} intensity={1.5} radius={0.5} mipmapBlur />
        <Vignette eskil={false} offset={0.1} darkness={1.2} />
      </EffectComposer>
    </>
  );
};

// --- Gesture Controller ---
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const GestureController = ({ onGesture, handMotion, onHandActive, onStatus, debugMode }: any) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let gestureRecognizer: GestureRecognizer;
    let requestRef: number;
    const motion: HandMotion = handMotion.current;
    const { flickThreshold, rotateAccel, tiltAccel, smoothing, pinchEnter, pinchExit, pinchIndexReach } = CONFIG.gesture;

    const dist = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) =>
      Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

    // "捏"：拇指尖(4)与食指尖(8)贴近，且食指没有蜷进掌心（排除握拳）；带迟滞，避免边界抖动
    const detectPinch = (landmarks: { x: number; y: number; z: number }[]) => {
      const handSize = dist(landmarks[0], landmarks[9]); // 手腕 → 中指根
      if (handSize < 1e-4) return false;
      const tipRatio = dist(landmarks[4], landmarks[8]) / handSize;
      const indexReach = dist(landmarks[8], landmarks[0]) / handSize;
      if (indexReach < pinchIndexReach) return false;
      return motion.pinch ? tipRatio < pinchExit : tipRatio < pinchEnter;
    };

    // 超出阈值的那部分速度（保留方向），慢速移动返回 0
    const overThreshold = (v: number) => Math.sign(v) * Math.max(0, Math.abs(v) - flickThreshold);

    // "拨动"：根据手掌的瞬时速度给树施加角加速度，而不是让树跟随手的位置
    const trackHandMotion = (landmarks: { x: number; y: number }[]) => {
      // 掌心：手腕(0) + 食指根(5) + 小指根(17) 的平均位置，比单个关键点更稳定
      const x = (landmarks[0].x + landmarks[5].x + landmarks[17].x) / 3;
      const y = (landmarks[0].y + landmarks[5].y + landmarks[17].y) / 3;
      const now = performance.now();

      if (motion.lastX === null || motion.lastY === null) {
        // 手刚出现：只记录初始位置，不产生拨动
        motion.handVx = 0; motion.handVy = 0;
      } else {
        const dt = (now - motion.lastT) / 1000;
        if (dt > 0 && dt < 0.25) { // 间隔过长（丢帧）时不计算速度，避免误判为快速拨动
          // 平滑手掌瞬时速度，抑制识别抖动
          motion.handVx += ((x - motion.lastX) / dt - motion.handVx) * smoothing;
          motion.handVy += ((y - motion.lastY) / dt - motion.handVy) * smoothing;
        }
        // 捏住照片时不拨动视角，保证照片静止展示
        if (dt > 0 && dt < 0.25 && !motion.pinch) {
          // 角加速度 ∝ 手速：拨得越快，树加速越猛；手停下后由惯性和摩擦接管
          // 摄像头原始画面未镜像：用户手向左拨 → 原始 x 增大 → 相机向右绕行 → 树向左转
          motion.velAz += overThreshold(motion.handVx) * rotateAccel * dt;
          // 用户手向上拨 → y 减小 → 极角减小 → 视角抬高
          motion.velPolar += overThreshold(motion.handVy) * tiltAccel * dt;
        }
      }
      motion.lastX = x; motion.lastY = y; motion.lastT = now;
      if (!motion.active) { motion.active = true; onHandActive(true); }
    };

    // 手离开画面：只清除追踪状态，保留角速度，让树按惯性继续转完
    const resetHandMotion = () => {
      motion.lastX = null; motion.lastY = null;
      motion.handVx = 0; motion.handVy = 0;
      motion.pinch = false; // 手离开画面等同于松开，照片飞回星空
      if (motion.active) { motion.active = false; onHandActive(false); }
    };

    const setup = async () => {
      onStatus("DOWNLOADING AI...");
      try {
        const vision = await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm");
        gestureRecognizer = await GestureRecognizer.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task",
            delegate: "GPU"
          },
          runningMode: "VIDEO",
          numHands: 1
        });
        onStatus("REQUESTING CAMERA...");
        if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
          const stream = await navigator.mediaDevices.getUserMedia({ video: true });
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            videoRef.current.play();
            onStatus("AI READY: SHOW HAND");
            predictWebcam();
          }
        } else {
            onStatus("ERROR: CAMERA PERMISSION DENIED");
        }
      } catch (err: any) {
        onStatus(`ERROR: ${err.message || 'MODEL FAILED'}`);
      }
    };

    const predictWebcam = () => {
      if (gestureRecognizer && videoRef.current && canvasRef.current) {
        if (videoRef.current.videoWidth > 0) {
            const results = gestureRecognizer.recognizeForVideo(videoRef.current, Date.now());
            const ctx = canvasRef.current.getContext("2d");
            if (ctx && debugMode) {
                ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
                canvasRef.current.width = videoRef.current.videoWidth; canvasRef.current.height = videoRef.current.videoHeight;
                if (results.landmarks) for (const landmarks of results.landmarks) {
                        const drawingUtils = new DrawingUtils(ctx);
                        drawingUtils.drawConnectors(landmarks, GestureRecognizer.HAND_CONNECTIONS, { color: "#FFD700", lineWidth: 2 });
                        drawingUtils.drawLandmarks(landmarks, { color: "#FF0000", lineWidth: 1 });
                }
            } else if (ctx && !debugMode) ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);

            if (results.gestures.length > 0) {
              const name = results.gestures[0][0].categoryName; const score = results.gestures[0][0].score;
              if (results.landmarks.length > 0) motion.pinch = detectPinch(results.landmarks[0]);
              if (motion.pinch) {
                // 捏的时候忽略张开/握拳分类，防止被误识别后触发散开或聚合
                if (debugMode) onStatus("DETECTED: PINCH");
              } else if (score > 0.4) {
                 if (name === "Open_Palm") onGesture("CHAOS"); if (name === "Closed_Fist") onGesture("FORMED");
                 if (debugMode) onStatus(`DETECTED: ${name}`);
              }
              if (results.landmarks.length > 0) trackHandMotion(results.landmarks[0]);
            } else {
              resetHandMotion();
              if (debugMode) onStatus("AI READY: NO HAND");
            }
        }
        requestRef = requestAnimationFrame(predictWebcam);
      }
    };
    setup();
    return () => cancelAnimationFrame(requestRef);
  }, [onGesture, handMotion, onHandActive, onStatus, debugMode]);

  return (
    <>
      <video ref={videoRef} style={{ opacity: debugMode ? 0.6 : 0, position: 'fixed', top: 0, right: 0, width: debugMode ? '320px' : '1px', zIndex: debugMode ? 100 : -1, pointerEvents: 'none', transform: 'scaleX(-1)' }} playsInline muted autoPlay />
      <canvas ref={canvasRef} style={{ position: 'fixed', top: 0, right: 0, width: debugMode ? '320px' : '1px', height: debugMode ? 'auto' : '1px', zIndex: debugMode ? 101 : -1, pointerEvents: 'none', transform: 'scaleX(-1)' }} />
    </>
  );
};

// --- App Entry ---
export default function GrandTreeApp() {
  const [sceneState, setSceneState] = useState<'CHAOS' | 'FORMED'>('CHAOS');
  const handMotion = useRef<HandMotion>({ lastX: null, lastY: null, lastT: 0, handVx: 0, handVy: 0, velAz: 0, velPolar: 0, active: false, pinch: false });
  const [handActive, setHandActive] = useState(false);
  const [aiStatus, setAiStatus] = useState("INITIALIZING...");
  const [debugMode, setDebugMode] = useState(false);

  return (
    <div style={{ width: '100vw', height: '100vh', backgroundColor: '#000', position: 'relative', overflow: 'hidden' }}>
      <div style={{ width: '100%', height: '100%', position: 'absolute', top: 0, left: 0, zIndex: 1 }}>
        <Canvas dpr={[1, 2]} gl={{ toneMapping: THREE.ReinhardToneMapping }} shadows>
            <Experience sceneState={sceneState} handMotion={handMotion} handActive={handActive} />
        </Canvas>
      </div>
      <GestureController onGesture={setSceneState} handMotion={handMotion} onHandActive={setHandActive} onStatus={setAiStatus} debugMode={debugMode} />

      {/* UI - Buttons */}
      <div style={{ position: 'absolute', bottom: '30px', right: '40px', zIndex: 10, display: 'flex', gap: '10px' }}>
        <button onClick={() => setDebugMode(!debugMode)} style={{ padding: '12px 15px', backgroundColor: debugMode ? '#FFD700' : 'rgba(0,0,0,0.5)', border: '1px solid #FFD700', color: debugMode ? '#000' : '#FFD700', fontFamily: 'sans-serif', fontSize: '12px', fontWeight: 'bold', cursor: 'pointer', backdropFilter: 'blur(4px)' }}>
           {debugMode ? 'HIDE DEBUG' : '🛠 DEBUG'}
        </button>
      </div>

      {/* UI - AI Status */}
      <div style={{ position: 'absolute', top: '20px', left: '50%', transform: 'translateX(-50%)', color: aiStatus.includes('ERROR') ? '#FF0000' : 'rgba(255, 215, 0, 0.4)', fontSize: '10px', letterSpacing: '2px', zIndex: 10, background: 'rgba(0,0,0,0.5)', padding: '4px 8px', borderRadius: '4px' }}>
        {aiStatus}
      </div>
    </div>
  );
}
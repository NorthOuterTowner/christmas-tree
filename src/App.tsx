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
  Sparkles
} from '@react-three/drei';
import { EffectComposer, Bloom, Vignette } from '@react-three/postprocessing';
import * as THREE from 'three';
import { MathUtils } from 'three';
import * as random from 'maath/random';
import { GestureRecognizer, FilesetResolver, DrawingUtils } from "@mediapipe/tasks-vision";

// --- 照片 (public/photos/) ---
// 无需填写数量：vite.config.ts 中的 media-manifest 插件会统计文件夹里的图片（.jpg/.jpeg/.png/.webp），
// 生成 photos/index.json，页面启动时按清单加载。
//   top.*      → 树顶五角星上的照片；没有这张时只显示金色五角星
//   其余图片   → 树身拍立得照片；一张都没有时不显示拍立得
// 某张图片损坏或加载失败时跳过它，不影响其他内容。
const PHOTO_DIR = '/photos';
const TOP_PHOTO_NAME = 'top';

// --- 文字便签 / 语音列表 (Pointing_Up 时随机展示其中一条) ---
// 文字放在 public/notes/ 下，后缀 .txt（UTF-8 编码）
// 语音放在 public/voices/ 下，后缀 .wav 或 .mp3
// 文件名随意，无需编号、无需填写数量：
// vite.config.ts 中的 media-manifest 插件会统计文件夹里后缀正确的文件，生成 <文件夹>/index.json，
// 页面启动时读取这份清单；伸出食指时再从清单里随机挑一个文件加载。
// 要支持的后缀在 vite.config.ts 的 MEDIA_MANIFESTS 中修改。
const NOTE_DIR = '/notes';
const VOICE_DIR = '/voices';

// 开发服务器和 Tauri 桌面端对不存在的路径都会"回退"返回 index.html（状态码仍是 200），
// Tauri 还会按请求路径的扩展名设置 Content-Type，所以加载时再检查一次内容是不是 HTML。
const isHtmlContentType = (r: Response) => (r.headers.get('content-type') ?? '').includes('text/html');
const looksLikeHtml = (head: string) => {
  const s = head.replace(/^\uFEFF/, '').trimStart().slice(0, 64).toLowerCase();
  return s.startsWith('<!doctype html') || s.startsWith('<html');
};
const looksLikeHtmlBytes = (bytes: Uint8Array) => looksLikeHtml(new TextDecoder().decode(bytes.subarray(0, 256)));

// 读取文件夹清单，返回可直接请求的文件地址；清单缺失或格式不对时返回空列表
const loadManifest = async (dir: string): Promise<string[]> => {
  try {
    const r = await fetch(`${dir}/index.json`, { cache: 'no-cache' });
    if (!r.ok) return [];
    const list: unknown = JSON.parse(await r.text()); // 回退的 index.html 会在这里解析失败
    if (!Array.isArray(list)) return [];
    return list
      .filter((name): name is string => typeof name === 'string' && name.length > 0)
      .map(name => `${dir}/${encodeURIComponent(name)}`); // 支持中文、空格等文件名
  } catch {
    return [];
  }
};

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
    pinchIndexReach: 0.9,    // 食指尖到手腕距离 / 手掌尺寸需大于此值，用于排除握拳被误判为捏
    // Pointing_Up（食指朝上）判定
    pointScore: 0.5,         // 分类置信度阈值
    pointEnterMs: 150,       // 持续识别到这么久才算"出现"，防止误触发
    pointExitMs: 400         // 持续丢失这么久才算"放下"，防止识别闪断导致便签来回飞
  },
  messages: {
    // 食指朝上时飞到用户面前的文字便签 / 语音条
    distance: 14,            // 距离相机的距离
    noteSize: 6,             // 便签边长
    voiceWidth: 8,           // 语音条宽度（高度为宽度的 1/4）
    brightness: 0.78,        // 亮度（低于 Bloom 阈值，避免被光晕冲白）
    speed: 4                 // 飞入/飞回的速度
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
  point: boolean;        // 当前是否处于"食指朝上"(Pointing_Up) 的姿势
};

// --- 音频：AudioContext 需要用户在页面上点击/按键后才能出声（浏览器自动播放策略） ---
let audioCtx: AudioContext | null = null;
const getAudioContext = () => {
  if (!audioCtx) audioCtx = new AudioContext();
  return audioCtx;
};
const audioBufferCache = new Map<string, Promise<AudioBuffer>>();
const loadAudioBuffer = (url: string) => {
  let p = audioBufferCache.get(url);
  if (!p) {
    p = fetch(url)
      .then(r => { if (!r.ok || isHtmlContentType(r)) throw new Error(`${url} ${r.status}`); return r.arrayBuffer(); })
      .then(buf => {
        if (looksLikeHtmlBytes(new Uint8Array(buf))) throw new Error(`${url} not found`); // 回退的 index.html
        return getAudioContext().decodeAudioData(buf);
      });
    p.catch(() => audioBufferCache.delete(url)); // 失败不缓存，下次重试
    audioBufferCache.set(url, p);
  }
  return p;
};
const loadNoteText = async (url: string) => {
  const r = await fetch(url);
  // 不存在的文件会回退返回 index.html，这里一并视为找不到
  if (!r.ok || isHtmlContentType(r)) throw new Error(`${url} not found`);
  const text = await r.text();
  if (looksLikeHtml(text)) throw new Error(`${url} not found`);
  return text.trim();
};

// --- 照片加载：按清单加载，缺失或损坏的图片直接跳过，不会让场景报错 ---
type LoadedPhotos = { top: THREE.Texture | null; body: THREE.Texture[] };

const loadPhotoTexture = (loader: THREE.TextureLoader, url: string) =>
  loader.loadAsync(url).then(tex => {
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  });

const usePhotos = (): LoadedPhotos => {
  const [photos, setPhotos] = useState<LoadedPhotos>({ top: null, body: [] });

  useEffect(() => {
    let cancelled = false;
    let loaded: THREE.Texture[] = [];
    const loader = new THREE.TextureLoader();

    (async () => {
      const urls = await loadManifest(PHOTO_DIR);
      // 文件名（去掉扩展名）为 top 的是树顶照片，其余都是树身照片
      const isTop = (url: string) => {
        const name = decodeURIComponent(url.slice(url.lastIndexOf('/') + 1));
        return name.replace(/\.[^.]+$/, '').toLowerCase() === TOP_PHOTO_NAME;
      };
      const topUrl = urls.find(isTop) ?? null;
      const bodyUrls = urls.filter(u => !isTop(u));

      const [topResult, ...bodyResults] = await Promise.allSettled([
        topUrl ? loadPhotoTexture(loader, topUrl) : Promise.resolve(null),
        ...bodyUrls.map(u => loadPhotoTexture(loader, u)),
      ]);

      const top = topResult.status === 'fulfilled' ? topResult.value : null;
      if (topResult.status === 'rejected') console.warn(`[photos] 加载失败，已跳过：${decodeURIComponent(topUrl ?? '')}`);
      const body: THREE.Texture[] = [];
      bodyResults.forEach((r, i) => {
        if (r.status === 'fulfilled' && r.value) body.push(r.value);
        else console.warn(`[photos] 加载失败，已跳过：${decodeURIComponent(bodyUrls[i])}`);
      });

      loaded = top ? [top, ...body] : body;
      if (cancelled) { loaded.forEach(t => t.dispose()); return; }
      setPhotos({ top, body });
    })();

    return () => {
      cancelled = true;
      loaded.forEach(t => t.dispose());
    };
  }, []);

  return photos;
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
// textures 至少有一张；没有照片时由上层直接不渲染本组件
const PhotoOrnaments = ({ state, handMotion, textures }: { state: 'CHAOS' | 'FORMED', handMotion: MutableRefObject<HandMotion>, textures: THREE.Texture[] }) => {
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

// --- Component: Top Star (Gold 3D Star, with top photo on both faces when available) ---
const STAR_DEPTH = 0.4;
const STAR_BEVEL = 0.1;
const TopStar = ({ state, photo }: { state: 'CHAOS' | 'FORMED', photo: THREE.Texture | null }) => {
  const groupRef = useRef<THREE.Group>(null);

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
        {photoMaterial && (
          <>
            {/* 正面照片 */}
            <mesh geometry={photoGeometry} material={photoMaterial} position={[0, 0, photoOffset]} />
            {/* 背面照片（绕 Y 轴翻转，保证从背面看也是正向） */}
            <mesh geometry={photoGeometry} material={photoMaterial} position={[0, 0, -photoOffset]} rotation={[0, Math.PI, 0]} />
          </>
        )}
      </Float>
    </group>
  );
};

// --- Canvas 绘制工具：便签 / 语音条 ---
const NOTE_FONT = '"KaiTi", "STKaiti", "楷体", "Songti SC", serif';
const INK = '#4E342E';

const roundRectPath = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
};

// 按字符折行（适合中文），保留原文中的换行
const wrapText = (ctx: CanvasRenderingContext2D, text: string, maxWidth: number) => {
  const lines: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    let line = '';
    for (const ch of Array.from(para)) {
      const test = line + ch;
      if (line && ctx.measureText(test).width > maxWidth) { lines.push(line); line = ch; }
      else line = test;
    }
    lines.push(line);
  }
  return lines;
};

// 便签：暖黄色纸张 + 顶部胶带 + 横线 + 自动缩放字号的文字
const drawNote = (canvas: HTMLCanvasElement, text: string) => {
  const ctx = canvas.getContext('2d'); if (!ctx) return;
  const S = canvas.width;
  ctx.clearRect(0, 0, S, S);

  // 纸张（带阴影）
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 8;
  roundRectPath(ctx, 28, 36, S - 56, S - 64, 14);
  const paper = ctx.createLinearGradient(0, 0, 0, S);
  paper.addColorStop(0, '#FFF8C4'); paper.addColorStop(1, '#FFE98A');
  ctx.fillStyle = paper; ctx.fill();
  ctx.restore();

  // 横线
  ctx.strokeStyle = 'rgba(141, 110, 99, 0.18)'; ctx.lineWidth = 2;
  for (let y = 150; y < S - 60; y += 64) { ctx.beginPath(); ctx.moveTo(70, y); ctx.lineTo(S - 70, y); ctx.stroke(); }

  // 顶部胶带
  ctx.save();
  ctx.translate(S / 2, 40); ctx.rotate(-0.04);
  ctx.fillStyle = 'rgba(211, 47, 47, 0.55)';
  ctx.fillRect(-90, -22, 180, 44);
  ctx.restore();

  // 文字：从大字号开始，放不下就逐步缩小
  const pad = 80; const maxW = S - pad * 2; const maxH = S - 200;
  let size = 64; let lines: string[] = [];
  for (; size >= 26; size -= 4) {
    ctx.font = `${size}px ${NOTE_FONT}`;
    lines = wrapText(ctx, text, maxW);
    if (lines.length * size * 1.5 <= maxH) break;
  }
  size = Math.max(size, 26);
  const lh = size * 1.5;
  const maxLines = Math.max(1, Math.floor(maxH / lh));
  if (lines.length > maxLines) {
    lines = lines.slice(0, maxLines);
    lines[maxLines - 1] = lines[maxLines - 1].slice(0, -1) + '…';
  }
  ctx.font = `${size}px ${NOTE_FONT}`;
  ctx.fillStyle = INK; ctx.textBaseline = 'middle';
  const single = lines.length === 1;
  ctx.textAlign = single ? 'center' : 'left';
  const startY = S / 2 + 20 - ((lines.length - 1) * lh) / 2;
  lines.forEach((l, i) => ctx.fillText(l, single ? S / 2 : pad, startY + i * lh));
};

type VoiceDrawState = {
  time: number;          // 动画时间（秒）
  progress: number;      // 播放进度 0~1
  duration: number;      // 时长（秒），0 表示还在加载
  playing: boolean;
  locked: boolean;       // 浏览器尚未允许出声
  error: boolean;        // 文件加载失败
  freq: Uint8Array | null; // 实时频谱（播放中）
};

// 语音条：金色胶囊 + 喇叭波纹动画 + 随声音跳动的音柱 + 时长
const VOICE_BARS = 32;
const drawVoice = (canvas: HTMLCanvasElement, s: VoiceDrawState) => {
  const ctx = canvas.getContext('2d'); if (!ctx) return;
  const W = canvas.width; const H = canvas.height; const cy = H / 2;
  ctx.clearRect(0, 0, W, H);

  // 胶囊底
  const pillH = H - 80;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 20; ctx.shadowOffsetY = 6;
  roundRectPath(ctx, 16, 40, W - 32, pillH, pillH / 2);
  const bg = ctx.createLinearGradient(0, 40, 0, 40 + pillH);
  bg.addColorStop(0, '#FFE082'); bg.addColorStop(1, '#FFC107');
  ctx.fillStyle = bg; ctx.fill();
  ctx.restore();

  // 喇叭 + 波纹（播放时三道波纹依次亮起）
  const ix = 110;
  ctx.fillStyle = INK;
  ctx.beginPath(); ctx.arc(ix, cy, 11, 0, Math.PI * 2); ctx.fill();
  const phase = s.playing ? (Math.floor(s.time * 3) % 3) + 1 : 3;
  ctx.strokeStyle = INK; ctx.lineWidth = 9; ctx.lineCap = 'round';
  for (let k = 1; k <= 3; k++) {
    ctx.globalAlpha = k <= phase ? 1 : 0.25;
    ctx.beginPath(); ctx.arc(ix, cy, 10 + k * 18, -Math.PI / 4, Math.PI / 4); ctx.stroke();
  }
  ctx.globalAlpha = 1;

  const left = 210; const right = W - 210;
  if (s.locked || s.error) {
    // 提示文字代替音柱
    ctx.font = `bold 44px sans-serif`; ctx.fillStyle = INK;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(s.error ? '语音加载失败' : '点击屏幕任意处开启声音', (left + right) / 2, cy);
  } else {
    // 音柱：播放中取实时频谱，加载中轻微起伏，播完后平静
    const step = (right - left) / VOICE_BARS; const bw = step * 0.55;
    for (let i = 0; i < VOICE_BARS; i++) {
      let level: number;
      if (s.playing && s.freq) {
        const bin = Math.floor((i / VOICE_BARS) * s.freq.length * 0.6);
        level = 0.12 + (s.freq[bin] / 255) * 0.88;
      } else if (s.duration === 0) {
        level = 0.2 + 0.15 * Math.sin(s.time * 4 + i * 0.6);
      } else {
        level = 0.12;
      }
      const h = Math.max(12, level * pillH * 0.75);
      ctx.fillStyle = i / VOICE_BARS < s.progress ? INK : 'rgba(78, 52, 46, 0.35)';
      roundRectPath(ctx, left + i * step, cy - h / 2, bw, h, bw / 2);
      ctx.fill();
    }
  }

  // 时长
  ctx.font = `bold 56px sans-serif`; ctx.fillStyle = INK;
  ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  ctx.fillText(s.duration > 0 ? `${Math.max(1, Math.round(s.duration))}″` : '…', W - 70, cy);
};

// --- Component: Message Card (Pointing_Up：随机一条文字便签或语音条，从星空飞到面前) ---
type MessageItem = { kind: 'note' | 'voice'; url: string };
type PlayingAudio = { source: AudioBufferSourceNode; analyser: AnalyserNode; startAt: number; duration: number; ended: boolean };

const MessageCard = ({ handMotion }: { handMotion: MutableRefObject<HandMotion> }) => {
  const groupRef = useRef<THREE.Group>(null);
  const noteMeshRef = useRef<THREE.Mesh>(null);
  const voiceMeshRef = useRef<THREE.Mesh>(null);
  const cfg = CONFIG.messages;

  // 便签 / 语音列表：页面启动时读取文件夹清单得到（用 ref 保存，供渲染循环读取最新值）
  const poolRef = useRef<MessageItem[]>([]);
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      loadManifest(NOTE_DIR),
      loadManifest(VOICE_DIR),
    ]).then(([notes, voices]) => {
      if (cancelled) return;
      poolRef.current = [
        ...notes.map(url => ({ kind: 'note' as const, url })),
        ...voices.map(url => ({ kind: 'voice' as const, url })),
      ];
    });
    return () => { cancelled = true; };
  }, []);

  // 两块画布分别作为便签、语音条的贴图
  const canvases = useMemo(() => {
    const note = document.createElement('canvas'); note.width = 768; note.height = 768;
    const voice = document.createElement('canvas'); voice.width = 1024; voice.height = 256;
    const noteTex = new THREE.CanvasTexture(note); noteTex.colorSpace = THREE.SRGBColorSpace;
    const voiceTex = new THREE.CanvasTexture(voice); voiceTex.colorSpace = THREE.SRGBColorSpace;
    return { note, voice, noteTex, voiceTex };
  }, []);

  const st = useRef({
    showing: false,        // 是否处于"展示中"（食指朝上）
    visible: false,        // 是否可见（包括飞回途中）
    kind: 'note' as MessageItem['kind'],
    lastUrl: '',
    token: 0,              // 每次展示/收回自增，用于丢弃过期的异步加载结果
    appear: 0,             // 出现程度 0~1（控制透明度和缩放）
    startPos: new THREE.Vector3(),
    currentPos: new THREE.Vector3(),
    audio: null as PlayingAudio | null,
    voiceError: false,
    freq: new Uint8Array(128),
  });
  const tmp = useMemo(() => ({ forward: new THREE.Vector3(), focusPos: new THREE.Vector3() }), []);

  const stopAudio = () => {
    const a = st.current.audio;
    if (a) { try { a.source.stop(); } catch { /* 已经停止 */ } a.source.disconnect(); a.analyser.disconnect(); }
    st.current.audio = null;
  };

  useEffect(() => () => {
    stopAudio();
    canvases.noteTex.dispose(); canvases.voiceTex.dispose();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvases]);

  const show = (camera: THREE.Camera) => {
    const s = st.current;
    const pool = poolRef.current;
    if (pool.length === 0) return; // 文件夹为空或还在探测中
    // 随机挑一条，尽量不和上一次重复
    let item = pool[Math.floor(Math.random() * pool.length)];
    if (pool.length > 1 && item.url === s.lastUrl) item = pool[(pool.indexOf(item) + 1) % pool.length];
    s.lastUrl = item.url;

    const token = ++s.token;
    s.kind = item.kind; s.showing = true; s.visible = true; s.appear = 0;
    s.voiceError = false;
    stopAudio();

    // 起点：星空中的随机位置
    s.startPos.randomDirection().multiplyScalar(40 + Math.random() * 15);
    s.currentPos.copy(s.startPos);
    groupRef.current?.quaternion.copy(camera.quaternion);

    if (item.kind === 'note') {
      drawNote(canvases.note, '…'); canvases.noteTex.needsUpdate = true;
      loadNoteText(item.url)
        .then(text => text || '（空白便签）')
        .catch(() => `没有找到 ${decodeURIComponent(item.url)}`)
        .then(text => {
          if (token !== st.current.token) return;
          drawNote(canvases.note, text); canvases.noteTex.needsUpdate = true;
        });
    } else {
      const ctx = getAudioContext();
      ctx.resume().catch(() => { /* 用户尚未与页面交互，等点击后再出声 */ });
      loadAudioBuffer(item.url).then(buffer => {
        if (token !== st.current.token) return;
        const source = ctx.createBufferSource(); source.buffer = buffer;
        const analyser = ctx.createAnalyser(); analyser.fftSize = 256; analyser.smoothingTimeConstant = 0.7;
        source.connect(analyser); analyser.connect(ctx.destination);
        const audio: PlayingAudio = { source, analyser, startAt: ctx.currentTime, duration: buffer.duration, ended: false };
        source.onended = () => { audio.ended = true; };
        source.start();
        st.current.audio = audio;
      }).catch(() => {
        if (token === st.current.token) st.current.voiceError = true;
      });
    }
  };

  const hide = () => {
    st.current.showing = false;
    st.current.token++; // 作废还没完成的加载
    stopAudio();
  };

  useFrame((stateObj, delta) => {
    const group = groupRef.current; if (!group) return;
    const s = st.current;
    const camera = stateObj.camera;
    const dt = Math.min(delta, 0.1);

    // 食指朝上出现 → 随机展示一条；放下 → 飞回星空
    const want = handMotion.current.point;
    if (want && !s.showing) show(camera);
    else if (!want && s.showing) hide();

    if (!s.visible) { group.visible = false; return; }
    group.visible = true;

    const k = 1 - Math.exp(-cfg.speed * dt);
    if (s.showing) {
      camera.getWorldDirection(tmp.forward);
      tmp.focusPos.copy(camera.position).addScaledVector(tmp.forward, cfg.distance);
      s.currentPos.lerp(tmp.focusPos, k);
      group.quaternion.slerp(camera.quaternion, k); // 正面朝向用户
    } else {
      s.currentPos.lerp(s.startPos, k * 0.6);
    }
    group.position.copy(s.currentPos);

    s.appear = MathUtils.damp(s.appear, s.showing ? 1 : 0, cfg.speed, dt);
    group.scale.setScalar(0.2 + 0.8 * s.appear);
    if (!s.showing && s.appear < 0.02) { s.visible = false; group.visible = false; return; }

    const isNote = s.kind === 'note';
    if (noteMeshRef.current) {
      noteMeshRef.current.visible = isNote;
      (noteMeshRef.current.material as THREE.MeshBasicMaterial).opacity = s.appear;
    }
    if (voiceMeshRef.current) {
      voiceMeshRef.current.visible = !isNote;
      (voiceMeshRef.current.material as THREE.MeshBasicMaterial).opacity = s.appear;
    }

    // 语音条每帧重绘（音柱随声音跳动）
    if (!isNote) {
      const a = s.audio; const ctx = audioCtx;
      let progress = 0; let playing = false; let duration = 0;
      if (a && ctx) {
        duration = a.duration;
        progress = a.ended ? 1 : MathUtils.clamp((ctx.currentTime - a.startAt) / a.duration, 0, 1);
        playing = !a.ended && ctx.state === 'running';
        if (playing) a.analyser.getByteFrequencyData(s.freq);
      }
      drawVoice(canvases.voice, {
        time: stateObj.clock.elapsedTime, progress, duration, playing,
        locked: !!a && !!ctx && ctx.state !== 'running' && !a.ended,
        error: s.voiceError,
        freq: playing ? s.freq : null,
      });
      canvases.voiceTex.needsUpdate = true;
    }
  });

  const tint = new THREE.Color(cfg.brightness, cfg.brightness, cfg.brightness);
  return (
    <group ref={groupRef} visible={false}>
      <mesh ref={noteMeshRef} scale={[cfg.noteSize, cfg.noteSize, 1]} renderOrder={1000}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial map={canvases.noteTex} color={tint} transparent opacity={0} toneMapped={false} depthTest={false} depthWrite={false} />
      </mesh>
      <mesh ref={voiceMeshRef} scale={[cfg.voiceWidth, cfg.voiceWidth / 4, 1]} renderOrder={1000}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial map={canvases.voiceTex} color={tint} transparent opacity={0} toneMapped={false} depthTest={false} depthWrite={false} />
      </mesh>
    </group>
  );
};

// --- Main Scene Experience ---
const MIN_POLAR_ANGLE = Math.PI / 6;   // 视角最高（俯视）
const MAX_POLAR_ANGLE = Math.PI / 1.7; // 视角最低（仰视）

const Experience = ({ sceneState, handMotion, handActive }: { sceneState: 'CHAOS' | 'FORMED', handMotion: MutableRefObject<HandMotion>, handActive: boolean }) => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const controlsRef = useRef<any>(null);
  const photos = usePhotos(); // 照片缺失时为空，不影响其余场景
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
      <Environment files="/hdri/dikhololo_night_1k.hdr" background={false} />

      <ambientLight intensity={0.4} color="#003311" />
      <pointLight position={[30, 30, 30]} intensity={100} color={CONFIG.colors.warmLight} />
      <pointLight position={[-30, 10, -30]} intensity={50} color={CONFIG.colors.gold} />
      <pointLight position={[0, -20, 10]} intensity={30} color="#ffffff" />

      <group position={[0, -6, 0]}>
        <Foliage state={sceneState} />
        <Suspense fallback={null}>
           {photos.body.length > 0 && <PhotoOrnaments state={sceneState} handMotion={handMotion} textures={photos.body} />}
           <ChristmasElements state={sceneState} />
           <FairyLights state={sceneState} />
           <TopStar state={sceneState} photo={photos.top} />
        </Suspense>
        <Sparkles count={600} scale={50} size={8} speed={0.4} opacity={0.4} color={CONFIG.colors.silver} />
      </group>

      {/* 便签 / 语音条使用世界坐标，不放进树的偏移组 */}
      <MessageCard handMotion={handMotion} />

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
    const { flickThreshold, rotateAccel, tiltAccel, smoothing, pinchEnter, pinchExit, pinchIndexReach, pointScore, pointEnterMs, pointExitMs } = CONFIG.gesture;

    // Pointing_Up 去抖：持续出现 pointEnterMs 才置为 true，持续消失 pointExitMs 才置为 false
    let pointSince = 0; let pointLostSince = 0;
    const updatePoint = (raw: boolean) => {
      const now = performance.now();
      if (raw) {
        pointLostSince = 0;
        if (!pointSince) pointSince = now;
        if (!motion.point && now - pointSince >= pointEnterMs) motion.point = true;
      } else {
        pointSince = 0;
        if (motion.point) {
          if (!pointLostSince) pointLostSince = now;
          if (now - pointLostSince >= pointExitMs) { motion.point = false; pointLostSince = 0; }
        }
      }
    };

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
        // 捏住照片 / 展示便签时不拨动视角，保证内容静止展示
        if (dt > 0 && dt < 0.25 && !motion.pinch && !motion.point) {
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
        const vision = await FilesetResolver.forVisionTasks("/mediapipe");
        gestureRecognizer = await GestureRecognizer.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: "/mediapipe/gesture_recognizer.task",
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
              // 捏优先：捏的时候不认 Pointing_Up
              updatePoint(!motion.pinch && name === "Pointing_Up" && score > pointScore);
              if (motion.pinch) {
                // 捏的时候忽略张开/握拳分类，防止被误识别后触发散开或聚合
                if (debugMode) onStatus("DETECTED: PINCH");
              } else if (motion.point) {
                if (debugMode) onStatus("DETECTED: Pointing_Up");
              } else if (score > 0.4) {
                 if (name === "Open_Palm") onGesture("CHAOS"); if (name === "Closed_Fist") onGesture("FORMED");
                 if (debugMode) onStatus(`DETECTED: ${name}`);
              }
              if (results.landmarks.length > 0) trackHandMotion(results.landmarks[0]);
            } else {
              resetHandMotion();
              updatePoint(false); // 手离开画面：超过 pointExitMs 后便签飞回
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
  const handMotion = useRef<HandMotion>({ lastX: null, lastY: null, lastT: 0, handVx: 0, handVy: 0, velAz: 0, velPolar: 0, active: false, pinch: false, point: false });
  const [handActive, setHandActive] = useState(false);
  const [aiStatus, setAiStatus] = useState("INITIALIZING...");
  const [debugMode, setDebugMode] = useState(false);

  // 浏览器要求用户与页面交互后才能播放声音：首次点击/按键时解锁音频
  useEffect(() => {
    const unlock = () => { getAudioContext().resume().catch(() => { /* ignore */ }); };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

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
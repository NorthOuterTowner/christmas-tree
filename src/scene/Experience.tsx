// 主场景：相机、灯光、环境、树的各个组成部分、后期处理
import { Suspense, useRef } from 'react';
import type { MutableRefObject } from 'react';
import { OrbitControls, Environment, PerspectiveCamera, Stars, Sparkles } from '@react-three/drei';
import { EffectComposer, Bloom, Vignette } from '@react-three/postprocessing';
import { CONFIG, ENVIRONMENT_HDR, MAX_POLAR_ANGLE, MIN_POLAR_ANGLE } from '../config';
import type { LoadedPhotos } from '../hooks/usePhotos';
import type { HandMotion, SceneState } from '../types';
import { Aurora } from './Aurora';
import { ChristmasElements } from './ChristmasElements';
import { FairyLights } from './FairyLights';
import { Foliage } from './Foliage';
import { MessageCard } from './MessageCard';
import { NightSky } from './NightSky';
import { PhotoOrnaments } from './PhotoOrnaments';
import { PresentPiles } from './PresentPiles';
import { Snowfall } from './Snowfall';
import { TopStar } from './TopStar';
import { TreeBranches } from './TreeBranches';
import { useGestureCamera } from './useGestureCamera';

type Props = {
  sceneState: SceneState;
  handMotion: MutableRefObject<HandMotion>;
  handActive: boolean; // 检测到手时暂停自动旋转
  photos: LoadedPhotos; // 由 App 提前加载；照片缺失时为空，不影响其余场景
};

export const Experience = ({ sceneState, handMotion, handActive, photos }: Props) => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const controlsRef = useRef<any>(null);
  useGestureCamera(controlsRef, handMotion);

  return (
    <>
      <PerspectiveCamera makeDefault position={[0, 8, 60]} fov={45} />
      <OrbitControls ref={controlsRef} enablePan={false} enableZoom={true} minDistance={30} maxDistance={120} autoRotate={!handActive && sceneState === 'FORMED'} autoRotateSpeed={0.3} minPolarAngle={MIN_POLAR_ANGLE} maxPolarAngle={MAX_POLAR_ANGLE} />

      <color attach="background" args={[CONFIG.sky.zenith]} />
      {/* 夜空渐变底色：在星星、极光之下 */}
      <NightSky />
      <Stars radius={CONFIG.stars.radius} depth={CONFIG.stars.depth} count={CONFIG.stars.count} factor={CONFIG.stars.factor} saturation={0} fade speed={1} />
      <Environment files={ENVIRONMENT_HDR} background={false} />

      <ambientLight intensity={0.4} color="#003311" />
      <pointLight position={[30, 30, 30]} intensity={100} color={CONFIG.colors.warmLight} />
      <pointLight position={[-30, 10, -30]} intensity={50} color={CONFIG.colors.gold} />
      <pointLight position={[0, -20, 10]} intensity={30} color="#ffffff" />

      <group position={[0, -6, 0]}>
        <TreeBranches state={sceneState} />
        <PresentPiles state={sceneState} />
        <Foliage state={sceneState} />
        <Suspense fallback={null}>
          {photos.body.length > 0 && <PhotoOrnaments state={sceneState} handMotion={handMotion} textures={photos.body} />}
          <ChristmasElements state={sceneState} />
          <FairyLights state={sceneState} />
          <TopStar state={sceneState} photo={photos.top} />
        </Suspense>
        <Sparkles count={CONFIG.sparkles.count} scale={CONFIG.sparkles.scale} size={8} speed={0.4} opacity={0.4} color={CONFIG.colors.silver} />
      </group>

      {/* 下雪、极光、便签 / 语音条使用世界坐标，不放进树的偏移组 */}
      <Snowfall state={sceneState} />
      <Aurora state={sceneState} />
      <MessageCard handMotion={handMotion} />

      <EffectComposer multisampling={CONFIG.render.multisampling}>
        <Bloom luminanceThreshold={0.8} luminanceSmoothing={0.1} intensity={1.5} radius={0.5} mipmapBlur />
        {/* 暗角：darkness 过高会把画面四周压成纯黑 */}
        <Vignette eskil={false} offset={0.1} darkness={0.8} />
      </EffectComposer>
    </>
  );
};

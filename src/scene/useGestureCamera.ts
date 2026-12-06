// 手势"拨动"视角：读取手势识别写入的角速度，按惯性衰减后绕树旋转/俯仰相机
import { useMemo } from 'react';
import type { MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { MathUtils } from 'three';
import { CONFIG, MAX_POLAR_ANGLE, MIN_POLAR_ANGLE } from '../config';
import type { HandMotion } from '../types';

export const useGestureCamera = (
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  controlsRef: MutableRefObject<any>,
  handMotion: MutableRefObject<HandMotion>,
) => {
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
    if (dAz === 0 && dPolar === 0) return;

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
  });
};

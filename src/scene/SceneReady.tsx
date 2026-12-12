// 场景渲染满若干帧后通知一次。前几帧要编译着色器、上传几何体，画面会卡，
// App 等这几帧过去后再把画布淡入，避免把卡顿的画面展示出来
import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';

export const SceneReady = ({ frames, onReady }: { frames: number; onReady: () => void }) => {
  const count = useRef(0);
  const done = useRef(false);
  useFrame(() => {
    if (done.current) return;
    count.current += 1;
    if (count.current >= frames) {
      done.current = true;
      onReady();
    }
  });
  return null;
};

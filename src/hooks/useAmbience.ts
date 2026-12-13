// 背景音：启动时预加载音频；started 为 true 后开始播放暴风雪和圣诞音乐（只启动一次），
// 暴风雪的音量跟随树的状态（formed 为聚合）。播放逻辑见 lib/sounds.ts
import { useEffect } from 'react';
import { preloadSounds, setBlizzardActive, startAmbience } from '../lib/sounds';

export const useAmbience = (started: boolean, formed: boolean) => {
  useEffect(() => {
    preloadSounds();
  }, []);

  useEffect(() => {
    if (started) startAmbience();
  }, [started]);

  useEffect(() => {
    setBlizzardActive(formed);
  }, [formed]);
};

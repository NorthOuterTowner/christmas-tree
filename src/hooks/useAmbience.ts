// 背景音：启动时预加载音频；started 为 true 后开始播放暴风雪和圣诞音乐（只启动一次），
// 暴风雪的音量跟随树的状态（formed 为聚合）。播放逻辑见 lib/sounds.ts
import { useEffect } from 'react';
import { getAudioContext } from '../lib/audio';
import { perfEvent } from '../lib/perfLog';
import { preloadSounds, setBlizzardActive, startAmbience } from '../lib/sounds';

export const useAmbience = (started: boolean, formed: boolean) => {
  useEffect(() => {
    preloadSounds();
  }, []);

  useEffect(() => {
    if (!started) return;
    startAmbience();
    perfEvent(`声音：开始播放背景音（音频状态 ${getAudioContext().state}，suspended 表示还要等用户点击后才出声）`);
  }, [started]);

  useEffect(() => {
    setBlizzardActive(formed);
  }, [formed]);
};

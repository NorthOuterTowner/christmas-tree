// 浏览器要求用户与页面交互后才能播放声音：首次点击/按键时解锁音频
import { useEffect } from 'react';
import { getAudioContext } from '../lib/audio';

export const useAudioUnlock = () => {
  useEffect(() => {
    const unlock = () => { getAudioContext().resume().catch(() => { /* ignore */ }); };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);
};

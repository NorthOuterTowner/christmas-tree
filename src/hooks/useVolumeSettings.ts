// 读取当前的音量设置（总音量、是否静音、各类声音的比例），设置变化时（包括从设置文件读到之后）自动刷新
import { useSyncExternalStore } from 'react';
import { getVolumeSettings, subscribeVolume } from '../lib/audio';

export const useVolumeSettings = () => useSyncExternalStore(subscribeVolume, getVolumeSettings);

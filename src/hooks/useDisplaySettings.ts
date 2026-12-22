// 读取当前的画面设置（极光画质），设置变化时（包括从设置文件读到之后）自动刷新
import { useSyncExternalStore } from 'react';
import { getDisplaySettings, subscribeDisplay } from '../lib/displaySettings';

export const useDisplaySettings = () => useSyncExternalStore(subscribeDisplay, getDisplaySettings);

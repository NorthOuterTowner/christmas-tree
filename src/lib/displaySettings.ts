// 画面设置：目前只有极光的画质（不显示 / 中等 / 完全体），让配置较低的电脑也能流畅运行。
// 与音量设置（lib/audio.ts）一样，界面通过 subscribeDisplay / getDisplaySettings 读取（hooks/useDisplaySettings.ts）；
// 界面调节时调用 lib/userSettings.ts 的 updateDisplaySettings（会保存到设置文件），不要直接调用这里的 setDisplaySettings
import { CONFIG } from '../config';

export type AuroraQuality = 'off' | 'medium' | 'full';
export const AURORA_QUALITIES: AuroraQuality[] = ['off', 'medium', 'full'];

export interface DisplaySettings {
  aurora: AuroraQuality;
}

export const isAuroraQuality = (v: unknown): v is AuroraQuality =>
  typeof v === 'string' && (AURORA_QUALITIES as string[]).includes(v);

let settings: DisplaySettings = { aurora: CONFIG.aurora.defaultQuality };
const listeners = new Set<() => void>();

export const getDisplaySettings = () => settings;

export const subscribeDisplay = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

// 应用新的画面设置（不保存，保存由 lib/userSettings.ts 负责）。每次修改都换成新对象
export const setDisplaySettings = (next: DisplaySettings) => {
  if (next.aurora === settings.aurora) return;
  settings = { aurora: next.aurora };
  listeners.forEach(fn => fn());
};

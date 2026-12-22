// 用户设置的读取与保存：音量（总音量、是否静音、各类声音的比例）和画面（极光画质），格式见 lib/settingsYaml.ts
//
// 启动时读取设置文件：文件不存在、缺少某一项或格式不对时，对应的项使用 CONFIG.volume、CONFIG.aurora.defaultQuality 的默认值。
// 用户每次调节后（停止调节 SAVE_DELAY_MS 后）把当前的全部设置写回文件。
//
// 设置文件存放的位置：
//   桌面端（Tauri）：由 src-tauri/src/main.rs 的 load_settings / save_settings 读写
//                    系统的应用配置目录，Windows 上为 %APPDATA%\com.christmastree.desktop\settings.yaml
//   开发模式（npm run dev）：由 vite.config.ts 的 user-settings 插件读写项目根目录的 user-settings.yaml
//   其他情况（构建后的网页直接部署）：没有可写的文件，保存到浏览器的 localStorage，内容同样是这份 YAML
import { getVolumeSettings, setVolumeSettings } from './audio';
import type { AudioChannel } from './audio';
import { looksLikeHtml } from './assets';
import { getDisplaySettings, setDisplaySettings } from './displaySettings';
import type { DisplaySettings } from './displaySettings';
import { parseYaml, readDisplaySettings, readVolumeSettings, serializeUserSettings } from './settingsYaml';

const DEV_ENDPOINT = '/__user-settings';
const STORAGE_KEY = 'christmas-tree:user-settings';
const SAVE_DELAY_MS = 400;     // 拖动滑块时不每一步都写文件，停下这么久后再写
const LOAD_TIMEOUT_MS = 1000;  // 烟花音效最多等设置读取这么久

interface SettingsStore {
  read: () => Promise<string | null>;
  write: (text: string, urgent: boolean) => Promise<void>;
}

type TauriInvoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

// tauri.conf.json 中开启了 withGlobalTauri，桌面端的 window 上有 __TAURI__
const getTauriInvoke = (): TauriInvoke | null => {
  const w = window as unknown as { __TAURI__?: { core?: { invoke?: TauriInvoke } } };
  return w.__TAURI__?.core?.invoke ?? null;
};

const createStore = (): SettingsStore => {
  const invoke = getTauriInvoke();
  if (invoke) {
    return {
      read: () => invoke<string | null>('load_settings'),
      write: text => invoke<void>('save_settings', { content: text })
    };
  }
  if (import.meta.env.DEV) {
    return {
      read: async () => {
        const r = await fetch(DEV_ENDPOINT, { cache: 'no-store' });
        if (r.status === 404) return null;
        if (!r.ok) throw new Error(`${DEV_ENDPOINT} ${r.status}`);
        const text = await r.text();
        return looksLikeHtml(text) ? null : text;
      },
      write: async (text, urgent) => {
        // urgent：页面关闭时写入，keepalive 让请求在页面卸载后仍能发出
        const r = await fetch(DEV_ENDPOINT, {
          method: 'PUT',
          headers: { 'Content-Type': 'text/yaml; charset=utf-8' },
          body: text,
          keepalive: urgent
        });
        if (!r.ok) throw new Error(`${DEV_ENDPOINT} ${r.status}`);
      }
    };
  }
  return {
    read: async () => localStorage.getItem(STORAGE_KEY),
    write: async text => localStorage.setItem(STORAGE_KEY, text)
  };
};

let store: SettingsStore | null = null;
let loadTask: Promise<void> | null = null;    // 实际的读取过程
let loadReady: Promise<void> | null = null;   // 读取完成或超时
let volumeChangedByUser = false;
let displayChangedByUser = false;
let saveTimer: number | null = null;

const writeNow = (urgent = false) => {
  if (saveTimer !== null) {
    window.clearTimeout(saveTimer);
    saveTimer = null;
  }
  const text = serializeUserSettings(getVolumeSettings(), getDisplaySettings());
  // 等读取结束后再写，避免在读到文件之前就用默认值覆盖它
  (loadTask ?? Promise.resolve())
    .then(() => store?.write(text, urgent))
    .catch(err => console.warn('[settings] 保存设置失败', err));
};

// 启动时调用一次（main.tsx），之后再调用返回同一个 Promise。
// Promise 在读取完成、或等待超过 LOAD_TIMEOUT_MS 时完成；超时后读到的设置仍会应用
export const loadUserSettings = () => {
  if (loadReady) return loadReady;
  store = createStore();
  const current = store;
  loadTask = (async () => {
    try {
      const text = await current.read();
      if (text == null) return;
      const doc = parseYaml(text);
      // 读取期间用户已经调过某一组设置：这一组以用户的调节为准
      if (!volumeChangedByUser) {
        const saved = readVolumeSettings(doc);
        const d = getVolumeSettings();
        setVolumeSettings({
          master: saved.master ?? d.master,
          muted: saved.muted ?? d.muted,
          channels: { ...d.channels, ...saved.channels }
        });
      }
      if (!displayChangedByUser) {
        const saved = readDisplaySettings(doc);
        setDisplaySettings({ aurora: saved.aurora ?? getDisplaySettings().aurora });
      }
    } catch (err) {
      console.warn('[settings] 读取设置失败，使用默认值', err);
    }
  })();
  loadReady = Promise.race([loadTask, new Promise<void>(r => window.setTimeout(r, LOAD_TIMEOUT_MS))]);
  // 页面关闭时还有没写入的调节：立即写入
  window.addEventListener('pagehide', () => {
    if (saveTimer !== null) writeNow(true);
  });
  return loadReady;
};

// 界面调节音量时调用：立即生效，并在停止调节后保存到设置文件
export const updateVolumeSettings = (patch: {
  master?: number;
  muted?: boolean;
  channels?: Partial<Record<AudioChannel, number>>;
}) => {
  volumeChangedByUser = true;
  const cur = getVolumeSettings();
  setVolumeSettings({
    master: patch.master ?? cur.master,
    muted: patch.muted ?? cur.muted,
    channels: { ...cur.channels, ...patch.channels }
  });
  scheduleSave();
};

// 界面调节画面设置（极光画质）时调用：立即生效，并保存到设置文件
export const updateDisplaySettings = (patch: Partial<DisplaySettings>) => {
  displayChangedByUser = true;
  setDisplaySettings({ ...getDisplaySettings(), ...patch });
  scheduleSave();
};

const scheduleSave = () => {
  if (saveTimer !== null) window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => writeNow(), SAVE_DELAY_MS);
};

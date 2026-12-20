// 桌面端：阻止整个页面被缩放，只让 3D 场景响应双指缩放。
// 触控板的双指缩放在 Windows 上以"按住 Ctrl 的滚轮"事件发给网页。WebView2 默认把它当作页面缩放并直接拦截，
// 网页收不到，所以 tauri.conf.json 开启了 zoomHotkeysEnabled，让事件交给网页；但这样一来，
// 在卷轴、按钮等画布以外的地方双指缩放或按 Ctrl + / Ctrl - 时，整个界面会被放大。
// 这里在全局阻止 Ctrl+滚轮和缩放快捷键的默认行为（页面缩放）。阻止默认行为不影响事件传递，
// 画布上的视角控件（OrbitControls）照常收到 Ctrl+滚轮并缩放镜头。
// 只在桌面端生效（window 上有 __TAURI__），浏览器中保留浏览器自己的页面缩放
import { useEffect } from 'react';

const ZOOM_KEYS = new Set(['+', '=', '-', '_', '0']);

export const usePreventPageZoom = () => {
  useEffect(() => {
    if (!('__TAURI__' in window)) return;
    const onWheel = (e: WheelEvent) => { if (e.ctrlKey) e.preventDefault(); };
    const onKeyDown = (e: KeyboardEvent) => { if (e.ctrlKey && ZOOM_KEYS.has(e.key)) e.preventDefault(); };
    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);
};

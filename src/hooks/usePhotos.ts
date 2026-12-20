// 照片加载：按清单加载，缺失或损坏的图片直接跳过，不会让场景报错。
// enabled 为 true 后才开始加载（App 在卷轴展开完成后开始，与烟花同时进行，3D 场景创建前加载完）。
// 图片用 createImageBitmap 在浏览器的后台线程解码（ImageBitmapLoader），不占用主线程；
// 用普通 <img> 加载时，解码会推迟到第一次上传显卡时在主线程上进行，几十张照片会让场景出现的那一刻卡住
import { useEffect, useState } from 'react';
import * as THREE from 'three';
import { CONFIG, PHOTO_DIR, TOP_PHOTO_NAME } from '../config';
import { fileNameOf, loadManifest } from '../lib/assets';
import { perfEvent } from '../lib/perfLog';

// ready：清单中的照片都已加载完（或已跳过）
export type LoadedPhotos = { top: THREE.Texture | null; body: THREE.Texture[]; ready: boolean };

const canDecodeOffThread = typeof createImageBitmap === 'function';

const loadPhotoTexture = async (url: string) => {
  let texture: THREE.Texture;
  if (canDecodeOffThread) {
    const loader = new THREE.ImageBitmapLoader();
    // ImageBitmap 上传时不能再翻转，解码时就翻转好；premultiplyAlpha 与 three.js 的默认处理一致
    loader.setOptions({ imageOrientation: 'flipY', premultiplyAlpha: 'none' });
    const bitmap = await loader.loadAsync(url);
    texture = new THREE.Texture(bitmap);
    texture.flipY = false;
    texture.needsUpdate = true;
    // 纹理释放时一并释放解码后的图片
    texture.addEventListener('dispose', () => bitmap.close());
  } else {
    texture = await new THREE.TextureLoader().loadAsync(url);
  }
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
};

// 性能日志：照片的数量、加载用时、分辨率范围，以及解码后在显存中大约占多少（RGBA 每像素 4 字节，mipmap 再加约 1/3）
const logPhotoSummary = (textures: THREE.Texture[], listed: number, elapsed: number) => {
  if (!CONFIG.perf.enabled) return;
  let maxPixels = 0; let minPixels = Infinity; let maxSize = '-'; let minSize = '-'; let totalPixels = 0;
  for (const tex of textures) {
    const { width = 0, height = 0 } = (tex.image ?? {}) as { width?: number; height?: number };
    const pixels = width * height;
    totalPixels += pixels;
    if (pixels > maxPixels) { maxPixels = pixels; maxSize = `${width}×${height}`; }
    if (pixels < minPixels) { minPixels = pixels; minSize = `${width}×${height}`; }
  }
  const vramMb = (totalPixels * 4 * 4) / 3 / 1048576;
  perfEvent(`照片：加载完成 ${textures.length}/${listed} 张，用时 ${Math.round(elapsed)} ms（${canDecodeOffThread ? '后台解码' : '主线程解码'}）| 分辨率 最大 ${maxSize} 最小 ${minSize} | 解码后约 ${Math.round(vramMb)} MB`);
};

// 文件名（去掉扩展名）为 top 的是树顶照片，其余都是树身照片
const isTopPhoto = (url: string) => fileNameOf(url).replace(/\.[^.]+$/, '').toLowerCase() === TOP_PHOTO_NAME;

export const usePhotos = (enabled: boolean): LoadedPhotos => {
  const [photos, setPhotos] = useState<LoadedPhotos>({ top: null, body: [], ready: false });

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let loaded: THREE.Texture[] = [];

    (async () => {
      const loadStart = performance.now();
      const urls = await loadManifest(PHOTO_DIR);
      perfEvent(`照片：清单中有 ${urls.length} 张，开始加载`);
      const topUrl = urls.find(isTopPhoto) ?? null;
      const bodyUrls = urls.filter(u => !isTopPhoto(u));

      const [topResult, ...bodyResults] = await Promise.allSettled([
        topUrl ? loadPhotoTexture(topUrl) : Promise.resolve(null),
        ...bodyUrls.map(u => loadPhotoTexture(u)),
      ]);

      const top = topResult.status === 'fulfilled' ? topResult.value : null;
      if (topResult.status === 'rejected') console.warn(`[photos] 加载失败，已跳过：${fileNameOf(topUrl ?? '')}`);
      const body: THREE.Texture[] = [];
      bodyResults.forEach((r, i) => {
        if (r.status === 'fulfilled' && r.value) body.push(r.value);
        else console.warn(`[photos] 加载失败，已跳过：${fileNameOf(bodyUrls[i])}`);
      });

      loaded = top ? [top, ...body] : body;
      logPhotoSummary(loaded, urls.length, performance.now() - loadStart);
      if (cancelled) { loaded.forEach(t => t.dispose()); return; }
      setPhotos({ top, body, ready: true });
    })().catch(() => {
      // 清单读取等意外失败：不显示照片，场景照常启动
      if (!cancelled) setPhotos({ top: null, body: [], ready: true });
    });

    return () => {
      cancelled = true;
      loaded.forEach(t => t.dispose());
    };
  }, [enabled]);

  return photos;
};

// 照片加载：按清单加载，缺失或损坏的图片直接跳过，不会让场景报错
import { useEffect, useState } from 'react';
import * as THREE from 'three';
import { CONFIG, PHOTO_DIR, TOP_PHOTO_NAME } from '../config';
import { fileNameOf, loadManifest } from '../lib/assets';
import { perfEvent } from '../lib/perfLog';

export type LoadedPhotos = { top: THREE.Texture | null; body: THREE.Texture[] };

const loadPhotoTexture = (loader: THREE.TextureLoader, url: string) =>
  loader.loadAsync(url).then(tex => {
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  });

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
  perfEvent(`照片：加载完成 ${textures.length}/${listed} 张，用时 ${Math.round(elapsed)} ms | 分辨率 最大 ${maxSize} 最小 ${minSize} | 解码后约 ${Math.round(vramMb)} MB`);
};

// 文件名（去掉扩展名）为 top 的是树顶照片，其余都是树身照片
const isTopPhoto = (url: string) => fileNameOf(url).replace(/\.[^.]+$/, '').toLowerCase() === TOP_PHOTO_NAME;

export const usePhotos = (): LoadedPhotos => {
  const [photos, setPhotos] = useState<LoadedPhotos>({ top: null, body: [] });

  useEffect(() => {
    let cancelled = false;
    let loaded: THREE.Texture[] = [];
    const loader = new THREE.TextureLoader();

    (async () => {
      const loadStart = performance.now();
      const urls = await loadManifest(PHOTO_DIR);
      perfEvent(`照片：清单中有 ${urls.length} 张，开始加载`);
      const topUrl = urls.find(isTopPhoto) ?? null;
      const bodyUrls = urls.filter(u => !isTopPhoto(u));

      const [topResult, ...bodyResults] = await Promise.allSettled([
        topUrl ? loadPhotoTexture(loader, topUrl) : Promise.resolve(null),
        ...bodyUrls.map(u => loadPhotoTexture(loader, u)),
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
      setPhotos({ top, body });
    })();

    return () => {
      cancelled = true;
      loaded.forEach(t => t.dispose());
    };
  }, []);

  return photos;
};

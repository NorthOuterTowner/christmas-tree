// 照片加载：按清单加载，缺失或损坏的图片直接跳过，不会让场景报错
import { useEffect, useState } from 'react';
import * as THREE from 'three';
import { PHOTO_DIR, TOP_PHOTO_NAME } from '../config';
import { fileNameOf, loadManifest } from '../lib/assets';

export type LoadedPhotos = { top: THREE.Texture | null; body: THREE.Texture[] };

const loadPhotoTexture = (loader: THREE.TextureLoader, url: string) =>
  loader.loadAsync(url).then(tex => {
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  });

// 文件名（去掉扩展名）为 top 的是树顶照片，其余都是树身照片
const isTopPhoto = (url: string) => fileNameOf(url).replace(/\.[^.]+$/, '').toLowerCase() === TOP_PHOTO_NAME;

export const usePhotos = (): LoadedPhotos => {
  const [photos, setPhotos] = useState<LoadedPhotos>({ top: null, body: [] });

  useEffect(() => {
    let cancelled = false;
    let loaded: THREE.Texture[] = [];
    const loader = new THREE.TextureLoader();

    (async () => {
      const urls = await loadManifest(PHOTO_DIR);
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

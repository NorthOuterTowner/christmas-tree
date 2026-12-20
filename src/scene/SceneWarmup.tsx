// 场景预热：3D 场景创建后、开始渲染前，先在后台编译全部着色器，再把纹理逐帧上传到显卡，完成后通知 App 开始渲染。
// 不预热时，这些工作都挤在第一帧里同步完成（着色器编译 + 几十张照片上传），主线程和显卡会卡住几百毫秒，
// 此时还在播放的烟花淡出、卷轴等页面动画也会一起卡顿。
// 预热期间画布的 frameloop 为 'never'，不渲染任何画面（见 App.tsx）
import { useEffect, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { perfEvent } from '../lib/perfLog';

const nextFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

// 收集场景中所有材质用到的纹理（材质属性和 ShaderMaterial 的 uniforms），以及环境贴图
const collectTextures = (scene: THREE.Scene) => {
  const textures = new Set<THREE.Texture>();
  const add = (value: unknown) => {
    if (value instanceof THREE.Texture && !(value as THREE.Texture & { isRenderTargetTexture?: boolean }).isRenderTargetTexture && value.image) {
      textures.add(value);
    }
  };
  scene.traverse(obj => {
    const material = (obj as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (!material) return;
    for (const m of Array.isArray(material) ? material : [material]) {
      Object.values(m).forEach(add);
      const uniforms = (m as THREE.ShaderMaterial).uniforms;
      if (uniforms) Object.values(uniforms).forEach(u => add(u?.value));
    }
  });
  add(scene.environment);
  return [...textures];
};

export const SceneWarmup = ({ onDone }: { onDone: () => void }) => {
  const gl = useThree(s => s.gl);
  const scene = useThree(s => s.scene);
  const camera = useThree(s => s.camera);
  const latest = useRef(onDone);
  useEffect(() => { latest.current = onDone; });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      await nextFrame(); // 等 React 把场景全部挂载好、默认相机设置好
      if (cancelled) return;
      const start = performance.now();

      // 暂时显示隐藏的物体（雪、极光等），让它们的着色器一起编译，之后恢复
      const hidden: THREE.Object3D[] = [];
      scene.traverse(obj => { if (!obj.visible) { hidden.push(obj); obj.visible = true; } });
      const parallel = gl.extensions.has('KHR_parallel_shader_compile');
      try {
        // 支持 KHR_parallel_shader_compile 时着色器在显卡驱动中并行编译，不阻塞主线程
        await gl.compileAsync(scene, camera);
      } catch (err) {
        perfEvent(`启动：着色器预编译出错，改为渲染时编译：${err instanceof Error ? err.message : String(err)}`);
      }
      hidden.forEach(obj => { obj.visible = false; });
      const compiledAt = performance.now();
      if (cancelled) return;

      // 纹理逐帧上传：每帧只上传一张，把几十张照片的上传分摊到几十帧里
      const textures = collectTextures(scene);
      for (const texture of textures) {
        if (cancelled) return;
        gl.initTexture(texture);
        await nextFrame();
      }
      perfEvent(`启动：场景预热完成，着色器编译 ${Math.round(compiledAt - start)} ms（${parallel ? '并行' : '不支持并行，阻塞'}），上传纹理 ${textures.length} 张 ${Math.round(performance.now() - compiledAt)} ms`);
      if (!cancelled) latest.current();
    })();
    return () => { cancelled = true; };
  }, [gl, scene, camera]);

  return null;
};

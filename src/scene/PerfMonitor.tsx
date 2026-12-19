// 性能日志的 3D 部分：记录渲染器信息，并逐帧统计帧间隔、场景 JS 耗时和绘制命令数，交给 lib/perfLog.ts 汇总。
// 用 R3F 的全局回调 addEffect / addAfterEffect 夹住每一帧（所有 useFrame 和后期处理渲染都在两者之间），
// 不用 useFrame：正优先级的 useFrame 会改变 R3F 的渲染方式
import { useEffect } from 'react';
import { addAfterEffect, addEffect, useThree } from '@react-three/fiber';
import { CONFIG } from '../config';
import { perfEvent, perfFrame, perfRenderMemory } from '../lib/perfLog';

export const PerfMonitor = () => {
  const gl = useThree(s => s.gl);
  const width = useThree(s => s.size.width);
  const height = useThree(s => s.size.height);
  const dpr = useThree(s => s.viewport.dpr);

  // 渲染器信息：显卡型号、WebGL 版本、抗锯齿、阴影等
  useEffect(() => {
    if (!CONFIG.perf.enabled) return;
    const ctx = gl.getContext();
    const debugInfo = ctx.getExtension('WEBGL_debug_renderer_info');
    const gpu = debugInfo ? ctx.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) : ctx.getParameter(ctx.RENDERER);
    const attrs = ctx.getContextAttributes();
    perfEvent([
      '渲染器：3D 画布已创建',
      `显卡 ${String(gpu)}`,
      `WebGL${gl.capabilities.isWebGL2 ? '2' : '1'}`,
      `画布自带抗锯齿 ${attrs?.antialias ? '开' : '关'}`,
      `阴影 ${gl.shadowMap.enabled ? '开' : '关'}`,
      `最大纹理 ${gl.capabilities.maxTextureSize}`,
    ].join(' | '));

    const canvas = gl.domElement;
    const onLost = () => perfEvent('渲染器：WebGL 上下文丢失（显卡驱动重置或显存不足）');
    const onRestored = () => perfEvent('渲染器：WebGL 上下文已恢复');
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);

    // 后期处理一帧会渲染多次，关闭自动清零，改为每帧开始时手动清零，统计整帧的绘制量
    const prevAutoReset = gl.info.autoReset;
    gl.info.autoReset = false;
    gl.info.reset();
    let frameStart = 0;
    let lastTimestamp = 0;
    const offBefore = addEffect(() => {
      frameStart = performance.now();
    });
    const offAfter = addAfterEffect(timestamp => {
      const sceneMs = performance.now() - frameStart;
      const { calls, triangles, points } = gl.info.render;
      perfFrame(lastTimestamp ? timestamp - lastTimestamp : 0, sceneMs, calls, triangles, points);
      const { geometries, textures } = gl.info.memory;
      perfRenderMemory(geometries, textures, gl.info.programs?.length ?? 0);
      lastTimestamp = timestamp;
      gl.info.reset();
    });

    return () => {
      offBefore();
      offAfter();
      gl.info.autoReset = prevAutoReset;
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
    };
  }, [gl]);

  // 画布的实际像素尺寸 = 显示尺寸 × dpr，GPU 每帧要处理这么多像素
  useEffect(() => {
    if (!CONFIG.perf.enabled) return;
    perfEvent(`渲染器：画布 ${width}×${height}，dpr ${dpr}，实际渲染 ${Math.round(width * dpr)}×${Math.round(height * dpr)} 像素`);
  }, [width, height, dpr]);

  return null;
};

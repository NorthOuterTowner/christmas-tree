// 合并绘制（InstancedMesh）用的材质改造与工具函数。
// InstancedMesh 用一次绘制命令画出同一几何体的许多份（实例），每个实例有自己的位置、旋转、缩放和颜色。
// three.js 的实例颜色（instanceColor）默认只乘在漫反射颜色上，不影响自发光；
// 装饰和彩灯的自发光颜色与本身颜色相同，这里让自发光也乘上实例颜色
import * as THREE from 'three';

// 自发光乘上实例颜色：材质的 color、emissive 设为白色，各实例的颜色用 setColorAt 设置
export const tintEmissiveByInstanceColor = <T extends THREE.MeshStandardMaterial>(material: T): T => {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n  totalEmissiveRadiance *= vColor;',
    );
  };
  return material;
};

// 创建 InstancedMesh。实例的位置每帧都在变，自动计算的包围球会过时，导致整组被错误裁掉，
// 因此关闭视锥裁剪（实例分布在镜头附近，裁剪本来也省不了多少）
export const createInstancedMesh = (geometry: THREE.BufferGeometry, material: THREE.Material, count: number) => {
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return mesh;
};

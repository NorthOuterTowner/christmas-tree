// 树的形态：CHAOS = 散开，FORMED = 聚合成树
export type SceneState = 'CHAOS' | 'FORMED';

// 手部运动状态：由手势识别写入，由渲染循环消费（放在 ref 中，避免每帧触发 React 重渲染）
export type HandMotion = {
  lastX: number | null;  // 上一帧手掌位置（摄像头原始坐标，0~1）
  lastY: number | null;
  lastT: number;         // 上一帧时间戳（ms）
  handVx: number;        // 平滑后的手掌速度（画面/秒）
  handVy: number;
  velAz: number;         // 当前水平角速度（弧度/秒）
  velPolar: number;      // 当前俯仰角速度（弧度/秒）
  active: boolean;       // 当前是否检测到手
  pinch: boolean;        // 当前是否处于"捏"的姿势
  point: boolean;        // 当前是否处于"食指朝上"(Pointing_Up) 的姿势
};

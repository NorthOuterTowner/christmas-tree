// 全局配置：资源路径、视觉参数、手势参数
// 调整效果时一般只需要修改这个文件。

// --- 资源路径 (public/) ---
// 照片 / 便签 / 语音无需填写数量：vite.config.ts 中的 media-manifest 插件会统计文件夹里后缀正确的文件，
// 生成 <文件夹>/index.json，页面启动时读取这份清单。要支持的后缀在 vite.config.ts 的 MEDIA_MANIFESTS 中修改。
//
// 照片 (public/photos/，.jpg/.jpeg/.png/.webp)
//   top.*      → 树顶五角星上的照片；没有这张时只显示金色五角星
//   其余图片   → 树身拍立得照片；一张都没有时不显示拍立得
//   某张图片损坏或加载失败时跳过它，不影响其他内容。
export const PHOTO_DIR = '/photos';
export const TOP_PHOTO_NAME = 'top';

// 便签 (public/notes/，.txt，UTF-8) / 语音 (public/voices/，.wav/.mp3)
// 伸出食指（Pointing_Up）时从中随机挑一条展示。
export const NOTE_DIR = '/notes';
export const VOICE_DIR = '/voices';

// 手势识别模型与运行时（本地文件）
export const MEDIAPIPE_WASM_DIR = '/mediapipe';
export const GESTURE_MODEL_PATH = '/mediapipe/gesture_recognizer.task';

// 环境贴图：只用于金属/光滑材质的反光，不作为背景显示
// 更换时记得同步修改 vite.config.ts 中 PRUNE_PUBLIC_DIRS 的 keep 列表，否则打包时会被删掉
export const ENVIRONMENT_HDR = '/hdri/dikhololo_night_1k.hdr';

// --- 相机俯仰限制 ---
export const MIN_POLAR_ANGLE = Math.PI / 6;   // 视角最高（俯视）
export const MAX_POLAR_ANGLE = Math.PI / 1.7; // 视角最低（仰视）

// --- 视觉与交互配置 ---
export const CONFIG = {
  colors: {
    emerald: '#004225', // 纯正祖母绿
    gold: '#FFD700',
    silver: '#ECEFF1',
    red: '#D32F2F',
    green: '#2E7D32',
    white: '#FFFFFF',   // 纯白色
    warmLight: '#FFD54F',
    lights: ['#FF0000', '#00FF00', '#0000FF', '#FFFF00'], // 彩灯
    // 拍立得边框颜色池 (复古柔和色系)
    borders: ['#FFFAF0', '#F0E68C', '#E6E6FA', '#FFB6C1', '#98FB98', '#87CEFA', '#FFDAB9'],
    // 圣诞元素颜色
    giftColors: ['#D32F2F', '#FFD700', '#1976D2', '#2E7D32'],
    candyColors: ['#FF0000', '#FFFFFF']
  },
  counts: {
    foliage: 15000,
    ornaments: 100,   // 拍立得照片数量（100 张约覆盖树表面的一半，过多会遮住树叶和装饰）
    elements: 200,    // 圣诞元素数量
    lights: 400       // 彩灯数量
  },
  tree: { height: 22, radius: 9 }, // 树体尺寸
  photos: {
    // 挂在树上的拍立得照片
    bigRatio: 0.1,           // 大尺寸照片的比例
    bigScale: 2.2,           // 大尺寸照片的缩放（其余照片在 0.8~1.4 之间随机）
    emissive: 0.6            // 自发光强度，过高会盖过树叶和装饰
  },
  decorations: {
    // 礼物盒 / 彩球 / 糖果棒
    settleSpeed: 3           // 聚合后从翻滚转为挂放姿态的速度
  },

  gesture: {
    // "拨动"物理参数：手掌的瞬时速度越快，给树的角加速度越大；松手后靠惯性继续转动并逐渐减速
    // 速度单位：手掌速度为 画面宽(高)/秒，角速度为 弧度/秒
    flickThreshold: 0.6,     // 手掌速度低于此值视为慢移/抖动，不产生拨动（画面/秒）
    rotateAccel: 9,          // 水平拨动：角加速度 = 超出阈值的手速 × 该系数
    tiltAccel: 4,            // 上下拨动：角加速度 = 超出阈值的手速 × 该系数
    maxRotateSpeed: Math.PI * 2, // 水平最大角速度（约每秒一圈）
    maxTiltSpeed: Math.PI,       // 俯仰最大角速度
    friction: 1.8,           // 惯性衰减系数，越大停得越快
    smoothing: 0.5,          // 手速平滑系数 (0~1，越小越平滑)
    // 张开手掌 / 握拳分类置信度阈值
    classifyScore: 0.4,
    // "捏"手势判定：拇指尖与食指尖的距离 / 手掌尺寸（手腕到中指根）
    pinchEnter: 0.25,        // 小于该比值进入"捏"
    pinchExit: 0.4,          // 大于该比值退出"捏"（与进入阈值之间留出迟滞，防止抖动反复触发）
    pinchIndexReach: 0.9,    // 食指尖到手腕距离 / 手掌尺寸需大于此值，用于排除握拳被误判为捏
    // Pointing_Up（食指朝上）判定
    pointScore: 0.5,         // 分类置信度阈值
    pointEnterMs: 150,       // 持续识别到这么久才算"出现"，防止误触发
    pointExitMs: 400         // 持续丢失这么久才算"放下"，防止识别闪断导致便签来回飞
  },
  messages: {
    // 食指朝上时飞到用户面前的文字便签 / 语音条
    distance: 14,            // 距离相机的距离
    noteSize: 6,             // 便签边长
    voiceWidth: 8,           // 语音条宽度（高度为宽度的 1/4）
    brightness: 0.78,        // 亮度（低于 Bloom 阈值，避免被光晕冲白）
    speed: 4                 // 飞入/飞回的速度
  },
  focus: {
    // 捏住时飞到用户面前的照片
    distance: 14,            // 距离相机的距离
    scale: 5,                // 展示时的缩放
    emissive: 0.5,           // 展示时的自发光强度（近距离降低亮度，避免被 Bloom 冲白）
    speed: 4                 // 飞入/飞回的速度
  }
};

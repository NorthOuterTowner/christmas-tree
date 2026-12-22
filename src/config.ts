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

// 便签 (public/notes/，.txt，UTF-8) / 语音 (public/voices/，.m4a/.mp3)
// 伸出食指（Pointing_Up）时从中随机挑一条展示。
export const NOTE_DIR = '/notes';
export const VOICE_DIR = '/voices';

// 卷轴信 (public/letter.json)：启动时在左侧展开。格式见 README 的"卷轴信"一节；
// 文件不存在或没有正文时不显示卷轴信
export const LETTER_PATH = '/letter.json';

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
    foliage: 9000,    // 树叶粒子数量：聚合时多数藏在枝条里，散开时全部成为星云，过多时星云过于浓密
    ornaments: 100,   // 拍立得照片数量（100 张约覆盖树表面的一半，过多会遮住树叶和装饰）
    elements: 200,    // 圣诞元素数量
    lights: 400       // 彩灯数量
  },
  sparkles: {
    // 树周围浮动的银色闪光点。范围贴近树的轮廓，看起来是一圈光晕；范围过大时拉远镜头会看出方形边界
    count: 300,
    scale: [24, 26, 24] as [number, number, number] // 分布范围（长方体的长、高、宽），以树的中心为中心
  },
  stars: {
    // 星空：分布在半径 radius ~ radius + depth 的球壳上。
    // radius 需明显大于相机最远距离（Experience.tsx 中 OrbitControls 的 maxDistance = 120），
    // 否则镜头拉远后会进入球壳内部，画面边缘的星星变得稀疏；radius + depth 需小于夜空的半径（sky.radius）
    radius: 200,
    depth: 100,
    count: 5000,
    factor: 6                // 星星大小；球壳越远星星越小，需要相应调大
  },
  snow: {
    // 下雪：只在树聚合时出现，散开时淡出。
    // 雪在一个跟随镜头的方框内循环（方框中心位于镜头前方），镜头移到哪里周围都有雪；
    // 雪的位置仍是世界坐标，转动视角时雪不会跟着转
    boxSize: 100,            // 方框的长和宽
    boxHeight: 60,           // 方框的高度
    forwardOffset: 40,       // 方框中心在镜头前方的距离，让大部分雪落在镜头能看到的地方
    edgeFade: 4,             // 方框边缘的淡入淡出宽度，雪循环到另一侧时不会突然出现
    fadeSpeed: 1.2,          // 出现 / 消失的速度
    brightness: 0.7,         // 雪的亮度，低于 Bloom 阈值 0.8，避免被光晕冲成白团
    // 雪粒：细小的柔光点，数量多、下落快
    grains: { count: 5000, size: 100, maxSize: 12, fallSpeed: 3.0, sway: 0.6, spin: 0 },
    // 雪花：六角形贴图，数量少、个头大、下落慢，边飘边转
    flakes: { count: 400, size: 500, maxSize: 64, fallSpeed: 1.2, sway: 1.5, spin: 0.8 }
  },
  sky: {
    // 夜空背景（见 scene/NightSky.tsx）：包住整个场景的大球，地平线深蓝、天顶近黑。
    // 背景原来是带绿的纯黑 #000300，极光、树都是绿色时整个画面只剩一种绿调，显得阴森；深蓝的夜空让绿色有了衬底。
    // 颜色都很暗，远低于 Bloom 阈值
    radius: 500,             // 需大于星空的外层半径（stars.radius + stars.depth = 300），星星画在夜空之前
    zenith: '#02040d',       // 天顶：接近黑色的深蓝，也是画布的背景色
    horizon: '#0b1a3c',      // 地平线：深蓝，越往上越暗
    nadir: '#010309',        // 地平线以下：压暗，看不到明显的分界
    glowHeight: 0.55,        // 地平线光晕的高度（0~1，1 为一直亮到天顶）
    dither: 0.0012           // 抖动幅度，打散暗渐变的色带；过大会看到颗粒
  },
  aurora: {
    // 极光：按真实极光的结构逐像素计算（见 scene/Aurora.tsx），只在树聚合时出现。
    // 真实极光是高空中一层"光幕层"：下边缘离地约 100 公里，向上延伸到 200~300 公里，从地面看是横过天空的光弧，
    // 可以出现在任何方向、包括头顶。这里把极光下边缘的高度记为 1，水平距离用同一单位。
    // 光幕的平面分布（哪里有光弧、光弧怎么弯折、哪里亮）画在一张"极光分布图"上，每隔几帧更新一次；
    // 天空上每个像素沿视线穿过极光层，取样 steps 次，把经过的光累加起来
    domeRadius: 450,         // 绘制极光的天空球半径：只要大于 OrbitControls 的 maxDistance（120）、小于夜空半径（sky.radius）即可，极光按视线方向计算，与半径无关
    thickness: 1.5,          // 极光层的厚度（以下边缘高度为 1）：1.5 表示从约 100 公里延伸到约 250 公里
    // 画质：用户在设置弹窗的"画面"一栏选择，保存在设置文件中（见 lib/displaySettings.ts）。off 为不显示极光。
    //   steps：每个像素沿视线取样的次数，越多光幕越细腻，显卡负担越大
    //   mapSize：极光分布图的边长（像素），越大头顶的光线越细
    //   mapInterval：每隔几帧更新一次分布图（极光变化很慢）
    defaultQuality: 'full' as 'off' | 'medium' | 'full',
    quality: {
      medium: { steps: 20, mapSize: 256, mapInterval: 4 },
      full: { steps: 40, mapSize: 512, mapInterval: 2 },
    },
    maxPath: 6,              // 接近地平线时视线穿过极光层的路程很长，最多按这么多倍计算，避免地平线处一片过亮
    horizonFade: 0.12,       // 视线仰角的正弦值低于此值时逐渐淡出（约 7°），地平线附近的极光被大气遮挡、也被透视压得很密
    // 极光分布图
    mapFocus: 3,             // 分布图的非线性映射：距离小于此值（头顶附近）的区域分到大部分像素，远处压缩
    // 光弧：真实极光通常只有两三条光弧横过天空，其余天空是暗的。每条光弧大致沿东西方向（x）延伸、横跨整个天空，
    // offset 为它在南北方向（z）离镜头正上方的距离（以下边缘高度为 1）：越大离得越远、在天上越低，
    // 正值在默认视角的树后方，负值在镜头身后；width 为宽度，brightness 为亮度。
    // 想要更多 / 更少的极光，增删这里的光弧即可
    arcs: [
      { offset: 2.6, width: 0.22, brightness: 1 },     // 树后方的主光弧，默认视角下在树的上方
      { offset: 0.6, width: 0.16, brightness: 0.7 },   // 接近头顶的一条，抬头时能看到
      { offset: -3.2, width: 0.25, brightness: 0.55 }, // 镜头身后的一条，转到背面时能看到
    ] as { offset: number; width: number; brightness: number }[],
    meander: 1.6,            // 光弧大幅蜿蜒的幅度
    fold: 0.35,              // 光弧上较密的小褶皱的幅度
    rayScale: 10,            // 光幕上竖直光线的密度
    raySpeed: 0.3,           // 光线沿光弧移动、闪动的速度
    coverage: 0.4,           // 沿光弧方向暗段的比例（0~1）：越大光弧断得越多，亮的部分越少
    speed: 0.05,             // 光弧整体漂移、变形的速度
    // 竖直方向：下边缘清晰、最亮，向上逐渐变淡（与真实极光一致）
    edgeSharpness: 0.04,     // 下边缘的锐利程度（越小越锐利）
    edgeVariation: 0.3,      // 下边缘高度的起伏
    falloff: 2.5,            // 从下边缘向上变淡的速度
    // 颜色：下边缘淡青白 → 光幕青绿 → 上部淡紫；haze 为光弧周围弥散光的颜色（偏蓝，衬托绿色，避免像荧光一样阴森）
    colors: { edge: '#b8fbe2', body: '#2fd6a8', top: '#9a7cff', haze: '#2e5fd6' },
    saturation: 0.85,        // 饱和度（1 为原色），略低于 1 让绿色柔和、不刺眼
    intensity: 2.5,          // 整体强度：太亮就调小，太淡就调大
    maxBrightness: 0.7,      // 亮度上限（按亮度整体缩放，不改变色相），需低于 Bloom 阈值 0.8，否则会被光晕放大成一片光雾
    maxChannel: 0.75,        // 单个颜色通道的上限，防止紫色、蓝色比绿色更浓更刺眼
    fadeSpeed: 0.8           // 出现 / 消失的速度，比雪（1.2）略慢
  },
  view: {
    // 地面：树底和礼物堆所在的高度（世界坐标 tree.offsetY + presents.floorY，约 y = -17）。
    // 场景中没有画出地面，但镜头不能低于地面：极光和夜空的地平线是镜头所在的高度（视线水平的方向），
    // 镜头低于地面时，地平线会落到树底以下，极光看起来比树底还低
    minEyeHeight: 3          // 镜头离地面的最小高度；拉远镜头时俯仰下限随之收紧，保证不低于这个高度
  },
  tree: {
    height: 22, radius: 9,   // 树体尺寸（底部半径）
    offsetY: -6,             // 树的中心在世界坐标中的高度（Experience.tsx 中树的偏移组），树底约在 y = -17
    // 分层轮廓：每层底部最宽、向上收窄，形成一层层枝叶的外形。树叶、照片、装饰、彩灯都沿这个轮廓分布
    tiers: 6,                // 层数，设为 0 则是光滑的圆锥
    tierDepth: 0.3           // 每层顶部相对底部收窄的比例 (0~1)
  },
  foliage: {
    // 树叶粒子
    palette: ['#004225', '#0B6623', '#1E7B34', '#2E8B57'], // 随机选取的几种绿色，避免整棵树只有一个颜色
    tipColor: '#7CCB7A',     // 越靠近树表面，颜色越向这种浅绿过渡，像枝叶的嫩尖
    tipMix: 0.45,            // 最外层向 tipColor 过渡的程度 (0~1)
    glintColor: '#FFE9A8',   // 点缀在枝叶间的暖金色光点
    glintRatio: 0.03,        // 金色光点的比例
    glintSize: 1.8,          // 金色光点相对普通粒子的大小
    twinkle: 0.15,           // 普通粒子的明暗起伏幅度
    glintTwinkle: 0.8,       // 金色光点的闪烁幅度
    shellBias: 0.35,         // 半径采样指数：0.5 为体积内均匀，越小越集中在树表面（树心的粒子看不见）
    size: 60,                // 粒子基础大小
    brightness: 1.0,         // 整体亮度
    morphSpeed: 1.0,         // 聚合 / 散开的速度；枝条有自己更慢的速度（branches.dissolveSpeed）
    // 星云（散开状态）
    chaosSize: 1.3,          // 星云中粒子相对在树上时放大的倍数
    chaosGlow: 0.3,          // 星云中粒子的亮度
    // 散开时每个粒子从树上的位置沿离开树干的方向向外推出 burst 范围内的距离，再加 burstJitter 范围的随机偏移，
    // 并随推出距离略微上升（burstRise）。星云因此是围绕树向外散开的一团，粒子不会穿过树身飞向对面
    burst: [6, 20] as [number, number],
    burstJitter: 5,
    burstRise: 0.15,
    // 聚合时粒子分三组（散开时全部成为绿色星云，亮度相同）：
    //   枝尖嫩芽：落在枝条末端附近，淡淡发亮；金色光点：落在枝叶间；其余：藏在枝条内部，被枝条挡住
    tipRatio: 0.35,          // 枝尖嫩芽粒子的比例
    tipSize: 0.6,            // 枝尖嫩芽粒子相对普通粒子的大小
    tipGlow: 0.6,            // 聚合时枝尖嫩芽的亮度
    innerGlow: 0.12          // 聚合时内部粒子的亮度（偶尔露出枝条外时不显得像光雾）
  },
  branches: {
    // 冷杉枝条（见 scene/TreeBranches.tsx、lib/treeBranches.ts、lib/branchGeometry.ts）。
    // 一根枝条 = 三片带针叶贴图的面片，截面呈星形；枝尖落在 CONFIG.tree 的轮廓上，照片、彩灯、装饰的位置不变
    count: 600,              // 主枝数量
    fillCount: 250,          // 填空的短枝数量，枝尖在轮廓内侧，避免从侧面看穿树
    fillReach: [0.55, 0.85] as [number, number], // 短枝枝尖所在半径相对轮廓的比例
    fillShade: 0.6,          // 短枝的亮度（在树的内层，偏暗）
    halfWidth: 0.155,        // 枝条半宽（相对枝条长度）
    cardTilt: 0.95,          // 两片斜面片相对水平面片的夹角（弧度）
    pitchTop: -0.35,         // 树顶附近枝条的俯角（弧度，负值为向上翘）
    pitchBottom: 0.45,       // 树底附近枝条的俯角，越往下越下垂
    pitchJitter: 0.12,       // 俯角的随机偏差
    roll: 0.3,               // 枝条绕自身轴的随机扭转
    palette: ['#2C6B4F', '#2F7355', '#265F47', '#357A5C'], // 深蓝绿色的冷杉，随机选取
    baseShade: 0.3,          // 枝根的明暗（枝条从枝根到枝尖由暗变亮）
    tipTint: '#D9F2C4',      // 枝尖的颜色倾向：浅黄绿色嫩芽
    heightShade: [0.8, 1.05] as [number, number], // 树底 / 树顶的明暗，上方受光多
    lightDir: [1, 1] as [number, number], // 主光源的水平方向（Experience.tsx 中暖光在 [30, 30, 30]），朝向它的枝条更亮
    lightFacing: 0.2,        // 朝向 / 背向主光源时的明暗差
    brightness: 1.8,         // 整体亮度（自发光强度）。夜景中枝条主要靠自发光显示，场景的点光源只添加高光
    alphaTest: 0.4,          // 针叶贴图透明度低于该值的像素不画
    // 散开：枝条向外飘散，同时从枝尖开始一块块碎成光点消失；聚合时反过来飘回、长出
    dissolveSpeed: 0.7,      // 枝条的进度变化速度，比树叶粒子（foliage.morphSpeed）慢，越小越慢
    // 以下两个区间都按"离开树的程度"计（0 在树上，1 完全散开，已含缓动），区间越宽，过程越长。
    // 枝条只轻微向外松开、随即碎成光点；向外飞散的感觉主要由树叶粒子提供（foliage.burst）。
    // 枝条飘得太远、太久才碎时，整棵树会先膨胀成一个奇怪的大块
    driftRange: [0, 0.7] as [number, number],
    dissolveRange: [0.05, 0.75] as [number, number],
    drift: 3,                // 完全散开时枝条向外飘出的距离（树的底层半径为 9）
    dissolveTipFirst: 0.45,  // 枝尖先消失的程度（0 为完全随机，1 为严格从枝尖到枝根）
    dissolveScale: 1.6,      // 溶解斑块的大小，越大斑块越小
    // 溶解时的淡绿光（亮度低于 Bloom 阈值）：width 为正在消失的边缘的宽度，glowMix 为剩下的枝条最终变成这种光的程度
    dissolveEdge: { color: '#7CFFB2', intensity: 0.6, width: 0.1, glowMix: 0.6 }
  },
  presents: {
    // 树底的礼物堆（见 scene/PresentPiles.tsx），位置固定不随机。坐标为树的局部坐标，树底在 y = -11，底层半径 9。
    // 每堆的 x、z 为这一堆的中心；每个礼物盒的 dx、dz 相对堆中心，size 为宽、高、深，yaw 为朝向（弧度），
    // color 为 CONFIG.colors.giftColors 的下标；on 为垫在下面的礼物盒在这一堆中的序号，不填则放在地上
    floorY: -11.1,
    // 四堆的方向和离树的距离都不均等（约 15°、78°、-62°、-160°，半径 10~11.6），避免排成正方形
    piles: [
      { x: -8.8, z: 4.7, boxes: [  // 左侧偏前：4 个，两层
        { dx: 0, dz: 0, size: [2.2, 1.6, 2.0], yaw: 0.2, color: 0 },
        { dx: 0.2, dz: -0.1, size: [1.4, 1.0, 1.4], yaw: 0.7, color: 1, on: 0 },
        { dx: 1.9, dz: 0.6, size: [1.2, 1.2, 1.2], yaw: -0.3, color: 2 },
        { dx: -1.5, dz: 1.0, size: [0.8, 0.7, 0.9], yaw: 0.5, color: 3 },
      ] },
      { x: 2.8, z: 10.4, boxes: [  // 正前方偏右：6 个，两层（最大的一堆）
        { dx: 0, dz: 0, size: [1.8, 1.8, 1.8], yaw: -0.4, color: 3 },
        { dx: 0.1, dz: 0, size: [1.0, 0.9, 1.1], yaw: 0.3, color: 0, on: 0 },
        { dx: 1.8, dz: 1.0, size: [2.4, 1.2, 1.6], yaw: 0.15, color: 1 },
        { dx: 2.0, dz: 1.1, size: [1.1, 0.8, 1.0], yaw: -0.6, color: 2, on: 2 },
        { dx: -1.4, dz: 1.2, size: [0.9, 0.9, 0.9], yaw: 0.8, color: 0 },
        { dx: -0.6, dz: 1.9, size: [0.7, 0.6, 0.7], yaw: 0.2, color: 1 },
      ] },
      { x: 11.3, z: 2.4, boxes: [  // 右侧：2 个，一层
        { dx: 0, dz: 0, size: [1.6, 1.3, 1.6], yaw: 0.6, color: 2 },
        { dx: -1.5, dz: 0.6, size: [1.0, 1.4, 1.0], yaw: -0.2, color: 1 },
      ] },
      { x: -3.6, z: -9.8, boxes: [ // 后方偏左：3 个，两层
        { dx: 0, dz: 0, size: [2.0, 1.4, 2.0], yaw: -0.2, color: 1 },
        { dx: -0.1, dz: 0.1, size: [1.2, 1.0, 1.2], yaw: 0.5, color: 0, on: 0 },
        { dx: 1.9, dz: -0.3, size: [1.3, 1.1, 1.0], yaw: 0.9, color: 3 },
      ] },
    ] as { x: number; z: number; boxes: { dx: number; dz: number; size: [number, number, number]; yaw: number; color: number; on?: number }[] }[],
    flySpeed: 1.2            // 散开时飞向空中、聚合时落回原位的速度
  },
  photos: {
    // 挂在树上的拍立得照片
    bigRatio: 0.1,           // 大尺寸照片的比例
    bigScale: 2.2,           // 大尺寸照片的缩放（其余照片在 0.8~1.4 之间随机）
    emissive: 0.6,           // 自发光强度，过高会盖过树叶和装饰
    card: {
      // 拍立得卡片：照片区域按照片本身的宽高比确定，卡片 = 照片区域 + 四周留白
      // 以下尺寸均为缩放为 1 时的值；正方形照片的卡片为 1.2 × 1.5
      photoArea: 1,          // 照片区域的面积，不同比例的照片面积相同，大小看起来一致
      maxSide: 1.4,          // 照片区域最长边的上限，避免长图、全景图过长
      margin: 0.1,           // 左、右、上方的相纸留白
      bottomMargin: 0.4      // 下方留白（拍立得下方较宽）
    }
  },
  decorations: {
    // 礼物盒 / 彩球 / 糖果棒
    settleSpeed: 3           // 聚合后从翻滚转为挂放姿态的速度
  },

  gesture: {
    // "拨动"视角：按手掌在最近 motionWindowMs 内的位移计算手速，再换算成视角的角速度；
    // 手停下后靠惯性继续转动并逐渐减速。位移单位为画面宽（高）的比例，角速度为 弧度/秒
    motionWindowMs: 500,     // 计算手速的时间窗口。手要连续出现满这么久才开始拨动，一闪而过的手不算
    minTravel: 0.06,         // 窗口内位移小于此值视为抖动，不拨动；超过的部分才计入
    maxJump: 0.2,            // 相邻两帧位移超过此值视为识别跳变（不是连续运动），从这一帧重新开始计算
    maxFrameGapMs: 250,      // 两次识别间隔超过此值（丢帧）时，也从这一帧重新开始计算
    rotateGain: 3,           // 水平：角速度 = 窗口内手速（画面/秒，已扣除 minTravel）× 该系数
    tiltGain: 1.6,           // 上下：同上
    maxRotateSpeed: Math.PI * 2, // 水平最大角速度（约每秒一圈）
    maxTiltSpeed: Math.PI,       // 俯仰最大角速度
    friction: 1.8,           // 惯性衰减系数，越大停得越快
    // 张开手掌 / 握拳分类置信度阈值
    classifyScore: 0.4,
    // "捏"手势判定：拇指尖与食指尖的距离 / 手掌尺寸（手腕到中指根）
    pinchEnter: 0.25,        // 小于该比值进入"捏"
    pinchExit: 0.4,          // 大于该比值退出"捏"（与进入阈值之间留出迟滞，防止抖动反复触发）
    pinchIndexReach: 0.9,    // 食指尖到手腕距离 / 手掌尺寸需大于此值，用于排除握拳被误判为捏
    // 只认侧向的捏：用"食指根→小指根"这条线与摄像头视线的夹角衡量手掌朝向。
    // 手掌正对摄像头约 90°，手完全侧过来约 0°，自然的侧向捏约 30°
    pinchAngleEnter: 55,     // 夹角不超过该值（度）才可能进入"捏"
    pinchAngleExit: 65,      // 捏住后夹角超过该值才退出（迟滞，允许捏住时手稍微转回来一些）
    pinchHoldMs: 120,        // 捏的姿势持续这么久才算"捏"，排除手指活动途中拇指与食指一闪而过的贴近
    // Pointing_Up（食指朝上）判定
    pointScore: 0.5,         // 分类置信度阈值
    pointEnterMs: 150,       // 持续识别到这么久才算"出现"，防止误触发
    pointExitMs: 400,        // 持续丢失这么久才算"放下"，防止识别闪断导致便签来回飞
    // 摄像头：请求的分辨率和帧率。摄像头不支持时取最接近的值（多数笔记本摄像头最高 30 帧）。
    // 模型内部会先缩小画面再识别，分辨率提高不会更准，只会增加开销
    camera: { width: 640, height: 480, frameRate: 60 }
  },
  render: {
    // 后期处理（光晕）的抗锯齿倍数：每个像素在物体边缘取几个采样点。
    // 越高边缘越平滑，显卡负担也越大；0 为关闭。库的默认值是 8
    multisampling: 4
    // 后期处理不使用暗角（Vignette）：夜空背景本身就很暗，暗角再把边缘压暗后，
    // 接近 0 的颜色在屏幕上会直接变成纯黑，出现边界明显的黑色块
  },
  perf: {
    // 性能日志（见 src/lib/perfLog.ts）：记录启动和交互事件，并每隔 intervalMs 汇总一次帧率、耗时等。
    // 输出到浏览器控制台；开发模式下同时写入项目根目录的 perf-logs/，并附带系统 CPU 利用率。
    // 默认只在开发模式（npm run dev / npm run tauri:dev）开启，打包后的应用不记录
    enabled: import.meta.env.DEV, // false
    intervalMs: 2000,        // 每隔多久汇总一次统计
    longFrameMs: 50          // 两帧间隔超过此值记为"慢帧"（60Hz 屏幕正常约 16.7ms）
  },
  volume: {
    // 音量的默认值（0~1）。用户在应用中调节后保存到设置文件（见 lib/userSettings.ts），
    // 启动时先读设置文件，文件不存在或缺少某一项时才用这里的值。
    // 实际音量 = 原始音量 × 总音量（静音时为 0）× 该类声音的比例
    master: 0.8,             // 总音量（右下角的喇叭）
    muted: false,            // 是否静音。与总音量分开保存，取消静音后回到原来的总音量
    step: 0.05,              // 键盘方向键每次调节的幅度
    restore: 0.5,            // 总音量被拖到 0 后再点喇叭取消静音时恢复到的音量
    // 滑块位置换算成增益的指数：增益 = 位置 ^ curve。1 为线性（滑块调一半，振幅减半，但听起来只小一点）；
    // 1.67 对应人耳的响度感受，滑块调一半听起来约为一半响。觉得低音量段太小可以调小，反之调大
    curve: 1.67,
    // 各类声音的比例，在声音设置弹窗中调节
    channels: {
      fireworks: 0.1,          // 开场烟花
      blizzard: 0.5,        // 暴风雪
      music: 0.1,           // 圣诞背景音乐
      parchment: 1,       // 卷轴的羊皮纸声
      voice: 1               // 语音条
    }
  },
  sounds: {
    // 背景音与卷轴音效（public/sound-effect/），音量都受总音量影响
    blizzard: {
      // 暴风雪：烟花结束后开始循环播放；树聚合时淡入到正常音量，散开后逐渐降到 0。比例见 volume.channels.blizzard
      url: '/sound-effect/blizzard.mp3',
      fadeInMs: 1500,        // 聚合后升到正常音量的时长
      fadeOutMs: 2500        // 散开后降到 0 的时长
    },
    music: {
      // 圣诞背景音乐：烟花结束后随即开始循环播放。比例见 volume.channels.music
      url: '/sound-effect/christmas-background.mp3',
      fadeInMs: 2000         // 开始时淡入的时长，与烟花淡出衔接
    },
    parchment: {
      // 羊皮纸：卷轴展开、收起时播放，动画结束时淡出。比例见 volume.channels.parchment
      url: '/sound-effect/the-crunch-of-old-parchment.mp3',
      fadeMs: 250            // 动画结束后淡出的时长
    }
  },
  messages: {
    // 食指朝上时飞到用户面前的文字便签 / 语音条
    distance: 14,            // 距离相机的距离
    noteSize: 6,             // 便签边长
    voiceWidth: 8,           // 语音条宽度（高度为宽度的 1/4）
    brightness: 0.78,        // 亮度（低于 Bloom 阈值，避免被光晕冲白）
    speed: 4                 // 飞入/飞回的速度
  },
  fireworks: {
    // 有卷轴信时，开场先在背景放一段烟花，放满 durationMs 后淡出，再加载 3D 场景。
    // 每次启动都用随机数重新计算每朵烟花的位置、颜色、大小和时间
    durationMs: 8500,        // 烟花总时长，所有烟花都在这段时间内放完
    fadeMs: 600,             // 放完后背景淡出的时长
    bursts: 15,              // 烟花朵数
    particles: [40, 56] as [number, number],   // 每朵烟花的火花数（随机取值范围，下同）。火花是球面投影，太少会显得稀疏
    radius: [90, 180] as [number, number],     // 炸开的半径（像素）
    rise: [600, 950] as [number, number],      // 升空时间（毫秒）
    life: [1300, 1800] as [number, number],    // 炸开后火花飞散、熄灭的时间（毫秒）
    x: [6, 94] as [number, number],            // 炸开位置的横坐标范围（占窗口宽度的百分比）
    y: [10, 50] as [number, number],           // 炸开位置的纵坐标范围（占窗口高度的百分比）
    hues: [0, 18, 42, 52, 120, 175, 200, 275, 320], // 烟花颜色的色相（HSL），每朵随机挑一到两种
    // 烟花音效（public/sound-effect/）：delayMs 为烟花开始后多久开始播放，repeat 为首尾相接连续播放的遍数。
    // 放完 durationMs 后随画面一起在 fadeMs 内淡出；音量比例见 CONFIG.volume.channels.fireworks
    sounds: [
      { url: '/sound-effect/multi-fireworks.mp3', delayMs: 1000, repeat: 2 },  // 约 3 秒，第 1 秒开始，连续播放两遍
      { url: '/sound-effect/single-firework.mp3', delayMs: 0, repeat: 1 }      // 约 6 秒，一开始就播放，播放一遍
    ]
  },
  startup: {
    // 启动顺序：先只显示卷轴信，展开完成后再加载 3D 场景，场景稳定后淡入，最后加载手势识别模型。
    // 3D 场景首次渲染要编译着色器、上传大量几何体，手势模型初始化也会占用 GPU，和卷轴动画同时进行会卡顿
    sceneReadyFrames: 12,    // 场景渲染满这么多帧后才淡入（前几帧在编译着色器，画面会卡）
    sceneFadeMs: 1500,       // 场景淡入时长
    gestureDelayMs: 1000,    // 场景淡入后再等多久加载手势识别
    letterTimeoutMs: 1500,   // 保险：卷轴展开预计结束后再等这么久，仍未收到结束通知就直接加载场景
    // 照片在卷轴展开完成后开始加载（解码在后台线程进行），3D 场景等照片加载完再创建，
    // 照片和其余部分一起预编译、预上传。照片迟迟加载不完时，最多等这么久就先创建场景，照片到了再显示
    photoWaitMs: 5000
  },
  letter: {
    // 启动时左侧展开的羊皮纸卷轴信
    delayMs: 600,            // 页面加载后等待多久开始展开
    unrollMs: 1800,          // 展开所需时间（收起时间为其一半）
    pageTurnMs: 900,         // 翻页时纸面在两道卷边之间滚动一页所需时间
    width: 340,              // 信纸宽度（像素）
    maxHeightVh: 72,         // 信纸展开后的最大高度（占窗口高度的百分比），内容超出时可滚动
    paperColor: '#e8d09b',   // 羊皮纸底色，起伏、斑驳、焦边都叠加在这个颜色上
    curl: {
      // 上下两端羊皮纸自己卷起的部分（像素）
      top: 28,               // 上端卷边的粗细
      bottom: 34,            // 下端纸卷的粗细（卷着大部分信纸，比上端粗）
      margin: 10,            // 信纸左右留给毛边和卷边的空白
      shadow: 12,            // 卷边投在信纸上的阴影范围
      windGrow: 0.18         // 翻到最后一页时，上端卷边变粗、下端纸卷变细的比例（按页数线性变化）
    }
    // 信的内容不在这里，见上方的 LETTER_PATH
  },
  focus: {
    // 捏住时飞到用户面前的照片
    distance: 14,            // 距离相机的距离
    scale: 5,                // 展示时的缩放
    emissive: 0.5,           // 展示时的自发光强度（近距离降低亮度，避免被 Bloom 冲白）
    speed: 4                 // 飞入/飞回的速度
  }
};

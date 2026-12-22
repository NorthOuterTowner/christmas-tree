# 代码导航与修改约定

本文供修改本项目的 AI 编码助手阅读，说明各项功能对应的代码位置、模块之间的数据流，以及修改时需要同步的文件。面向用户的安装和使用说明请参见 [README](README.md)。

## 项目概况

本项目是一个可用手势控制的 3D 圣诞树网页应用，同时通过 Tauri 封装为 Windows 桌面应用。

| 部分 | 技术 |
| --- | --- |
| 前端 | React 18、Vite 5、TypeScript |
| 3D 渲染 | three.js 0.169、@react-three/fiber 8、@react-three/drei 9、@react-three/postprocessing 2 |
| 手势识别 | @mediapipe/tasks-vision，模型和 wasm 从 `public/mediapipe/` 本地加载 |
| 桌面端 | Tauri 2（`src-tauri/`），打包为 NSIS 安装包 |

常用命令如下：

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 启动开发服务器，端口固定为 5173 |
| `npm run build` | 类型检查（`tsc -b`）后构建到 `dist/` |
| `npm run build:web` | 只构建，不做类型检查；Tauri 打包时使用 |
| `npm run lint` | ESLint 检查 |
| `npm run tauri:dev` | 生成图标后在桌面窗口中运行 |
| `npm run package` | 一键打包，等同于双击 `package-scripts/package.bat`，安装包输出到 `release/` |

项目没有测试框架。

## 目录结构

```text
src/
├─ main.tsx                    React 挂载入口
├─ App.tsx                     应用外壳：组合 Canvas、手势识别和界面覆盖层，持有全局状态
├─ config.ts                   资源路径、颜色、数量、手势阈值、展示参数
├─ types.ts                    共享类型：SceneState、HandMotion
├─ scene/                      3D 场景（均在 <Canvas> 内运行）
│  ├─ Experience.tsx           组合相机、灯光、环境贴图、后期处理和下列各部分
│  ├─ TreeBranches.tsx         冷杉枝条（合并绘制），散开时向外飘散并溶解成光点
│  ├─ PresentPiles.tsx         树底的礼物堆（位置固定），散开时飞到空中
│  ├─ Foliage.tsx              树叶粒子及其着色器：聚合时为枝尖嫩芽和金色光点，散开时为绿色星云
│  ├─ PhotoOrnaments.tsx       拍立得照片；"捏"手势让一张照片飞到面前
│  ├─ ChristmasElements.tsx    礼物盒、彩球、糖果棒
│  ├─ FairyLights.tsx          彩灯
│  ├─ TopStar.tsx              树顶五角星，可贴 top 照片
│  ├─ MessageCard.tsx          便签 / 语音条；"食指朝上"手势触发
│  ├─ SceneWarmup.tsx          场景预热：开始渲染前后台编译全部着色器、逐帧上传纹理
│  ├─ SceneReady.tsx           场景渲染满若干帧后通知 App 淡入画布
│  ├─ PerfMonitor.tsx          性能日志的 3D 部分：渲染器信息、逐帧的帧间隔、JS 耗时、绘制命令数
│  ├─ Aurora.tsx               极光：逐像素模拟高空的极光层，各方向天空都可能出现，只在树聚合时出现
│  ├─ NightSky.tsx             夜空背景：地平线深蓝、天顶近黑的渐变大球
│  ├─ Snowfall.tsx             下雪（雪粒 + 雪花），只在树聚合时出现，围绕镜头循环
│  └─ useGestureCamera.ts      根据手势角速度旋转相机（惯性、俯仰限位）
├─ gesture/
│  ├─ GestureController.tsx    打开摄像头、把画面发给识别线程、处理结果、调试画面
│  ├─ gestureWorker.ts         识别线程（Web Worker）：加载 MediaPipe 模型并识别每帧画面
│  ├─ gestureWorkerProtocol.ts 主线程与识别线程之间的消息格式
│  └─ handTracking.ts          手势规则：捏、食指朝上、拨动、张开/握拳
├─ hooks/
│  ├─ usePhotos.ts             按清单加载照片（后台线程解码），失败的跳过；由 App 在卷轴展开后调用
│  ├─ useLetter.ts             启动时读取卷轴信内容
│  ├─ useLetterPages.ts        在隐藏容器中测量内容块高度，计算卷轴信的自动分页
│  ├─ useAmbience.ts           烟花结束后启动背景音，暴风雪音量跟随树的状态
│  ├─ useVolumeSettings.ts     在组件中读取当前的音量设置
│  ├─ useDisplaySettings.ts    在组件中读取当前的画面设置（极光画质）
│  ├─ useAudioUnlock.ts        首次点击或按键时解锁 AudioContext
│  ├─ usePerfEvent.ts          在组件中记录性能日志事件
│  └─ usePreventPageZoom.ts    桌面端阻止整个页面被缩放（双指缩放只作用于 3D 场景）
├─ lib/
│  ├─ assets.ts                读取文件夹清单、读取文本、识别回退的 index.html
│  ├─ perfLog.ts               性能日志：事件、定时统计，输出到控制台和开发模式的 perf-logs/
│  ├─ displaySettings.ts       画面设置（极光画质）的当前值与订阅
│  ├─ audio.ts                 共享 AudioContext、音频解码缓存、音量设置（总音量、静音、各类声音的比例）及其增益节点
│  ├─ userSettings.ts          用户设置的读取与保存（桌面端 AppData / 开发模式项目文件 / localStorage）
│  ├─ settingsYaml.ts          用户设置文件（YAML）的解析与生成
│  ├─ sounds.ts                背景音（暴风雪、圣诞音乐）与卷轴的羊皮纸音效
│  ├─ treeBranches.ts          枝条排布（随机生成一次并缓存，枝条和树叶粒子共用）、在枝条上取点
│  ├─ branchGeometry.ts        枝条的几何体，针叶贴图
│  ├─ treeShape.ts             树的分层轮廓、树体 / 树表面（按体积 / 面积均匀）/ 散开位置的随机采样
│  ├─ instancedMaterial.ts     合并绘制（InstancedMesh）的工具：创建实例网格、让自发光乘上实例颜色
│  ├─ ornamentGeometry.ts      礼物盒、彩球、糖果棒的程序化造型和条纹贴图
│  ├─ messageCanvas.ts         在 Canvas 上绘制便签和语音条
│  ├─ snowflakeTexture.ts      在 Canvas 上绘制六角雪花贴图
│  ├─ letter.ts                读取并校验 public/letter.json（卷轴信内容）
│  ├─ fireworks.ts             开场烟花的随机编排（位置、颜色、时间）
│  ├─ fireworkSound.ts         开场烟花音效：按烟花时间轴播放，解锁较晚时从当前位置接着放
│  ├─ letterPages.ts           卷轴信的分页算法：内容块装页、过长段落二分拆开
│  └─ parchment.ts             羊皮卷卷边的轮廓路径、卷边与信纸的相对位置
└─ ui/
   ├─ Hud.tsx                  右下角按钮栏（卷轴快捷按钮、摄像头按钮，样式在 hud.css）、AI 状态文字
   ├─ VolumeControl.tsx        右下角的音量控制（喇叭按钮、悬停弹出的垂直音量轴）
   ├─ SoundSettings.tsx        右下角的设置（齿轮按钮、模态弹窗：声音比例、极光画质，样式在 soundSettings.css）
   ├─ Fireworks.tsx            开场烟花（样式在 fireworks.css，随机编排在 lib/fireworks.ts）
   └─ ScrollLetter.tsx         启动时左侧展开的羊皮卷信（样式在 scrollLetter.css）
vite.config.ts                 media-manifest、prune-public-assets 两个构建插件，以及开发模式读写用户设置的 user-settings 插件
public/                        运行时资源，原样复制进 dist/
src-tauri/                     Tauri 桌面端（main.rs、Cargo.toml、tauri.conf.json）
package-scripts/               打包脚本：package.ps1 及对应不同参数组合的 .bat
```

`src/App.css` 和 `src/assets/react.svg` 当前没有被引用。

## 按需求查找代码 {#where-to-change}

| 需求 | 需要阅读和修改的文件 |
| --- | --- |
| 调整颜色、粒子数量、树的尺寸 | `src/config.ts` 的 `CONFIG.colors`、`CONFIG.counts`、`CONFIG.tree` |
| 调整拨动灵敏度、惯性、捏和食指朝上的阈值 | `src/config.ts` 的 `CONFIG.gesture`。拨动按 `motionWindowMs` 时间窗口内的掌心位移计算手速（`handTracking.ts` 的 `trackHandMotion`），手要连续出现满一个窗口才生效，位移小于 `minTravel` 不算，单帧跳变超过 `maxJump` 时重新计时 |
| 新增或修改手势 | `src/gesture/handTracking.ts` 的 `processFrame`；需要新的共享状态时，同时修改 `src/types.ts` 的 `HandMotion` 和 `handTracking.ts` 的 `createHandMotion` |
| 手势触发的场景效果 | 读取 `handMotion.current` 的场景组件，例如 `PhotoOrnaments.tsx`、`MessageCard.tsx`、`useGestureCamera.ts` |
| 摄像头、模型加载、调试画面 | `src/gesture/GestureController.tsx`；模型加载和识别在识别线程 `src/gesture/gestureWorker.ts` 中进行（GPU 初始化失败时改用 CPU），同一时间只识别一帧，结果回来后再发送最新画面。判断摄像头是否送来新画面用 `totalVideoFrames`（`currentTime` 对摄像头画面随时间连续增长，不能用来判断），超过 200ms 不变时退回 `currentTime`。摄像头请求的分辨率和帧率在 `CONFIG.gesture.camera`。识别线程是 module worker，MediaPipe 依赖的 `importScripts` 不可用，由 `preloadLoader` 预先加载运行时脚本代替；`vite.config.ts` 的 `worker.format` 需保持 `'es'`。调试画面在左上角，圣诞外框的样式在 `src/gesture/cameraFrame.css`。隐藏时 video 仍需保留在页面中（1px、透明），否则识别会停止 |
| 相机位置、自动旋转、缩放范围、灯光、后期处理 | `src/scene/Experience.tsx`；后期处理的抗锯齿倍数在 `CONFIG.render.multisampling`；俯仰上下限在 `src/config.ts` 的 `MIN_POLAR_ANGLE`、`MAX_POLAR_ANGLE`；此外镜头不能低于地面（树底 `CONFIG.tree.offsetY + CONFIG.presents.floorY`，再加 `CONFIG.view.minEyeHeight`），`useGestureCamera.ts` 每帧按镜头距离算出俯仰下限并写入 `controls.maxPolarAngle`。极光和夜空的地平线都按镜头所在高度计算，镜头低于地面时极光会落到树底以下 |
| 树叶粒子（星云、枝尖嫩芽、金色光点）的颜色、闪烁、大小、亮度 | `src/config.ts` 的 `CONFIG.foliage`；着色器在 `src/scene/Foliage.tsx` |
| 冷杉枝条的数量、下垂、颜色、亮度、飘散与溶解 | `src/config.ts` 的 `CONFIG.branches`；排布在 `src/lib/treeBranches.ts`，造型和针叶贴图在 `src/lib/branchGeometry.ts`，材质、飘散和溶解着色器在 `src/scene/TreeBranches.tsx`。枝条有自己的进度（`dissolveSpeed`），比树叶粒子的 `CONFIG.foliage.morphSpeed` 慢 |
| 树底的礼物堆 | 位置、大小、颜色、叠放关系在 `src/config.ts` 的 `CONFIG.presents`（固定写好，不随机）；绘制在 `src/scene/PresentPiles.tsx`，造型与树上的礼物盒共用 `lib/ornamentGeometry.ts` 的 `createGiftGeometries` |
| 树的轮廓（层数、每层收窄程度） | `src/config.ts` 的 `CONFIG.tree`；轮廓函数为 `src/lib/treeShape.ts` 的 `treeRadiusAt`，树叶、照片、装饰、彩灯都按它分布 |
| 装饰的造型（丝带、挂扣、弯钩、条纹） | `src/lib/ornamentGeometry.ts` |
| 装饰的材质、挂放姿态、翻滚 | `src/scene/ChristmasElements.tsx`，挂放速度在 `CONFIG.decorations`。装饰和彩灯（`FairyLights.tsx`）都用 InstancedMesh 合并绘制：每种部件一个实例网格，颜色用 `setColorAt` 设置，材质为白色并经 `lib/instancedMaterial.ts` 的 `tintEmissiveByInstanceColor` 让自发光乘上实例颜色；用了该函数的材质，其网格必须设置实例颜色，否则着色器编译失败。每帧的位置和朝向写入实例矩阵后要设 `instanceMatrix.needsUpdate`。彩灯的闪烁在着色器中计算 |
| 照片的绘制方式 | `src/scene/PhotoOrnaments.tsx`：每张卡片的正反两面合并成一个几何体（`mergeFrontBack`），照片和相纸边框各一次绘制命令；边框材质按颜色共用，照片材质每张卡片一份（被捏住的那张单独调亮度） |
| 照片的数量、大照片比例、亮度 | `src/config.ts` 的 `CONFIG.counts.ornaments`、`CONFIG.photos` |
| 拍立得卡片的尺寸、留白（照片区域按照片宽高比生成） | `src/config.ts` 的 `CONFIG.photos.card`；生成逻辑为 `src/scene/PhotoOrnaments.tsx` 的 `createCardGeometry` |
| 照片的排列、飞出展示的效果 | `src/scene/PhotoOrnaments.tsx`，展示参数在 `CONFIG.focus` |
| 照片的加载规则（哪张是 top、失败处理） | `src/hooks/usePhotos.ts`。照片用 `ImageBitmapLoader` 在后台线程解码（解码时已翻转，纹理的 `flipY` 必须为 `false`），由 `App.tsx` 在卷轴展开完成后开始加载，经 `Experience` 的 `photos` 属性传入场景 |
| 下雪的数量、速度、飘动、亮度、范围 | `src/config.ts` 的 `CONFIG.snow`；下落和飘动的着色器在 `src/scene/Snowfall.tsx`，雪花形状在 `src/lib/snowflakeTexture.ts`。雪在跟随镜头的方框内循环，不固定在树周围 |
| 极光的形状、颜色、强度、飘动 | `src/config.ts` 的 `CONFIG.aurora`；着色器在 `src/scene/Aurora.tsx`，分两步：极光分布图（水平面上的光弧，为噪声场的等值线，形态由 `arcScale`、`arcStretch`、`warp`、`width` 决定，多少由 `coverage`、`secondary` 决定；按平面距离计算宽度会像冰墙，不要用。渲染到 `WebGLRenderTarget`，每 `mapInterval` 帧一次）和天空球（每个像素沿视线取样 `steps` 次，查分布图后按高度上色累加）。分布图的场景不在 R3F 场景里，由 `Aurora` 挂载时自行 `gl.compile`。`domeRadius` 需大于 `OrbitControls` 的 `maxDistance`、小于 `CONFIG.sky.radius`；`maxBrightness` 需低于 Bloom 的 `luminanceThreshold`（0.8），否则会被光晕放大。掉帧时优先调小 `steps` |
| 夜空背景的颜色 | `src/config.ts` 的 `CONFIG.sky`；着色器在 `src/scene/NightSky.tsx`。`radius` 需大于星空外层半径（`CONFIG.stars.radius + depth`），否则星星会被夜空挡住；颜色要保持很暗，远低于 Bloom 阈值 |
| 星空、树周围的银色闪光点 | `src/config.ts` 的 `CONFIG.stars`、`CONFIG.sparkles`。星空球壳的半径需大于 `Experience.tsx` 中 `OrbitControls` 的 `maxDistance`，否则镜头拉远后画面边缘变黑 |
| 便签和语音条的外观 | `src/lib/messageCanvas.ts` |
| 便签和语音条的飞入飞出、播放逻辑 | `src/scene/MessageCard.tsx`，展示参数在 `CONFIG.messages` |
| 支持的文件后缀（照片、便签、语音） | `vite.config.ts` 的 `MEDIA_MANIFESTS` |
| 更换环境贴图 | `src/config.ts` 的 `ENVIRONMENT_HDR`，同时修改 `vite.config.ts` 中 `PRUNE_PUBLIC_DIRS` 的 `keep` |
| 界面按钮和状态文字 | `src/ui/Hud.tsx` |
| 音量控制 | 界面在 `src/ui/VolumeControl.tsx`，样式在 `src/ui/hud.css`，默认值在 `CONFIG.volume`；音量状态和增益节点在 `src/lib/audio.ts`。新增的声音必须连到 `getAudioOutput(分类)` 而不是 `ctx.destination`，否则不受音量控制。界面调节音量要调用 `src/lib/userSettings.ts` 的 `updateVolumeSettings`（会保存），不要直接调用 `audio.ts` 的 `setVolumeSettings`（不保存） |
| 用户设置的保存位置与格式 | 读写在 `src/lib/userSettings.ts`，YAML 格式在 `src/lib/settingsYaml.ts`。桌面端由 `src-tauri/src/main.rs` 的 `load_settings` / `save_settings` 读写 `%APPDATA%\com.christmastree.desktop\settings.yaml`（前端通过 `tauri.conf.json` 的 `withGlobalTauri` 调用）；开发模式由 `vite.config.ts` 的 user-settings 插件读写项目根目录的 `user-settings.yaml`；其余情况写 localStorage。新增设置项时同时修改 `settingsYaml.ts` 的读取与生成、`README.md` 的声音一节 |
| 背景音（暴风雪、圣诞音乐）、羊皮纸音效 | 文件和淡入淡出时长在 `CONFIG.sounds`，播放逻辑在 `src/lib/sounds.ts`；启动时机和暴风雪跟随树的状态在 `src/hooks/useAmbience.ts`（由 `App.tsx` 调用）；羊皮纸在 `ScrollLetter.tsx` 的 `onAnimationStart` 中触发 |
| 极光画质（无极光 / 中等 / 完全体） | 各档参数和默认档在 `CONFIG.aurora.quality`、`defaultQuality`；当前选择在 `src/lib/displaySettings.ts`，组件中用 `src/hooks/useDisplaySettings.ts` 读取；界面在设置弹窗 `src/ui/SoundSettings.tsx` 的"画面"一栏，调节要调用 `src/lib/userSettings.ts` 的 `updateDisplaySettings`（会保存，存在设置文件的 `display` 分组）。`Aurora.tsx` 按画质以 `key` 重新挂载 `AuroraSky`，`off` 时不创建任何资源。新增画面设置项时同时修改 `DisplaySettings`、`settingsYaml.ts` 的 `readDisplaySettings` 与 `serializeUserSettings` |
| 设置弹窗（各类声音的比例） | 界面在 `src/ui/SoundSettings.tsx`、`src/ui/soundSettings.css`，默认比例在 `CONFIG.volume.channels`；比例作用在 `src/lib/audio.ts` 的分类增益上，实际音量 = 总音量 × 比例。分类由 `CONFIG.volume.channels` 的键决定（`AudioChannel`），新增分类时同时修改 `SoundSettings.tsx` 的 `CHANNELS` 和 `settingsYaml.ts` 的 `CHANNEL_NOTES` |
| 卷轴信的外观、展开动画、翻页动画 | `src/ui/ScrollLetter.tsx`、`src/ui/scrollLetter.css`，参数在 `CONFIG.letter`。展开 / 收起时 `scroll-letter__sheet-wrap` 带着裁剪窗口和下端纸卷一起平移，内层反向平移使信纸不动；所有页排在同一张长纸 `scroll-letter__paper` 上，翻页时整张纸在两道卷边之间滚动一页；两道卷边同时按 `curl.windGrow` 变粗 / 变细。卷分三层：底层轮廓、可转动的卷面 `scroll-letter__roll-surface`（纸纹和纸边线画在一条长纸纹上，翻页时 `roll-tex` 平移，展开 / 收起时下端纸卷的 `roll-unwind` 平移）、顶层明暗；明暗不随转动移动 |
| 信末尾的按钮、右侧卷轴（功能说明、开发日志） | 按钮文字和内容在 `src/lib/letterGuide.ts`；各卷轴末尾的按钮在 `LETTER_MENUS`；切换流程在 `src/App.tsx` 的 `activeScroll`（当前卷轴收起后再挂载目标卷轴，右侧卷轴为 `side="right" variant="panel"`）。新增提交后在 `DEVLOG` 末尾追加一行 |
| 卷轴信的内容格式 | `src/lib/letter.ts` 的 `LetterContent` 与 `loadLetter`，同时修改 `README.md` 的卷轴信一节。内容本身在 `public/letter.json`，不要写进代码或 `config.ts` |
| 开场烟花（数量、颜色、时长、位置范围） | `src/config.ts` 的 `CONFIG.fireworks`；随机编排在 `src/lib/fireworks.ts`，绘制在 `src/ui/Fireworks.tsx` 与 `src/ui/fireworks.css`。动画同样只能改 `transform` / `opacity` |
| 开场烟花音效（文件、开始时间、重复遍数） | `CONFIG.fireworks.sounds`，音频在 `public/sound-effect/`；按时间轴播放的逻辑在 `src/lib/fireworkSound.ts`。桌面端能在启动时自动出声，依赖 `src-tauri/tauri.conf.json` 中 `additionalBrowserArgs` 的 `--autoplay-policy=no-user-gesture-required`，修改该项时要保留前面默认的 `--disable-features=...` |
| 启动顺序（先卷轴和烟花、后场景、再手势） | `src/App.tsx`，参数在 `CONFIG.startup`；场景挂载后先由 `src/scene/SceneWarmup.tsx` 预热（期间 `Canvas` 的 `frameloop` 为 `'never'`，不渲染），之后由 `src/scene/SceneReady.tsx` 判定场景稳定再淡入。预热会临时把隐藏的物体设为可见以编译它们的着色器，新增初始隐藏的物体不需要额外处理；后挂载的物体（例如照片超时后才到）不在预热范围内。卷轴的动画只能改 `transform` / `opacity`，不要改用 `clip-path`、`height` 等需要主线程逐帧计算的属性 |
| 性能日志（事件、帧率、耗时、CPU） | 汇总与输出在 `src/lib/perfLog.ts`，参数在 `CONFIG.perf`（默认只在开发模式开启）；逐帧统计在 `src/scene/PerfMonitor.tsx`；开发模式写文件和读取系统 CPU 利用率在 `vite.config.ts` 的 perf-log 插件，日志在项目根目录 `perf-logs/`。新增事件调用 `perfEvent`（组件中用 `usePerfEvent`），逐帧调用的函数不要创建对象 |
| 桌面窗口尺寸、应用名、安装包设置 | `src-tauri/tauri.conf.json`。窗口的 `zoomHotkeysEnabled` 必须为 `true`：触控板双指缩放在 Windows 上是 Ctrl+滚轮事件，关闭时 WebView2 会直接拦截，3D 场景无法双指缩放；页面本身的缩放由 `src/hooks/usePreventPageZoom.ts` 阻止 |
| 打包流程 | `package-scripts/package.ps1`；参数有 `-SkipInstall`、`-CompressPhotos`、`-Quality`、`-CompressOnly`。同目录的每个 .bat 对应一种参数组合，新增参数组合时加一个 .bat，并同步 `README.md` 的打包一节 |

## 数据流 {#data-flow}

应用中有两类状态，传递方式不同：

| 状态 | 存放位置 | 写入方 | 读取方 |
| --- | --- | --- | --- |
| `sceneState`（`'CHAOS'` 散开 / `'FORMED'` 聚合） | `App.tsx` 中的 React state | `GestureController` 通过 `onGesture` | 各场景组件的 `state` 属性 |
| `handMotion`（手速、角速度、是否捏、是否食指朝上） | `App.tsx` 中的 `useRef`，类型为 `HandMotion` | `handTracking.ts`，每个识别帧更新 | 场景组件在 `useFrame` 中读取 |

`handMotion` 每秒更新几十次，因此放在 ref 中，避免每帧触发 React 重渲染。新增的逐帧状态同样放进 `HandMotion`，不要改用 React state。

捏与食指朝上互斥，先出现的一方保持到结束（食指朝上放下后的 `pointExitMs` 内也不会进入捏），两者都优先于张开手掌 / 握拳。捏或食指朝上时，不切换散开和聚合，也不拨动视角。手势与效果的对应关系如下：

| 手势 | 判定位置 | 效果 | 效果位置 |
| --- | --- | --- | --- |
| 张开手掌 `Open_Palm` | `processFrame` | 树散开 | 各场景组件 |
| 握拳 `Closed_Fist` | `processFrame` | 树聚合 | 各场景组件 |
| 手掌快速左右 / 上下移动 | `trackHandMotion` | 视角按惯性旋转 / 俯仰 | `useGestureCamera.ts` |
| 侧向捏（食指根→小指根与视线的夹角不超过 `pinchAngleEnter`，拇指尖与食指尖靠近，持续 `pinchHoldMs`） | `checkPinch`、`updatePinch`（诊断日志 `logPinchDiag`） | 树散开时一张照片飞到面前 | `PhotoOrnaments.tsx` |
| 食指朝上 `Pointing_Up` | `updatePoint`（带去抖） | 随机一条便签或语音飞到面前 | `MessageCard.tsx` |

摄像头原始画面没有镜像，调试画面通过 CSS `scaleX(-1)` 镜像显示（在 `cameraFrame.css` 中）。因此用户的手向左移时，原始坐标 x 增大，`handTracking.ts` 中的方向换算依赖这一点。

## 资源加载 {#assets}

`public/photos/`、`public/notes/`、`public/voices/` 的文件列表不在代码中硬编码，加载流程如下：

1. `vite.config.ts` 的 media-manifest 插件统计文件夹中后缀符合 `MEDIA_MANIFESTS` 的文件，生成 `<文件夹>/index.json`。开发模式下每次请求时实时生成，构建时写入 `dist/`。
2. 页面启动时，`lib/assets.ts` 的 `loadManifest` 读取清单，得到文件地址列表。
3. 照片由 `usePhotos` 一次性加载；便签和语音在手势触发时才加载。

开发服务器和 Tauri 对不存在的路径都会返回 `index.html`，状态码仍为 200，因此读取文件时要检查内容是否为 HTML，现有的 `looksLikeHtml`、`isHtmlContentType` 已经做了这一步。新增的资源请求请复用这些函数，否则不存在的文件会被当成正常内容显示。

卷轴信的内容是单个文件 `public/letter.json`，不经过清单，由 `lib/letter.ts` 的 `loadLetter` 在启动时读取；格式在 `README.md` 的卷轴信一节说明。

上述三个文件夹的内容和 `public/letter.json` 已加入 `.gitignore`，仓库中没有用户的照片、便签、语音和信。代码需要在这些文件夹为空、`letter.json` 不存在时正常运行，此时不显示卷轴信。

prune-public-assets 插件会在构建后删除 `dist/hdri/` 和 `dist/models/` 中不在 `keep` 列表里的文件，以减小安装包体积。代码中新用到这两个目录的文件时，必须把文件名加入 `keep`，否则桌面端会找不到该文件。

## 编码约定 {#conventions}

1. 可调参数放在 `src/config.ts`，组件中不写新的魔法数字。
2. 代码注释使用中文，与现有代码保持一致。
3. 组件使用具名导出（`export const Xxx`），只有 `App.tsx` 使用默认导出。一个 `.tsx` 文件只导出组件，工具函数和 hook 放在 `.ts` 文件中，否则 `eslint-plugin-react-refresh` 会报警告。
4. tsconfig 开启了 `verbatimModuleSyntax` 和 `erasableSyntaxOnly`，因此只用于类型的导入必须写成 `import type`，并且不能使用 `enum`、`namespace` 和构造函数参数属性。
5. `useFrame` 中不创建新对象，临时的 `Vector3`、`Quaternion` 用 `useMemo` 预先创建后复用。每帧变化的值直接修改 three.js 对象，不通过 React 属性传递。
6. 自行创建的纹理、材质和几何体在组件卸载时调用 `dispose()`，具体写法请参考 `usePhotos.ts` 和 `TopStar.tsx`。
7. 资源可能缺失或加载失败，加载代码捕获错误后跳过，不要让异常传到 `<Suspense>` 导致整个场景无法显示。

## 修改后需要同步的内容 {#sync}

| 修改内容 | 需要同步的位置 |
| --- | --- |
| 手势的种类或含义 | `README.md` 的手势控制说明、`src/lib/letterGuide.ts` 的 `FEATURES`（文字中不用空格） |
| 环境贴图或模型文件 | `vite.config.ts` 中 `PRUNE_PUBLIC_DIRS` 的 `keep` |
| 照片、便签、语音的后缀或目录 | `vite.config.ts` 的 `MEDIA_MANIFESTS`、`src/config.ts` 的目录常量、`README.md` |
| 开发服务器端口 | `vite.config.ts` 的 `server.port` 与 `src-tauri/tauri.conf.json` 的 `devUrl` |
| 应用名称或版本号 | `src-tauri/tauri.conf.json` 与 `src-tauri/Cargo.toml` |

## 工作方式 {#workflow}

1. 未经用户要求，不编写测试文件。
2. 不执行 `npm run package`、`package-scripts/` 中的脚本或 `tauri build`，也不安装生成的安装包。Rust 首次编译需要几分钟，并且需要联网下载依赖。
3. `npm run build` 中的 `tsc -b` 需要 TypeScript 5.8 及以上版本才能识别 `erasableSyntaxOnly`。如果报错 `TS5023: Unknown compiler option 'erasableSyntaxOnly'`，说明本机安装的 TypeScript 版本低于 `package.json` 的要求，请先执行 `npm install`。
4. 修改完成后，说明改动了哪些文件，以及哪些内容没有经过运行验证。

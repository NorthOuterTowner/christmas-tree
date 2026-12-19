// 卷轴信末尾附加的按钮页，以及点击按钮后右侧卷轴的内容。
// 这部分是应用自带的，不属于用户的信，因此写在代码里而不是 letter.json 中。
// 文字中不要使用空格；每项单独一行
import type { LetterContent } from './letter';

// 按钮的去向：letter 为左侧的信，features / devlog 为右侧卷轴
export type LetterMenuAction = 'letter' | 'features' | 'devlog';
export type PanelKind = Exclude<LetterMenuAction, 'letter'>;
// 卷轴末尾按钮的动作：前往某个卷轴，或 close 只收起当前卷轴
export type LetterMenuItem = { action: LetterMenuAction | 'close'; label: string };

const CLOSE_ITEM: LetterMenuItem = { action: 'close', label: '点此关闭卷轴' };

// 每个卷轴最后一页的按钮：信通往两份说明；每份说明可以回到信，或前往另一份说明；最后一个按钮都是关闭
export const LETTER_MENUS: Record<LetterMenuAction, LetterMenuItem[]> = {
  letter: [
    { action: 'features', label: '点此查看圣诞树功能' },
    { action: 'devlog', label: '点此了解开发日志' },
    CLOSE_ITEM
  ],
  features: [
    { action: 'letter', label: '点此回到信件' },
    { action: 'devlog', label: '点此前往开发日志' },
    CLOSE_ITEM
  ],
  devlog: [
    { action: 'letter', label: '点此回到信件' },
    { action: 'features', label: '点此前往圣诞树功能' },
    CLOSE_ITEM
  ]
};

// 界面底部的快捷按钮：没有卷轴显示时，点击重新展开对应的卷轴
export const SCROLL_SHORTCUTS: { action: LetterMenuAction; label: string }[] = [
  { action: 'letter', label: '信件' },
  { action: 'features', label: '圣诞树功能' },
  { action: 'devlog', label: '开发日志' }
];

// 圣诞树功能：手势的种类或含义变化时，同步修改这里和 README 的手势控制说明
const FEATURES: LetterContent = {
  pages: [{
    title: '圣诞树功能',
    list: true,
    paragraphs: [
      '握拳：圣诞树聚合成形',
      '张开手掌：圣诞树散开成漫天粒子',
      '手掌快速左右挥动：旋转视角，松手后带惯性继续转动',
      '手掌快速上下挥动：抬高或降低视角',
      '手侧对摄像头，捏合拇指和食指：树散开时，一张照片飞到面前',
      '竖起食指：随机展示一条便签或语音'
    ]
  }]
};

// 开发日志：按 git 提交顺序，每次提交一行。新增提交后在末尾追加
const DEVLOG: LetterContent = {
  pages: [{
    title: '开发日志',
    list: true,
    paragraphs: [
      '11月29日：',
      '1. 补全原项目缺失的功能，在树顶五角星贴上照片，手掌移动可以完成视角的旋转和俯仰变化',
      '2. 手掌快速拨动时由视角变更改为，施加加速度进行旋转',
      '3. 新增捏合手指手势，随机选中照片飞到面前',
      '12月1日：',
      '1. 将手势识别的 MediaPipe GestureRecognizer 模型 WSAM 运行时服务由服务器加载转为本地加载并依赖 GPU 计算',
      '12月5日：',
      '1. 新增竖起食指手势，随机展示一条便签/语音，便签/语音数量为自动探测',
      '2. 初步设置文字便签内容',
      '3. 删去不必要的手势识别模型版本，使用 prune-public-assets 裁剪未使用资源，优化应用体积',
      '4. 通过 youzi-imgmin 进行图片压缩进一步优化应用体积',
      '12月6日：',
      '1. 新增一键打包脚本，通过 Tauri 对 Web 应用打包为 NSIS 安装包',
      '2. 修复前端构建问题，由构建插件生成照片、便签和语音的文件清单',
      '3. 调整圣诞树上的立方体造型，正方体设计为礼物盒；球体设计为彩球、彩灯；圆柱体设计为糖果棒',
      '4. 新增背景雪花效果',
      '5. 优化圣诞树中树叶的颜色和分布',
      '6. 优化下雪场景，雪围绕镜头循环，只在树聚合时出现',
      '7. 展示照片按原图比例进行显示，避免图片出现拉伸',
      '8. 进一步丰富了文字便签内容',
      '12月7日：',
      '1. 测试 Windows 桌面应用稳定性并解决打包出现的 bug',
      '12月8日：',
      '1. 新增启动时在左侧展开的卷轴信',
      '2. 为卷轴加入木轴、把手和流苏',
      '3. 卷轴设置为西幻风格的羊皮卷格式，纸面和卷边由SVG滤镜生成',
      '12月12日：',
      '1. 卷轴信支持多页，翻页时有抽走和放回的动画，按内容自动分页，不再出现滚动条',
      '2. 优化启动性能，避免启动时出现画面卡顿',
      '3. 修复段落跨页时续段出现缩进的问题',
      '4. 信的末尾加入三个按钮，点击后分别为展开圣诞树功能、开发日志卷轴和关闭卷轴。',
      '5. 新增开场烟花，每次启动随机设置烟花位置，烟花结束后进入圣诞树场景',
      '6. 烟花炸开形态增加为牡丹、圆环和柳树三种形态',
      '7. 摄像头按钮延后至烟花放完、开始加载手势识别后才出现',
      '8. 添加按钮支持重新展开信件、功能说明和开发日志',
      '9. 摄像头按钮改为与卷轴按钮一致的 UI 样式',
      '10. 修复下端纸卷位置错误问题',
      '11. 翻页时上下两卷随之变粗变细，卷面纹理随纸面转动',
      '12. 进一步丰富了便签内容',
      '12月13日：',
      '1. 添加音量大小调整功能和静音功能',
      '2. 添加语音便签内容',
      '3. 新增单个烟花发射音效和烟花绽放音效，在开场时播放',
      '12月14日：',
      '1. 优化音量默认值',
      '2. 根据 Stevens 幂定律优化响度和振幅配置',
      '3. 自动保存用户的音量滑块设置',
      '4. 优化拨动识别逻辑，增加惯性设置',
      '5. 调整摄像头调试逻辑，优化图像识别模型加载、画布重建和画布刷新机制，提高应用加载性能',
      '6. 增加摄像头头像框',
      '12月15日：',
      '1. 重新完成应用打包并进行测试工作',
      '2. 添加新的照片并重新进行图片压缩操作，将压缩逻辑添加至打包脚本中',
      '3. 优化打包逻辑',
      '12月18日：',
      '1. 让摄像头可以在屏幕内任意移动位置',
      '2. 修复开发日志部分文字位置的展示bug',
      '3. 更新信的内容并进一步丰富了照片的内容',
    ]
  }]
};

export const PANEL_CONTENT: Record<PanelKind, LetterContent> = {
  features: FEATURES,
  devlog: DEVLOG
};

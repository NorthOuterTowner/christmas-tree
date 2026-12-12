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
      '捏合拇指和食指：树散开时，一张照片飞到面前',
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
      '1. 补全原项目缺失的功能，在树顶五角星贴上照片，手掌移动可以旋转和俯仰视角',
      '2. 手掌快速拨动时通过施加加速度旋转视角',
      '3. 捏合手指时让照片飞到面前',
      '12月1日：',
      '1. 将手势识别模型由服务器计算转为本地计算',
      '12月5日：',
      '1. 新增竖起食指的手势，随机展示一条便签或语音，便签和语音数量为自动探测',
      '12月6日：',
      '1. 新增一键打包脚本，通过 Tauri 发布 Windows 桌面应用',
      '2. 修复前端构建问题，改由构建插件生成照片、便签和语音的文件清单',
      '3. 重做树上的礼物盒、彩球和糖果棒的造型',
      '4. 新增飘雪效果',
      '5. 优化树叶的颜色和分布',
      '6. 优化下雪场景，雪围绕镜头循环，只在树聚合时出现',
      '7. 展示照片按原图比例进行显示，避免图片出现拉伸',
      '8. 设置了笔记内容',
      '12月7日：',
      '1. 测试 Windows 桌面应用稳定性',
      '12月8日：',
      '1. 新增启动时在左侧展开的卷轴信',
      '2. 为卷轴加入木轴、把手和流苏',
      '3. 卷轴改为西幻风格的羊皮卷，纸面和卷边由SVG滤镜生成',
      '12月12日：',
      '1. 卷轴信支持多页，翻页时有抽走和放回的动画，按内容自动分页，不再出现滚动条',
      '2. 优化启动性能，避免启动时出现画面卡顿',
      '3. 修复段落跨页时续段错误地出现缩进的问题',
      '4. 信的末尾加入两个按钮，点击后在右侧展开圣诞树功能或开发日志的卷轴，卷轴之间支持互相切换',
      '5. 新增开场烟花，每次启动随机设置烟花位置，烟花结束后进入圣诞树场景',
      '6. 烟花炸开形态增加为牡丹、圆环和柳树三种形态',
      '7. 摄像头按钮改为在烟花放完、开始加载手势识别后才出现',
      '8. 卷轴末尾新增关闭按钮，没有卷轴时可以用右下角的按钮重新展开信件、功能说明和开发日志',
      '9. 摄像头按钮改为与卷轴按钮一致的羊皮纸样式',
      '10. 修复下端纸卷位置错误，翻页时上下两卷随之变粗变细，卷面纹理随纸面转动',
      '11. 进一步丰富了笔记内容'
    ]
  }]
};

export const PANEL_CONTENT: Record<PanelKind, LetterContent> = {
  features: FEATURES,
  devlog: DEVLOG
};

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
      '11月29日：补全原项目缺失的功能，树顶五角星贴上照片，手掌移动可以旋转和俯仰视角',
      '11月29日：改进交互，手掌快速拨动带惯性地旋转视角，捏合手指让照片飞到面前',
      '12月5日：新增竖起食指的手势，随机展示一条便签或语音',
      '12月5日：便签和语音的数量改为自动探测，不再手动填写',
      '12月6日：新增一键打包脚本，通过Tauri发布Windows桌面应用',
      '12月6日：修复前端构建问题，改由构建插件生成照片、便签和语音的文件清单',
      '12月6日：照片数量少于设定值时，应用也能正常运行',
      '12月6日：重构项目结构，把单个大文件拆分为场景、手势、配置等模块',
      '12月6日：重做树上的礼物盒、彩球和糖果棒的造型',
      '12月6日：新增飘雪效果，优化树叶的颜色和分布',
      '12月6日：优化下雪场景，雪围绕镜头循环，只在树聚合时出现',
      '12月6日：拍立得照片按原图比例显示，不再拉伸',
      '12月8日：新增启动时在左侧展开的卷轴信',
      '12月8日：为卷轴加入木轴、把手和流苏等细节',
      '12月8日：卷轴改为西幻风格的羊皮卷，纸面和卷边由SVG滤镜生成',
      '12月8日：信的内容移到public/letter.json，并加入忽略列表',
      '12月12日：卷轴信支持多页，翻页时有抽走和放回的动画',
      '12月12日：卷轴信按内容自动分页，不再出现滚动条',
      '12月12日：优化启动性能，先展开卷轴，再加载场景和手势识别',
      '12月12日：修复段落跨页时续段多出缩进的问题',
      '12月12日：在信的末尾加入使用说明',
      '12月12日：信的末尾改为两个按钮，点击后在右侧展开圣诞树功能或开发日志的卷轴，卷轴之间可以来回切换',
      '12月12日：新增开场烟花，每次启动随机编排，放满7秒后再显示圣诞树场景',
      '12月12日：去掉烟花发射前的亮点，炸开形态改为牡丹、圆环、柳树三种，更接近真实烟花',
      '12月12日：摄像头按钮改为烟花放完、开始加载手势识别后才出现',
      '12月12日：卷轴末尾新增关闭按钮，没有卷轴时可以用右下角的按钮重新展开信件、功能说明和开发日志',
      '12月12日：修复卷轴展开和收起时下端纸卷跳动、与信纸不同步的问题',
      '12月12日：摄像头按钮改为与卷轴按钮一致的羊皮纸样式',
      '12月12日：下端纸卷改为与信纸由同一个动画带动',
      '12月12日：修复下端纸卷位置错误，翻页改为纸面在两道卷边之间滚动',
      '12月12日：所有页排在同一张长纸上一起滚动，修复翻页时纸面斑驳突变的问题',
      '12月12日：卷轴内的关闭按钮改为与右上角关闭按钮相同的逻辑',
      '12月12日：修复翻到后面的页再收起时，前面的页从卷边上方露出的问题',
      '12月12日：翻页时上下两卷随之变粗变细，卷面纹理随纸面转动',
      '12月12日：卷面的纸边线和斑驳随转动移动，下端纸卷在展开和收起时也会转动'
    ]
  }]
};

export const PANEL_CONTENT: Record<PanelKind, LetterContent> = {
  features: FEATURES,
  devlog: DEVLOG
};

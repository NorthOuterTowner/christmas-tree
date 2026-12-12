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
      '12月12日：在信的末尾加入使用说明'
    ]
  }]
};

export const PANEL_CONTENT: Record<PanelKind, LetterContent> = {
  features: FEATURES,
  devlog: DEVLOG
};

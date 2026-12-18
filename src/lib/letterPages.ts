// 卷轴信的自动分页：把 letter.json 中的各页排进固定高度的信纸，放不下的内容接到下一页
// letter.json 中的每一页都从新的一页开始；一页内放不下时自动续页，过长的段落从中间拆开
// 信的正文之后另起一页，居中放两个按钮（LETTER_MENU）
import type { LetterContent } from './letter';

export type LetterBlock =
  // 标题 + 花饰分隔线，source 为 letter.json 中的页序号
  | { kind: 'title'; source: number; text: string }
  // initial：首字下沉；cont：上一页的续段，不缩进；guide：清单式的一行，不缩进、行距紧凑
  | { kind: 'para'; text: string; initial: boolean; cont: boolean; guide?: boolean }
  | { kind: 'closing' }    // 火漆印 + 落款
  | { kind: 'menu' };      // 最后一页的按钮组

// 段落对应的类名，渲染和分页测量共用，保证两边排版一致
export const paraClassName = (b: Extract<LetterBlock, { kind: 'para' }>) =>
  'scroll-letter__text'
  + (b.initial ? ' scroll-letter__text--initial' : '')
  + (b.cont ? ' scroll-letter__text--cont' : '')
  + (b.guide ? ' scroll-letter__text--guide' : '');

// 卷轴的两种用法：letter 是启动时左侧的信（带落款），panel 是点按钮后右侧展开的说明（没有落款）。
// 两者的最后都另起一页放按钮组
export type ScrollVariant = 'letter' | 'panel';

// 按页拆成内容块；信的落款放在最后一页末尾，之后另起一页放按钮组
export const toBlocks = (letter: LetterContent, variant: ScrollVariant): LetterBlock[][] => {
  const pages = letter.pages.map((page, pi) => {
    const blocks: LetterBlock[] = [];
    if (page.title) blocks.push({ kind: 'title', source: pi, text: page.title });
    page.paragraphs.forEach((text, i) => blocks.push({
      kind: 'para',
      text,
      initial: !page.list && pi === 0 && i === 0,
      cont: false,
      guide: page.list
    }));
    if (variant === 'letter' && pi === letter.pages.length - 1) blocks.push({ kind: 'closing' });
    return blocks;
  });
  pages.push([{ kind: 'menu' }]);
  return pages;
};

// 拆段时留在本页的前半段至少要有这么多个字符，否则整段挪到下一页，
// 避免页尾只剩一个序号、一个字或一个标点
const MIN_SPLIT_CHARS = 6;

// 段落在多少个字符处断开：二分查找能放进 room 的最长前缀；英文尽量退到空格处断开。
// 返回 0 表示本页不拆，整段挪到下一页
const findSplit = (para: Extract<LetterBlock, { kind: 'para' }>, room: number, measure: (b: LetterBlock) => number) => {
  let lo = 0;
  let hi = para.text.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (measure({ ...para, text: para.text.slice(0, mid) }) <= room) lo = mid;
    else hi = mid - 1;
  }
  if (lo > 0) {
    const space = para.text.lastIndexOf(' ', lo);
    if (space > lo - 30 && space > 0) lo = space;
  }
  if (para.text.slice(0, lo).trim().length < MIN_SPLIT_CHARS) return 0;
  return lo;
};

/**
 * 分页
 * @param authored  toBlocks 的结果
 * @param room      每页正文区域的可用高度（像素）
 * @param measure   测量一个内容块在信纸中占用的高度（含外边距）
 * @param lineHeight 正文一行的高度（像素）
 */
export const paginate = (
  authored: LetterBlock[][],
  room: number,
  measure: (b: LetterBlock) => number,
  lineHeight: number
): LetterBlock[][] => {
  // 段落的容差：中文和数字、英文用的是不同字体（宋体与 Palatino），
  // 同一行里一旦出现中文，行盒会比只有数字 / 英文的行高出几像素。
  // 不留容差时，"1." 这样的纯数字前缀量出来恰好放得下，加上一个汉字就超出，页尾就只剩一个序号。
  // 半行的容差能吸收这几像素，又不会多放进一整行；多出的几像素落在信纸底部的内边距里
  const paraRoom = room + lineHeight * 0.5;
  const pages: LetterBlock[][] = [];
  for (const blocks of authored) {
    let cur: LetterBlock[] = [];
    let used = 0;
    const flush = () => {
      if (cur.length > 0) pages.push(cur);
      cur = [];
      used = 0;
    };

    for (const block of blocks) {
      if (block.kind !== 'para') {
        const h = measure(block);
        // 标题、落款不拆开：放不下就换到下一页（空页上仍放不下时只能照放）
        if (used + h > room && cur.length > 0) flush();
        cur.push(block);
        used += h;
        continue;
      }

      let rest = block;
      for (;;) {
        const h = measure(rest);
        if (used + h <= paraRoom) {
          cur.push(rest);
          used += h;
          break;
        }
        const n = findSplit(rest, paraRoom - used, measure);
        if (n > 0) {
          // 前半段留在本页，后半段作为续段放到下一页
          cur.push({ ...rest, text: rest.text.slice(0, n).trimEnd() });
          flush();
          rest = { ...rest, text: rest.text.slice(n).trimStart(), initial: false, cont: true };
        } else if (cur.length > 0) {
          flush();
        } else {
          // 空页上连一行都放不下（窗口过矮），只能照放
          cur.push(rest);
          used += h;
          break;
        }
      }
    }
    flush();
  }
  return pages;
};

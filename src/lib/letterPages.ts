// 卷轴信的自动分页：把 letter.json 中的各页排进固定高度的信纸，放不下的内容接到下一页
// letter.json 中的每一页都从新的一页开始；一页内放不下时自动续页，过长的段落从中间拆开
// 信的正文之后另起一页附上手势说明（LETTER_GUIDE），每个手势一行
import type { LetterContent } from './letter';
import { LETTER_GUIDE } from './letterGuide';

export type LetterBlock =
  // 标题 + 花饰分隔线，source 为页序号（letter.json 的页之后，手势说明页的序号为 letter.pages.length）
  | { kind: 'title'; source: number; text: string }
  // initial：首字下沉；cont：上一页的续段，不缩进；guide：手势说明的一行，不缩进、行距紧凑
  | { kind: 'para'; text: string; initial: boolean; cont: boolean; guide?: boolean }
  | { kind: 'closing' };   // 火漆印 + 落款

// 段落对应的类名，渲染和分页测量共用，保证两边排版一致
export const paraClassName = (b: Extract<LetterBlock, { kind: 'para' }>) =>
  'scroll-letter__text'
  + (b.initial ? ' scroll-letter__text--initial' : '')
  + (b.cont ? ' scroll-letter__text--cont' : '')
  + (b.guide ? ' scroll-letter__text--guide' : '');

// 按 letter.json 的页拆成内容块；落款放在信的最后一页末尾，之后是手势说明页
export const toBlocks = (letter: LetterContent): LetterBlock[][] => {
  const pages = letter.pages.map((page, pi) => {
    const blocks: LetterBlock[] = [];
    if (page.title) blocks.push({ kind: 'title', source: pi, text: page.title });
    page.paragraphs.forEach((text, i) => blocks.push({ kind: 'para', text, initial: pi === 0 && i === 0, cont: false }));
    if (pi === letter.pages.length - 1) blocks.push({ kind: 'closing' });
    return blocks;
  });
  const guide: LetterBlock[] = [{ kind: 'title', source: letter.pages.length, text: LETTER_GUIDE.title }];
  LETTER_GUIDE.lines.forEach(text => guide.push({ kind: 'para', text, initial: false, cont: false, guide: true }));
  pages.push(guide);
  return pages;
};

// 段落在多少个字符处断开：二分查找能放进 room 的最长前缀；英文尽量退到空格处断开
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
  return lo;
};

/**
 * 分页
 * @param authored  toBlocks 的结果
 * @param room      每页正文区域的可用高度（像素）
 * @param measure   测量一个内容块在信纸中占用的高度（含外边距）
 */
export const paginate = (authored: LetterBlock[][], room: number, measure: (b: LetterBlock) => number): LetterBlock[][] => {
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
        if (used + h <= room) {
          cur.push(rest);
          used += h;
          break;
        }
        const n = findSplit(rest, room - used, measure);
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

// 测量并计算卷轴信的分页。测量用一个隐藏的、与信纸同宽同样式的容器（measureRef），
// 窗口大小变化或字体加载完成后重新分页
import { useLayoutEffect, useState } from 'react';
import type { RefObject } from 'react';
import type { LetterContent } from '../lib/letter';
import { paginate, paraClassName, toBlocks } from '../lib/letterPages';
import type { LetterBlock, ScrollVariant } from '../lib/letterPages';

// 元素占用的高度，含上下外边距。用 offsetHeight 而非 getBoundingClientRect，因为卷轴整体是旋转的
const outerHeight = (el: HTMLElement) => {
  const cs = getComputedStyle(el);
  return el.offsetHeight + parseFloat(cs.marginTop) + parseFloat(cs.marginBottom) + 0.5;
};

export const useLetterPages = (
  letter: LetterContent,
  measureRef: RefObject<HTMLDivElement | null>,
  maxHeightVh: number,
  variant: ScrollVariant
) => {
  const [pages, setPages] = useState<LetterBlock[][] | null>(null);

  useLayoutEffect(() => {
    const content = measureRef.current;
    if (!content) return;

    const run = () => {
      const authored = toBlocks(letter, variant);
      // 段落用一个临时的 <p> 测量，类名与实际渲染一致
      const probe = document.createElement('p');
      content.appendChild(probe);
      const measure = (b: LetterBlock) => {
        if (b.kind === 'para') {
          probe.className = paraClassName(b);
          probe.textContent = b.text;
          return outerHeight(probe);
        }
        // 标题、落款、按钮组已由组件渲染在测量容器中
        const key = b.kind === 'title' ? `title-${b.source}` : b.kind;
        const el = content.querySelector<HTMLElement>(`[data-measure="${key}"]`);
        return el ? outerHeight(el) : 0;
      };

      const maxHeight = (window.innerHeight * maxHeightVh) / 100;
      const padTop = parseFloat(getComputedStyle(content).paddingTop);
      const padBottom = parseFloat(getComputedStyle(content).paddingBottom);
      content.classList.add('has-pager');
      const padBottomPager = parseFloat(getComputedStyle(content).paddingBottom);
      content.classList.remove('has-pager');

      // 正文一行的高度：line-height 的计算值为像素
      probe.className = 'scroll-letter__text';
      const lineHeight = parseFloat(getComputedStyle(probe).lineHeight) || 0;

      let result = paginate(authored, maxHeight - padTop - padBottom, measure, lineHeight);
      // 多于一页时底部要留出翻页按钮的位置，按更小的可用高度重新分页
      if (result.length > 1) result = paginate(authored, maxHeight - padTop - padBottomPager, measure, lineHeight);
      probe.remove();
      setPages(result);
    };

    // 等字体加载完成后再分页：字体换掉后段落高度会变，若在展开动画开始后才重新分页，
    // 信纸高度中途改变，下端纸卷和整个卷轴都会跳一下
    let cancelled = false;
    if (document.fonts) {
      document.fonts.ready.then(() => {
        if (!cancelled) run();
      });
    } else {
      run();
    }
    window.addEventListener('resize', run);
    return () => {
      cancelled = true;
      window.removeEventListener('resize', run);
    };
  }, [letter, measureRef, maxHeightVh, variant]);

  return pages;
};

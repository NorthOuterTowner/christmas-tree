// 卷轴信的内容：从 public/letter.json 读取并校验格式
// 文件不存在、不是合法 JSON 或没有正文时返回 null，此时不显示卷轴信
import { isHtmlContentType, looksLikeHtml } from './assets';

export interface LetterPage {
  title?: string;        // 本页标题，居中显示
  paragraphs: string[];  // 本页正文，每项一段，至少一段
  list?: boolean;        // 清单式排版：每项一行，不缩进、行距紧凑。只用于应用自带的卷轴，letter.json 中不读取
}

export interface LetterContent {
  pages: LetterPage[];   // 至少一页；署名和日期显示在最后一页
  signature?: string;    // 署名，右对齐
  date?: string;         // 日期，显示在署名下方
}

const optionalText = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

// 解析一页；没有正文的页返回 null
const parsePage = (v: unknown): LetterPage | null => {
  if (typeof v !== 'object' || v === null) return null;
  const raw = v as Record<string, unknown>;
  const paragraphs = Array.isArray(raw.paragraphs)
    ? raw.paragraphs.filter((p): p is string => typeof p === 'string' && p.trim().length > 0).map(p => p.trim())
    : [];
  if (paragraphs.length === 0) return null;
  return { title: optionalText(raw.title), paragraphs };
};

export const loadLetter = async (url: string): Promise<LetterContent | null> => {
  try {
    const r = await fetch(url, { cache: 'no-cache' });
    // 不存在的文件会回退返回 index.html，这里一并视为没有信
    if (!r.ok || isHtmlContentType(r)) return null;
    const text = await r.text();
    if (looksLikeHtml(text)) return null;
    const data: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
    if (typeof data !== 'object' || data === null) return null;
    const raw = data as Record<string, unknown>;
    // 多页写在 pages 中；也可以省略 pages，把 title 和 paragraphs 直接写在顶层，作为只有一页的信
    const pages = (Array.isArray(raw.pages) ? raw.pages.map(parsePage) : [parsePage(raw)])
      .filter((p): p is LetterPage => p !== null);
    if (pages.length === 0) return null;
    return {
      pages,
      signature: optionalText(raw.signature),
      date: optionalText(raw.date)
    };
  } catch {
    return null;
  }
};

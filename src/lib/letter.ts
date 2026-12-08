// 卷轴信的内容：从 public/letter.json 读取并校验格式
// 文件不存在、不是合法 JSON 或没有正文时返回 null，此时不显示卷轴信
import { isHtmlContentType, looksLikeHtml } from './assets';

export interface LetterContent {
  title?: string;        // 标题，居中显示
  paragraphs: string[];  // 正文，每项一段，至少一段
  signature?: string;    // 署名，右对齐
  date?: string;         // 日期，显示在署名下方
}

const optionalText = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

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
    const paragraphs = Array.isArray(raw.paragraphs)
      ? raw.paragraphs.filter((p): p is string => typeof p === 'string' && p.trim().length > 0).map(p => p.trim())
      : [];
    if (paragraphs.length === 0) return null;
    return {
      title: optionalText(raw.title),
      paragraphs,
      signature: optionalText(raw.signature),
      date: optionalText(raw.date)
    };
  } catch {
    return null;
  }
};

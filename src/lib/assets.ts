// 资源请求工具：读取文件夹清单、读取文本，并识别"回退的 index.html"

// 开发服务器和 Tauri 桌面端对不存在的路径都会"回退"返回 index.html（状态码仍是 200），
// Tauri 还会按请求路径的扩展名设置 Content-Type，所以加载时再检查一次内容是不是 HTML。
export const isHtmlContentType = (r: Response) => (r.headers.get('content-type') ?? '').includes('text/html');

export const looksLikeHtml = (head: string) => {
  const s = head.replace(/^\uFEFF/, '').trimStart().slice(0, 64).toLowerCase();
  return s.startsWith('<!doctype html') || s.startsWith('<html');
};

export const looksLikeHtmlBytes = (bytes: Uint8Array) => looksLikeHtml(new TextDecoder().decode(bytes.subarray(0, 256)));

// 读取文件夹清单 (<dir>/index.json)，返回可直接请求的文件地址；清单缺失或格式不对时返回空列表
export const loadManifest = async (dir: string): Promise<string[]> => {
  try {
    const r = await fetch(`${dir}/index.json`, { cache: 'no-cache' });
    if (!r.ok) return [];
    const list: unknown = JSON.parse(await r.text()); // 回退的 index.html 会在这里解析失败
    if (!Array.isArray(list)) return [];
    return list
      .filter((name): name is string => typeof name === 'string' && name.length > 0)
      .map(name => `${dir}/${encodeURIComponent(name)}`); // 支持中文、空格等文件名
  } catch {
    return [];
  }
};

// 从文件地址中取出文件名（已解码）
export const fileNameOf = (url: string) => decodeURIComponent(url.slice(url.lastIndexOf('/') + 1));

// 读取文本文件（便签）
export const loadNoteText = async (url: string) => {
  const r = await fetch(url);
  // 不存在的文件会回退返回 index.html，这里一并视为找不到
  if (!r.ok || isHtmlContentType(r)) throw new Error(`${url} not found`);
  const text = await r.text();
  if (looksLikeHtml(text)) throw new Error(`${url} not found`);
  return text.trim();
};

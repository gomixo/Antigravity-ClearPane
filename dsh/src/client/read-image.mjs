const mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.bmp': 'image/bmp', '.ico': 'image/x-icon' };
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

function localImagePath(source) {
  let value = source;
  if (/^file:\/\//i.test(value)) {
    const url = new URL(value);
    if (url.host && url.host !== 'localhost') throw new Error('Unsupported file URL');
    value = decodeURIComponent(url.pathname);
    if (/^\/[a-z]:\//i.test(value)) value = value.slice(1);
  } else {
    value = value.split(/[?#]/, 1)[0];
    try { value = decodeURIComponent(value); } catch { throw new Error('Invalid image path'); }
  }
  if (!value || /[\u0000-\u001f\u007f]/.test(value)) throw new Error('Invalid image path');
  return value;
}

export async function readImage(remote, sessionId, documentPath, options) {
  try {
    const { src } = JSON.parse(options.body ?? '{}');
    const path = localImagePath(src);
    const extension = /\.[^./\\]+$/.exec(path)?.[0].toLowerCase() ?? '';
    if (!mime[extension]) throw new Error('不支持的图片格式');
    const result = await remote.workspaceFiles.readBytes(sessionId, path, { baseFile: documentPath }, options.signal);
    if (!result.ok) return new Response(JSON.stringify({ error: result.error?.message || '图片读取失败' }), { status: 400 });
    if (result.value.data.byteLength > MAX_IMAGE_BYTES) throw new Error('图片超过 20 MiB 上限');
    return new Response(new Blob([result.value.data], { type: mime[extension] }));
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    return new Response(JSON.stringify({ error: error.message || '图片读取失败' }), { status: 400 });
  }
}

import { compressImageFile } from '@/lib/image-compress';

/**
 * 浏览器端菜谱图片上传：
 * 1. 先压缩为 WebP（长边 ≤1600px），通常只有几百 KB
 * 2. 小文件走 /api/upload 服务端中转（与原来一致）
 * 3. 大文件（>3.5MB，如未压缩的 GIF）走 /api/upload/sign 签名直传 Supabase Storage，
 *    绕开 Vercel 函数 4.5MB 请求体上限；直传失败且体积不大时回退服务端上传
 */

/** 低于 Vercel 函数 4.5MB 请求体上限，留出 multipart 开销余量 */
const SERVER_UPLOAD_MAX = 3.5 * 1024 * 1024;
const SERVER_FALLBACK_MAX = 4 * 1024 * 1024;

/** 压缩并上传，返回可直接用于 <img src> 的公开 URL */
export async function uploadRecipeImage(file: File): Promise<string> {
  const prepared = await compressImageFile(file);
  if (prepared.size <= SERVER_UPLOAD_MAX) return uploadViaServer(prepared);
  try {
    return await uploadDirect(prepared);
  } catch (err) {
    if (prepared.size <= SERVER_FALLBACK_MAX) return uploadViaServer(prepared);
    console.error('[upload-client] 直传失败：', err);
    throw new Error('图片直传失败，请检查 Supabase Storage 的 CORS 配置或换一张更小的图片');
  }
}

async function uploadViaServer(file: File): Promise<string> {
  const formData = new FormData();
  formData.append('file', file, file.name);
  const res = await fetch('/api/upload', { method: 'POST', body: formData });
  const data = (await res.json().catch(() => ({}))) as { imagePath?: string; error?: string };
  if (!res.ok || !data.imagePath) throw new Error(data.error || `上传失败（HTTP ${res.status}）`);
  return data.imagePath;
}

async function uploadDirect(file: File): Promise<string> {
  const contentType = file.type || 'application/octet-stream';
  const signRes = await fetch('/api/upload/sign', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contentType }),
  });
  const sign = (await signRes.json().catch(() => ({}))) as {
    signedUrl?: string;
    url?: string;
    error?: string;
  };
  if (!signRes.ok || !sign.signedUrl || !sign.url) {
    throw new Error(sign.error || `生成上传签名失败（HTTP ${signRes.status}）`);
  }

  const putRes = await fetch(sign.signedUrl, {
    method: 'PUT',
    body: file,
    headers: { 'Content-Type': contentType },
  });
  if (!putRes.ok) throw new Error(`直传 Storage 失败：HTTP ${putRes.status}`);
  return sign.url;
}

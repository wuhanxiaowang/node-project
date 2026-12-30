import fs from 'fs';
import path from 'path';
import { getSupabase } from '@/lib/supabase';

// 菜谱图片存 Supabase Storage（公开 bucket），部署/重建不会丢图。
// 历史数据里可能还有 /api/uploads/<file> 的本地路径：
// - deleteStoredImage 会同时兼容旧本地路径与新的 Storage URL
// - /api/uploads/[file] 路由保留做旧链接兜底（先找本地，再重定向到 Storage）
export const STORAGE_BUCKET = process.env.SUPABASE_STORAGE_BUCKET || 'recipe-images';
const BUCKET = STORAGE_BUCKET;
const LEGACY_PREFIX = '/api/uploads';
const LEGACY_DIR = path.join(process.cwd(), 'data', 'uploads');

const CONTENT_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
};

/** 允许上传的图片 MIME → 扩展名（扩展名只由 MIME 白名单决定，忽略原始文件名） */
export const IMAGE_MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

export function contentTypeOfExt(ext: string): string {
  return CONTENT_TYPES[ext.toLowerCase()] ?? 'application/octet-stream';
}

/** 公开 bucket 的对象访问 URL（不经 SDK 也能直接拼，便于脚本/旧链接重定向使用） */
export function getPublicUrl(filename: string): string {
  return getSupabase().storage.from(BUCKET).getPublicUrl(filename).data.publicUrl;
}

export interface UploadResult {
  /** 可直接用于 <img src> 的公开 URL */
  url: string;
  /** bucket 内的对象路径（文件名） */
  path: string;
}

/** 上传图片到 Supabase Storage，返回公开 URL */
export async function uploadImage(buffer: Buffer, filename: string, contentType: string): Promise<UploadResult> {
  const { error } = await getSupabase()
    .storage.from(BUCKET)
    .upload(filename, buffer, { contentType, upsert: false, cacheControl: '31536000' });
  if (error) throw new Error(`图片上传到 Storage 失败：${error.message}`);
  return { url: getPublicUrl(filename), path: filename };
}

/** 从 Storage 公开 URL 中解析出对象路径；非本 bucket 返回 null */
function objectPathFromUrl(url: string): string | null {
  const markers = [`/storage/v1/object/public/${BUCKET}/`, `/storage/v1/object/sign/${BUCKET}/`];
  for (const marker of markers) {
    const idx = url.indexOf(marker);
    if (idx >= 0) {
      const raw = url.slice(idx + marker.length).split('?')[0];
      if (!raw) return null;
      try {
        return decodeURIComponent(raw);
      } catch {
        return raw;
      }
    }
  }
  return null;
}

/**
 * 删除图片：兼容 Supabase Storage URL 与旧的 /api/uploads/<file> 本地路径。
 * 远程 URL / 文件不存在均静默跳过，不阻塞菜谱的更新或删除。
 */
export async function deleteStoredImage(filepath: string): Promise<void> {
  if (!filepath) return;

  // 旧本地文件
  if (filepath.startsWith(LEGACY_PREFIX)) {
    const localPath = path.join(LEGACY_DIR, path.basename(filepath));
    try {
      if (fs.existsSync(localPath)) fs.unlinkSync(localPath);
    } catch (err) {
      console.warn('[upload] 删除旧本地图片失败：', err instanceof Error ? err.message : err);
    }
    return;
  }

  const objectPath = objectPathFromUrl(filepath);
  if (!objectPath) return; // 外部图片地址，不动

  try {
    const { error } = await getSupabase().storage.from(BUCKET).remove([objectPath]);
    if (error) console.warn('[upload] 删除 Storage 图片失败：', error.message);
  } catch (err) {
    console.warn('[upload] 删除 Storage 图片异常：', err instanceof Error ? err.message : err);
  }
}

/** 旧链接兜底：按文件名找本地历史文件（防止路径穿越），不存在返回 null */
export function resolveLegacyUploadPath(filename: string): string | null {
  const safe = path.basename(filename);
  if (!safe || safe.startsWith('.')) return null;
  const fullPath = path.join(LEGACY_DIR, safe);
  return fs.existsSync(fullPath) ? fullPath : null;
}

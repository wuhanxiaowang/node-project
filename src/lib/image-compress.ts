/**
 * 浏览器端图片压缩：上传前把大图缩到长边 ≤ 1600px 并转 WebP（质量 0.82），
 * 通常能把 2~5MB 的手机照片压到 100~300KB，显著节省 Supabase Storage 空间与流量。
 * 只在客户端组件中调用（依赖 canvas / createImageBitmap）。
 */

export interface CompressOptions {
  /** 长边最大像素，默认 1600 */
  maxEdge?: number;
  /** WebP 质量 0~1，默认 0.82 */
  quality?: number;
}

const GIF_TYPE = 'image/gif';

export function canCompressInBrowser(): boolean {
  return typeof document !== 'undefined' && typeof window !== 'undefined';
}

async function loadBitmap(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; release: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
    } catch {
      const bitmap = await createImageBitmap(file);
      return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
    }
  }
  // 兜底：老浏览器用 <img>
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('图片解码失败'));
      el.src = url;
    });
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      release: () => URL.revokeObjectURL(url),
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), type, quality));
}

/**
 * 压缩图片文件；GIF（保留动图）或压缩后反而变大时返回原文件。
 * 任何异常都会回退为原文件，不阻塞上传。
 */
export async function compressImageFile(file: File, options: CompressOptions = {}): Promise<File> {
  const { maxEdge = 1600, quality = 0.82 } = options;
  if (!canCompressInBrowser()) return file;
  if (!file.type.startsWith('image/') || file.type === GIF_TYPE) return file;

  try {
    const { source, width, height, release } = await loadBitmap(file);
    try {
      if (!width || !height) return file;
      const scale = Math.min(1, maxEdge / Math.max(width, height));
      const targetW = Math.max(1, Math.round(width * scale));
      const targetH = Math.max(1, Math.round(height * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return file;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(source, 0, 0, targetW, targetH);

      let blob = await canvasToBlob(canvas, 'image/webp', quality);
      let ext = 'webp';
      if (!blob || blob.type !== 'image/webp') {
        // 部分浏览器不支持 WebP 编码，退回 JPEG（体积略大但兼容）
        blob = await canvasToBlob(canvas, 'image/jpeg', quality);
        ext = 'jpg';
      }
      if (!blob) return file;
      // 本身已经很小（如小图标/小截图）且没有变小时，保留原文件
      if (blob.size >= file.size && scale === 1) return file;

      const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
      return new File([blob], `${baseName}.${ext}`, { type: blob.type, lastModified: Date.now() });
    } finally {
      release();
    }
  } catch (err) {
    console.warn('[image-compress] 压缩失败，使用原图上传：', err);
    return file;
  }
}

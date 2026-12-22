import fs from 'fs';
import path from 'path';
import { NextResponse } from 'next/server';
import { contentTypeOfExt, getPublicUrl, resolveLegacyUploadPath } from '@/lib/upload';

export const runtime = 'nodejs';

/**
 * 旧图片地址兼容：历史菜谱存的是 /api/uploads/<file>。
 * 先找本地 data/uploads（迁移前的老文件），找不到则重定向到 Supabase Storage 同名对象。
 * 新上传的图片直接返回 Storage 公开 URL，不再经过这里。
 */
export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const safe = path.basename(file);
  if (!safe || safe.startsWith('.')) {
    return NextResponse.json({ error: '文件不存在' }, { status: 404 });
  }

  const fullPath = resolveLegacyUploadPath(safe);
  if (!fullPath) {
    // 本地没有：可能是迁移前写入 DB 的旧路径，去 Storage 找同名对象
    return NextResponse.redirect(getPublicUrl(safe), 302);
  }

  try {
    const data = await fs.promises.readFile(fullPath);
    const ext = safe.split('.').pop() ?? '';
    return new NextResponse(new Uint8Array(data), {
      headers: {
        'Content-Type': contentTypeOfExt(ext),
        // 兼容旧图，缓存短一些，避免迁移后仍拿到旧内容
        'Cache-Control': 'public, max-age=3600',
      },
    });
  } catch (error) {
    console.error('GET /api/uploads/[file] error:', error);
    return NextResponse.json({ error: '读取文件失败' }, { status: 500 });
  }
}

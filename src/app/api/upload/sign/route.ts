import { NextResponse } from 'next/server';
import { getSupabase } from '@/lib/supabase';
import { IMAGE_MIME_EXT, STORAGE_BUCKET, getPublicUrl } from '@/lib/upload';

export const runtime = 'nodejs';
export const maxDuration = 30;

/**
 * 菜谱图片签名直传：浏览器拿签名 URL 后直接 PUT 到 Supabase Storage，
 * 不经过服务端函数，绕开 Vercel 函数 4.5MB 请求体上限（大 GIF / 压缩后仍偏大的图用）。
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as { contentType?: string } | null;
    const contentType = typeof body?.contentType === 'string' ? body.contentType : '';
    const ext = IMAGE_MIME_EXT[contentType];
    if (!ext) {
      return NextResponse.json({ error: '仅支持 JPG、PNG、WebP、GIF 格式' }, { status: 400 });
    }

    // 扩展名只由 MIME 白名单决定，忽略原始文件名，避免可疑后缀
    const filename = `${crypto.randomUUID()}.${ext}`;
    const { data, error } = await getSupabase()
      .storage.from(STORAGE_BUCKET)
      .createSignedUploadUrl(filename, { upsert: false });
    if (error || !data?.signedUrl) {
      throw new Error(error?.message || '生成上传签名失败');
    }

    return NextResponse.json(
      { path: filename, token: data.token, signedUrl: data.signedUrl, url: getPublicUrl(filename) },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    console.error('POST /api/upload/sign error:', error);
    const message = error instanceof Error ? error.message : '生成上传签名失败';
    return NextResponse.json({ error: `生成上传签名失败：${message}` }, { status: 500 });
  }
}

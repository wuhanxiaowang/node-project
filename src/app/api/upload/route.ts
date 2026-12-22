import { NextResponse } from 'next/server';
import { uploadImage } from '@/lib/upload';

export const runtime = 'nodejs';

const ALLOWED_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};
const MAX_SIZE = 10 * 1024 * 1024; // 10MB

export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    const file = formData.get('file') as File | null;

    if (!file) {
      return NextResponse.json({ error: '未选择文件' }, { status: 400 });
    }
    const ext = ALLOWED_EXT[file.type];
    if (!ext) {
      return NextResponse.json({ error: '仅支持 JPG、PNG、WebP、GIF 格式' }, { status: 400 });
    }
    if (file.size > MAX_SIZE) {
      return NextResponse.json({ error: '图片大小不能超过 10MB' }, { status: 400 });
    }

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    // 扩展名只由 MIME 白名单决定，忽略原始文件名，避免可疑后缀
    const filename = `${crypto.randomUUID()}.${ext}`;

    const { url } = await uploadImage(buffer, filename, file.type);

    return NextResponse.json({ imagePath: url });
  } catch (error) {
    console.error('POST /api/upload error:', error);
    const message = error instanceof Error ? error.message : '上传失败';
    return NextResponse.json({ error: `上传失败：${message}` }, { status: 500 });
  }
}

/**
 * 把本地 data/uploads/ 里的菜谱图片迁移到 Supabase Storage，并替换数据库中的旧路径。
 *
 * 背景：菜谱模块最初把图片存在 data/uploads/（部署/重建会丢），现已改为 Supabase Storage
 * 公开 bucket。历史记录里可能是 /api/uploads/<file>，本脚本负责：
 *   1. 把本地文件上传到 bucket（重名跳过/覆盖均可，幂等）
 *   2. 把 recipes.image_path 和 steps[].imagePath 里的 /api/uploads/<file> 替换为公开 URL
 *
 * 用法：
 *   node --env-file=.env.local scripts/migrate-uploads.mjs
 *   node --env-file=.env.local scripts/migrate-uploads.mjs --dry-run   # 只打印不写入
 */
import { createClient } from '@supabase/supabase-js';
import fs from 'node:fs';
import path from 'node:path';

const DRY_RUN = process.argv.includes('--dry-run');
const BUCKET = process.env.SUPABASE_STORAGE_BUCKET || 'recipe-images';
const LEGACY_PREFIX = '/api/uploads/';
const UPLOAD_DIR = path.join(process.cwd(), 'data', 'uploads');

const CONTENT_TYPES = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
};

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('缺少环境变量：请设置 SUPABASE_URL 与 SUPABASE_SECRET_KEY（或 SUPABASE_SERVICE_ROLE_KEY）');
  process.exit(1);
}
const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const publicUrlOf = (filename) =>
  `${url.replace(/\/$/, '')}/storage/v1/object/public/${encodeURIComponent(BUCKET)}/${encodeURIComponent(filename)}`;

/** 确保 bucket 存在（公开读） */
async function ensureBucket() {
  const { error } = await supabase.storage.createBucket(BUCKET, {
    public: true,
    fileSizeLimit: '10MB',
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
  });
  // 已存在时 Supabase 会返回错误，这里忽略
  if (error && !/already exists/i.test(error.message)) {
    console.warn(`创建 bucket 提示：${error.message}`);
  }
}

/** 从 /api/uploads/<file> 中取出文件名，其它值返回 null */
function legacyFilename(value) {
  if (typeof value !== 'string' || !value.startsWith(LEGACY_PREFIX)) return null;
  const name = path.basename(value.slice(LEGACY_PREFIX.length));
  return name && !name.startsWith('.') ? name : null;
}

async function listLocalFiles() {
  if (!fs.existsSync(UPLOAD_DIR)) return [];
  return fs
    .readdirSync(UPLOAD_DIR)
    .filter((f) => !f.startsWith('.') && !f.endsWith('.tmp'))
    .filter((f) => fs.statSync(path.join(UPLOAD_DIR, f)).isFile());
}

async function uploadLocalFiles(files) {
  let uploaded = 0;
  let skipped = 0;
  for (const name of files) {
    const ext = name.split('.').pop()?.toLowerCase() ?? '';
    const contentType = CONTENT_TYPES[ext] ?? 'application/octet-stream';
    const buffer = fs.readFileSync(path.join(UPLOAD_DIR, name));
    if (DRY_RUN) {
      console.log(`[dry-run] 上传 ${name} (${contentType}, ${buffer.length} bytes)`);
      uploaded++;
      continue;
    }
    // 已存在同名对象时也可安全覆盖（文件名是 UUID）
    const { error } = await supabase.storage
      .from(BUCKET)
      .upload(name, buffer, { contentType, upsert: true, cacheControl: '31536000' });
    if (error) {
      console.error(`✗ 上传 ${name} 失败：${error.message}`);
      skipped++;
    } else {
      uploaded++;
    }
  }
  return { uploaded, skipped };
}

async function migrateDb() {
  const { data: recipes, error } = await supabase.from('recipes').select('id,image_path,steps');
  if (error) {
    console.error('读取 recipes 失败：', error.message);
    process.exit(1);
  }
  let updated = 0;
  let imageRefs = 0;
  for (const row of recipes ?? []) {
    let changed = false;
    const patch = {};

    const coverName = legacyFilename(row.image_path);
    if (coverName) {
      patch.image_path = publicUrlOf(coverName);
      imageRefs++;
      changed = true;
    }

    if (Array.isArray(row.steps)) {
      let stepChanged = false;
      const nextSteps = row.steps.map((step) => {
        const name = legacyFilename(step?.imagePath);
        if (!name) return step;
        stepChanged = true;
        imageRefs++;
        return { ...step, imagePath: publicUrlOf(name) };
      });
      if (stepChanged) {
        patch.steps = nextSteps;
        changed = true;
      }
    }

    if (!changed) continue;
    if (DRY_RUN) {
      console.log(`[dry-run] 更新菜谱 #${row.id}：`, JSON.stringify(patch));
    } else {
      const { error: upErr } = await supabase.from('recipes').update(patch).eq('id', row.id);
      if (upErr) {
        console.error(`✗ 更新菜谱 #${row.id} 失败：${upErr.message}`);
        continue;
      }
    }
    updated++;
  }
  return { updated, imageRefs };
}

await ensureBucket();
const localFiles = await listLocalFiles();
console.log(`本地 data/uploads 文件 ${localFiles.length} 个，bucket = ${BUCKET}${DRY_RUN ? '（dry-run）' : ''}`);

const up = await uploadLocalFiles(localFiles);
console.log(`文件上传：成功 ${up.uploaded}，失败 ${up.skipped}`);

const db = await migrateDb();
console.log(`数据库更新：菜谱 ${db.updated} 条，图片引用 ${db.imageRefs} 处 → 已替换为 Storage URL`);

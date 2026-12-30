import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { getSupabase } from '@/lib/supabase';

/**
 * JSON 快照存储抽象（指数历史 / ETF 价格 / 风格比值共用）。
 *
 * - 自有服务器、Docker、本地开发：沿用 `data/<name>` 文件（临时文件 + rename 原子写）
 * - Vercel 等 Serverless 平台：实例磁盘只读且不共享，改存 Supabase Storage 私有 bucket
 *   （首次写入自动建 bucket），对象名 `snapshots/<name>`
 *
 * 可用环境变量 SNAPSHOT_STORAGE=local|supabase 强制指定，默认按是否运行在 Vercel 判断。
 */

const DATA_DIR = path.join(process.cwd(), 'data');
const BUCKET = process.env.SUPABASE_SNAPSHOT_BUCKET || 'app-snapshots';
const OBJECT_PREFIX = 'snapshots';

export function isRemoteSnapshotStore(): boolean {
  const mode = process.env.SNAPSHOT_STORAGE?.trim().toLowerCase();
  if (mode === 'local') return false;
  if (mode === 'supabase') return true;
  return Boolean(process.env.VERCEL);
}

function objectName(name: string): string {
  return `${OBJECT_PREFIX}/${name}`;
}

let bucketReady: Promise<void> | null = null;

/** 懒建私有 bucket；已存在（含并发实例抢先创建）视为成功 */
function ensureBucket(): Promise<void> {
  if (!bucketReady) {
    bucketReady = (async () => {
      const supabase = getSupabase();
      const { data, error } = await supabase.storage.getBucket(BUCKET);
      if (!error && data) return;
      const { error: createError } = await supabase.storage.createBucket(BUCKET, { public: false });
      if (createError && !/already exists|duplicate/i.test(createError.message)) {
        throw new Error(createError.message);
      }
    })().catch((err) => {
      bucketReady = null;
      throw err;
    });
  }
  return bucketReady;
}

async function readRemote(name: string): Promise<string | null> {
  const { data, error } = await getSupabase().storage.from(BUCKET).download(objectName(name));
  if (error || !data) {
    if (error && !/not found|does not exist|400/i.test(error.message)) {
      console.warn(`[snapshot-store] 读取 ${name} 失败：`, error.message);
    }
    return null;
  }
  return data.text();
}

async function writeRemote(name: string, text: string): Promise<void> {
  await ensureBucket();
  const blob = new Blob([text], { type: 'application/json' });
  const { error } = await getSupabase()
    .storage.from(BUCKET)
    .upload(objectName(name), blob, { upsert: true, contentType: 'application/json', cacheControl: '0' });
  if (error) throw new Error(error.message);
}

async function readLocal(name: string): Promise<string | null> {
  try {
    return await readFile(path.join(DATA_DIR, name), 'utf8');
  } catch {
    return null;
  }
}

async function writeLocal(name: string, text: string): Promise<void> {
  try {
    await mkdir(DATA_DIR, { recursive: true });
    const target = path.join(DATA_DIR, name);
    const tmp = `${target}.${process.pid}.tmp`;
    await writeFile(tmp, text, 'utf8');
    await rename(tmp, target);
  } catch (err) {
    console.error(`[snapshot-store] 写本地快照 ${name} 失败：`, err instanceof Error ? err.message : err);
  }
}

/** 读取快照文本；不存在或失败返回 null（由调用方解释为「无快照，需回源」） */
export async function readSnapshotFile(name: string): Promise<string | null> {
  try {
    return isRemoteSnapshotStore() ? await readRemote(name) : await readLocal(name);
  } catch (err) {
    console.warn(`[snapshot-store] 读取 ${name} 失败：`, err instanceof Error ? err.message : err);
    return null;
  }
}

/** 写入快照文本；失败只记日志，不打断主流程（与原先写快照失败的行为一致） */
export async function writeSnapshotFile(name: string, text: string): Promise<void> {
  try {
    if (isRemoteSnapshotStore()) {
      await writeRemote(name, text);
    } else {
      await writeLocal(name, text);
    }
  } catch (err) {
    console.error(`[snapshot-store] 写快照 ${name} 失败：`, err instanceof Error ? err.message : err);
  }
}

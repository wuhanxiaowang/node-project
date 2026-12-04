import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let client: SupabaseClient | null = null;

/**
 * 公共 Supabase 客户端（懒加载）。
 * 只在真正读写数据时才要求环境变量，避免构建阶段因缺凭证直接失败。
 * 兼容新版 sb_secret_...（SUPABASE_SECRET_KEY）与旧版 JWT service_role（SUPABASE_SERVICE_ROLE_KEY）。
 */
export function getSupabase(): SupabaseClient {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error(
      '未配置 Supabase 环境变量，请设置 SUPABASE_URL 与 SUPABASE_SECRET_KEY（或旧版 SUPABASE_SERVICE_ROLE_KEY）',
    );
  }
  if (!client) {
    client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      // 行情与份额都需要最新数据，禁用 Next 的服务端 fetch 缓存
      global: {
        fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }),
      },
    });
  }
  return client;
}

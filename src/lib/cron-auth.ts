import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * 采集接口（/api/quotes/collect、/api/etf-share/collect）调用鉴权。
 *
 * 配置了 CRON_SECRET 后：
 * - 外部定时任务（Supabase pg_cron + pg_net）必须带 `x-cron-secret: <CRON_SECRET>`
 *   （也兼容 `Authorization: Bearer <CRON_SECRET>`）
 * - 浏览器里页面「立即采集」按钮走同源 fetch（Sec-Fetch-Site: same-origin），直接放行，
 *   这样无需把密钥暴露到前端
 * - 其余来源返回 401
 *
 * 未配置 CRON_SECRET 时保持原行为（不做校验），方便本地开发与自有服务器。
 */
export function isCollectAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return true;

  const headerSecret = request.headers.get('x-cron-secret')?.trim() ?? '';
  const bearer = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim() ?? '';
  if (secretEquals(headerSecret, secret) || secretEquals(bearer, secret)) return true;

  return request.headers.get('sec-fetch-site') === 'same-origin';
}

/** 定长摘要后再做恒定时间比较，避免长度/前缀泄露 */
function secretEquals(candidate: string, secret: string): boolean {
  if (!candidate) return false;
  const a = createHash('sha256').update(candidate).digest();
  const b = createHash('sha256').update(secret).digest();
  return timingSafeEqual(a, b);
}

/**
 * Next.js 服务启动钩子（src 目录下，Next 15+ 原生支持）。
 * 只在 Node.js runtime 注册服务端定时器，Edge runtime 直接跳过。
 *
 * Vercel 等 Serverless 平台没有常驻进程：进程内定时器与预热都不会生效，
 * 直接跳过；定时采集改由 Supabase pg_cron + pg_net 调用采集接口（见 supabase-cron.sql）。
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  if (process.env.VERCEL) return;

  const { startScheduler } = await import('@/lib/scheduler');
  startScheduler();

  // 尽早预热宽基指数与行业 ETF 价格快照，避免首次访问恰逢上游波动而没有右轴线。
  // 不 await：预热可能重试到数十秒，不能阻塞服务启动。
  const { warmupIndexHistory } = await import('@/lib/index-history');
  void warmupIndexHistory();
  const { warmupEtfPriceHistory } = await import('@/lib/etf-price');
  void warmupEtfPriceHistory();
  const { warmupStyleRatio } = await import('@/lib/style-ratio');
  void warmupStyleRatio();
}

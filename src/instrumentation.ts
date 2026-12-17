/**
 * Next.js 服务启动钩子（src 目录下，Next 15+ 原生支持）。
 * 只在 Node.js runtime 注册服务端定时器，Edge runtime 直接跳过。
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;

  const { startScheduler } = await import('@/lib/scheduler');
  startScheduler();

  // 尽早预热沪深300指数快照，避免首次访问恰逢上游限流而没有指数线。
  // 不 await：预热可能重试到 10 秒，不能阻塞服务启动。
  const { warmupIndexHistory } = await import('@/lib/index-history');
  void warmupIndexHistory();
}

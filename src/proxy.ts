import { NextResponse, type NextRequest } from 'next/server';

/**
 * AIHOT 同路径代理（Next 16 Proxy）。
 *
 * aihot.news 返回 x-frame-options: SAMEORIGIN，直接 iframe 会被浏览器拦截。
 * 这里在服务端按「与原站完全相同的路径」转发请求并剥离嵌入限制头：
 * 这样 iframe 内 React Router 的 basename、客户端导航与 .data 请求都保持原路径，
 * 点击左侧菜单可以正常切换，不需要改写上游 HTML。
 */

const UPSTREAM = 'https://aihot.news';
const STRIP_HEADERS = new Set([
  'x-frame-options',
  'content-security-policy',
  'content-encoding',
  'content-length',
  'transfer-encoding',
  'strict-transport-security',
  'set-cookie',
]);

/** AIHOT 的页面、静态资源与数据路由前缀（与本项目自有路由互不重叠） */
const AIHOT_PREFIXES = [
  '/leaderboard',
  '/hot',
  '/daily',
  '/all',
  '/topics',
  '/starred',
  '/codex-reset',
  '/free-tokens',
  '/agent',
  '/about',
  '/changelog',
  '/feedback',
  '/assets',
  '/api/site',
  '/api/img-proxy',
  '/og',
  '/icon.png',
  '/apple-icon.png',
  '/manifest.webmanifest',
  '/feed.xml',
];

function isAihotPath(pathname: string): boolean {
  return AIHOT_PREFIXES.some(
    (prefix) =>
      pathname === prefix || pathname.startsWith(`${prefix}/`) || pathname.startsWith(`${prefix}.`),
  );
}

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (!isAihotPath(pathname)) return NextResponse.next();

  const target = `${UPSTREAM}${pathname}${search}`;
  const headers = new Headers();
  for (const key of [
    'accept',
    'accept-language',
    'user-agent',
    'sec-fetch-dest',
    'sec-fetch-mode',
    'sec-fetch-site',
  ]) {
    const value = request.headers.get(key);
    if (value) headers.set(key, value);
  }
  headers.set('referer', `${UPSTREAM}/`);

  try {
    const upstream = await fetch(target, {
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(20000),
    });
    const responseHeaders = new Headers();
    for (const [key, value] of upstream.headers.entries()) {
      if (!STRIP_HEADERS.has(key)) responseHeaders.set(key, value);
    }
    responseHeaders.set('cache-control', 'no-store');
    return new NextResponse(await upstream.arrayBuffer(), {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      { error: `AIHOT 上游请求失败：${message}` },
      { status: 502, headers: { 'cache-control': 'no-store' } },
    );
  }
}

export const config = {
  // 排除 Next 静态资源；其余路径进入 proxy 后由 isAihotPath 精确筛选
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};

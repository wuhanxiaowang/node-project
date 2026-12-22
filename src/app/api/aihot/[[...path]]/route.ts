import { NextResponse } from 'next/server';

/**
 * AIHOT 同源代理：aihot.news 返回 x-frame-options: SAMEORIGIN，
 * 直接 iframe 会被浏览器拒绝。这里在服务端转发请求、去掉限制头，
 * 并把 HTML 中的根相对资源/路由改写到本代理前缀下，使页面可同源嵌入。
 */

export const runtime = 'nodejs';

const UPSTREAM = 'https://aihot.news';
const PREFIX = '/api/aihot';
/** 不向浏览器透传的响应头：嵌入限制、编码/长度（已由 NextResponse 重新计算）、Cookie */
const STRIP_HEADERS = new Set([
  'x-frame-options',
  'content-security-policy',
  'content-encoding',
  'content-length',
  'transfer-encoding',
  'strict-transport-security',
  'set-cookie',
]);

/** 重写上游 HTML 中的根相对路径，让静态资源、站内链接与路由都留在代理前缀内 */
function rewriteHtml(html: string): string {
  return html
    .replace(/"\/assets\//g, `"${PREFIX}/assets/`)
    .replace(/"\/api\/(?!aihot\/)/g, `"${PREFIX}/api/`)
    .replace(/href="\/(?!api\/aihot\/)/g, `href="${PREFIX}/`)
    .replace(/src="\/(?!api\/aihot\/)/g, `src="${PREFIX}/`)
    .replace(/"basename":"\/"/g, `"basename":"${PREFIX}"`);
}

async function proxy(request: Request, context: { params: Promise<{ path?: string[] }> }) {
  const { path = [] } = await context.params;
  const incomingUrl = new URL(request.url);
  const target = `${UPSTREAM}/${path.join('/')}${incomingUrl.search}`;

  const headers = new Headers();
  for (const key of ['accept', 'accept-language', 'user-agent']) {
    const value = request.headers.get(key);
    if (value) headers.set(key, value);
  }
  headers.set('referer', `${UPSTREAM}/`);

  try {
    const upstream = await fetch(target, {
      method: request.method,
      headers,
      redirect: 'follow',
      cache: 'no-store',
      signal: AbortSignal.timeout(20000),
    });

    const buffer = await upstream.arrayBuffer();
    const responseHeaders = new Headers();
    for (const [key, value] of upstream.headers.entries()) {
      if (!STRIP_HEADERS.has(key)) responseHeaders.set(key, value);
    }
    responseHeaders.set('cache-control', 'no-store');

    const contentType = upstream.headers.get('content-type') ?? '';
    if (contentType.includes('text/html')) {
      const html = rewriteHtml(new TextDecoder('utf-8').decode(buffer));
      responseHeaders.set('content-type', 'text/html; charset=utf-8');
      return new NextResponse(html, { status: upstream.status, headers: responseHeaders });
    }

    return new NextResponse(buffer, { status: upstream.status, headers: responseHeaders });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      { error: `AIHOT 上游请求失败：${message}` },
      { status: 502, headers: { 'cache-control': 'no-store' } },
    );
  }
}

export const GET = proxy;
export const HEAD = proxy;

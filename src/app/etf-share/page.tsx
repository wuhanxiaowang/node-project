import { EtfShareChart } from '@/components/EtfShareChart';

export const runtime = 'nodejs';

/**
 * 这里只输出页面骨架，历史份额由浏览器直接请求 /api/etf-share/history。
 * 之前把 3000 多条记录塞进首屏 HTML，会让每次进入该页面都传输 ~490KB，
 * 改成客户端加载后首屏只有十几 KB，路由切换明显更快。
 */
export default function EtfSharePage() {
  return <EtfShareChart />;
}

'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const links = [
  { href: '/', label: '首页' },
  { href: '/finance', label: '大金融' },
  { href: '/etf-share', label: '份额追踪' },
  { href: '/sector-share', label: '行业主题' },
  { href: '/style-rotation', label: '风格轮动' },
  { href: '/aihot', label: 'AI 榜单' },
  { href: '/news', label: '新闻' },
  { href: '/tasks', label: '定时任务' },
  { href: '/recipes', label: '菜谱' },
  { href: '/meal-plan', label: '餐饮规划' },
];

export function SiteHeader() {
  const pathname = usePathname();

  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link href="/" className="brand" aria-label="返回首页">
          <span className="brand-mark" aria-hidden="true">
            <span className="brand-mark-inner" />
          </span>
          <span className="brand-name">Node Project</span>
        </Link>

        <nav className="main-nav" aria-label="主导航">
          {links.map((link) => {
            const active =
              link.href === '/'
                ? pathname === '/'
                : pathname === link.href || pathname.startsWith(`${link.href}/`);

            return (
              <Link
                key={link.href}
                href={link.href}
                className={active ? 'nav-link active' : 'nav-link'}
                aria-current={active ? 'page' : undefined}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>

        <div className="header-status" aria-label="服务状态">
          <span className="status-dot" aria-hidden="true" />
          <span>服务运行中</span>
        </div>
      </div>
    </header>
  );
}

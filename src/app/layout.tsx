import type { Metadata } from 'next';
import localFont from 'next/font/local';
import { SiteHeader } from '@/components/SiteHeader';
import './globals.css';

const cormorant = localFont({
  src: '../../public/fonts/cormorant-latin.woff2',
  variable: '--font-cormorant',
  display: 'swap',
  weight: '400 700',
});

const montserrat = localFont({
  src: '../../public/fonts/montserrat-latin.woff2',
  variable: '--font-montserrat',
  display: 'swap',
  weight: '400 700',
});

export const metadata: Metadata = {
  title: 'Node Project',
  description: 'Next.js 全栈项目骨架',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body className={`${cormorant.variable} ${montserrat.variable}`}>
        <SiteHeader />
        <div className="page-container">{children}</div>
        <footer className="site-footer">
          <span>Built with Next.js · TypeScript</span>
          <span>全栈一体 · 随时部署</span>
        </footer>
      </body>
    </html>
  );
}

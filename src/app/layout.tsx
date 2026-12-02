import type { Metadata } from 'next';
import { Cormorant, Montserrat } from 'next/font/google';
import { SiteHeader } from '@/components/SiteHeader';
import './globals.css';

const cormorant = Cormorant({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-cormorant',
  display: 'swap',
});

const montserrat = Montserrat({
  subsets: ['latin'],
  variable: '--font-montserrat',
  display: 'swap',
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

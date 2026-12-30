import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getNewsById } from '@/lib/news';
import { formatNewsTime } from '@/lib/news/format';

export const revalidate = 3600;
export const maxDuration = 60;

type NewsDetailProps = {
  params: Promise<{ id: string }>;
};

export default async function NewsDetailPage({ params }: NewsDetailProps) {
  const { id } = await params;
  const item = await getNewsById(id);

  if (!item) {
    notFound();
  }

  return (
    <main>
      <Link href="/news" className="back-link">
        ← 返回新闻列表
      </Link>
      <article className="detail-card">
        <h1 className="detail-title">{item.title}</h1>
        <div className="detail-meta">
          <span className="source-badge">{item.source}</span>
          <span>{formatNewsTime(item.publishedAt)}</span>
        </div>
        <p className="detail-summary">{item.summary}</p>
        {item.url && (
          <a className="primary-link" href={item.url} target="_blank" rel="noopener noreferrer">
            阅读原文
          </a>
        )}
      </article>
    </main>
  );
}

import Link from 'next/link';
import { getNews } from '@/lib/news';
import { formatNewsTime } from '@/lib/news/format';

export const revalidate = 3600;
export const maxDuration = 60;

export default async function NewsPage() {
  const news = await getNews();

  return (
    <main>
      <h1 className="page-title">新闻</h1>
      <p className="page-subtitle">
        来源：华尔街见闻、澎湃新闻、财联社热门、36氪。数据每 5 分钟更新一次。
      </p>

      {news.length === 0 ? (
        <div className="empty-state">暂时没有获取到新闻，请稍后再试。</div>
      ) : (
        <>
          <div className="news-toolbar">
            <span>共 {news.length} 条</span>
            <span>按时间排序</span>
          </div>
          <div className="news-list">
            {news.map((item) => (
              <Link key={item.id} href={`/news/${item.id}`} className="news-card">
                <h2 className="news-card-title">{item.title}</h2>
                <p className="news-card-summary">{item.summary}</p>
                <div className="news-meta">
                  <span className="source-badge">{item.source}</span>
                  <span>{formatNewsTime(item.publishedAt)}</span>
                </div>
              </Link>
            ))}
          </div>
        </>
      )}
    </main>
  );
}

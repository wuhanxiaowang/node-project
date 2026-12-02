export default function NewsLoading() {
  return (
    <main>
      <h1 className="page-title">新闻</h1>
      <p className="page-subtitle">正在获取最新新闻…</p>
      <div className="news-list">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="skeleton-card" />
        ))}
      </div>
    </main>
  );
}

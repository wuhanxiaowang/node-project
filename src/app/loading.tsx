export default function RootLoading() {
  return (
    <main aria-busy="true">
      <h1 className="page-title">加载中…</h1>
      <p className="page-subtitle">正在准备页面数据</p>
      <div className="skeleton-card" />
      <div className="skeleton-card" />
      <div className="skeleton-card" />
    </main>
  );
}

import { getIndices, type IndexQuote } from '@/lib/indices';

export const revalidate = 10;
export const maxDuration = 60;

function formatNumber(value: number, decimals = 2): string {
  return value.toLocaleString('zh-CN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '--';
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

function IndexCard({ quote }: { quote: IndexQuote }) {
  const rising = quote.change >= 0;
  const tone = rising ? 'up' : 'down';

  return (
    <article className={`index-card ${tone}`}>
      <header className="index-card-head">
        <span className="index-name">{quote.name}</span>
        <span className="index-code">{quote.code}</span>
      </header>
      <div className="index-price">{formatNumber(quote.price, quote.decimals)}</div>
      <div className="index-change-row">
        <span className="index-change">
          {rising ? '+' : ''}
          {formatNumber(quote.change, quote.decimals)}
        </span>
        <span className="index-change-percent">
          {rising ? '+' : ''}
          {formatNumber(quote.changePercent)}%
        </span>
      </div>
      <footer className="index-card-foot">
        <span>{formatTime(quote.updatedAt)}</span>
        <span className="index-arrow" aria-hidden="true">
          {rising ? '↑' : '↓'}
        </span>
      </footer>
    </article>
  );
}

export default async function IndicesPage() {
  const indices = await getIndices();

  return (
    <main>
      <h1 className="page-title">市场指数</h1>
      <p className="page-subtitle">上证指数 · 科创50 · 创业板指 · 韩国KOSPI，每分钟更新一次。</p>

      {indices.length === 0 ? (
        <div className="empty-state">暂时没有获取到指数数据，请稍后再试。</div>
      ) : (
        <div className="index-grid">
          {indices.map((quote) => (
            <IndexCard key={quote.code} quote={quote} />
          ))}
        </div>
      )}

      <p className="index-disclaimer">数据来源：东方财富行情接口，仅供参考。</p>
    </main>
  );
}

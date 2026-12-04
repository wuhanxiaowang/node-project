'use client';

import { useEffect, useState } from 'react';

interface HistoryData {
  dates: string[];
  series: { code: string; name: string; category: string; data: (number | null)[] }[];
  /** 未配置 Supabase 等情况下的错误提示 */
  error?: string;
}

const COLORS = ['#dc2626', '#b45309', '#d97706', '#16a34a', '#0891b2', '#7c3aed', '#db2777', '#ca8a04', '#4f46e5'];

export function EtfShareChart({ initialData }: { initialData: HistoryData }) {
  const [data, setData] = useState<HistoryData>(initialData);
  const [message, setMessage] = useState('');
  const [collecting, setCollecting] = useState(false);

  useEffect(() => {
    fetch('/api/etf-share/history?days=365', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((next) => next && setData(next))
      .catch(() => {});
  }, []);

  const collect = async () => {
    setCollecting(true);
    setMessage('');
    try {
      const response = await fetch('/api/etf-share/collect', { cache: 'no-store' });
      const result = await response.json();
      if (result.ok) {
        setMessage(`采集成功：${result.count} 只 ETF，交易日 ${result.tradeDate}`);
        const history = await fetch('/api/etf-share/history?days=365', { cache: 'no-store' }).then((r) => r.json());
        setData(history);
      } else {
        setMessage(`采集失败：${result.error}`);
      }
    } catch {
      setMessage('采集失败：网络异常');
    } finally {
      setCollecting(false);
    }
  };

  return (
    <main>
      <div className="fin-heading">
        <div>
          <span className="fin-eyebrow">ETF SHARE TRACKER</span>
          <h1 className="fin-title">宽基份额追踪</h1>
          <p className="fin-subtitle">每日采集 · Supabase 存储 · 覆盖核心宽基与创业板 ETF</p>
        </div>
        <button className="collect-btn" onClick={collect} disabled={collecting}>
          {collecting ? '采集中…' : '立即采集'}
        </button>
      </div>

      {data.error && (
        <div className="collect-message collect-message-error">
          数据库连接失败：{data.error}。请先在环境变量中配置 SUPABASE_URL 与 SUPABASE_SECRET_KEY（或旧版 SUPABASE_SERVICE_ROLE_KEY），并在 Supabase 建表（见 DEPLOY.md）。
        </div>
      )}
      {message && <div className="collect-message">{message}</div>}

      <div className="fin-summary">
        <span>已记录 <strong>{data.dates.length}</strong> 个交易日</span>
        <span className="fin-summary-divider" aria-hidden="true" />
        <span>跟踪 <strong>{data.series.length}</strong> 只 ETF</span>
      </div>

      {data.dates.length === 0 ? (
        <div className="empty-state">
          暂无历史数据。点击「立即采集」开始记录，或通过定时任务每日自动采集。
        </div>
      ) : (
        <div className="share-chart-wrap">
          {data.series.map((s, i) => (
            <div className="share-chart" key={s.code}>
              <div className="share-chart-head">
                <span className="share-name">{s.name}</span>
                <span className="share-latest">
                  {(() => {
                    const vals = s.data.filter((v): v is number => v !== null);
                    return vals.length ? `${vals[vals.length - 1].toFixed(2)} 亿份` : '--';
                  })()}
                </span>
              </div>
              <Sparkline values={s.data} color={COLORS[i % COLORS.length]} />
            </div>
          ))}
        </div>
      )}

      <p className="fin-disclaimer">
        数据来源：东方财富场内基金实时份额接口。每个交易日采集一次，同一天重复采集会覆盖。
        份额变化受申赎、套利等多因素影响，不等同于国家队单一行为。
      </p>
    </main>
  );
}

function Sparkline({ values, color }: { values: (number | null)[]; color: string }) {
  const nums = values.filter((v): v is number => v !== null);
  if (nums.length < 2) return <div className="sparkline-empty">数据不足</div>;

  const width = 300;
  const height = 60;
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const range = max - min || 1;
  const points = nums
    .map((v, i) => {
      const x = (i / (nums.length - 1)) * width;
      const y = height - ((v - min) / range) * height;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg className="sparkline" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
      <polyline points={points} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

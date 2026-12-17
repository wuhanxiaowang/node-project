'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

interface HistoryData {
  dates: string[];
  series: { code: string; name: string; category: string; data: (number | null)[] }[];
  /** 未配置 Supabase 等情况下的错误提示 */
  error?: string;
}

const COLORS = ['#dc2626', '#b45309', '#d97706', '#16a34a', '#0891b2', '#7c3aed', '#db2777', '#ca8a04', '#4f46e5'];
/** 覆盖 2024-09-24 至今的历史份额 */
const HISTORY_DAYS = 1000;
/** 折线绘制时最多取 240 个点：鼠标悬停仍读取完整序列，不影响数值精度 */
const MAX_PLOT_POINTS = 240;

/** 图表画布尺寸（viewBox 坐标系，实际显示由 CSS 拉伸） */
const W = 920;
const H = 440;
const PAD = { left: 66, right: 24, top: 26, bottom: 56 };
const PLOT_W = W - PAD.left - PAD.right;
const PLOT_H = H - PAD.top - PAD.bottom;

/** 把任意步长规整成 1/2/5×10^n 的漂亮刻度间隔 */
function niceStep(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 1;
  const exp = Math.floor(Math.log10(raw));
  const pow = Math.pow(10, exp);
  const frac = raw / pow;
  const nice = frac <= 1 ? 1 : frac <= 2 ? 2 : frac <= 5 ? 5 : 10;
  return nice * pow;
}

const EMPTY_DATA: HistoryData = { dates: [], series: [] };

export function EtfShareChart() {
  const [data, setData] = useState<HistoryData>(EMPTY_DATA);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [collecting, setCollecting] = useState(false);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    let active = true;
    fetch(`/api/etf-share/history?days=${HISTORY_DAYS}`, { cache: 'no-store' })
      .then((r) => (r.ok ? (r.json() as Promise<HistoryData>) : null))
      .then((next) => {
        if (!active) return;
        if (next) setData(next);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const collect = async () => {
    setCollecting(true);
    setMessage('');
    try {
      const response = await fetch('/api/etf-share/collect', { cache: 'no-store' });
      const result = await response.json();
      if (result.ok) {
        setMessage(`采集成功：${result.count} 只 ETF，交易日 ${result.tradeDate}`);
        const history = await fetch('/api/etf-share/history?days=${HISTORY_DAYS}', { cache: 'no-store' }).then((r) => r.json());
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

  const dates = data.dates;
  const n = dates.length;
  const visible = useMemo(
    () => data.series.filter((s) => !hidden.has(s.code)),
    [data.series, hidden],
  );
  const colorOf = useMemo(() => {
    const map = new Map<string, string>();
    data.series.forEach((s, i) => map.set(s.code, COLORS[i % COLORS.length]));
    return map;
  }, [data.series]);

  // 纵轴范围：仅根据当前显示的曲线计算，隐藏其他 ETF 后纵轴自动缩放
  const { yMin, yMax, ticks } = useMemo(() => {
    const vals: number[] = [];
    for (const s of visible) for (const v of s.data) if (v != null) vals.push(v);
    if (vals.length === 0) return { yMin: 0, yMax: 100, ticks: [0, 20, 40, 60, 80, 100] };
    let min = Math.min(...vals);
    let max = Math.max(...vals);
    if (min === max) {
      min = min * 0.9;
      max = max * 1.1;
    } else {
      const pad = (max - min) * 0.08;
      min -= pad;
      max += pad;
    }
    const step = niceStep((max - min) / 5);
    const lo = Math.floor(min / step) * step;
    const hi = Math.ceil(max / step) * step;
    const list: number[] = [];
    for (let v = lo; v <= hi + step * 0.001; v += step) list.push(Number(v.toFixed(4)));
    return { yMin: lo, yMax: hi, ticks: list };
  }, [visible]);

  const xFor = (i: number) => (n <= 1 ? PAD.left + PLOT_W / 2 : PAD.left + (i / (n - 1)) * PLOT_W);
  const yFor = (v: number) => PAD.top + PLOT_H - ((v - yMin) / (yMax - yMin || 1)) * PLOT_H;

  // 日期太多时横轴标签抽样显示
  const labelIndexes = useMemo(() => {
    const set = new Set<number>();
    if (n === 0) return set;
    const step = Math.max(1, Math.ceil(n / 9));
    for (let i = 0; i < n; i += step) set.add(i);
    if (n > 1) set.add(n - 1);
    return set;
  }, [n]);

  const handleMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!svgRef.current || n === 0) return;
    const rect = svgRef.current.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * W;
    let idx = Math.round(((x - PAD.left) / PLOT_W) * (n - 1));
    idx = Math.max(0, Math.min(n - 1, idx));
    setHoverIndex(idx);
  };

  const toggle = (code: string) => {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  };

  const hoverItems =
    hoverIndex != null
      ? visible
          .map((s) => ({ s, value: s.data[hoverIndex] ?? null }))
          .filter((x) => x.value != null)
          .sort((a, b) => (b.value as number) - (a.value as number))
      : [];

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
        <span className="fin-summary-divider" aria-hidden="true" />
        <span>{dates.length > 0 ? `${dates[0]} 至 ${dates[dates.length - 1]}` : '暂无历史数据'}</span>
      </div>

      {data.dates.length === 0 ? (
        <div className="empty-state">
          {loading ? '正在加载历史份额…' : '暂无历史数据。点击「立即采集」开始记录，或通过定时任务每日自动采集。'}
        </div>
      ) : (
        <>
          <div className="share-trend-head">
            <span className="share-trend-title">每日份额变化</span>
            <span className="share-trend-unit">单位：亿份</span>
            {n < 2 && <span className="share-trend-hint">每天采集后曲线会逐日延长</span>}
          </div>

          <div className="share-trend-wrap">
            <svg
              ref={svgRef}
              className="share-trend-svg"
              viewBox={`0 0 ${W} ${H}`}
              preserveAspectRatio="xMidYMid meet"
              role="img"
              aria-label="ETF 每日份额折线图，横轴为日期，纵轴为份额亿份"
              onMouseMove={handleMove}
              onMouseLeave={() => setHoverIndex(null)}
            >
              {/* 横向网格 + 纵轴刻度 */}
              {ticks.map((t) => (
                <g key={`y-${t}`}>
                  <line x1={PAD.left} x2={W - PAD.right} y1={yFor(t)} y2={yFor(t)} className="chart-grid" />
                  <text x={PAD.left - 10} y={yFor(t)} textAnchor="end" dominantBaseline="central" className="chart-axis-label">
                    {t}
                  </text>
                </g>
              ))}

              {/* 纵向网格 + 横轴日期标签 */}
              {dates.map((d, i) =>
                labelIndexes.has(i) ? (
                  <g key={`x-${d}`}>
                    <line x1={xFor(i)} x2={xFor(i)} y1={PAD.top} y2={PAD.top + PLOT_H} className="chart-grid-vertical" />
                    <text x={xFor(i)} y={PAD.top + PLOT_H + 20} textAnchor="middle" className="chart-axis-label">
                      {dates[0].slice(0, 4) === dates[dates.length - 1].slice(0, 4) ? d.slice(5) : d.slice(2)}
                    </text>
                  </g>
                ) : null,
              )}

              {/* 坐标轴 */}
              <line x1={PAD.left} x2={PAD.left} y1={PAD.top} y2={PAD.top + PLOT_H} className="chart-axis" />
              <line x1={PAD.left} x2={W - PAD.right} y1={PAD.top + PLOT_H} y2={PAD.top + PLOT_H} className="chart-axis" />

              {/* 每个 ETF 一条折线，null 值处断开；绘制时抽稀，悬停仍用完整数据 */}
              {visible.map((s) => {
                const color = colorOf.get(s.code) ?? '#92400e';
                const segments = sampledSegments(s.data, xFor, yFor, MAX_PLOT_POINTS);

                return (
                  <g key={s.code}>
                    {segments.map((seg, si) => (
                      <polyline
                        key={si}
                        points={seg.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
                        fill="none"
                        stroke={color}
                        strokeWidth="2.2"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        vectorEffect="non-scaling-stroke"
                      />
                    ))}
                    {/* 单点线段（例如深市 ETF 只有当天数据）需要单独画出来 */}
                    {segments.map((seg, si) =>
                      seg.length === 1 ? (
                        <circle
                          key={`point-${si}`}
                          cx={seg[0].x}
                          cy={seg[0].y}
                          r="3"
                          fill={color}
                          vectorEffect="non-scaling-stroke"
                        />
                      ) : null,
                    )}
                  </g>
                );
              })}

              {/* 悬停竖线 + 强调圆点 */}
              {hoverIndex != null && (
                <g>
                  <line
                    x1={xFor(hoverIndex)}
                    x2={xFor(hoverIndex)}
                    y1={PAD.top}
                    y2={PAD.top + PLOT_H}
                    className="chart-crosshair"
                  />
                  {visible.map((s) => {
                    const v = s.data[hoverIndex];
                    if (v == null) return null;
                    return (
                      <circle
                        key={s.code}
                        cx={xFor(hoverIndex)}
                        cy={yFor(v)}
                        r="5"
                        fill="#ffffff"
                        stroke={colorOf.get(s.code) ?? '#92400e'}
                        strokeWidth="2.5"
                        vectorEffect="non-scaling-stroke"
                      />
                    );
                  })}
                </g>
              )}
            </svg>

            {hoverIndex != null && hoverItems.length > 0 && (
              <div
                className="share-tooltip"
                style={{ left: `clamp(8px, ${((xFor(hoverIndex) / W) * 100).toFixed(2)}%, calc(100% - 190px))` }}
              >
                <div className="share-tooltip-date">{dates[hoverIndex]}</div>
                {hoverItems.map(({ s, value }) => (
                  <div className="share-tooltip-row" key={s.code}>
                    <span className="share-tooltip-dot" style={{ background: colorOf.get(s.code) }} />
                    <span className="share-tooltip-name">{s.name}</span>
                    <span className="share-tooltip-value">{(value as number).toFixed(2)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 图例：点击可显示/隐藏对应曲线，纵轴随之自适应 */}
          <div className="share-legend">
            <div className="share-legend-bar">
              <span className="share-legend-caption">点击图例可切换曲线</span>
              {hidden.size > 0 && (
                <button className="share-legend-reset" onClick={() => setHidden(new Set())}>
                  全部显示
                </button>
              )}
            </div>
            <div className="share-legend-items">
              {data.series.map((s, i) => {
                const isHidden = hidden.has(s.code);
                const latest = [...s.data].reverse().find((v) => v != null) as number | undefined;
                return (
                  <button
                    key={s.code}
                    className={`share-legend-item${isHidden ? ' is-hidden' : ''}`}
                    onClick={() => toggle(s.code)}
                    aria-pressed={!isHidden}
                  >
                    <span className="share-legend-swatch" style={{ background: COLORS[i % COLORS.length] }} />
                    <span className="share-legend-name">{s.name}</span>
                    <span className="share-legend-value">{latest != null ? latest.toFixed(2) : '--'}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}

      <p className="fin-disclaimer">
        数据来源：东方财富场内基金实时份额接口。每个交易日采集一次，同一天重复采集会覆盖。
        份额变化受申赎、套利等多因素影响，不等同于国家队单一行为。
      </p>
    </main>
  );
}

/**
 * 按原始索引抽稀折线，减少 SVG 节点数量。
 * 深市 ETF 只有最后一天有值，null 会正确断开线段，不会被误连成一条直线。
 */
function sampledSegments(
  data: (number | null)[],
  xFor: (i: number) => number,
  yFor: (v: number) => number,
  maxPoints: number,
): { x: number; y: number }[][] {
  const n = data.length;
  if (n === 0) return [];
  const step = Math.max(1, Math.ceil(n / maxPoints));
  const segments: { x: number; y: number }[][] = [];
  let current: { x: number; y: number }[] = [];

  for (let i = 0; i < n; i += step) {
    const value = data[i];
    if (value == null) {
      if (current.length) segments.push(current);
      current = [];
    } else {
      current.push({ x: xFor(i), y: yFor(value) });
    }
  }

  // 最后一天必须保留，保证最新份额不会因抽稀被丢掉
  if ((n - 1) % step !== 0) {
    const last = data[n - 1];
    if (last == null) {
      if (current.length) segments.push(current);
      current = [];
    } else {
      current.push({ x: xFor(n - 1), y: yFor(last) });
    }
  }
  if (current.length) segments.push(current);
  return segments;
}

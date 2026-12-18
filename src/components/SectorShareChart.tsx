'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { EtfShareHistory } from '@/lib/etf-share';
import type { EtfPriceHistory } from '@/lib/etf-price';
import {
  SECTOR_ETF_CONFIG,
  SECTOR_DIRECTIONS,
  DEFAULT_SECTOR_CODE,
  getSectorEtf,
} from '@/lib/sector-share/config';
import {
  computeBottomSignal,
  backtestBottomSignal,
  type BottomSignalInput,
} from '@/lib/etf-share/bottom-signal';
import { normalizeSectorSeries } from '@/lib/sector-share/normalize';

const HISTORY_DAYS = 3000;
const W = 920;
const H = 420;
const PAD = { left: 64, right: 64, top: 26, bottom: 52 };
const PLOT_W = W - PAD.left - PAD.right;
const PLOT_H = H - PAD.top - PAD.bottom;

const BAR_H = 96;
const BAR_PAD = { top: 16, bottom: 22 };
const BAR_PLOT_H = BAR_H - BAR_PAD.top - BAR_PAD.bottom;

const RANGE_PRESETS = [
  { label: '近3月', days: 60 },
  { label: '近1年', days: 250 },
  { label: '近3年', days: 750 },
  { label: '全部', days: 0 },
];

type DragMode = 'start' | 'end' | 'move';

interface EmptyHistory extends EtfShareHistory {}
const EMPTY_HISTORY: EmptyHistory = { dates: [], series: [] };
const EMPTY_PRICE: EtfPriceHistory = { dates: [], close: [], name: '', code: '' };

function niceStep(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 1;
  const exp = Math.floor(Math.log10(raw));
  const pow = Math.pow(10, exp);
  const frac = raw / pow;
  const nice = frac <= 1 ? 1 : frac <= 2 ? 2 : frac <= 2.5 ? 2.5 : frac <= 5 ? 5 : 10;
  return nice * pow;
}

export function SectorShareChart() {
  const [code, setCode] = useState(DEFAULT_SECTOR_CODE);
  const [data, setData] = useState<EtfShareHistory>(EMPTY_HISTORY);
  const [prices, setPrices] = useState<EtfPriceHistory>(EMPTY_PRICE);
  const [loading, setLoading] = useState(true);
  const [priceLoading, setPriceLoading] = useState(true);
  const [collecting, setCollecting] = useState(false);
  const [message, setMessage] = useState('');
  const [range, setRange] = useState<{ start: number; end: number } | null>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const defaultRangeApplied = useRef(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const brushRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ mode: DragMode; x: number; start: number; end: number } | null>(null);

  // 份额历史只加载一次（6 只行业 ETF 共用一份响应）
  useEffect(() => {
    let active = true;
    fetch(`/api/etf-share/history?days=${HISTORY_DAYS}&scope=sector`, { cache: 'no-store' })
      .then((r) => (r.ok ? (r.json() as Promise<EtfShareHistory>) : null))
      .then((next) => {
        if (!active) return;
        if (next) setData(next);
        setLoading(false);
      })
      .catch(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  // 价格随所选行业切换；切换时先清空，避免短暂显示上一行业的价格
  useEffect(() => {
    let active = true;
    setPriceLoading(true);
    setPrices(EMPTY_PRICE);
    fetch(`/api/etf-price?code=${encodeURIComponent(code)}`, { cache: 'no-store' })
      .then((r) => (r.ok ? (r.json() as Promise<EtfPriceHistory>) : null))
      .then((next) => {
        if (!active) return;
        if (next && next.dates?.length) setPrices(next);
        setPriceLoading(false);
      })
      .catch(() => { if (active) setPriceLoading(false); });
    return () => { active = false; };
  }, [code]);

  const config = getSectorEtf(code);
  const series = useMemo(
    () => data.series.find((s) => s.code === code) ?? null,
    [data.series, code],
  );
  const dates = data.dates;
  const n = dates.length;
  const share = series?.data ?? [];

  const priceMap = useMemo(() => {
    const map = new Map<string, number>();
    for (let i = 0; i < prices.dates.length; i++) map.set(prices.dates[i], prices.close[i]);
    return map;
  }, [prices]);
  const priceAligned = useMemo(
    () => dates.map((d) => priceMap.get(d) ?? null),
    [dates, priceMap],
  );

  // ETF 份额折算会让「份额放大 + 价格腰斩」同日发生，先复权再画图、算信号
  const normalized = useMemo(
    () => normalizeSectorSeries(share, priceAligned, dates),
    [share, priceAligned, dates],
  );
  const shareNorm = normalized.share;
  const priceNorm = normalized.close;

  // 默认近 3 月，只应用一次，不覆盖用户后续选择
  useEffect(() => {
    if (defaultRangeApplied.current || n <= 1) return;
    defaultRangeApplied.current = true;
    const days = RANGE_PRESETS[0].days;
    if (n - 1 > days) setRange({ start: n - 1 - days, end: n - 1 });
  }, [n]);

  const rawStart = range ? range.start : 0;
  const rawEnd = range ? range.end : Math.max(0, n - 1);
  const viewStart = n === 0 ? 0 : Math.max(0, Math.min(n - 1, Math.min(rawStart, rawEnd)));
  const viewEnd = n === 0 ? 0 : Math.max(viewStart, Math.min(n - 1, Math.max(rawStart, rawEnd)));
  const viewDates = useMemo(() => dates.slice(viewStart, viewEnd + 1), [dates, viewStart, viewEnd]);
  const viewN = viewDates.length;
  const viewShare = useMemo(() => shareNorm.slice(viewStart, viewEnd + 1), [shareNorm, viewStart, viewEnd]);
  const viewPrice = useMemo(() => priceNorm.slice(viewStart, viewEnd + 1), [priceNorm, viewStart, viewEnd]);

  // 左轴：份额；右轴：ETF 价格
  const { yMin, yMax, yTicks } = useMemo(() => {
    const vals = viewShare.filter((v): v is number => v != null);
    if (vals.length === 0) return { yMin: 0, yMax: 100, yTicks: [] as number[] };
    let min = Math.min(...vals);
    let max = Math.max(...vals);
    const span = Math.max(1, max - min);
    min -= span * 0.08;
    max += span * 0.08;
    const step = niceStep((max - min) / 5);
    const lo = Math.floor(min / step) * step;
    const hi = Math.ceil(max / step) * step;
    const list: number[] = [];
    for (let v = lo; v <= hi + step * 0.001; v += step) list.push(Number(v.toFixed(2)));
    return { yMin: lo, yMax: hi, yTicks: list };
  }, [viewShare]);

  const { pMin, pMax, pTicks } = useMemo(() => {
    const vals = viewPrice.filter((v): v is number => v != null);
    if (vals.length === 0) return { pMin: 0, pMax: 1, pTicks: [] as number[] };
    let min = Math.min(...vals);
    let max = Math.max(...vals);
    const span = Math.max(0.01, max - min);
    min -= span * 0.08;
    max += span * 0.08;
    const step = niceStep(span / 4);
    const lo = Math.floor(min / step) * step;
    const hi = Math.ceil(max / step) * step;
    const list: number[] = [];
    for (let v = lo; v <= hi + step * 0.001; v += step) list.push(Number(v.toFixed(3)));
    return { pMin: lo, pMax: hi, pTicks: list };
  }, [viewPrice]);

  // 底部信号（份额 + ETF 价格）。回测后如该指标对行业不适用，会移除这张卡。
  const signalInput = useMemo<BottomSignalInput>(
    () => ({ dates, share: shareNorm, close: priceNorm }),
    [dates, shareNorm, priceNorm],
  );
  const signal = useMemo(() => computeBottomSignal(signalInput), [signalInput]);
  const backtest = useMemo(() => backtestBottomSignal(signalInput), [signalInput]);
  // 行业差异很大：只有回测明显跑赢基准的行业才把信号当作有效提示
  const signalUsable =
    backtest.signalCount >= 20 &&
    backtest.win20 >= backtest.baselineWin20 + 5 &&
    backtest.avg20 > 0;

  // 缩略走势
  const brushPath = useMemo(() => {
    if (n < 2) return '';
    const vals = shareNorm.filter((v): v is number => v != null);
    if (!vals.length) return '';
    let min = Math.min(...vals);
    let max = Math.max(...vals);
    if (min === max) { min -= 1; max += 1; }
    const step = Math.max(1, Math.ceil(n / 200));
    const pts: string[] = [];
    for (let i = 0; i < n; i += step) {
      const v = shareNorm[i];
      if (v == null) continue;
      pts.push(`${((i / (n - 1)) * 100).toFixed(2)},${(100 - ((v - min) / (max - min)) * 100).toFixed(2)}`);
    }
    return pts.join(' ');
  }, [shareNorm, n]);

  const applyRange = (start: number, end: number) => {
    if (n === 0) return;
    const s = Math.max(0, Math.min(n - 1, Math.min(start, end)));
    const e = Math.max(0, Math.min(n - 1, Math.max(start, end)));
    setRange(s === 0 && e === n - 1 ? null : { start: s, end: e });
    setHoverIndex(null);
  };

  const applyPreset = (days: number) => {
    if (!days || n <= 1) { setRange(null); setHoverIndex(null); return; }
    applyRange(Math.max(0, n - 1 - days), n - 1);
  };

  const activePreset = (() => {
    if (n === 0) return -1;
    if (viewStart === 0 && viewEnd === n - 1) return 0;
    for (const p of RANGE_PRESETS) {
      if (p.days && viewStart === Math.max(0, n - 1 - p.days) && viewEnd === n - 1) return p.days;
    }
    return -1;
  })();

  const pctOf = (i: number) => (n <= 1 ? 0 : (i / (n - 1)) * 100);
  const minSpan = Math.min(Math.max(2, Math.round(n * 0.02)), Math.max(1, n - 1));
  const indexFromClientX = (clientX: number) => {
    const el = brushRef.current;
    if (!el || n <= 1) return 0;
    const rect = el.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    return Math.round(ratio * (n - 1));
  };

  const onBrushPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (n < 2 || !brushRef.current) return;
    e.preventDefault();
    const handle = (e.target as HTMLElement).getAttribute('data-handle') as DragMode | null;
    const idx = indexFromClientX(e.clientX);
    if (handle === 'start' || handle === 'end') {
      dragRef.current = { mode: handle, x: e.clientX, start: viewStart, end: viewEnd };
    } else if (idx >= viewStart && idx <= viewEnd) {
      dragRef.current = { mode: 'move', x: e.clientX, start: viewStart, end: viewEnd };
    } else {
      const span = viewEnd - viewStart;
      let s = Math.max(0, Math.min(n - 1 - span, Math.round(idx - span / 2)));
      applyRange(s, s + span);
      dragRef.current = { mode: 'move', x: e.clientX, start: s, end: s + span };
    }
    brushRef.current.setPointerCapture(e.pointerId);
  };

  const onBrushPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const el = brushRef.current;
    if (!drag || !el || n < 2) return;
    const idx = indexFromClientX(e.clientX);
    if (drag.mode === 'start') {
      applyRange(Math.max(0, Math.min(idx, drag.end - minSpan)), drag.end);
    } else if (drag.mode === 'end') {
      applyRange(drag.start, Math.min(n - 1, Math.max(idx, drag.start + minSpan)));
    } else {
      const rect = el.getBoundingClientRect();
      const delta = Math.round(((e.clientX - drag.x) / rect.width) * (n - 1));
      const span = drag.end - drag.start;
      const s = Math.max(0, Math.min(n - 1 - span, drag.start + delta));
      applyRange(s, s + span);
    }
  };

  const onBrushPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current = null;
    if (brushRef.current?.hasPointerCapture(e.pointerId)) brushRef.current.releasePointerCapture(e.pointerId);
  };

  const handleMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!svgRef.current || viewN === 0) return;
    const rect = svgRef.current.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * W;
    const idx = Math.round(((x - PAD.left) / PLOT_W) * (viewN - 1));
    setHoverIndex(Math.max(0, Math.min(viewN - 1, idx)));
  };

  const collect = async () => {
    setCollecting(true);
    setMessage('');
    try {
      const response = await fetch('/api/etf-share/collect', { cache: 'no-store' });
      const result = await response.json();
      if (result.ok) {
        setMessage(`采集成功：${result.count} 只 ETF，交易日 ${result.tradeDate}`);
        const history = await fetch(`/api/etf-share/history?days=${HISTORY_DAYS}&scope=sector`, { cache: 'no-store' }).then((r) => r.json());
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

  const xFor = (i: number) => (viewN <= 1 ? PAD.left + PLOT_W / 2 : PAD.left + (i / (viewN - 1)) * PLOT_W);
  const yFor = (v: number) => PAD.top + PLOT_H - ((v - yMin) / (yMax - yMin || 1)) * PLOT_H;
  const yForPrice = (v: number) => PAD.top + PLOT_H - ((v - pMin) / (pMax - pMin || 1)) * PLOT_H;

  const sharePath = useMemo(() => {
    const pts: string[] = [];
    for (let i = 0; i < viewN; i++) {
      const v = viewShare[i];
      if (v == null) continue;
      pts.push(`${pts.length ? 'L' : 'M'}${xFor(i).toFixed(2)},${yFor(v).toFixed(2)}`);
    }
    return pts.join(' ');
  }, [viewShare, viewN, yMin, yMax]);

  const pricePath = useMemo(() => {
    const pts: string[] = [];
    for (let i = 0; i < viewN; i++) {
      const v = viewPrice[i];
      if (v == null) continue;
      pts.push(`${pts.length ? 'L' : 'M'}${xFor(i).toFixed(2)},${yForPrice(v).toFixed(2)}`);
    }
    return pts.join(' ');
  }, [viewPrice, viewN, pMin, pMax]);

  const labelIndexes = useMemo(() => {
    const set = new Set<number>();
    if (viewN === 0) return set;
    const step = Math.max(1, Math.ceil(viewN / 9));
    for (let i = 0; i < viewN; i += step) set.add(i);
    if (viewN > 1) set.add(viewN - 1);
    return set;
  }, [viewN]);

  const netChangesAll = useMemo(
    () => shareNorm.map((v, i) => (i > 0 && v != null && shareNorm[i - 1] != null ? v - shareNorm[i - 1]! : null)),
    [shareNorm],
  );
  const viewNet = netChangesAll.slice(viewStart, viewEnd + 1);
  const netAbsMax = Math.max(0.01, ...viewNet.filter((v): v is number => v != null).map((v) => Math.abs(v)));
  const hoverShare = hoverIndex != null ? viewShare[hoverIndex] : null;
  const hoverPrice = hoverIndex != null ? viewPrice[hoverIndex] : null;
  const hoverNet = hoverIndex != null ? viewNet[hoverIndex] : null;
  const hoverDate = hoverIndex != null ? viewDates[hoverIndex] : null;

  const sharePct = signal.sharePercentile;
  const streak = (() => {
    let count = 0;
    for (let i = n - 1; i >= 1; i--) {
      if (shareNorm[i] != null && shareNorm[i - 1] != null && shareNorm[i]! > shareNorm[i - 1]!) count++;
      else break;
    }
    return count;
  })();

  return (
    <main>
      <div className="fin-heading">
        <div>
          <span className="fin-eyebrow">SECTOR ETF SHARE TRACKER</span>
          <h1 className="fin-title">行业主题份额追踪</h1>
          <p className="fin-subtitle">每个方向一只 · 份额与价格双轴 · 覆盖 {SECTOR_ETF_CONFIG.length} 个行业方向</p>
        </div>
        <button type="button" className="collect-btn" onClick={collect} disabled={collecting}>
          {collecting ? '采集中…' : '立即采集'}
        </button>
      </div>

      {message && <div className="collect-message">{message}</div>}

      <div className="sector-tabs" role="tablist" aria-label="行业方向">
        {SECTOR_ETF_CONFIG.map((etf) => (
          <button
            key={etf.code}
            type="button"
            role="tab"
            aria-selected={etf.code === code}
            className={`sector-tab${etf.code === code ? ' is-active' : ''}`}
            onClick={() => { setCode(etf.code); setRange(null); setHoverIndex(null); }}
          >
            {etf.direction}
          </button>
        ))}
      </div>

      <div className="fin-summary">
        <span>{config.name}</span>
        <span className="fin-summary-divider" aria-hidden="true" />
        <span>{config.code} · {config.indexName}</span>
        <span className="fin-summary-divider" aria-hidden="true" />
        <span>已记录 {n > 0 ? `${n} 个交易日` : '0 个交易日'}</span>
        {streak > 0 && (
          <>
            <span className="fin-summary-divider" aria-hidden="true" />
            <span className={`net-streak${streak >= 3 ? ' is-hot' : ''}`}>连续 <strong>{streak}</strong> 日净申购</span>
          </>
        )}
        {sharePct != null && (
          <>
            <span className="fin-summary-divider" aria-hidden="true" />
            <span className={`share-percentile${sharePct >= 90 ? ' is-extreme' : ''}`}>
              份额分位 <strong>{sharePct}%</strong>
            </span>
          </>
        )}
      </div>

      {signal.level !== 'insufficient' && (
        <div className={`bottom-signal-card level-${signal.level}`}>
          <div className="bottom-signal-main">
            <div className="bottom-signal-score">
              <span className="bottom-signal-score-num">{signal.score}</span>
              <span className="bottom-signal-score-max">/100</span>
            </div>
            <div className="bottom-signal-text">
              <div className="bottom-signal-title">
                底部信号：{signal.level === 'strong' ? '强底部 · 可加满' : signal.level === 'accumulate' ? '承接区 · 第二批' : signal.level === 'probe' ? '试仓区 · 第一批' : '暂无明显信号'}
              </div>
              <div className="bottom-signal-detail">
                近20日 <strong>{signal.divergenceDays}</strong> 天「份额增·价格跌」承接
                {signal.deviation != null && (
                  <> · 现价{signal.deviation >= 0 ? '高于' : '低于'}成本线 <strong>{Math.abs(signal.deviation).toFixed(1)}%</strong></>
                )}
              </div>
              {signal.gap && (
                <div className="bottom-signal-gap">
                  距 85 分强底部还差：
                  {signal.gap.needDivDays > 0 && <>背离 <strong>{signal.gap.needDivDays}</strong> 天</>}
                  {signal.gap.needDivDays > 0 && signal.gap.targetPrice != null && '，且'}
                  {signal.gap.targetPrice != null && <>跌破 <strong>{signal.gap.targetPrice.toFixed(3)}</strong> 元（低于成本线 {signal.gap.needDevPct.toFixed(1)}%）</>}
                </div>
              )}
            </div>
          </div>
          {backtest.signalCount > 0 && (
            <div className="bottom-signal-backtest">
              <span className="bottom-signal-bt-label">历史回测（强信号≥85）</span>
              <span>信号 {backtest.signalCount} 次</span>
              <span>20日胜率 <strong>{backtest.win20.toFixed(0)}%</strong> / 均 <strong className={backtest.avg20 >= 0 ? 'up-text' : 'down-text'}>{backtest.avg20 >= 0 ? '+' : ''}{backtest.avg20.toFixed(1)}%</strong></span>
              <span>60日胜率 <strong>{backtest.win60.toFixed(0)}%</strong> / 均 <strong className={backtest.avg60 >= 0 ? 'up-text' : 'down-text'}>{backtest.avg60 >= 0 ? '+' : ''}{backtest.avg60.toFixed(1)}%</strong></span>
              <span className="bottom-signal-bt-base">同期基准 {backtest.baselineWin20.toFixed(0)}%</span>
            </div>
          )}
          {!signalUsable && (
            <div className="sector-signal-warning">
              该行业历史回测未跑赢基准（或样本过少），信号仅供参考，不建议据此加仓。
            </div>
          )}
          <div className="bottom-signal-note">行业 ETF 份额以申赎为主，不等同国家队持仓；价格与份额已按份额折算复权。仅供研究参考，不构成投资建议。</div>
        </div>
      )}

      <div className="share-trend-head">
        <span className="share-trend-title">每日份额变化</span>
        <span className="share-trend-unit">左轴 亿份 · 右轴 {config.name} 收盘价</span>
        {viewN > 1 && <span className="share-trend-hint">当前区间：{viewDates[0]} 至 {viewDates[viewN - 1]}</span>}
      </div>

      <div className="share-trend-wrap">
        <svg
          ref={svgRef}
          className="share-trend-svg"
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`${config.direction} ETF 份额与价格走势图`}
          onMouseMove={handleMove}
          onMouseLeave={() => setHoverIndex(null)}
        >
          {yTicks.map((t) => (
            <g key={`y-${t}`}>
              <line x1={PAD.left} x2={W - PAD.right} y1={yFor(t)} y2={yFor(t)} className="chart-grid" />
              <text x={PAD.left - 10} y={yFor(t)} textAnchor="end" dominantBaseline="central" className="chart-axis-label">{t}</text>
            </g>
          ))}
          {pTicks.map((t) => (
            <g key={`p-${t}`}>
              <text x={W - PAD.right + 10} y={yForPrice(t)} textAnchor="start" dominantBaseline="central" className="chart-axis-label chart-axis-label-index">{t.toFixed(3)}</text>
            </g>
          ))}
          {labelIndexes.has(0) && <text x={PAD.left} y={PAD.top - 8} className="chart-axis-label">份额 亿份</text>}
          <text x={W - PAD.right} y={PAD.top - 8} textAnchor="end" className="chart-axis-label chart-axis-label-index">价格 元</text>
          {Array.from(labelIndexes).map((i) => (
            <g key={`x-${i}`}>
              <line x1={xFor(i)} x2={xFor(i)} y1={PAD.top} y2={PAD.top + PLOT_H} className="chart-grid-vertical" />
              <text x={xFor(i)} y={PAD.top + PLOT_H + 20} textAnchor="middle" className="chart-axis-label">{viewDates[i]}</text>
            </g>
          ))}
          <line x1={PAD.left} x2={PAD.left} y1={PAD.top} y2={PAD.top + PLOT_H} className="chart-axis" />
          <line x1={PAD.left} x2={W - PAD.right} y1={PAD.top + PLOT_H} y2={PAD.top + PLOT_H} className="chart-axis" />
          <line x1={W - PAD.right} x2={W - PAD.right} y1={PAD.top} y2={PAD.top + PLOT_H} className="chart-axis" />

          {pricePath && <path d={pricePath} fill="none" stroke="#1d4ed8" strokeWidth="1.8" strokeDasharray="5 3" strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
          {sharePath && <path d={sharePath} fill="none" stroke="#92400e" strokeWidth="2.2" strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
          {hoverIndex != null && (
            <g>
              <line x1={xFor(hoverIndex)} x2={xFor(hoverIndex)} y1={PAD.top} y2={PAD.top + PLOT_H} className="chart-crosshair" />
              {hoverShare != null && <circle cx={xFor(hoverIndex)} cy={yFor(hoverShare)} r="5" fill="#fff" stroke="#92400e" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />}
              {hoverPrice != null && <circle cx={xFor(hoverIndex)} cy={yForPrice(hoverPrice)} r="5" fill="#fff" stroke="#1d4ed8" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />}
            </g>
          )}
        </svg>
        {hoverIndex != null && hoverDate && (
          <div className="share-tooltip" style={{ left: `clamp(8px, ${((xFor(hoverIndex) / W) * 100).toFixed(2)}%, calc(100% - 258px))` }}>
            <div className="share-tooltip-date">{hoverDate}</div>
            {hoverNet != null && (
              <div className={`share-tooltip-net${hoverNet >= 0 ? ' is-in' : ' is-out'}`}>
                当日净变动 {hoverNet >= 0 ? '+' : ''}{hoverNet.toFixed(2)} 亿份
              </div>
            )}
            {hoverShare != null && (
              <div className="share-tooltip-row">
                <span className="share-tooltip-dot" style={{ background: '#92400e' }} />
                <span className="share-tooltip-name">份额</span>
                <span className="share-tooltip-value">{hoverShare.toFixed(2)}</span>
              </div>
            )}
            {hoverPrice != null && (
              <div className="share-tooltip-row share-tooltip-row-index">
                <span className="share-tooltip-dot" style={{ background: '#1d4ed8' }} />
                <span className="share-tooltip-name">价格</span>
                <span className="share-tooltip-value">{hoverPrice.toFixed(3)}</span>
              </div>
            )}
          </div>
        )}
        {(loading || priceLoading) && <div className="empty-state">正在加载份额与价格数据…</div>}
      </div>

      <div className="share-trend-head">
        <span className="share-trend-title">每日份额净变动</span>
        <span className="share-trend-unit">亿份 · 红增绿减</span>
      </div>
      <div className="share-trend-wrap">
        <svg className="share-trend-svg" viewBox={`0 0 ${W} ${BAR_H}`} role="img" aria-label="每日份额净变动柱状图">
          <line x1={PAD.left} x2={W - PAD.right} y1={BAR_PAD.top + BAR_PLOT_H / 2} y2={BAR_PAD.top + BAR_PLOT_H / 2} className="chart-axis" />
          <text x={PAD.left - 10} y={BAR_PAD.top + 4} textAnchor="end" className="chart-axis-label">+{netAbsMax.toFixed(1)}</text>
          <text x={PAD.left - 10} y={BAR_PAD.top + BAR_PLOT_H / 2} textAnchor="end" dominantBaseline="central" className="chart-axis-label">0</text>
          <text x={PAD.left - 10} y={BAR_PAD.top + BAR_PLOT_H} textAnchor="end" className="chart-axis-label">-{netAbsMax.toFixed(1)}</text>
          {viewNet.map((v, i) => {
            if (v == null) return null;
            const h = (Math.abs(v) / netAbsMax) * (BAR_PLOT_H / 2);
            const y = v > 0 ? BAR_PAD.top + BAR_PLOT_H / 2 - h : BAR_PAD.top + BAR_PLOT_H / 2;
            return <rect key={i} x={xFor(i) - 1.2} y={y} width={2.4} height={Math.max(0.6, h)} fill={v > 0 ? '#dc2626' : '#16a34a'} opacity="0.75" />;
          })}
        </svg>
      </div>

      <div className="share-zoom">
        <div className="share-zoom-head">
          <div className="share-zoom-left">
            <span className="share-zoom-title">时间区间</span>
            <div className="share-zoom-presets" role="group" aria-label="时间区间快捷选择">
              {RANGE_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  className={`share-zoom-preset${activePreset === p.days ? ' is-active' : ''}`}
                  onClick={() => applyPreset(p.days)}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
          <span className="share-zoom-range">{viewN > 0 ? `${viewDates[0]} ~ ${viewDates[viewN - 1]}` : '暂无数据'}</span>
        </div>
        <div
          ref={brushRef}
          className="share-brush"
          onPointerDown={onBrushPointerDown}
          onPointerMove={onBrushPointerMove}
          onPointerUp={onBrushPointerUp}
          onPointerCancel={onBrushPointerUp}
        >
          <svg className="share-brush-spark" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <polyline points={brushPath} className="share-brush-spark-line" vectorEffect="non-scaling-stroke" />
          </svg>
          <div className={`share-brush-window${viewStart === 0 && viewEnd === n - 1 ? ' is-full' : ''}`} style={{ left: `${pctOf(viewStart)}%`, width: `${Math.max(0, pctOf(viewEnd) - pctOf(viewStart))}%` }} />
          <div className="share-brush-handle is-start" data-handle="start" style={{ left: `${pctOf(viewStart)}%` }} />
          <div className="share-brush-handle is-end" data-handle="end" style={{ left: `${pctOf(viewEnd)}%` }} />
        </div>
      </div>

      <div className="fin-footnote">
        份额来自上交所 ETF 规模接口（每日采集一次，存 Supabase）；价格来自新浪财经 ETF 日 K。行业 ETF 份额以申赎与套利为主，不等同国家队持仓，仅供研究参考。
        {data.error && <span className="fin-error">（份额接口提示：{data.error}）</span>}
        {prices.error && <span className="fin-error">（价格接口提示：{prices.error}）</span>}
      </div>
    </main>
  );
}

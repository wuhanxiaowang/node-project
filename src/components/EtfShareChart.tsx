'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { EVENTS, PHASES, type MarketEvent, type PhaseBand } from '@/lib/etf-share/events';
import { computeBottomSignal, backtestBottomSignal, type BottomSignalInput } from '@/lib/etf-share/bottom-signal';
import { computeSellScore, backtestSellSignal } from '@/lib/etf-share/sell-signal';
import { INDEX_CONFIG, DEFAULT_INDEX_KEY } from '@/lib/index-history/config';
import { computeMacd, sliceMacd, type MacdPoint } from '@/lib/indicator/macd';
import { ReplayPanel } from '@/components/ReplayPanel';

interface HistoryData {
  dates: string[];
  series: { code: string; name: string; category: string; data: (number | null)[] }[];
  /** 未配置 Supabase 等情况下的错误提示 */
  error?: string;
}

/** 沪深300 指数历史（右轴叠加） */
interface IndexHistory {
  dates: string[];
  close: number[];
  name: string;
  error?: string;
}

const COLORS = ['#dc2626', '#b45309', '#d97706', '#16a34a', '#0891b2', '#7c3aed', '#db2777', '#ca8a04', '#4f46e5'];
/** 指数线固定色（与份额多色区分），用冷色蓝灰 */
const INDEX_COLOR = '#1d4ed8';
/** 默认只显示创业板ETF易方达，其余曲线初始隐藏（用户可自行切换） */
const DEFAULT_VISIBLE_CODE = '159915';
/** 覆盖 2010 年至今的历史份额（按自然日计，6000+ 天） */
const HISTORY_DAYS = 6200;
/** 折线绘制时最多取 240 个点：鼠标悬停仍读取完整序列，不影响数值精度 */
const MAX_PLOT_POINTS = 240;

/** 图表画布尺寸（viewBox 坐标系，实际显示由 CSS 拉伸） */
const W = 920;
const H = 440;
const PAD = { left: 66, right: 66, top: 26, bottom: 56 };
const PLOT_W = W - PAD.left - PAD.right;
const PLOT_H = H - PAD.top - PAD.bottom;

/** 净申购柱状图尺寸（与主图共用横向 PAD，保证日期对齐） */
const BAR_H = 150;
const BAR_PAD = { top: 24, bottom: 26 };
const BAR_PLOT_H = BAR_H - BAR_PAD.top - BAR_PAD.bottom;
const NET_IN_COLOR = '#dc2626'; // 净申购（流入）用红，符合国内习惯
const NET_OUT_COLOR = '#16a34a'; // 净赎回（流出）用绿

/** MACD 副图尺寸（与主图共用横向 PAD，保证日期对齐） */
const MACD_H = 180;
const MACD_PAD = { top: 20, bottom: 26 };
const MACD_PLOT_H = MACD_H - MACD_PAD.top - MACD_PAD.bottom;
const DIF_COLOR = '#d97706';
const DEA_COLOR = '#0891b2';

/** 时间区间快捷选项：days 为向前回溯的交易日数量，0 表示全部 */
const RANGE_PRESETS = [
  { label: '近3月', days: 60 },
  { label: '近1年', days: 250 },
  { label: '近3年', days: 750 },
  { label: '全部', days: 0 },
];

type DragMode = 'start' | 'end' | 'move';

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
const EMPTY_INDEX: IndexHistory = { dates: [], close: [], name: '沪深300' };

/** 在有序日期数组中找到 <= target 的最后一天索引（用于事件/阶段吸附） */
function indexAtOrBefore(dates: string[], target: string): number {
  if (dates.length === 0) return -1;
  let lo = 0;
  let hi = dates.length - 1;
  if (target < dates[0]) return -1;
  if (target >= dates[hi]) return hi;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (dates[mid] <= target) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function EtfShareChart() {
  const [data, setData] = useState<HistoryData>(EMPTY_DATA);
  const [indexData, setIndexData] = useState<IndexHistory>(EMPTY_INDEX);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [collecting, setCollecting] = useState(false);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [showIndex, setShowIndex] = useState(true);
  const [indexKey, setIndexKey] = useState(DEFAULT_INDEX_KEY);
  const [indexLoading, setIndexLoading] = useState(false);
  const [showEvents, setShowEvents] = useState(false);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  /** 当前放大的时间区间（全局索引）；null 表示显示全部 */
  const [range, setRange] = useState<{ start: number; end: number } | null>(null);
  /** 默认区间只自动应用一次，避免覆盖用户后续手动选择 */
  const defaultRangeApplied = useRef(false);
  /** 默认只显示一条曲线，也只自动应用一次 */
  const defaultHiddenApplied = useRef(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const brushRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ mode: DragMode; x: number; start: number; end: number } | null>(null);

  useEffect(() => {
    let active = true;
    // 份额与指数相互独立加载：指数失败不影响份额图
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

  // 指数随所选 key 独立加载；切换时先清空旧数据，避免短暂显示错误曲线
  useEffect(() => {
    let active = true;
    setIndexLoading(true);
    setIndexData(EMPTY_INDEX);
    fetch(`/api/index-history?key=${encodeURIComponent(indexKey)}`, { cache: 'no-store' })
      .then((r) => (r.ok ? (r.json() as Promise<IndexHistory>) : null))
      .then((next) => {
        if (!active) return;
        if (next && next.dates?.length) setIndexData(next);
        setIndexLoading(false);
      })
      .catch(() => {
        if (active) setIndexLoading(false);
      });
    return () => {
      active = false;
    };
  }, [indexKey]);

  const collect = async () => {
    setCollecting(true);
    setMessage('');
    try {
      const response = await fetch('/api/etf-share/collect', { cache: 'no-store' });
      const result = await response.json();
      if (result.ok) {
        setMessage(`采集成功：${result.count} 只 ETF，交易日 ${result.tradeDate}`);
        const history = await fetch(`/api/etf-share/history?days=${HISTORY_DAYS}`, { cache: 'no-store' }).then((r) => r.json());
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

  // 数据到位后设置默认视图，均只应用一次，不覆盖用户后续手动选择
  useEffect(() => {
    if (data.series.length === 0) return;
    if (!defaultHiddenApplied.current) {
      defaultHiddenApplied.current = true;
      // 默认只显示创业板ETF易方达，其余曲线隐藏
      setHidden(new Set(data.series.filter((s) => s.code !== DEFAULT_VISIBLE_CODE).map((s) => s.code)));
    }
    if (!defaultRangeApplied.current && n > 1) {
      defaultRangeApplied.current = true;
      const preset = RANGE_PRESETS.find((p) => p.label === '近3月');
      const days = preset?.days ?? 0;
      if (days > 0 && n - 1 > days) setRange({ start: n - 1 - days, end: n - 1 });
    }
  }, [n, data.series]);

  // 把当前区间夹到有效索引范围内（数据更新后也不会越界）
  const rawStart = range ? range.start : 0;
  const rawEnd = range ? range.end : Math.max(0, n - 1);
  const viewStart = n === 0 ? 0 : Math.max(0, Math.min(n - 1, Math.min(rawStart, rawEnd)));
  const viewEnd = n === 0 ? 0 : Math.max(viewStart, Math.min(n - 1, Math.max(rawStart, rawEnd)));
  const zoomed = n > 0 && (viewStart > 0 || viewEnd < n - 1);

  const viewDates = useMemo(() => dates.slice(viewStart, viewEnd + 1), [dates, viewStart, viewEnd]);
  const viewN = viewDates.length;

  const visible = useMemo(
    () => data.series.filter((s) => !hidden.has(s.code)),
    [data.series, hidden],
  );
  // 只保留当前区间内的数据，图表、纵轴、悬停都基于它重算
  const viewSeries = useMemo(
    () => visible.map((s) => ({ ...s, data: s.data.slice(viewStart, viewEnd + 1) })),
    [visible, viewStart, viewEnd],
  );
  const colorOf = useMemo(() => {
    const map = new Map<string, string>();
    data.series.forEach((s, i) => map.set(s.code, COLORS[i % COLORS.length]));
    return map;
  }, [data.series]);

  // 指数按日期建映射，切片到当前区间；date -> close
  const indexMap = useMemo(() => {
    const map = new Map<string, number>();
    for (let i = 0; i < indexData.dates.length; i++) {
      map.set(indexData.dates[i], indexData.close[i]);
    }
    return map;
  }, [indexData]);
  const viewIndex = useMemo(
    () => viewDates.map((d) => indexMap.get(d) ?? null),
    [viewDates, indexMap],
  );
  const hasIndex = showIndex && viewIndex.some((v) => v != null);
  const currentIndex = INDEX_CONFIG.find((i) => i.key === indexKey) ?? INDEX_CONFIG[0];
  const currentIndexName = indexData.name || currentIndex.name;

  // 底部信号：以量价背离为核心的综合打分 + 历史回测，逻辑在纯函数模块中（经两个板块回测验证）
  const bottomInput = useMemo<BottomSignalInput>(() => {
    const totalShare: (number | null)[] = [];
    for (let i = 0; i < n; i++) {
      let sum = 0;
      let has = false;
      for (const s of visible) {
        const v = s.data[i];
        if (v != null) {
          sum += v;
          has = true;
        }
      }
      totalShare.push(has ? sum : null);
    }
    const close = dates.map((d) => indexMap.get(d) ?? null);
    return { dates, share: totalShare, close };
  }, [dates, visible, n, indexMap]);

  const bottomSignal = useMemo(() => computeBottomSignal(bottomInput), [bottomInput]);
  const backtest = useMemo(() => backtestBottomSignal(bottomInput), [bottomInput]);
  const sellSignal = useMemo(() => computeSellScore(bottomInput), [bottomInput]);
  const sellBacktest = useMemo(() => backtestSellSignal(bottomInput), [bottomInput]);

  // 每日净申购（亿份）：对每只 ETF，仅在当天与前一天都有份额时计入差值。
  // 这样科创50ETF 上市首日等"从无到有"的跳变不会被误算成巨额净申购。
  const dailyNet = useMemo(() => {
    const out: (number | null)[] = new Array(n).fill(null);
    if (data.series.length === 0 || n < 2) return out;
    for (let i = 1; i < n; i++) {
      let sum = 0;
      let has = false;
      for (const s of data.series) {
        const cur = s.data[i];
        const prev = s.data[i - 1];
        if (cur != null && prev != null) {
          sum += cur - prev;
          has = true;
        }
      }
      out[i] = has ? sum : null;
    }
    return out;
  }, [data.series, n]);

  // 当前连续净申购天数：全区间口径，从最新交易日往前数，遇到净赎回即止
  const streak = useMemo(() => {
    let count = 0;
    for (let i = dailyNet.length - 1; i >= 0; i--) {
      const v = dailyNet[i];
      if (v == null || v <= 1e-4) break;
      count++;
    }
    return count;
  }, [dailyNet]);

  // MACD 用完整指数序列计算（EMA 不能从可视区间起点重算），再按日期映射到当前视图
  const macdSeries = useMemo(
    () => computeMacd(indexData.dates, indexData.close),
    [indexData],
  );
  const viewMacd = useMemo(
    () => sliceMacd(macdSeries, viewDates),
    [macdSeries, viewDates],
  );
  const macdRange = useMemo(() => {
    let m = 0;
    for (const p of viewMacd) {
      if (p == null) continue;
      m = Math.max(m, Math.abs(p.dif), Math.abs(p.dea), Math.abs(p.hist));
    }
    return m > 0 ? m : 1;
  }, [viewMacd]);

  // 当前视图内的背离标记（date -> 类型），由 macdSeries 全序列算出后按日期映射
  const viewDivergences = useMemo(() => {
    const inView = new Set(viewDates);
    return macdSeries.divergences.filter((mark) => inView.has(mark.date));
  }, [macdSeries, viewDates]);

  // 当前视图区间的净申购序列与绝对值上限（用于柱状图高度）
  const viewNet = useMemo(() => dailyNet.slice(viewStart, viewEnd + 1), [dailyNet, viewStart, viewEnd]);
  const netMax = useMemo(() => {
    let m = 0;
    for (const v of viewNet) if (v != null) m = Math.max(m, Math.abs(v));
    return m > 0 ? m : 1;
  }, [viewNet]);

  // 纵轴范围：仅根据当前区间、当前显示的曲线计算
  const { yMin, yMax, ticks } = useMemo(() => {
    const vals: number[] = [];
    for (const s of viewSeries) for (const v of s.data) if (v != null) vals.push(v);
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
  }, [viewSeries]);

  // 指数右轴范围（独立于份额左轴）
  const { iMin, iMax, iTicks } = useMemo(() => {
    const vals: number[] = [];
    if (showIndex) for (const v of viewIndex) if (v != null) vals.push(v);
    if (vals.length === 0) return { iMin: 0, iMax: 100, iTicks: [] as number[] };
    let min = Math.min(...vals);
    let max = Math.max(...vals);
    const span = Math.max(1, max - min);
    min -= span * 0.05;
    max += span * 0.05;
    const step = niceStep(span / 4);
    const lo = Math.floor(min / step) * step;
    const hi = Math.ceil(max / step) * step;
    const list: number[] = [];
    for (let v = lo; v <= hi + step * 0.001; v += step) list.push(Number(v.toFixed(2)));
    return { iMin: lo, iMax: hi, iTicks: list };
  }, [viewIndex, showIndex]);

  const xFor = (i: number) => (viewN <= 1 ? PAD.left + PLOT_W / 2 : PAD.left + (i / (viewN - 1)) * PLOT_W);
  const yFor = (v: number) => PAD.top + PLOT_H - ((v - yMin) / (yMax - yMin || 1)) * PLOT_H;
  const yForIndex = (v: number) => PAD.top + PLOT_H - ((v - iMin) / (iMax - iMin || 1)) * PLOT_H;

  // 日期太多时横轴标签抽样显示（按当前区间重新抽样）
  const labelIndexes = useMemo(() => {
    const set = new Set<number>();
    if (viewN === 0) return set;
    const step = Math.max(1, Math.ceil(viewN / 9));
    for (let i = 0; i < viewN; i += step) set.add(i);
    if (viewN > 1) set.add(viewN - 1);
    return set;
  }, [viewN]);

  /** 把事件/阶段的日期吸附到当前视图索引（相对 viewDates） */
  const eventMarkers = useMemo(() => {
    if (!showEvents || viewN === 0) return [];
    return EVENTS.map((e) => {
      const gi = indexAtOrBefore(dates, e.date);
      const vi = gi - viewStart;
      if (vi < 0 || vi >= viewN) return null;
      return { event: e, i: vi };
    }).filter((m): m is { event: MarketEvent; i: number } => m !== null);
  }, [showEvents, dates, viewStart, viewN]);

  const phaseBands = useMemo(() => {
    if (!showEvents || viewN === 0) return [];
    return PHASES.map((p) => {
      const gs = indexAtOrBefore(dates, p.start);
      const ge = indexAtOrBefore(dates, p.end);
      let s = gs - viewStart;
      let e = ge - viewStart;
      if (e < 0 || s >= viewN) return null;
      s = Math.max(0, Math.min(viewN - 1, s));
      e = Math.max(0, Math.min(viewN - 1, e));
      if (e < s) return null;
      return { phase: p, s, e };
    }).filter((b): b is { phase: PhaseBand; s: number; e: number } => b !== null);
  }, [showEvents, dates, viewStart, viewN]);

  // 时间轴缩略走势（取第一条可见曲线），区间拖动时不重算
  const brushPath = useMemo(() => {
    const src = visible.find((s) => s.data.some((v) => v != null));
    if (!src || n < 2) return '';
    let min = Infinity;
    let max = -Infinity;
    for (const v of src.data) {
      if (v == null) continue;
      if (v < min) min = v;
      if (v > max) max = v;
    }
    if (!Number.isFinite(min)) return '';
    if (min === max) {
      min -= 1;
      max += 1;
    }
    const step = Math.max(1, Math.ceil(n / 200));
    const pts: string[] = [];
    for (let i = 0; i < n; i += step) {
      const v = src.data[i];
      if (v == null) continue;
      pts.push(`${((i / (n - 1)) * 100).toFixed(2)},${(100 - ((v - min) / (max - min)) * 100).toFixed(2)}`);
    }
    return pts.join(' ');
  }, [visible, n]);

  const handleMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!svgRef.current || viewN === 0) return;
    const rect = svgRef.current.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * W;
    let idx = Math.round(((x - PAD.left) / PLOT_W) * (viewN - 1));
    idx = Math.max(0, Math.min(viewN - 1, idx));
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

  // ---------- 时间区间缩放 ----------

  const applyRange = (start: number, end: number) => {
    if (n === 0) return;
    const s = Math.max(0, Math.min(n - 1, Math.min(start, end)));
    const e = Math.max(0, Math.min(n - 1, Math.max(start, end)));
    if (s === 0 && e === n - 1) setRange(null);
    else setRange({ start: s, end: e });
    setHoverIndex(null);
  };

  const applyPreset = (days: number) => {
    if (!days || n <= 1) {
      setRange(null);
      setHoverIndex(null);
      return;
    }
    applyRange(Math.max(0, n - 1 - days), n - 1);
  };

  const activePreset = (() => {
    if (n === 0) return -1;
    if (viewStart === 0 && viewEnd === n - 1) return 0;
    for (const p of RANGE_PRESETS) {
      if (!p.days) continue;
      if (viewStart === Math.max(0, n - 1 - p.days) && viewEnd === n - 1) return p.days;
    }
    return -1;
  })();

  const pct = (i: number) => (n <= 1 ? 0 : (i / (n - 1)) * 100);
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
      // 点在选区外：把当前窗口平移到点击处并继续拖动
      const span = viewEnd - viewStart;
      let s = Math.round(idx - span / 2);
      s = Math.max(0, Math.min(n - 1 - span, s));
      const nextEnd = s + span;
      applyRange(s, nextEnd);
      dragRef.current = { mode: 'move', x: e.clientX, start: s, end: nextEnd };
    }
    brushRef.current.setPointerCapture(e.pointerId);
  };

  const onBrushPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const el = brushRef.current;
    if (!drag || !el || n < 2) return;
    const idx = indexFromClientX(e.clientX);

    if (drag.mode === 'start') {
      const nextStart = Math.max(0, Math.min(idx, drag.end - minSpan));
      applyRange(nextStart, drag.end);
    } else if (drag.mode === 'end') {
      const nextEnd = Math.min(n - 1, Math.max(idx, drag.start + minSpan));
      applyRange(drag.start, nextEnd);
    } else {
      const rect = el.getBoundingClientRect();
      const delta = Math.round(((e.clientX - drag.x) / rect.width) * (n - 1));
      const span = drag.end - drag.start;
      let s = drag.start + delta;
      s = Math.max(0, Math.min(n - 1 - span, s));
      applyRange(s, s + span);
    }
  };

  const onBrushPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current = null;
    if (brushRef.current?.hasPointerCapture(e.pointerId)) {
      brushRef.current.releasePointerCapture(e.pointerId);
    }
  };

  // ---------- 渲染数据 ----------

  const hoverItems =
    hoverIndex != null
      ? viewSeries
          .map((s) => ({ s, value: s.data[hoverIndex] ?? null }))
          .filter((x) => x.value != null)
          .sort((a, b) => (b.value as number) - (a.value as number))
      : [];
  const hoverIndexValue = hoverIndex != null ? viewIndex[hoverIndex] : null;
  const hoverNet = hoverIndex != null ? viewNet[hoverIndex] : null;
  const hoverEvent =
    hoverIndex != null
      ? eventMarkers.find((m) => Math.abs(m.i - hoverIndex) <= 1)?.event ?? null
      : null;

  return (
    <main>
      <div className="fin-heading">
        <div>
          <span className="fin-eyebrow">ETF SHARE TRACKER</span>
          <h1 className="fin-title">宽基份额追踪</h1>
          <p className="fin-subtitle">每日采集 · Supabase 存储 · 覆盖 9 只宽基 ETF</p>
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
          {streak > 0 && (
            <>
              <span className="fin-summary-divider" aria-hidden="true" />
              <span className={`net-streak${streak >= 3 ? ' is-hot' : ''}`}>
                连续 <strong>{streak}</strong> 日净申购
              </span>
            </>
          )}
          {bottomSignal?.sharePercentile != null && (
            <>
              <span className="fin-summary-divider" aria-hidden="true" />
              <span
                className={`share-percentile${bottomSignal.sharePercentile >= 90 ? ' is-extreme' : ''}`}
                title={`当前可见 ETF 合计份额处于近3年 ${bottomSignal.sharePercentile}% 分位，越高说明资金流入越集中`}
              >
                份额分位 <strong>{bottomSignal.sharePercentile}%</strong>
              </span>
            </>
          )}
        </div>

        {/* 底部共振信号卡：以量价背离为核心，分数越高越接近底部区域；附历史回测验证 */}
        {bottomSignal.level !== 'insufficient' && (
          <div className={`bottom-signal-card level-${bottomSignal.level}`}>
            <div className="bottom-signal-main">
              <div className="bottom-signal-score">
                <span className="bottom-signal-score-num">{bottomSignal.score}</span>
                <span className="bottom-signal-score-max">/100</span>
              </div>
              <div className="bottom-signal-text">
                <div className="bottom-signal-title">
                  底部信号：{
                    bottomSignal.level === 'strong'
                      ? '强底部 · 可加满'
                      : bottomSignal.level === 'accumulate'
                        ? '承接区 · 第二批'
                        : bottomSignal.level === 'probe'
                          ? '试仓区 · 第一批'
                          : '暂无明显信号'
                  }
                </div>
                <div className="bottom-signal-detail">
                  近20日 <strong>{bottomSignal.divergenceDays}</strong> 天「份额增·指数跌」承接
                  {bottomSignal.deviation != null && (
                    <> · 现价{bottomSignal.deviation >= 0 ? '高于' : '低于'}成本线 <strong>{Math.abs(bottomSignal.deviation).toFixed(1)}%</strong></>
                  )}
                </div>
                {bottomSignal.gap && (
                  <div className="bottom-signal-gap">
                    距 85 分强底部还差：
                    {bottomSignal.gap.needDivDays > 0 && (
                      <>背离 <strong>{bottomSignal.gap.needDivDays}</strong> 天</>
                    )}
                    {bottomSignal.gap.needDivDays > 0 && bottomSignal.gap.targetPrice != null && '，且'}
                    {bottomSignal.gap.targetPrice != null && (
                      <>跌破 <strong>{bottomSignal.gap.targetPrice.toFixed(0)}</strong> 点（低于成本线 {bottomSignal.gap.needDevPct.toFixed(1)}%）</>
                    )}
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
            <div className="bottom-signal-note">60~84 分只是分批观察区，历史胜率并不占优（20 日约 30%~45%），建议小仓试探；85 分以上才是回测验证过的强信号。仅为量化研究参考，不构成投资建议；底部是区间不是点，可反复磨底。</div>
          </div>
        )}

        {/* 高位兑现风险卡：与底部信号成对，分数越高越接近资金撤离的高风险区 */}
        {sellSignal.level !== 'insufficient' && (
          <div className={`bottom-signal-card sell-signal-card level-${sellSignal.level}`}>
            <div className="bottom-signal-main">
              <div className="bottom-signal-score">
                <span className="bottom-signal-score-num">{sellSignal.score}</span>
                <span className="bottom-signal-score-max">/100</span>
              </div>
              <div className="bottom-signal-text">
                <div className="bottom-signal-title">
                  卖出风险：
                  {sellSignal.level === 'strong'
                    ? '强兑现 · 分批减仓/离场'
                    : sellSignal.level === 'caution'
                      ? '高位警戒 · 控制仓位'
                      : sellSignal.level === 'watch'
                        ? '观察区'
                        : '暂无明显信号'}
                </div>
                <div className="bottom-signal-detail">
                  现价高于成本线 <strong>{sellSignal.deviation?.toFixed(1) ?? '-'}%</strong>
                  {' · 份额较250日高点回落 '}<strong>{sellSignal.shareDrawdown?.toFixed(1) ?? '-'}%</strong>
                  {' · 近60日涨幅 '}<strong>{sellSignal.momentum60?.toFixed(1) ?? '-'}%</strong>
                </div>
              </div>
            </div>
            {sellBacktest.signalCount > 0 && (
              <div className="bottom-signal-backtest">
                <span className="bottom-signal-bt-label">历史回测（强兑现≥85）</span>
                <span>信号 {sellBacktest.signalCount} 次</span>
                <span>20日下跌 <strong>{sellBacktest.down20.toFixed(0)}%</strong> / 均 <strong className={sellBacktest.avg20 >= 0 ? 'up-text' : 'down-text'}>{sellBacktest.avg20 >= 0 ? '+' : ''}{sellBacktest.avg20.toFixed(1)}%</strong></span>
                <span>60日下跌 <strong>{sellBacktest.down60.toFixed(0)}%</strong> / 均 <strong className={sellBacktest.avg60 >= 0 ? 'up-text' : 'down-text'}>{sellBacktest.avg60 >= 0 ? '+' : ''}{sellBacktest.avg60.toFixed(1)}%</strong></span>
                <span className="bottom-signal-bt-base">同期基准 {sellBacktest.baselineDown20.toFixed(0)}%</span>
              </div>
            )}
            <div className="bottom-signal-note">卖出分衡量高位资金兑现风险（高于成本线 + 份额见顶回落 + 近期涨幅），仅 ≥85 档经 2012-2026 样本外与样本内回测验证；不替代个人止盈止损纪律。仅为量化研究参考，不构成投资建议。</div>
          </div>
        )}

        <ReplayPanel input={bottomInput} indexName={currentIndexName} />

      {data.dates.length === 0 ? (
        <div className="empty-state">
          {loading ? '正在加载历史份额…' : '暂无历史数据。点击「立即采集」开始记录，或通过定时任务每日自动采集。'}
        </div>
      ) : (
        <>
          <div className="share-trend-head">
            <span className="share-trend-title">每日份额变化</span>
            <span className="share-trend-unit">左轴 亿份 · 右轴 {currentIndexName}</span>
            {zoomed ? (
              <span className="share-trend-hint">
                当前区间：{viewDates[0]} 至 {viewDates[viewN - 1]}
              </span>
            ) : (
              n < 2 && <span className="share-trend-hint">每天采集后曲线会逐日延长</span>
            )}
          </div>

          <div className="share-trend-wrap">
            <svg
              ref={svgRef}
              className="share-trend-svg"
              viewBox={`0 0 ${W} ${H}`}
              preserveAspectRatio="xMidYMid meet"
              role="img"
              aria-label={`ETF 每日份额折线图，左轴为份额亿份，右轴为${currentIndexName}指数`}
              onMouseMove={handleMove}
              onMouseLeave={() => setHoverIndex(null)}
            >
              {/* 阶段色带（最底层） */}
              {phaseBands.map((b) => {
                const x1 = xFor(b.s);
                const x2 = xFor(b.e);
                return (
                  <g key={`phase-${b.phase.label}`}>
                    <rect
                      x={x1}
                      y={PAD.top}
                      width={Math.max(1, x2 - x1)}
                      height={PLOT_H}
                      className={`phase-band phase-band-${b.phase.tone}`}
                    />
                    {x2 - x1 > 44 && (
                      <text
                        x={(x1 + x2) / 2}
                        y={PAD.top + 14}
                        textAnchor="middle"
                        className={`phase-band-label phase-band-label-${b.phase.tone}`}
                      >
                        {b.phase.label}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* 横向网格 + 左轴（份额）刻度 */}
              {ticks.map((t) => (
                <g key={`y-${t}`}>
                  <line x1={PAD.left} x2={W - PAD.right} y1={yFor(t)} y2={yFor(t)} className="chart-grid" />
                  <text x={PAD.left - 10} y={yFor(t)} textAnchor="end" dominantBaseline="central" className="chart-axis-label">
                    {t}
                  </text>
                </g>
              ))}

              {/* 右轴（沪深300）刻度 */}
              {hasIndex &&
                iTicks.map((t) => (
                  <text
                    key={`iy-${t}`}
                    x={W - PAD.right + 10}
                    y={yForIndex(t)}
                    textAnchor="start"
                    dominantBaseline="central"
                    className="chart-axis-label chart-axis-label-index"
                  >
                    {t}
                  </text>
                ))}

              {/* 纵向网格 + 横轴日期标签 */}
              {viewDates.map((d, i) =>
                labelIndexes.has(i) ? (
                  <g key={`x-${d}`}>
                    <line x1={xFor(i)} x2={xFor(i)} y1={PAD.top} y2={PAD.top + PLOT_H} className="chart-grid-vertical" />
                    <text x={xFor(i)} y={PAD.top + PLOT_H + 20} textAnchor="middle" className="chart-axis-label">
                      {viewDates[0].slice(0, 4) === viewDates[viewN - 1].slice(0, 4) ? d.slice(5) : d.slice(2)}
                    </text>
                  </g>
                ) : null,
              )}

              {/* 坐标轴 */}
              <line x1={PAD.left} x2={PAD.left} y1={PAD.top} y2={PAD.top + PLOT_H} className="chart-axis" />
              <line x1={PAD.left} x2={W - PAD.right} y1={PAD.top + PLOT_H} y2={PAD.top + PLOT_H} className="chart-axis" />
              <line x1={W - PAD.right} x2={W - PAD.right} y1={PAD.top} y2={PAD.top + PLOT_H} className="chart-axis" />

              {/* 事件竖线 + 顶部标签 */}
              {eventMarkers.map((m) => {
                const x = xFor(m.i);
                return (
                  <g key={`evt-${m.event.date}`} className={`event-marker event-${m.event.tone}`}>
                    <line x1={x} x2={x} y1={PAD.top} y2={PAD.top + PLOT_H} className="event-line" />
                    <rect
                      x={x - 30}
                      y={PAD.top - 18}
                      width={60}
                      height={16}
                      rx={8}
                      className="event-tag-bg"
                    />
                    <text x={x} y={PAD.top - 6} textAnchor="middle" className="chart-event-label">
                      {m.event.label}
                    </text>
                  </g>
                );
              })}

              {/* 沪深300 指数线（右轴，虚线） */}
              {hasIndex &&
                sampledSegments(viewIndex, xFor, yForIndex, MAX_PLOT_POINTS).map((seg, si) => (
                  <polyline
                    key={`idx-${si}`}
                    points={seg.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
                    fill="none"
                    stroke={INDEX_COLOR}
                    strokeWidth="1.8"
                    strokeDasharray="5 3"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                  />
                ))}

              {/* 资金平均成本线（右轴，水平虚线）：指数在下方=资金浮亏=底部区域特征 */}
              {hasIndex && bottomSignal?.costLine != null && (
                <g className="cost-line-group">
                  <line
                    x1={PAD.left}
                    x2={W - PAD.right}
                    y1={yForIndex(bottomSignal.costLine)}
                    y2={yForIndex(bottomSignal.costLine)}
                    className="cost-line"
                  />
                  <text
                    x={PAD.left + 8}
                    y={yForIndex(bottomSignal.costLine) - 6}
                    className="cost-line-label"
                  >
                    资金成本线 {bottomSignal.costLine.toFixed(0)}
                    {bottomSignal.deviation != null &&
                      `（现价${bottomSignal.deviation >= 0 ? '高于' : '低于'}${Math.abs(bottomSignal.deviation).toFixed(1)}%）`}
                  </text>
                </g>
              )}

              {/* 每个 ETF 一条折线，null 值处断开；绘制时抽稀，悬停仍用完整数据 */}
              {viewSeries.map((s) => {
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
                    {/* 单点线段也要画出来，避免只有一天数据时看不到 */}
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
                  {viewSeries.map((s) => {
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
                  {hoverIndexValue != null && hasIndex && (
                    <circle
                      cx={xFor(hoverIndex)}
                      cy={yForIndex(hoverIndexValue)}
                      r="5"
                      fill="#ffffff"
                      stroke={INDEX_COLOR}
                      strokeWidth="2.5"
                      vectorEffect="non-scaling-stroke"
                    />
                  )}
                </g>
              )}
            </svg>

            {/* 每日净申购柱状图：红=净申购(份额增加)，绿=净赎回，与主图共用时间区间和 hover */}
            <div className="share-trend-head share-net-head">
              <span className="share-trend-title">每日净申购</span>
              <span className="share-trend-unit">
                单位 亿份 · 红=申购 / 绿=赎回 · 9 只合计{viewN > 400 ? '（区间较密，柱子呈密度带）' : ''}
              </span>
            </div>
            <svg
              className="share-net-svg"
              viewBox={`0 0 ${W} ${BAR_H}`}
              preserveAspectRatio="xMidYMid meet"
              role="img"
              aria-label="ETF 每日净申购柱状图，红色为净申购，绿色为净赎回"
              onMouseMove={handleMove}
              onMouseLeave={() => setHoverIndex(null)}
            >
              {/* 零轴 */}
              <line
                x1={PAD.left}
                x2={W - PAD.right}
                y1={BAR_PAD.top + BAR_PLOT_H / 2}
                y2={BAR_PAD.top + BAR_PLOT_H / 2}
                className="chart-axis"
              />
              {/* 柱：从零轴向上下延伸；抽稀时按区间聚合取代表值，保证可见 */}
              {viewNet.map((v, i) => {
                if (v == null) return null;
                const x = xFor(i);
                const slot = viewN > 1 ? PLOT_W / (viewN - 1) : PLOT_W;
                const barW = Math.max(0.4, Math.min(slot * 0.62, 14));
                const h = (Math.abs(v) / netMax) * (BAR_PLOT_H / 2);
                const y = v > 0 ? BAR_PAD.top + BAR_PLOT_H / 2 - h : BAR_PAD.top + BAR_PLOT_H / 2;
                const isHover = hoverIndex === i;
                return (
                  <rect
                    key={`net-${i}`}
                    x={x - barW / 2}
                    y={y}
                    width={barW}
                    height={Math.max(h, 0.6)}
                    fill={v > 0 ? NET_IN_COLOR : NET_OUT_COLOR}
                    opacity={isHover ? 1 : 0.78}
                  />
                );
              })}
              {/* 零轴标签与峰值标签 */}
              <text x={PAD.left - 10} y={BAR_PAD.top + BAR_PLOT_H / 2} textAnchor="end" dominantBaseline="central" className="chart-axis-label">
                0
              </text>
              <text x={PAD.left - 10} y={BAR_PAD.top + 4} textAnchor="end" dominantBaseline="central" className="chart-axis-label">
                +{netMax.toFixed(0)}
              </text>
              <text x={PAD.left - 10} y={BAR_PAD.top + BAR_PLOT_H} textAnchor="end" dominantBaseline="central" className="chart-axis-label">
                -{netMax.toFixed(0)}
              </text>
              {/* hover 竖线 */}
              {hoverIndex != null && hoverNet != null && (
                <line
                  x1={xFor(hoverIndex)}
                  x2={xFor(hoverIndex)}
                  y1={BAR_PAD.top}
                  y2={BAR_PAD.top + BAR_PLOT_H}
                  className="chart-crosshair"
                />
              )}
            </svg>

            {/* MACD 副图（12,26,9）：基于当前右轴指数，纯展示，不产生买卖信号 */}
            <div className="share-trend-head share-net-head">
              <span className="share-trend-title">MACD（12,26,9）</span>
              <span className="share-trend-unit macd-legend">
                <span className="macd-legend-item"><i style={{ background: DIF_COLOR }} />DIF 快线（12日−26日均线差）</span>
                <span className="macd-legend-item"><i style={{ background: DEA_COLOR }} />DEA 慢线（DIF 的 9 日均线）</span>
                <span className="macd-legend-item">柱=(DIF−DEA)×2 · 红增强/绿减弱</span>
                <span className="macd-legend-item"><i className="macd-div-dot bottom" />底背离 · <i className="macd-div-dot top" />顶背离</span>
                <span className="macd-legend-item">{currentIndexName}</span>
              </span>
            </div>
            <svg
              className="share-net-svg"
              viewBox={`0 0 ${W} ${MACD_H}`}
              preserveAspectRatio="xMidYMid meet"
              role="img"
              aria-label={`${currentIndexName} MACD 副图，DIF 与 DEA 双线及柱状`}
              onMouseMove={handleMove}
              onMouseLeave={() => setHoverIndex(null)}
            >
              {(() => {
                const zero = MACD_PAD.top + MACD_PLOT_H / 2;
                const yForMacd = (v: number) => zero - (v / macdRange) * (MACD_PLOT_H / 2);
                const linePath = (key: 'dif' | 'dea') => {
                  const step = Math.max(1, Math.ceil(viewN / 700));
                  const pts: string[] = [];
                  for (let i = 0; i < viewN; i += step) {
                    const p = viewMacd[i];
                    if (p == null) continue;
                    pts.push(`${pts.length ? 'L' : 'M'}${xFor(i).toFixed(1)},${yForMacd(p[key]).toFixed(1)}`);
                  }
                  return pts.join(' ');
                };
                const slot = viewN > 1 ? PLOT_W / (viewN - 1) : PLOT_W;
                const barW = Math.max(0.4, Math.min(slot * 0.55, 12));
                let lastIdx = -1;
                for (let i = viewN - 1; i >= 0; i--) {
                  if (viewMacd[i] != null) { lastIdx = i; break; }
                }
                const lastPoint = lastIdx >= 0 ? viewMacd[lastIdx] : null;
                return (
                  <>
                    <line x1={PAD.left} x2={W - PAD.right} y1={zero} y2={zero} className="chart-axis" />
                    <text x={PAD.left - 10} y={zero} textAnchor="end" dominantBaseline="central" className="chart-axis-label">0</text>
                    <text x={PAD.left - 10} y={MACD_PAD.top + 4} textAnchor="end" dominantBaseline="central" className="chart-axis-label">+{macdRange.toFixed(0)}</text>
                    <text x={PAD.left - 10} y={MACD_PAD.top + MACD_PLOT_H} textAnchor="end" dominantBaseline="central" className="chart-axis-label">-{macdRange.toFixed(0)}</text>
                    {viewMacd.map((p, i) => {
                      if (p == null || p.hist === 0) return null;
                      const h = (Math.abs(p.hist) / macdRange) * (MACD_PLOT_H / 2);
                      const y = p.hist > 0 ? zero - h : zero;
                      return (
                        <rect
                          key={`macd-${i}`}
                          x={xFor(i) - barW / 2}
                          y={y}
                          width={barW}
                          height={Math.max(h, 0.6)}
                          fill={p.hist > 0 ? NET_IN_COLOR : NET_OUT_COLOR}
                          opacity={hoverIndex === i ? 1 : 0.7}
                        />
                      );
                    })}
                    <path d={linePath('dif')} fill="none" stroke={DIF_COLOR} strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
                    <path d={linePath('dea')} fill="none" stroke={DEA_COLOR} strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
                    {viewDivergences.map((mark) => {
                      const i = viewDates.indexOf(mark.date);
                      if (i < 0) return null;
                      const p = viewMacd[i];
                      const y = p ? yForMacd(p.dif) : zero;
                      const isBottom = mark.type === 'bottom';
                      const labelY = isBottom ? Math.min(MACD_H - 6, y + 18) : Math.max(12, y - 12);
                      return (
                        <g key={`div-${mark.date}`}>
                          <circle cx={xFor(i)} cy={y} r="4.5" fill={isBottom ? '#dc2626' : '#16a34a'} stroke="#fff" strokeWidth="1.5" />
                          <text x={xFor(i)} y={labelY} textAnchor="middle" className="macd-div-label" fill={isBottom ? '#dc2626' : '#16a34a'}>
                            {isBottom ? '底' : '顶'}
                          </text>
                        </g>
                      );
                    })}
                    {lastPoint && lastIdx >= 0 && (
                      <>
                        <text x={xFor(lastIdx) + 6} y={yForMacd(lastPoint.dif) + 3} className="macd-line-label" fill={DIF_COLOR}>DIF</text>
                        <text x={xFor(lastIdx) + 6} y={yForMacd(lastPoint.dea) + 3} className="macd-line-label" fill={DEA_COLOR}>DEA</text>
                      </>
                    )}
                    {hoverIndex != null && viewMacd[hoverIndex] != null && (
                      <line x1={xFor(hoverIndex)} x2={xFor(hoverIndex)} y1={MACD_PAD.top} y2={MACD_PAD.top + MACD_PLOT_H} className="chart-crosshair" />
                    )}
                  </>
                );
              })()}
            </svg>

            {hoverIndex != null && (hoverItems.length > 0 || hoverIndexValue != null || hoverNet != null || viewMacd[hoverIndex] != null) && (
              <div
                className="share-tooltip"
                style={{ left: `clamp(8px, ${((xFor(hoverIndex) / W) * 100).toFixed(2)}%, calc(100% - 258px))` }}
              >
                <div className="share-tooltip-date">{viewDates[hoverIndex]}</div>
                {viewMacd[hoverIndex] != null && (
                  <div className="share-tooltip-macd">
                    DIF {viewMacd[hoverIndex]!.dif.toFixed(2)} · DEA {viewMacd[hoverIndex]!.dea.toFixed(2)} · 柱 {viewMacd[hoverIndex]!.hist.toFixed(2)}
                  </div>
                )}
                {hoverNet != null && (
                  <div className={`share-tooltip-net${hoverNet >= 0 ? ' is-in' : ' is-out'}`}>
                    当日净申购 {hoverNet >= 0 ? '+' : ''}{hoverNet.toFixed(2)} 亿份
                  </div>
                )}
                {hoverEvent && (
                  <div className={`share-tooltip-event share-tooltip-event-${hoverEvent.tone}`}>
                    <span className="share-tooltip-event-label">{hoverEvent.label}</span>
                    <span className="share-tooltip-event-detail">{hoverEvent.detail}</span>
                  </div>
                )}
                {hoverItems.map(({ s, value }) => (
                  <div className="share-tooltip-row" key={s.code}>
                    <span className="share-tooltip-dot" style={{ background: colorOf.get(s.code) }} />
                    <span className="share-tooltip-name">{s.name}</span>
                    <span className="share-tooltip-value">{(value as number).toFixed(2)}</span>
                  </div>
                ))}
                {hoverIndexValue != null && showIndex && (
                  <div className="share-tooltip-row share-tooltip-row-index">
                    <span className="share-tooltip-dot" style={{ background: INDEX_COLOR }} />
                    <span className="share-tooltip-name">{currentIndexName}</span>
                    <span className="share-tooltip-value">{hoverIndexValue.toFixed(2)}</span>
                  </div>
                )}
              </div>
            )}

            {/* 时间区间缩放条：拖动两端手柄放大某一段，拖动选区平移，点选区外快速跳转 */}
            {n > 1 && (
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
                          aria-pressed={activePreset === p.days}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <span className="share-zoom-range">
                    {viewDates[0]} ~ {viewDates[viewN - 1]} · {viewN} 个交易日
                  </span>
                </div>

                <div
                  ref={brushRef}
                  className="share-brush"
                  onPointerDown={onBrushPointerDown}
                  onPointerMove={onBrushPointerMove}
                  onPointerUp={onBrushPointerUp}
                  onPointerCancel={onBrushPointerUp}
                  role="presentation"
                >
                  <svg
                    className="share-brush-spark"
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                  >
                    {brushPath && (
                      <polyline
                        points={brushPath}
                        fill="none"
                        className="share-brush-spark-line"
                        vectorEffect="non-scaling-stroke"
                      />
                    )}
                  </svg>
                  <div
                    className={`share-brush-window${zoomed ? '' : ' is-full'}`}
                    style={{ left: `${pct(viewStart)}%`, width: `${pct(viewEnd) - pct(viewStart)}%` }}
                  />
                  <div
                    className="share-brush-handle is-start"
                    data-handle="start"
                    style={{ left: `${pct(viewStart)}%` }}
                  />
                  <div
                    className="share-brush-handle is-end"
                    data-handle="end"
                    style={{ left: `${pct(viewEnd)}%` }}
                  />
                </div>

                <div className="share-brush-ends">
                  <span>{dates[0]}</span>
                  <span>{dates[n - 1]}</span>
                </div>
              </div>
            )}
          </div>

          {/* 右轴指数切换：看哪只 ETF 就切到对应指数，对比才有意义 */}
          <div className="index-switcher">
            <span className="index-switcher-label">右轴指数{indexLoading ? ' · 加载中…' : ''}</span>
            <div className="index-switcher-buttons" role="group" aria-label="右轴指数选择">
              {INDEX_CONFIG.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className={`index-switcher-btn${item.key === indexKey ? ' is-active' : ''}`}
                  onClick={() => setIndexKey(item.key)}
                  aria-pressed={item.key === indexKey}
                >
                  {item.name}
                </button>
              ))}
            </div>
          </div>

          {/* 图例：点击可显示/隐藏对应曲线，纵轴随之自适应 */}
          <div className="share-legend">
            <div className="share-legend-bar">
              <span className="share-legend-caption">点击图例可切换曲线</span>
              <div className="share-legend-actions">
                <button
                  className="share-legend-reset"
                  onClick={() => setHidden(new Set(data.series.map((s) => s.code)))}
                >
                  全部取消
                </button>
                <button
                  className="share-legend-reset"
                  onClick={() => setHidden(new Set())}
                >
                  全部显示
                </button>
                <button
                  className={`share-legend-reset${showIndex ? ' is-on' : ''}`}
                  onClick={() => setShowIndex((v) => !v)}
                  aria-pressed={showIndex}
                >
                  {currentIndexName}指数{showIndex ? '（显示）' : '（隐藏）'}
                </button>
                <button
                  className={`share-legend-reset${showEvents ? ' is-on' : ''}`}
                  onClick={() => setShowEvents((v) => !v)}
                  aria-pressed={showEvents}
                >
                  事件标注{showEvents ? '（显示）' : '（隐藏）'}
                </button>
              </div>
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
              {showIndex && (
                <span className="share-legend-item share-legend-item-index" aria-label={`${currentIndexName}指数，右轴`}>
                  <span className="share-legend-swatch share-legend-swatch-index" style={{ background: INDEX_COLOR }} />
                  <span className="share-legend-name">{currentIndexName}（右轴）</span>
                </span>
              )}
            </div>
          </div>
        </>
      )}

      <p className="fin-disclaimer">
        数据来源：份额来自东方财富场内基金实时份额接口（每日采集，重复采集会覆盖）；右轴指数来自新浪财经历史行情接口，可在 6 只宽基指数间切换（本地快照兜底，加载失败时自动隐藏）。
        份额变化受申赎、套利等多因素影响，不等同于国家队单一行为；份额是资金量、指数是价格，两者不必然同向，且需选择同类标的对比才有意义。事件与阶段标注仅为公开信息整理，仅供参考，不构成投资建议。
      </p>
    </main>
  );
}

/**
 * 按原始索引抽稀折线，减少 SVG 节点数量。
 * null 值会正确断开线段，不会被误连成一条直线。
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

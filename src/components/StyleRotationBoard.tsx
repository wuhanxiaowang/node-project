'use client';

import { useEffect, useMemo, useState } from 'react';
import type { StyleRatioPayload, StyleRatioPoint, Zone } from '@/lib/style-ratio';

/**
 * 风格轮动看板：创业板指 ÷ 中证红利 温度计 + 2010 年至今全量历史回溯。
 * 原站固定阈值（0.30 / 0.70）与本系统回测后的滚动分位阈值并列展示，
 * 不照搬「低比值抄底」的策略文字，而是把真实超额收益摆出来。
 */

type Scheme = 'fixed' | 'rolling250';
type RangeKey = '1Y' | '3Y' | '5Y' | 'ALL';

const ZONE_TEXT: Record<Zone, string> = {
  golden: '低比值区（黄金坑）',
  balanced: '均衡区',
  top: '高比值区（逃顶区）',
};

const ZONE_SHORT: Record<Zone, string> = {
  golden: '黄金坑',
  balanced: '均衡区',
  top: '逃顶区',
};

const ZONE_COLOR: Record<Zone, string> = {
  golden: '#f59e0b',
  balanced: '#e8dcc4',
  top: '#dc2626',
};

const RANGE_OPTIONS: { key: RangeKey; label: string; days: number }[] = [
  { key: '1Y', label: '近 1 年', days: 250 },
  { key: '3Y', label: '近 3 年', days: 750 },
  { key: '5Y', label: '近 5 年', days: 1250 },
  { key: 'ALL', label: '全部历史', days: 99999 },
];

const W = 1080;
const H = 320;
const PAD = { top: 20, right: 62, bottom: 28, left: 56 };

function fmt(v: number | null | undefined, digits = 2, suffix = ''): string {
  return v == null || !Number.isFinite(v) ? '—' : `${v.toFixed(digits)}${suffix}`;
}

function signed(v: number | null | undefined, digits = 2, suffix = ''): string {
  if (v == null || !Number.isFinite(v)) return '—';
  return `${v > 0 ? '+' : ''}${v.toFixed(digits)}${suffix}`;
}

/** A 股习惯：涨红跌绿；超额为正表示创业板相对跑赢 */
function changeColor(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v) || Math.abs(v) < 1e-9) return 'var(--color-muted-foreground)';
  return v > 0 ? '#dc2626' : '#15803d';
}

function zoneOf(p: StyleRatioPoint, scheme: Scheme): Zone {
  return scheme === 'fixed' ? p.fixedZone : p.rollingZone;
}

export function StyleRotationBoard({ initialData }: { initialData: StyleRatioPayload | null }) {
  const [data, setData] = useState<StyleRatioPayload | null>(initialData);
  const [loading, setLoading] = useState(!initialData);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [scheme, setScheme] = useState<Scheme>('fixed');
  const [range, setRange] = useState<RangeKey>('ALL');
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  useEffect(() => {
    if (initialData) return;
    let cancelled = false;
    fetch('/api/style-ratio')
      .then((r) => {
        if (!r.ok) throw new Error(`接口返回 ${r.status}`);
        return r.json() as Promise<StyleRatioPayload>;
      })
      .then((payload) => {
        if (!cancelled) setData(payload);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : '加载失败');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [initialData]);

  const points = data?.points ?? [];
  const latest = points.at(-1) ?? null;

  const rangeDays = RANGE_OPTIONS.find((o) => o.key === range)?.days ?? 99999;
  const sliced = useMemo(
    () => (points.length > rangeDays ? points.slice(-rangeDays) : points),
    [points, rangeDays],
  );

  const selected = useMemo(() => {
    if (!selectedDate) return latest;
    return points.find((p) => p.date === selectedDate) ?? latest;
  }, [points, selectedDate, latest]);

  const selectedIndex = selected ? points.findIndex((p) => p.date === selected.date) : -1;

  // 温度计刻度范围：覆盖全样本，固定阈值 0.30 / 0.70 始终在尺上
  const gauge = useMemo(() => {
    const min = Math.min(0.2, (data?.distribution.min ?? 0.3) - 0.03);
    const max = Math.max(0.8, (data?.distribution.max ?? 0.7) + 0.03);
    const span = max - min;
    const toPct = (v: number) => ((v - min) / span) * 100;
    const low = scheme === 'fixed' ? (data?.fixedThresholds.golden ?? 0.3) : (latest?.q10 ?? 0.344);
    const high = scheme === 'fixed' ? (data?.fixedThresholds.top ?? 0.7) : (latest?.q90 ?? 0.626);
    return {
      min,
      max,
      toPct,
      low,
      high,
      lowPct: toPct(low),
      highPct: toPct(high),
      currentPct: latest ? toPct(latest.ratio) : 0,
    };
  }, [data, latest, scheme]);

  if (loading) {
    return <div className="sr-status">正在加载 2010 年以来的风格比值与历史回溯数据…</div>;
  }
  if (loadError || !data || points.length === 0) {
    return (
      <div className="sr-status is-error">
        {loadError || data?.error || '暂无可用数据'}
        {data?.error ? '（将尝试重新拉取上游）' : ''}
      </div>
    );
  }

  const currentZone = latest ? zoneOf(latest, scheme) : 'balanced';
  const dist = data.distribution;
  const bt = data.backtest;
  const firstYear = points[0].date.slice(0, 4);
  const lastYear = latest?.date.slice(0, 4) ?? firstYear;
  const spanLabel = `${firstYear}–${lastYear}`;
  const spanYears = Number(lastYear) - Number(firstYear) + 1;
  const rowOf = (s: Scheme, z: 'golden' | 'top') =>
    bt.rows.find((r) => r.scheme === s && r.zone === z);

  const fixedLow = rowOf('fixed', 'golden');
  const fixedHigh = rowOf('fixed', 'top');
  const rollingLow = rowOf('rolling250', 'golden');
  const rollingHigh = rowOf('rolling250', 'top');
  const goldenSilenceYears = fixedLow?.lastDate
    ? Number(lastYear) - Number(fixedLow.lastDate.slice(0, 4))
    : 0;

  return (
    <div className="sr-page">
      <section className="sr-hero">
        <div className="sr-hero-top">
          <div>
            <div className="sr-eyebrow">STYLE ROTATION · 风格比值温度计</div>
            <h1 className="sr-title">创业板指 ÷ 中证红利</h1>
            <p className="sr-subtitle">
              用 {spanLabel} 全量日线还原这套温度计：原站固定阈值是否真的有效？低比值「黄金坑」抄底能否跑赢？
            </p>
          </div>
          <div className="sr-source-tag">
            <span>数据区间 {points[0].date} ~ {latest?.date}</span>
            <span>
              {points.length} 个交易日 ·{' '}
              {data.source === 'fresh' ? '实时拉取' : data.source === 'snapshot' ? '本地快照' : '历史快照'}
            </span>
          </div>
        </div>

        <div className="sr-metrics">
          <div className="sr-metric is-primary">
            <span className="sr-metric-label">最新比值</span>
            <strong className="sr-metric-value">{fmt(latest?.ratio, 4)}</strong>
            <span className="sr-metric-note">
              日变化 <b style={{ color: changeColor(latest?.ratioChg) }}>{signed(latest?.ratioChg, 4)}</b>
              {' · '}全样本分位{' '}
              {fmt(latest ? (points.filter((p) => p.ratio <= latest.ratio).length / points.length) * 100 : null, 0, '%')}
            </span>
          </div>
          <div className="sr-metric">
            <span className="sr-metric-label">创业板指</span>
            <strong className="sr-metric-value">{fmt(latest?.gem, 2)}</strong>
            <span className="sr-metric-note">
              当日 <b style={{ color: changeColor(latest?.gemChg) }}>{signed(latest?.gemChg, 2, '%')}</b>
            </span>
          </div>
          <div className="sr-metric">
            <span className="sr-metric-label">中证红利</span>
            <strong className="sr-metric-value">{fmt(latest?.div, 2)}</strong>
            <span className="sr-metric-note">
              当日 <b style={{ color: changeColor(latest?.divChg) }}>{signed(latest?.divChg, 2, '%')}</b>
            </span>
          </div>
          <div className="sr-metric">
            <span className="sr-metric-label">当前区间（{scheme === 'fixed' ? '固定阈值' : '滚动分位'}）</span>
            <strong className={`sr-zone-badge zone-${currentZone}`}>{ZONE_SHORT[currentZone]}</strong>
            <span className="sr-metric-note">
              滚动 250 日分位 {fmt(latest?.percentile, 1, '%')} · 阈值 {fmt(gauge.low, 3)} / {fmt(gauge.high, 3)}
            </span>
          </div>
        </div>
      </section>

      <section className="sr-card">
        <div className="sr-card-head">
          <div>
            <h2 className="sr-card-title">风格温度计</h2>
            <p className="sr-card-desc">
              切换两套口径：原站固定阈值（0.30 / 0.70）与本系统 250 日滚动 10% / 90% 分位（随市场漂移）。
              当前游标停在最新交易日 {latest?.date}。
            </p>
          </div>
          <div className="sr-tabs" role="tablist" aria-label="阈值方案">
            <button
              type="button"
              role="tab"
              aria-selected={scheme === 'fixed'}
              className={scheme === 'fixed' ? 'is-active' : ''}
              onClick={() => setScheme('fixed')}
            >
              原站固定阈值
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={scheme === 'rolling250'}
              className={scheme === 'rolling250' ? 'is-active' : ''}
              onClick={() => setScheme('rolling250')}
            >
              滚动分位阈值
            </button>
          </div>
        </div>

        <div className="sr-gauge-wrap">
          <div className="sr-gauge">
            <div className="sr-gauge-band" style={{ left: '0%', width: `${gauge.lowPct}%`, background: ZONE_COLOR.golden }} />
            <div
              className="sr-gauge-band"
              style={{ left: `${gauge.lowPct}%`, width: `${gauge.highPct - gauge.lowPct}%`, background: ZONE_COLOR.balanced }}
            />
            <div
              className="sr-gauge-band"
              style={{ left: `${gauge.highPct}%`, width: `${100 - gauge.highPct}%`, background: ZONE_COLOR.top }}
            />
            <div className="sr-gauge-tick" style={{ left: `${gauge.lowPct}%` }}>
              <span>{fmt(gauge.low, 3)}</span>
            </div>
            <div className="sr-gauge-tick" style={{ left: `${gauge.highPct}%` }}>
              <span>{fmt(gauge.high, 3)}</span>
            </div>
            <div
              className="sr-gauge-cursor"
              style={{ left: `${Math.max(1, Math.min(99, gauge.currentPct))}%` }}
              title={`${latest?.date} 比值 ${fmt(latest?.ratio, 4)}`}
            >
              <span className="sr-gauge-bubble">{fmt(latest?.ratio, 4)}</span>
            </div>
          </div>
          <div className="sr-gauge-scale">
            <span>{fmt(gauge.min, 2)}</span>
            <span>低比值 · 创业板便宜 / 红利贵</span>
            <span>高比值 · 创业板贵 / 红利便宜</span>
            <span>{fmt(gauge.max, 2)}</span>
          </div>
        </div>

        <div className="sr-gauge-legend">
          <span><i style={{ background: ZONE_COLOR.golden }} />低比值区 ≤ {fmt(gauge.low, 3)}</span>
          <span><i style={{ background: ZONE_COLOR.balanced }} />均衡区 {fmt(gauge.low, 3)} ~ {fmt(gauge.high, 3)}</span>
          <span><i style={{ background: ZONE_COLOR.top }} />高比值区 ≥ {fmt(gauge.high, 3)}</span>
          <span className="sr-gauge-distribution">
            全样本分位：5% {fmt(dist.p5, 3)} · 25% {fmt(dist.p25, 3)} · 中位 {fmt(dist.p50, 3)} · 75% {fmt(dist.p75, 3)} · 95% {fmt(dist.p95, 3)}
          </span>
        </div>
      </section>

      <section className="sr-card">
        <div className="sr-card-head">
          <div>
            <h2 className="sr-card-title">比值走势与区间选择</h2>
            <p className="sr-card-desc">
              阴影为当前口径的低/高比值区；点击曲线任意位置可锁定该交易日，查看当时可见状态与后来真实走势。
            </p>
          </div>
          <div className="sr-tabs" aria-label="时间区间">
            {RANGE_OPTIONS.map((o) => (
              <button
                key={o.key}
                type="button"
                className={range === o.key ? 'is-active' : ''}
                onClick={() => setRange(o.key)}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>
        <RatioChart
          points={sliced}
          scheme={scheme}
          low={gauge.low}
          high={gauge.high}
          selectedDate={selected?.date ?? null}
          hoverIndex={hoverIndex}
          onHover={setHoverIndex}
          onPick={(p) => setSelectedDate(p.date)}
        />
        <div className="sr-chart-hint">
          {hoverIndex != null && sliced[hoverIndex]
            ? (() => {
                const p = sliced[hoverIndex];
                return (
                  <>
                    <strong>{p.date}</strong> · 比值 <strong>{fmt(p.ratio, 4)}</strong> · 滚动分位{' '}
                    <strong>{fmt(p.percentile, 1, '%')}</strong> · {ZONE_TEXT[p.fixedZone]} /{' '}
                    {ZONE_TEXT[p.rollingZone]} · 创业板 {fmt(p.gem, 2)} · 中证红利 {fmt(p.div, 2)}
                  </>
                );
              })()
            : '鼠标悬停查看每日明细，点击锁定回溯日期。红色虚线为当前口径阈值，底色为对应区间。'}
        </div>
      </section>

      <div className="sr-two-col">
        <section className="sr-card">
          <div className="sr-card-head">
            <div>
              <h2 className="sr-card-title">双指数相对走势</h2>
              <p className="sr-card-desc">
                以所选区间首日 = 100 归一化，直观看到创业板指相对中证红利的强弱切换。
              </p>
            </div>
          </div>
          <DualLineChart points={sliced} />
        </section>

        <section className="sr-card">
          <div className="sr-card-head">
            <div>
              <h2 className="sr-card-title">单日回溯：{selected?.date}</h2>
              <p className="sr-card-desc">
                左列只用当天及之前的数据，右列是之后真实发生的 20 / 60 个交易日结果（不是预测）。
              </p>
            </div>
          </div>
          {selected ? (
            <div className="sr-replay">
              <div className="sr-replay-col">
                <h3>那天能看到什么</h3>
                <div className="sr-replay-rows">
                  <div><span>比值</span><strong>{fmt(selected.ratio, 4)}</strong></div>
                  <div><span>固定阈值区间</span><strong className={`sr-inline-zone zone-${selected.fixedZone}`}>{ZONE_SHORT[selected.fixedZone]}</strong></div>
                  <div><span>滚动 250 日分位</span><strong>{fmt(selected.percentile, 1, '%')}</strong></div>
                  <div><span>滚动阈值 10% / 90%</span><strong>{fmt(selected.q10, 3)} / {fmt(selected.q90, 3)}</strong></div>
                  <div><span>滚动分位区间</span><strong className={`sr-inline-zone zone-${selected.rollingZone}`}>{ZONE_SHORT[selected.rollingZone]}</strong></div>
                  <div><span>创业板指 / 中证红利</span><strong>{fmt(selected.gem, 2)} / {fmt(selected.div, 2)}</strong></div>
                </div>
              </div>
              <div className="sr-replay-col">
                <h3>后来真实发生了什么</h3>
                <div className="sr-replay-rows">
                  <div>
                    <span>未来 20 日超额（创业板 − 红利）</span>
                    <strong style={{ color: changeColor(selected.excess20) }}>{signed(selected.excess20, 2, '%')}</strong>
                  </div>
                  <div>
                    <span>未来 60 日超额（创业板 − 红利）</span>
                    <strong style={{ color: changeColor(selected.excess60) }}>{signed(selected.excess60, 2, '%')}</strong>
                  </div>
                  <div className="sr-replay-note">
                    超额为正 = 创业板相对红利跑赢；为负 = 红利相对占优。样本最后 60 个交易日尚无完整未来收益。
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="sr-chart-hint">暂无数据</div>
          )}
        </section>
      </div>

      <section className="sr-card">
        <div className="sr-card-head">
          <div>
            <h2 className="sr-card-title">{spanLabel} 历史回溯：哪些阈值真的有用？</h2>
            <p className="sr-card-desc">
              信号触发只使用截至当日可见的比值，不含未来函数；未来 20 / 60 交易日超额单独统计。
              全样本基准超额：20 日 {signed(bt.baseline20, 2, '%')}，60 日 {signed(bt.baseline60, 2, '%')}。
            </p>
          </div>
        </div>

        <div className="sr-table-scroll">
          <table className="sr-table">
            <thead>
              <tr>
                <th>阈值方案</th>
                <th>区间</th>
                <th>触发次数</th>
                <th>20 日超额均值</th>
                <th>20 日胜率</th>
                <th>60 日超额均值</th>
                <th>60 日胜率</th>
                <th>最后触发</th>
              </tr>
            </thead>
            <tbody>
              {bt.rows.map((r) => (
                <tr key={`${r.scheme}-${r.zone}`}>
                  <td>{r.scheme === 'fixed' ? '原站固定 0.30 / 0.70' : '滚动 250 日 10% / 90%'}</td>
                  <td><span className={`sr-inline-zone zone-${r.zone}`}>{ZONE_SHORT[r.zone]}</span></td>
                  <td className="sr-num">{r.count}</td>
                  <td className="sr-num" style={{ color: changeColor(r.avgExcess20) }}>{signed(r.avgExcess20, 2, '%')}</td>
                  <td className="sr-num">{fmt(r.win20, 0, '%')}</td>
                  <td className="sr-num" style={{ color: changeColor(r.avgExcess60) }}>{signed(r.avgExcess60, 2, '%')}</td>
                  <td className="sr-num">{fmt(r.win60, 0, '%')}</td>
                  <td className="sr-num">{r.lastDate ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="sr-findings">
          <div className="sr-finding is-warn">
            <h3>① 固定 0.30「黄金坑」：只在 2010–2013 有效，此后 {goldenSilenceYears} 年零触发</h3>
            <p>
              共触发 {fixedLow?.count ?? 0} 次，之后 20/60 日超额{' '}
              <b style={{ color: changeColor(fixedLow?.avgExcess20) }}>{signed(fixedLow?.avgExcess20, 2, '%')}</b> /{' '}
              <b style={{ color: changeColor(fixedLow?.avgExcess60) }}>{signed(fixedLow?.avgExcess60, 2, '%')}</b>，
              60 日胜率 {fmt(fixedLow?.win60, 0, '%')}，最后触发 {fixedLow?.lastDate ?? '—'}。
              但这是创业板开板初期红利占优、比值中枢更低的产物；之后指数中枢抬升，
              全样本最低 {fmt(dist.min, 4)} 也只出现在那段时期，固定 0.30 已不能作为当下的可执行买点。
            </p>
          </div>
          <div className="sr-finding is-danger">
            <h3>② 固定 ≥0.70「逃顶区」：全样本持续有效</h3>
            <p>
              触发 {fixedHigh?.count ?? 0} 次，之后创业板相对红利 20 日超额{' '}
              <b style={{ color: changeColor(fixedHigh?.avgExcess20) }}>{signed(fixedHigh?.avgExcess20, 2, '%')}</b>、
              60 日超额{' '}
              <b style={{ color: changeColor(fixedHigh?.avgExcess60) }}>{signed(fixedHigh?.avgExcess60, 2, '%')}</b>，
              60 日胜率 {fmt(fixedHigh?.win60, 0, '%')}（集中在 2021、2026）。高比值是创业板相对退潮的强警示。
            </p>
          </div>
          <div className="sr-finding is-info">
            <h3>③ 滚动分位口径：低比值不再稳定占优，更像趋势动量</h3>
            <p>
              滚动 250 日 10% 低分位区（{rollingLow?.count ?? 0} 次）未来 60 日超额{' '}
              <b style={{ color: changeColor(rollingLow?.avgExcess60) }}>{signed(rollingLow?.avgExcess60, 2, '%')}</b>
              （基准 {signed(bt.baseline60, 2, '%')}）；高分位区（{rollingHigh?.count ?? 0} 次）反而为{' '}
              <b style={{ color: changeColor(rollingHigh?.avgExcess60) }}>{signed(rollingHigh?.avgExcess60, 2, '%')}</b>、
              胜率 {fmt(rollingHigh?.win60, 0, '%')}。按年拆看，低分位区 2011–2015 年均为正、2016–2017 明显转负，
              「低比值抄底」高度依赖时代背景。
            </p>
          </div>
        </div>

        <div className="sr-year-grid">
          <div>
            <h3 className="sr-year-title">固定 ≤0.30 黄金坑按年份 · 60 日超额</h3>
            <div className="sr-year-list">
              {bt.fixedGoldenByYear.length ? bt.fixedGoldenByYear.map((y) => (
                <div key={y.year} className="sr-year-row">
                  <span>{y.year}</span>
                  <span className="sr-year-count">{y.count} 次</span>
                  <strong style={{ color: changeColor(y.avgExcess60) }}>{signed(y.avgExcess60, 1, '%')}</strong>
                </div>
              )) : <div className="sr-chart-hint">无触发年份</div>}
            </div>
          </div>
          <div>
            <h3 className="sr-year-title">低比值区（滚动 10% 分位）按年份 · 60 日超额</h3>
            <div className="sr-year-list">
              {bt.goldenByYear.map((y) => (
                <div key={y.year} className="sr-year-row">
                  <span>{y.year}</span>
                  <span className="sr-year-count">{y.count} 次</span>
                  <strong style={{ color: changeColor(y.avgExcess60) }}>{signed(y.avgExcess60, 1, '%')}</strong>
                </div>
              ))}
            </div>
          </div>
          <div>
            <h3 className="sr-year-title">高比值区（固定 ≥0.70）按年份 · 60 日超额</h3>
            <div className="sr-year-list">
              {bt.topByYear.length ? bt.topByYear.map((y) => (
                <div key={y.year} className="sr-year-row">
                  <span>{y.year}</span>
                  <span className="sr-year-count">{y.count} 次</span>
                  <strong style={{ color: changeColor(y.avgExcess60) }}>{signed(y.avgExcess60, 1, '%')}</strong>
                </div>
              )) : <div className="sr-chart-hint">无触发年份</div>}
            </div>
          </div>
        </div>
      </section>

      <p className="sr-disclaimer">
        数据来源：东方财富 push2his 日线（创业板指 0.399006、中证红利 1.000922，原始收盘价），{points[0].date} 起（创业板指发布首日）；
        本地快照缓存 6 小时，失败自动回退历史快照。以上为公开历史数据的统计回溯，仅供研究参考，不构成投资建议。
      </p>
    </div>
  );
}

/** 比值走势 SVG：区间底色 + 阈值虚线 + 点击选日 */
function RatioChart({
  points,
  scheme,
  low,
  high,
  selectedDate,
  hoverIndex,
  onHover,
  onPick,
}: {
  points: StyleRatioPoint[];
  scheme: Scheme;
  low: number;
  high: number;
  selectedDate: string | null;
  hoverIndex: number | null;
  onHover: (i: number | null) => void;
  onPick: (p: StyleRatioPoint) => void;
}) {
  if (!points.length) return <div className="sr-chart-hint">暂无走势数据</div>;
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const ratios = points.map((p) => p.ratio);
  const rawMin = Math.min(low, ...ratios);
  const rawMax = Math.max(high, ...ratios);
  const margin = (rawMax - rawMin) * 0.08 || 0.05;
  const yMin = Math.max(0, rawMin - margin);
  const yMax = rawMax + margin;

  const x = (i: number) => PAD.left + (i / Math.max(1, points.length - 1)) * innerW;
  const y = (v: number) => PAD.top + (1 - (v - yMin) / (yMax - yMin)) * innerH;

  // 区间底色（按当前口径阈值）
  const band = (from: number, to: number, color: Zone) => {
    const a = Math.max(yMin, Math.min(yMax, from));
    const b = Math.max(yMin, Math.min(yMax, to));
    if (a >= b) return null;
    return (
      <rect
        x={PAD.left}
        y={y(b)}
        width={innerW}
        height={y(a) - y(b)}
        fill={ZONE_COLOR[color]}
        opacity={0.14}
      />
    );
  };

  const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.ratio).toFixed(1)}`).join(' ');
  const area = `${path} L${x(points.length - 1).toFixed(1)},${PAD.top + innerH} L${PAD.left},${PAD.top + innerH} Z`;
  const gridVals = [0, 0.25, 0.5, 0.75, 1].map((t) => yMin + (yMax - yMin) * t);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => points[Math.round(t * (points.length - 1))]);

  const markerIdx = hoverIndex != null && points[hoverIndex]
    ? hoverIndex
    : points.findIndex((p) => p.date === selectedDate);
  const marker = markerIdx >= 0 ? points[markerIdx] : null;

  return (
    <div className="sr-chart">
      <svg viewBox={`0 0 ${W} ${H}`} className="sr-svg" role="img" aria-label="风格比值历史走势">
        <defs>
          <linearGradient id="srRatioFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#92400e" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#92400e" stopOpacity="0.01" />
          </linearGradient>
        </defs>
        {band(yMin, low, 'golden')}
        {band(low, high, 'balanced')}
        {band(high, yMax, 'top')}
        {gridVals.map((v, i) => (
          <g key={i}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} stroke="#e8dcc4" strokeWidth="1" />
            <text x={PAD.left - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#78716c">
              {v.toFixed(3)}
            </text>
          </g>
        ))}
        {[low, high].map((v, i) => (
          <g key={i}>
            <line
              x1={PAD.left}
              x2={W - PAD.right}
              y1={y(v)}
              y2={y(v)}
              stroke={i === 0 ? '#d97706' : '#dc2626'}
              strokeWidth="1.4"
              strokeDasharray="5 4"
            />
            <text x={W - PAD.right + 6} y={y(v) + 4} fontSize="10" fill={i === 0 ? '#d97706' : '#dc2626'}>
              {scheme === 'fixed' ? (i === 0 ? '0.30' : '0.70') : (i === 0 ? 'Q10' : 'Q90')}
            </text>
          </g>
        ))}
        <path d={area} fill="url(#srRatioFill)" />
        <path d={path} fill="none" stroke="#92400e" strokeWidth="2" strokeLinejoin="round" />
        {ticks.map((p, i) => (
          p ? (
            <text key={i} x={x(Math.round(i * (points.length - 1) / 4))} y={H - 8} textAnchor="middle" fontSize="11" fill="#78716c">
              {p.date.slice(0, 7)}
            </text>
          ) : null
        ))}
        {marker && (
          <g>
            <line
              x1={x(markerIdx)}
              x2={x(markerIdx)}
              y1={PAD.top}
              y2={PAD.top + innerH}
              stroke="#78350f"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
            <circle cx={x(markerIdx)} cy={y(marker.ratio)} r="4.5" fill="#92400e" stroke="#fff" strokeWidth="2" />
          </g>
        )}
        {/* 透明命中层：hover + click */}
        <rect
          x={PAD.left}
          y={PAD.top}
          width={innerW}
          height={innerH}
          fill="transparent"
          onMouseMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            const rel = (e.clientX - box.left) / box.width;
            const i = Math.max(0, Math.min(points.length - 1, Math.round(rel * (points.length - 1))));
            onHover(i);
          }}
          onMouseLeave={() => onHover(null)}
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            const rel = (e.clientX - box.left) / box.width;
            const i = Math.max(0, Math.min(points.length - 1, Math.round(rel * (points.length - 1))));
            onPick(points[i]);
          }}
          style={{ cursor: 'crosshair' }}
        />
      </svg>
    </div>
  );
}

/** 双指数归一化对照 SVG */
function DualLineChart({ points }: { points: StyleRatioPoint[] }) {
  if (!points.length) return <div className="sr-chart-hint">暂无走势数据</div>;
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const baseGem = points[0].gem;
  const baseDiv = points[0].div;
  const gemN = points.map((p) => (p.gem / baseGem) * 100);
  const divN = points.map((p) => (p.div / baseDiv) * 100);
  const all = [...gemN, ...divN];
  const yMin = Math.min(...all) * 0.96;
  const yMax = Math.max(...all) * 1.04;
  const x = (i: number) => PAD.left + (i / Math.max(1, points.length - 1)) * innerW;
  const y = (v: number) => PAD.top + (1 - (v - yMin) / (yMax - yMin)) * innerH;
  const line = (arr: number[]) => arr.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const gridVals = [0, 0.25, 0.5, 0.75, 1].map((t) => yMin + (yMax - yMin) * t);

  return (
    <div className="sr-chart">
      <svg viewBox={`0 0 ${W} ${H}`} className="sr-svg" role="img" aria-label="创业板指与中证红利归一化走势">
        {gridVals.map((v, i) => (
          <g key={i}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} stroke="#e8dcc4" strokeWidth="1" />
            <text x={PAD.left - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#78716c">
              {v.toFixed(0)}
            </text>
          </g>
        ))}
        <line x1={PAD.left} x2={W - PAD.right} y1={y(100)} y2={y(100)} stroke="#a8a29e" strokeWidth="1" strokeDasharray="4 4" />
        <path d={line(gemN)} fill="none" stroke="#dc2626" strokeWidth="2" />
        <path d={line(divN)} fill="none" stroke="#0284c7" strokeWidth="2" />
        {[0, 0.25, 0.5, 0.75, 1].map((t, i) => {
          const p = points[Math.round(t * (points.length - 1))];
          return p ? (
            <text key={i} x={x(Math.round(t * (points.length - 1)))} y={H - 8} textAnchor="middle" fontSize="11" fill="#78716c">
              {p.date.slice(0, 7)}
            </text>
          ) : null;
        })}
        <text x={W - PAD.right + 6} y={y(gemN.at(-1) ?? 100) + 4} fontSize="10" fill="#dc2626">创业板</text>
        <text x={W - PAD.right + 6} y={y(divN.at(-1) ?? 100) + 4} fontSize="10" fill="#0284c7">红利</text>
      </svg>
      <div className="sr-chart-legend">
        <span><i style={{ background: '#dc2626' }} />创业板指（{points[0].date} = 100，最新 {fmt(gemN.at(-1), 1)}）</span>
        <span><i style={{ background: '#0284c7' }} />中证红利（{points[0].date} = 100，最新 {fmt(divN.at(-1), 1)}）</span>
      </div>
    </div>
  );
}

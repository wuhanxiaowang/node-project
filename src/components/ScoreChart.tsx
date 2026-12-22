'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { DailyScore } from '@/lib/etf-share/bottom-signal';

interface Props {
  scores: DailyScore[];
  onPickDate: (date: string) => void;
}

/** 分数走势图：X=日期，Y=分数(0-100)，分档色带背景。带时间区间缩放，默认近 1 年。 */

const W = 920;
const H = 260;
const PAD = { left: 44, right: 16, top: 16, bottom: 30 };
const PLOT_W = W - PAD.left - PAD.right;
const PLOT_H = H - PAD.top - PAD.bottom;

const yFor = (score: number) => PAD.top + PLOT_H - (score / 100) * PLOT_H;

const PRESETS = [
  { label: '近3月', days: 60 },
  { label: '近1年', days: 250 },
  { label: '近3年', days: 750 },
  { label: '全部', days: 0 },
];

type DragMode = 'start' | 'end' | 'move';

export function ScoreChart({ scores, onPickDate }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const [range, setRange] = useState<{ start: number; end: number } | null>(null);
  const defaultApplied = useRef(false);
  const brushRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ mode: DragMode; x: number; start: number; end: number } | null>(null);

  const valid = useMemo(() => scores.filter((s) => s.level !== 'insufficient'), [scores]);
  const n = valid.length;

  // 默认近 1 年，只应用一次
  useEffect(() => {
    if (defaultApplied.current || n <= 1) return;
    defaultApplied.current = true;
    const days = PRESETS[1].days;
    if (n - 1 > days) setRange({ start: n - 1 - days, end: n - 1 });
  }, [n]);

  const rawStart = range ? range.start : 0;
  const rawEnd = range ? range.end : Math.max(0, n - 1);
  const viewStart = n === 0 ? 0 : Math.max(0, Math.min(n - 1, Math.min(rawStart, rawEnd)));
  const viewEnd = n === 0 ? 0 : Math.max(viewStart, Math.min(n - 1, Math.max(rawStart, rawEnd)));
  const view = useMemo(() => valid.slice(viewStart, viewEnd + 1), [valid, viewStart, viewEnd]);
  const viewN = view.length;

  const xFor = (i: number) => (viewN <= 1 ? PAD.left + PLOT_W / 2 : PAD.left + (i / (viewN - 1)) * PLOT_W);

  const path = useMemo(() => {
    const step = Math.max(1, Math.ceil(viewN / 700));
    const pts: string[] = [];
    for (let i = 0; i < viewN; i += step) {
      pts.push(`${pts.length ? 'L' : 'M'}${xFor(i).toFixed(1)},${yFor(view[i].score).toFixed(1)}`);
    }
    if (viewN > 1) pts.push(`L${xFor(viewN - 1).toFixed(1)},${yFor(view[viewN - 1].score).toFixed(1)}`);
    return pts.join(' ');
  }, [view, viewN]);

  const labelIdx = useMemo(() => {
    const set = new Set<number>();
    if (viewN === 0) return set;
    const step = Math.max(1, Math.ceil(viewN / 8));
    for (let i = 0; i < viewN; i += step) set.add(i);
    set.add(viewN - 1);
    return set;
  }, [viewN]);

  // 缩略走势（全序列）
  const brushPath = useMemo(() => {
    if (n < 2) return '';
    const step = Math.max(1, Math.ceil(n / 300));
    const pts: string[] = [];
    for (let i = 0; i < n; i += step) {
      pts.push(`${((i / (n - 1)) * 100).toFixed(2)},${(100 - valid[i].score).toFixed(2)}`);
    }
    return pts.join(' ');
  }, [valid, n]);

  const applyRange = (start: number, end: number) => {
    if (n === 0) return;
    const s = Math.max(0, Math.min(n - 1, Math.min(start, end)));
    const e = Math.max(0, Math.min(n - 1, Math.max(start, end)));
    setRange(s === 0 && e === n - 1 ? null : { start: s, end: e });
    setHover(null);
  };
  const applyPreset = (days: number) => {
    if (!days || n <= 1) { setRange(null); setHover(null); return; }
    applyRange(Math.max(0, n - 1 - days), n - 1);
  };
  const activePreset = (() => {
    if (n === 0) return -1;
    if (viewStart === 0 && viewEnd === n - 1) return 0;
    for (const p of PRESETS) {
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
    return Math.round(Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)) * (n - 1));
  };
  const onBrushDown = (e: React.PointerEvent<HTMLDivElement>) => {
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
      const s = Math.max(0, Math.min(n - 1 - span, Math.round(idx - span / 2)));
      applyRange(s, s + span);
      dragRef.current = { mode: 'move', x: e.clientX, start: s, end: s + span };
    }
    brushRef.current.setPointerCapture(e.pointerId);
  };
  const onBrushMove = (e: React.PointerEvent<HTMLDivElement>) => {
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
  const onBrushUp = (e: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current = null;
    if (brushRef.current?.hasPointerCapture(e.pointerId)) brushRef.current.releasePointerCapture(e.pointerId);
  };

  const h = hover != null ? view[hover] : null;
  const strongDays = useMemo(() => view.filter((s) => s.score >= 85).length, [view]);

  return (
    <section className="score-chart">
      <div className="sc-head">
        <div>
          <h3 className="sc-title">分数走势</h3>
          <p className="sc-sub">X 轴日期 · Y 轴分数（0-100）· 当前区间 ≥85 分 {strongDays} 天。点图上任意位置跳转回放。</p>
        </div>
      </div>
      <svg
        className="sc-svg"
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label="每日底部信号分数走势图"
        onMouseMove={(e) => {
          if (!e.currentTarget || viewN === 0) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const x = ((e.clientX - rect.left) / rect.width) * W;
          const i = Math.round(((x - PAD.left) / PLOT_W) * (viewN - 1));
          setHover(Math.max(0, Math.min(viewN - 1, i)));
        }}
        onMouseLeave={() => setHover(null)}
        onClick={() => { if (h) onPickDate(h.date); }}
      >
        <rect x={PAD.left} y={yFor(100)} width={PLOT_W} height={yFor(85) - yFor(100)} fill="#dc2626" opacity="0.08" />
        <rect x={PAD.left} y={yFor(85)} width={PLOT_W} height={yFor(75) - yFor(85)} fill="#d97706" opacity="0.07" />
        <rect x={PAD.left} y={yFor(75)} width={PLOT_W} height={yFor(60) - yFor(75)} fill="#0891b2" opacity="0.06" />
        {[0, 60, 75, 85, 100].map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={W - PAD.right} y1={yFor(v)} y2={yFor(v)} className="chart-grid" />
            <text x={PAD.left - 8} y={yFor(v)} textAnchor="end" dominantBaseline="central" className="chart-axis-label">{v}</text>
          </g>
        ))}
        {Array.from(labelIdx).map((i) => (
          <text key={i} x={xFor(i)} y={H - 8} textAnchor="middle" className="chart-axis-label">{view[i].date}</text>
        ))}
        {path && <path d={path} fill="none" stroke="#7c3aed" strokeWidth="1.8" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
        {h && hover != null && (
          <g>
            <line x1={xFor(hover)} x2={xFor(hover)} y1={PAD.top} y2={PAD.top + PLOT_H} className="chart-crosshair" />
            <circle cx={xFor(hover)} cy={yFor(h.score)} r="4.5" fill="#fff" stroke="#7c3aed" strokeWidth="2" />
          </g>
        )}
      </svg>
      {h && (
        <div className="sc-tooltip">
          {h.date} · 分数 <strong>{h.score}</strong> · {h.close != null ? `收盘 ${h.close.toFixed(1)}` : '-'} · 点击回放
        </div>
      )}

      {/* 时间区间缩放条 */}
      {n > 1 && (
        <div className="share-zoom">
          <div className="share-zoom-head">
            <div className="share-zoom-left">
              <span className="share-zoom-title">时间区间</span>
              <div className="share-zoom-presets" role="group" aria-label="时间区间快捷选择">
                {PRESETS.map((p) => (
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
            <span className="share-zoom-range">{viewN > 0 ? `${view[0].date} ~ ${view[viewN - 1].date}` : '暂无数据'}</span>
          </div>
          <div
            ref={brushRef}
            className="share-brush"
            onPointerDown={onBrushDown}
            onPointerMove={onBrushMove}
            onPointerUp={onBrushUp}
            onPointerCancel={onBrushUp}
            role="presentation"
          >
            <svg className="share-brush-spark" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              {brushPath && <polyline points={brushPath} fill="none" stroke="#7c3aed" strokeWidth="1.2" opacity="0.6" vectorEffect="non-scaling-stroke" />}
            </svg>
            <div className={`share-brush-window${viewStart === 0 && viewEnd === n - 1 ? ' is-full' : ''}`} style={{ left: `${pctOf(viewStart)}%`, width: `${Math.max(0, pctOf(viewEnd) - pctOf(viewStart))}%` }} />
            <div className="share-brush-handle is-start" data-handle="start" style={{ left: `${pctOf(viewStart)}%` }} />
            <div className="share-brush-handle is-end" data-handle="end" style={{ left: `${pctOf(viewEnd)}%` }} />
          </div>
        </div>
      )}
    </section>
  );
}

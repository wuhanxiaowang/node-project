'use client';

import { useMemo, useRef, useState } from 'react';
import type { ReplayInput } from '@/lib/etf-share/replay';
import { replayAt } from '@/lib/etf-share/replay';
import { computeDailyScores, type DailyScore } from '@/lib/etf-share/bottom-signal';
import { computeDailySellScores } from '@/lib/etf-share/sell-signal';
import { ScoreChart } from '@/components/ScoreChart';

interface Props {
  input: ReplayInput;
  indexName: string;
}

/**
 * 历史回放面板：输入日期，看那天的客观状态 + 后来真实发生的走势。
 * 明确不是预测工具：不输出目标价，只展示已发生的事实。
 */

const EXAMPLES = ['2024-08-10', '2023-06-08', '2026-11-25'];

const LEVEL_TEXT: Record<string, string> = {
  strong: '强底部',
  accumulate: '承接区',
  probe: '试仓区',
  neutral: '无明显信号',
  insufficient: '数据不足',
};

const SELL_LEVEL_TEXT: Record<string, string> = {
  strong: '强兑现',
  caution: '高位警戒',
  watch: '观察区',
  neutral: '暂无信号',
  insufficient: '数据不足',
};

export function ReplayPanel({ input, indexName }: Props) {
  const [date, setDate] = useState('2024-08-10');
  const [query, setQuery] = useState('2024-08-10');
  // 默认收起：回放是复盘工具，不是每次进页面都要看
  const [open, setOpen] = useState(false);

  const result = useMemo(() => replayAt(input, query), [input, query]);
  const hasFuture = result?.future.some((f) => f.ret != null) ?? false;
  const dailyScores = useMemo<DailyScore[]>(() => computeDailyScores(input), [input]);
  const dailySellScores = useMemo(() => computeDailySellScores(input), [input]);
  const sellAtDate = useMemo(
    () => dailySellScores.find((s) => s.date === result?.date) ?? null,
    [dailySellScores, result?.date],
  );
  const bodyRef = useRef<HTMLDivElement>(null);

  const pickDate = (d: string) => {
    setDate(d);
    setQuery(d);
    bodyRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <section className={`replay-panel${open ? ' is-open' : ''}`}>
      <button
        type="button"
        className="replay-toggle"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span className="replay-toggle-main">
          <span className="replay-eyebrow">HISTORICAL REPLAY</span>
          <span className="replay-title">历史回放</span>
          <span className="replay-sub">输入日期，看那天能看到什么、后来真实发生了什么（不是预测）</span>
        </span>
        <span className={`replay-chevron${open ? ' is-open' : ''}`} aria-hidden="true" />
      </button>

      {open && (
        <div className="replay-body" ref={bodyRef}>
      <ScoreChart scores={dailyScores} onPickDate={pickDate} />

      <div className="replay-head" style={{ marginTop: 20 }}>
        <form
          className="replay-form"
          onSubmit={(e) => { e.preventDefault(); setQuery(date); }}
        >
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            aria-label="选择回放日期"
          />
          <button type="submit">回放</button>
        </form>
      </div>

      <div className="replay-examples">
        试试：
        {EXAMPLES.map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => { setDate(d); setQuery(d); }}
            className={query === d ? 'is-active' : ''}
          >
            {d}
          </button>
        ))}
      </div>

      {!result ? (
        <div className="replay-empty">该日期无可用数据（需在数据覆盖范围内）。</div>
      ) : (
        <>
          <div className="replay-result-head">
            实际交易日 <strong>{result.date}</strong>（输入 {query} 的前一最近交易日）
            <span className="replay-divider" />
            {indexName}收盘 <strong>{result.close.toFixed(0)}</strong>
          </div>

          <div className="replay-columns">
            <div className="replay-col">
              <h3>那天能看到的状态</h3>
              <div className="replay-rows">
                <div><span>份额分位</span><strong>{result.snapshot.sharePercentile ?? '-'}%</strong></div>
                <div><span>资金成本线</span><strong>{result.snapshot.costLine?.toFixed(0) ?? '-'}</strong></div>
                <div><span>现价相对成本线</span><strong className={result.snapshot.deviation != null && result.snapshot.deviation < 0 ? 'down-text' : 'up-text'}>
                  {result.snapshot.deviation == null ? '-' : `${result.snapshot.deviation > 0 ? '+' : ''}${result.snapshot.deviation.toFixed(1)}%`}
                </strong></div>
                <div><span>近20日背离天数</span><strong>{result.snapshot.divergenceDays} 天</strong></div>
                <div><span>底部信号</span><strong>{result.snapshot.score} / 100 · {LEVEL_TEXT[result.snapshot.level] ?? result.snapshot.level}</strong></div>
                <div><span>卖出风险分</span><strong>{sellAtDate ? `${sellAtDate.score} / 100 · ${SELL_LEVEL_TEXT[sellAtDate.level] ?? sellAtDate.level}` : '-'}</strong></div>
                <div><span>DIF / DEA</span><strong>{result.snapshot.dif?.toFixed(0) ?? '-'} / {result.snapshot.dea?.toFixed(0) ?? '-'}</strong></div>
                <div><span>距250日高点</span><strong>{result.snapshot.drawdown250?.toFixed(0) ?? '-'}%</strong></div>
              </div>
            </div>

            <div className="replay-col">
              <h3>后来真实发生了什么</h3>
              {hasFuture ? (
                <div className="replay-rows">
                  {result.future.map((f) => (
                    <div key={f.label}>
                      <span>{f.label}</span>
                      <strong>
                        {f.ret == null ? '-' : (
                          <>
                            <b className={f.ret >= 0 ? 'up-text' : 'down-text'}>{f.ret >= 0 ? '+' : ''}{f.ret.toFixed(1)}%</b>
                            <em>期间最大回撤 {f.maxDrawdown?.toFixed(0)}% · 最大涨幅 +{f.maxGain?.toFixed(0)}%</em>
                          </>
                        )}
                      </strong>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="replay-empty">该日期之后的数据不足，无法回放后续走势。</div>
              )}
            </div>
          </div>

          <div className="replay-score-track">
            <div className="replay-track-head">
              <h3>分数演进（前后各 10 个交易日）</h3>
              <span>每天只用截至当天的数据计算 · <b>高亮</b>为回放日</span>
            </div>
            <div className="replay-track-bars">
              {result.scoreTrack.map((p) => (
                <div
                  key={p.date}
                  className={`replay-track-item${p.date === result.date ? ' is-target' : ''}`}
                  title={`${p.date} 分数 ${p.score}`}
                >
                  <div className="replay-track-bar-wrap">
                    <div className={`replay-track-bar${p.score >= 85 ? ' is-strong' : p.score >= 60 ? 'is-mid' : ''}`} style={{ height: `${Math.max(2, p.score)}%` }} />
                  </div>
                  <span className="replay-track-score">{p.score}</span>
                  <span className="replay-track-date">{p.date.slice(5)}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="replay-note">
            注意：状态快照严格只用截至该日的数据计算；后续走势是已发生的事实，不参与任何计算。
            分数演进能看到高分持续了多久——底部区域通常连续多日高分，不是一闪而过。
            这里展示的是“当时能不能判断出底部区域”，不是“买了会涨多少”。信号强 ≠ 后面一定涨（试试 2023-06-08）。
            卖出风险分同样只用截至当日的数据计算，用于观察高位资金兑现风险。
            仅供研究参考，不构成投资建议。
          </div>
        </>
      )}
        </div>
      )}
    </section>
  );
}

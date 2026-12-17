'use client';

import { useEffect, useState } from 'react';

/** 连续失败达到这个次数才提示，避免第三方偶发抖动就显示红字吓人 */
const FAIL_NOTICE_THRESHOLD = 3;

/**
 * 行情采集控制器：每 30 秒触发一次「拉东财并落库」，采集完成后回调通知页面重读 /api/quotes。
 * 与展示彻底解耦——本组件只负责采集，不碰展示数据。
 */
export function QuoteCollector({
  intervalMs,
  onCollected,
  label = '采集',
}: {
  intervalMs: number;
  onCollected: () => void;
  label?: string;
}) {
  const [lastCollectAt, setLastCollectAt] = useState(0);
  const [collecting, setCollecting] = useState(false);
  const [consecutiveFailures, setConsecutiveFailures] = useState(0);
  const [remainingMs, setRemainingMs] = useState(intervalMs);

  useEffect(() => {
    let active = true;
    let inFlight = false;

    const collect = async () => {
      if (inFlight) return;
      inFlight = true;
      setCollecting(true);
      setLastCollectAt(Date.now());
      try {
        const response = await fetch('/api/quotes/collect', { cache: 'no-store' });
        const result = await response.json().catch(() => ({ ok: false }));
        if (!active) return;
        if (result.ok) {
          setConsecutiveFailures(0);
          onCollected();
        } else {
          // 单次失败静默重试；累计到阈值才提示第三方持续异常
          setConsecutiveFailures((n) => n + 1);
        }
      } catch {
        if (active) setConsecutiveFailures((n) => n + 1);
      } finally {
        if (active) setCollecting(false);
        inFlight = false;
      }
    };

    // 挂载后立即采集一次，避免首屏库为空时要干等一个周期
    void collect();
    // 采集本身按固定周期触发（不因单次的 finally 而漂移）
    const timer = window.setInterval(() => void collect(), intervalMs);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [intervalMs, onCollected]);

  // 倒计时按 250ms 更新即可，避免 requestAnimationFrame 每帧触发 React 重渲染
  useEffect(() => {
    if (!lastCollectAt) return;
    const tick = () => {
      const next = Math.max(0, lastCollectAt + intervalMs - Date.now());
      setRemainingMs((current) => (Math.abs(current - next) >= 200 ? next : current));
    };
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [lastCollectAt, intervalMs]);

  const radius = 8;
  const circumference = 2 * Math.PI * radius;
  const progress = lastCollectAt ? Math.min(1, Math.max(0, remainingMs / intervalMs)) : 1;
  const seconds = Math.ceil(remainingMs / 1000);
  const persistentlyFailing = consecutiveFailures >= FAIL_NOTICE_THRESHOLD;

  return (
    <span
      className={`quote-collector ${persistentlyFailing ? 'is-failed' : ''}`}
      title={`每 ${intervalMs / 1000} 秒采集行情并落库${persistentlyFailing ? '；连续采集失败，页面显示库内数据' : ''}`}
    >
      <span className={`refresh-ring ${collecting ? 'is-collecting' : ''} ${seconds <= 3 ? 'is-urgent' : ''}`} aria-hidden="true">
        <svg viewBox="0 0 20 20">
          <circle className="refresh-ring-track" cx="10" cy="10" r={radius} />
          <circle
            className="refresh-ring-arc"
            cx="10"
            cy="10"
            r={radius}
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - progress)}
          />
        </svg>
      </span>
      <span className="refresh-seconds">{collecting ? '···' : `${seconds}s`}</span>
      <span className="collector-label">
        {persistentlyFailing ? `采集异常 ${consecutiveFailures}次` : label}
      </span>
    </span>
  );
}

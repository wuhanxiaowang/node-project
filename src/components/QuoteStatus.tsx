'use client';

import { useEffect, useState } from 'react';

/**
 * 行情采集状态框：只读取服务端最近一次采集时间并显示倒计时。
 * 不再由前端触发采集，采集完全由 src/instrumentation.ts 的定时器负责。
 */
export function QuoteStatus({ intervalMs, label = '自动采集' }: { intervalMs: number; label?: string }) {
  const [lastCollectAt, setLastCollectAt] = useState(0);
  const [clockOffset, setClockOffset] = useState(0);
  const [remainingMs, setRemainingMs] = useState(intervalMs);
  const [delayed, setDelayed] = useState(false);

  useEffect(() => {
    let active = true;

    const loadStatus = async () => {
      try {
        const response = await fetch('/api/quotes/status', { cache: 'no-store' });
        if (!response.ok) return;
        const payload = (await response.json()) as { lastCollectedAt: string | null; serverNow: number };
        if (!active) return;
        setClockOffset((payload.serverNow ?? Date.now()) - Date.now());
        if (payload.lastCollectedAt) {
          const time = new Date(payload.lastCollectedAt).getTime();
          if (Number.isFinite(time)) setLastCollectAt(time);
        }
      } catch {
        // 状态读取失败时保留上一帧显示，不打扰用户
      }
    };

    void loadStatus();
    const timer = window.setInterval(() => void loadStatus(), 10_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!lastCollectAt) return;
    const tick = () => {
      const elapsed = Math.max(0, Date.now() + clockOffset - lastCollectAt);
      const next = Math.max(0, intervalMs - (elapsed % intervalMs));
      setRemainingMs((current) => (Math.abs(current - next) >= 200 ? next : current));
      setDelayed(elapsed > intervalMs * 2);
    };
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [lastCollectAt, clockOffset, intervalMs]);

  const radius = 8;
  const circumference = 2 * Math.PI * radius;
  const progress = lastCollectAt ? Math.min(1, Math.max(0, remainingMs / intervalMs)) : 1;
  const seconds = lastCollectAt ? Math.ceil(remainingMs / 1000) : null;

  return (
    <span
      className={`quote-collector ${delayed ? 'is-failed' : ''}`}
      title={`服务端每 ${intervalMs / 1000} 秒自动采集并写入数据库；此处仅显示状态`}
    >
      <span className={`refresh-ring ${seconds != null && seconds <= 3 ? 'is-urgent' : ''}`} aria-hidden="true">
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
      <span className="refresh-seconds">{seconds == null ? '--' : `${seconds}s`}</span>
      <span className="collector-label">{delayed ? '采集延迟' : lastCollectAt ? label : '等待采集'}</span>
    </span>
  );
}

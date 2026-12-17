'use client';

import { useEffect, useState } from 'react';
import type { SchedulerStatus, SchedulerTaskStatus, TaskRunStatus } from '@/lib/scheduler';

const STATUS_META: Record<TaskRunStatus, { label: string; className: string }> = {
  success: { label: '最近成功', className: 'is-success' },
  failed: { label: '最近失败', className: 'is-failed' },
  running: { label: '执行中', className: 'is-running' },
  idle: { label: '等待首次执行', className: 'is-idle' },
};

function formatTime(iso: string | null): string {
  if (!iso) return '--';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '--';
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

function formatCountdown(iso: string | null, now: number): string {
  if (!iso) return '--';
  const target = new Date(iso).getTime();
  if (!Number.isFinite(target)) return '--';
  const diff = Math.max(0, target - now);
  const days = Math.floor(diff / 86_400_000);
  const hours = Math.floor((diff % 86_400_000) / 3_600_000);
  const minutes = Math.floor((diff % 3_600_000) / 60_000);
  const seconds = Math.floor((diff % 60_000) / 1000);
  if (days > 0) return `${days}天 ${hours}小时 ${minutes}分`;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function TaskCard({ task, now }: { task: SchedulerTaskStatus; now: number }) {
  const meta = STATUS_META[task.status];

  return (
    <article className="task-card">
      <div className="task-card-head">
        <div>
          <h2 className="task-card-title">{task.name}</h2>
          <p className="task-card-target">{task.target}</p>
        </div>
        <span className={`task-status ${meta.className}`}>{meta.label}</span>
      </div>

      <div className="task-schedule">
        <span className="task-schedule-label">执行周期</span>
        <strong>{task.scheduleLabel}</strong>
      </div>

      <div className="task-grid">
        <div className="task-metric">
          <span>下次执行</span>
          <strong>{formatTime(task.nextRunAt)}</strong>
          <small>{formatCountdown(task.nextRunAt, now)}</small>
        </div>
        <div className="task-metric">
          <span>最近成功</span>
          <strong>{formatTime(task.lastSuccessAt)}</strong>
          <small>{task.lastCount != null ? `写入 ${task.lastCount} 条` : '暂无记录'}</small>
        </div>
        <div className="task-metric">
          <span>最近失败</span>
          <strong>{formatTime(task.lastFailureAt)}</strong>
          <small>{task.consecutiveFailures > 0 ? `连续失败 ${task.consecutiveFailures} 次` : '无连续失败'}</small>
        </div>
        <div className="task-metric">
          <span>累计结果</span>
          <strong>
            <em className="task-success-count">{task.successCount}</em> 成功 /{' '}
            <em className="task-failure-count">{task.failureCount}</em> 失败
          </strong>
          <small>{task.lastTradeDate ? `最新交易日 ${task.lastTradeDate}` : '本次进程统计'}</small>
        </div>
      </div>

      {task.lastError && <div className="task-error">最近错误：{task.lastError}</div>}
      <p className="task-note">{task.note}</p>
    </article>
  );
}

export function SchedulerBoard() {
  const [status, setStatus] = useState<SchedulerStatus | null>(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const response = await fetch('/api/scheduler/status', { cache: 'no-store' });
        if (!response.ok) return;
        const payload = (await response.json()) as SchedulerStatus;
        if (!active) return;
        setStatus(payload);
        setNow(Date.now());
      } catch {
        // 状态读取失败时保留上一次结果
      }
    };

    void load();
    const statusTimer = window.setInterval(() => void load(), 10_000);
    const clockTimer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      active = false;
      window.clearInterval(statusTimer);
      window.clearInterval(clockTimer);
    };
  }, []);

  return (
    <main>
      <div className="fin-heading">
        <div>
          <span className="fin-eyebrow">SCHEDULED TASKS</span>
          <h1 className="fin-title">定时任务</h1>
          <p className="fin-subtitle">服务端自动采集任务状态 · 时间为北京时间</p>
        </div>
      </div>

      {!status ? (
        <div className="empty-state">正在读取定时任务状态…</div>
      ) : (
        <>
          {!status.schedulerStarted && (
            <div className="task-warning">服务端定时器尚未启动，请重启 Next.js 服务后查看真实状态。</div>
          )}
          <div className="task-grid-list">
            {status.tasks.map((task) => (
              <TaskCard key={task.key} task={task} now={now} />
            ))}
          </div>
          <p className="fin-disclaimer">
            状态为本次服务进程启动以来的运行记录；服务重启后计数会清零，数据库中的数据不会丢失。
          </p>
        </>
      )}
    </main>
  );
}

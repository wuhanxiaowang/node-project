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

function TaskCard({ task }: { task: SchedulerTaskStatus }) {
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

      <div className="task-last-success">最近成功：{formatTime(task.lastSuccessAt)}</div>
    </article>
  );
}

export function SchedulerBoard() {
  const [status, setStatus] = useState<SchedulerStatus | null>(null);

  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const response = await fetch('/api/scheduler/status', { cache: 'no-store' });
        if (!response.ok) return;
        const payload = (await response.json()) as SchedulerStatus;
        if (active) setStatus(payload);
      } catch {
        // 状态读取失败时保留上一次结果
      }
    };

    void load();
    const timer = window.setInterval(() => void load(), 10_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  return (
    <main>
      <div className="fin-heading">
        <div>
          <span className="fin-eyebrow">SCHEDULED TASKS</span>
          <h1 className="fin-title">定时任务</h1>
          <p className="fin-subtitle">服务端自动采集任务状态</p>
        </div>
      </div>

      {!status ? (
        <div className="empty-state">正在读取定时任务状态…</div>
      ) : (
        <>
          {status.mode === 'external' ? (
            <div className="task-warning">
              当前运行在 Serverless 平台（Vercel），进程内没有定时器：定时采集由 Supabase pg_cron 调用接口完成，
              下方「最近成功」取自数据库最近一次写入时间。
            </div>
          ) : (
            !status.schedulerStarted && (
              <div className="task-warning">服务端定时器尚未启动，请重启 Next.js 服务后查看真实状态。</div>
            )
          )}
          <div className="task-grid-list">
            {status.tasks.map((task) => (
              <TaskCard key={task.key} task={task} />
            ))}
          </div>
        </>
      )}
    </main>
  );
}

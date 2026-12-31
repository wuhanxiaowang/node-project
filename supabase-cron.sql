-- ============================================================================
-- Vercel 部署专用：Supabase pg_cron + pg_net 定时调用采集接口
--
-- 用法：Supabase Dashboard → 左侧 SQL Editor → New query → 粘贴 → 把下面两处占位符
--       替换成你的真实值 → Run
--   1) 你的Vercel域名  ：不带末尾斜杠，例如 https://node-project-abc123.vercel.app
--   2) 你的CRON_SECRET ：与 Vercel 项目环境变量 CRON_SECRET 保持一致
--
-- 说明：
-- - pg_cron 运行在数据库里，时区通常是 UTC；北京时间 16:05 = UTC 08:05
-- - pg_net 只负责发起请求，不等待 Vercel 函数执行完；超时时间设 55 秒，给采集留足时间
-- - 重复执行本脚本不会产生重复任务（同名任务会先被删除再重建）
-- ============================================================================

-- 1) 启用扩展（也可以在 Dashboard → Database → Extensions 里手动勾选 pg_cron、pg_net）
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- 2) 行情采集：每分钟一次（对应原来进程内定时器的 60 秒周期）
do $$
begin
  if exists (select 1 from cron.job where jobname = 'collect-quotes') then
    perform cron.unschedule('collect-quotes');
  end if;
end $$;

select cron.schedule(
  'collect-quotes',
  '* * * * *',
  $job$
  select net.http_get(
    url := 'https://你的Vercel域名/api/quotes/collect',
    headers := jsonb_build_object('x-cron-secret', '你的CRON_SECRET'),
    timeout_milliseconds := 55000
  );
  $job$
);

-- 3) ETF 份额采集：每天北京时间 16:05（UTC 08:05）一次
do $$
begin
  if exists (select 1 from cron.job where jobname = 'collect-etf-share') then
    perform cron.unschedule('collect-etf-share');
  end if;
end $$;

select cron.schedule(
  'collect-etf-share',
  '5 8 * * *',
  $job$
  select net.http_get(
    url := 'https://你的Vercel域名/api/etf-share/collect',
    headers := jsonb_build_object('x-cron-secret', '你的CRON_SECRET'),
    timeout_milliseconds := 55000
  );
  $job$
);

-- ============================================================================
-- 验证与排查
-- ============================================================================

-- 已注册的任务（应看到 collect-quotes 与 collect-etf-share 两条）
select jobid, jobname, schedule, active from cron.job order by jobid;

-- 最近的 cron 执行记录（每分钟一条，看是否成功触发；job_run_details 没有 jobname 列，需 join cron.job）
select j.jobname, d.status, d.start_time, d.end_time, d.return_message
from cron.job_run_details d
left join cron.job j on j.jobid = d.jobid
order by d.start_time desc
limit 10;

-- pg_net 最近发出的 HTTP 请求及响应状态（看 Vercel 函数返回 200 还是 401）
select id, status_code, content::text as body, created
from net._http_response
order by created desc
limit 10;

-- 如果 status_code = 401：说明 Vercel 上的 CRON_SECRET 与 SQL 里的占位符不一致
-- 如果 status_code = 500：采集上游失败，看 body 里的 error（也可直接浏览器打开 /tasks 查看状态）
-- 如果 job_run_details 里 status = failed：多半是占位符没替换，或 pg_net 没启用

-- 不再需要时删除任务：
-- select cron.unschedule('collect-quotes');
-- select cron.unschedule('collect-etf-share');

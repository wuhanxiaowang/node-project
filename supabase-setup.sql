-- ETF 份额追踪建表脚本
-- 用法：Supabase Dashboard → 左侧 SQL Editor → New query → 粘贴本文件内容 → Run

create table if not exists public.etf_share (
  code          text              not null,
  name          text              not null,
  category      text              not null,
  share         double precision  not null,
  trade_date    text              not null,
  collected_at  text              not null,
  primary key (code, trade_date)
);

create index if not exists idx_etf_share_trade_date on public.etf_share (trade_date);

-- 开启行级安全；服务端 Secret key 会绕过 RLS，仍可正常读写
alter table public.etf_share enable row level security;

-- 验证：应返回空表结构，无报错
select code, name, category, share, trade_date from public.etf_share limit 1;

-- ============================================
-- 行情快照表：10 个指数/ETF/个股，每个标的一行，拉到实时数据就覆盖写入
-- 前端读此表，东财接口挂掉时仍有持久化数据兜底
-- ============================================
create table if not exists public.quote_snapshot (
  code            text             primary key,   -- 东方财富 secid，如 1.000001
  name            text             not null,
  price           double precision not null,
  change          double precision not null,
  change_percent  double precision not null,
  decimals        integer          not null,
  show_on_home    boolean          not null,
  updated_at      text             not null,      -- 行情时间（ISO）
  synced_at       text             not null       -- 最近一次写库时间（ISO）
);

alter table public.quote_snapshot enable row level security;

-- 验证：应返回空表结构，无报错
select code, name, price, change_percent, synced_at from public.quote_snapshot limit 1;

-- ============================================
-- ETF 历史份额一次性查询函数（RPC）
-- 背景：PostgREST 单次响应最多 1000 行，3195 条历史需要分页；
--      这个函数在数据库内部完成查询，一次 HTTP 请求即可返回全部数据。
-- 注意：不写 SECURITY DEFINER，沿用调用者权限；服务端 Secret key 可正常读取。
-- ============================================
create or replace function public.get_etf_share_history(since_date text)
returns table (
  code       text,
  name       text,
  category   text,
  share      double precision,
  trade_date text
)
language sql
stable
as $$
  select code, name, category, share, trade_date
  from public.etf_share
  where trade_date >= since_date
  order by trade_date, code;
$$;

-- 验证：应返回记录，无报错
select * from public.get_etf_share_history('2024-09-24') limit 5;

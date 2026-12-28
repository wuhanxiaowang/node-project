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

-- ============================================
-- 菜谱模块：recipes / categories / meal_plans
-- 服务端 Secret key 绕过 RLS，不建策略即可读写
-- meal_plans.recipe_id 外键级联：删菜谱时同步清掉关联餐单，
-- 也让 supabase-js 的嵌套查询（recipe:recipes(...)）可用
-- ============================================

create table if not exists public.recipes (
  id          bigint      generated always as identity primary key,
  title       text        not null,
  description text,
  ingredients jsonb       not null default '[]'::jsonb,
  steps       jsonb       not null default '[]'::jsonb,
  image_path  text,
  prep_time   int                  default 0,
  cook_time   int                  default 0,
  servings    int                  default 1,
  difficulty  text                 default 'medium' check (difficulty in ('easy', 'medium', 'hard')),
  category    text,
  sort_order  int        not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists idx_recipes_category on public.recipes (category);
create index if not exists idx_recipes_created_at on public.recipes (created_at desc);
create index if not exists idx_recipes_sort_order on public.recipes (sort_order desc, created_at desc);

create table if not exists public.categories (
  id         bigint      generated always as identity primary key,
  name       text        not null unique,
  sort_order int                  default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.meal_plans (
  id         bigint      generated always as identity primary key,
  plan_date  date        not null,
  meal_type  text        not null check (meal_type in ('breakfast', 'lunch', 'dinner')),
  recipe_id  bigint      not null references public.recipes (id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists idx_meal_plans_date on public.meal_plans (plan_date);

alter table public.recipes enable row level security;
alter table public.categories enable row level security;
alter table public.meal_plans enable row level security;

-- 验证：应返回空表结构，无报错
select id, title, category from public.recipes limit 1;

-- 菜谱分类默认数据（幂等：已存在的同名分类不会被覆盖，可放心重复执行）
insert into public.categories (name, sort_order) values
  ('家常菜', 1),
  ('快手菜', 2),
  ('早餐', 3),
  ('汤羹', 4),
  ('主食', 5),
  ('凉菜', 6),
  ('川菜', 7),
  ('粤菜', 8),
  ('海鲜', 9),
  ('素食', 10),
  ('甜品烘焙', 11),
  ('饮品', 12)
on conflict (name) do nothing;

-- ============================================
-- 迁移：给已有 recipes 表新增排序分值字段（分值越大越靠前）
-- 已在 Supabase SQL Editor 执行过可重复运行，不会覆盖已有分值
-- ============================================
alter table public.recipes
  add column if not exists sort_order int not null default 0;

create index if not exists idx_recipes_sort_order
  on public.recipes (sort_order desc, created_at desc);

-- 验证：应返回 id, title, sort_order
select id, title, sort_order
from public.recipes
order by sort_order desc, created_at desc
limit 5;

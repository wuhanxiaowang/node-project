# 部署指南

本项目是前后端一体的 Next.js 应用。生产运行时部署的是 **standalone 产物**（`.next/standalone/server.js`），它是一个可独立启动的 Node 服务，前端页面和 API 路由都在同一个进程里。

> 说明：你提到的「ipanel」我按国内常用的 **1Panel** 来写；如果你指的是 Imbra 的 **iPanel**，见第 4 节。

## 0. 部署前需要知道的事

| 项目 | 值 / 说明 |
| --- | --- |
| 服务端 Node 版本 | 最低 20.9，推荐 22 LTS（与本机 Dockerfile 一致） |
| 应用端口 | 默认 `3000`，用环境变量 `PORT` 覆盖 |
| 监听地址 | `HOSTNAME=0.0.0.0`（面板/容器部署时建议显式设置） |
| 数据库 | 接入后在环境变量里配 `DATABASE_URL`，不要写死在代码里 |
| 域名 | 国内服务器需备案；云厂商安全组 + 系统防火墙都要放行端口 |
| 健康检查 | `GET /api/health`，多线程自检 `GET /api/demo` |

## 1. 通用构建步骤（三种方式都要先做）

在服务器（或本地构建后上传产物）执行：

```bash
cd /path/to/node-project
npm install
npm run build:standalone
```

`build:standalone` 除了执行 `next build`，还会把 `.next/static`（以及将来的 `public/`）复制进 `.next/standalone`。**这一步不能省**，否则线上页面样式和脚本会 404。

先在服务器上跑起来验证一次：

```bash
PORT=3000 npm run start:standalone
# 另开一个终端
curl http://127.0.0.1:3000/api/health
curl http://127.0.0.1:3000/api/demo
```

Windows 本地验证端口写法：`$env:PORT=3000; npm run start:standalone`。

如果在 Windows 本地构建后上传到 Linux，要保证两边 Node 版本一致，并且上传的是整个 `.next/standalone` 目录（不是只传 `.next`）。

---

## 2. 宝塔面板部署

1. **装环境**：软件商店 → 安装「Node.js 版本管理器」→ 安装 Node.js 22 → 进入 网站 → Node 项目，把命令行 Node 版本设为 v22。再确认 Nginx 已安装。
2. **传代码**：文件 → `/www/wwwroot/`，上传源码压缩包并解压到 `/www/wwwroot/node-project`。不要上传 `node_modules`、`.next`、`.env.local`。
3. **构建**：终端执行：

   ```bash
   cd /www/wwwroot/node-project
   npm install
   npm run build:standalone
   ```

4. **添加 Node 项目**：网站 → Node 项目 → 添加 Node 项目，按下面填：

   | 配置项 | 值 |
   | --- | --- |
   | 项目名称 | `node-project` |
   | 项目路径 | `/www/wwwroot/node-project` |
   | 启动文件 | `.next/standalone/server.js` |
   | 启动命令 | 留空 |
   | 端口 | `3000` |
   | Node 版本 | v22 |
   | 环境变量 | `PORT=3000`、`HOSTNAME=0.0.0.0`、后续加 `DATABASE_URL=...`（面板支持的话在此填，否则写入 `.env` 并确认 Next 启动时会加载） |

   备选方案（宝塔官方文档的通用写法，需保留 `node_modules`）：启动文件填 `node_modules/next/dist/bin/next`，启动命令填 `start -p 3000`。这种方式不依赖 standalone，但产物更大。

5. **外网访问**：提交后宝塔会用 PM2 守护进程。两种二选一：

   - **外网映射**：Node 项目列表 → 设置 → 外网映射 → 开启，外网端口填 `80`/`443`，内网端口填 `3000`。
   - **Nginx 反向代理**（更推荐，便于配 SSL）：先「网站 → 添加站点」绑定域名，再进站点设置 → 反向代理 → 添加，目标 URL 填 `http://127.0.0.1:3000`；最后在 SSL 选项卡申请证书并开启强制 HTTPS。

6. **放行端口**：云服务器安全组 + 宝塔「安全」页面都放行 `3000`（若走 80/443 则放行 80/443）。

构建时如果内存不足，改用：

```bash
NODE_OPTIONS="--max-old-space-size=4096" npm run build:standalone
```

---

## 3. 1Panel 部署（推测你说的 ipanel 是它）

1. **传代码**：把源码放到 `/opt/node-project`（可用 1Panel 文件管理上传 zip 解压，或 `git clone`）。同样不要带 `node_modules`。
2. **先构建**：在 1Panel 终端或 SSH 里执行第 1 节的通用构建命令。
3. **创建运行环境**：网站 → 运行环境 → 创建运行环境 → 类型 Node.js：

   | 配置项 | 值 |
   | --- | --- |
   | 名称 | `node-project` |
   | 项目目录 | `/opt/node-project` |
   | 版本 | Node.js 22 |
   | 启动命令 | 自定义模式：`npm run start:standalone`（已构建好时）；想每次重启自动构建则填 `npm install && npm run build:standalone && npm run start:standalone` |
   | 端口映射 | 主机端口 `3001` → 容器端口 `3000` |
   | 环境变量 | `PORT=3000`、`HOSTNAME=0.0.0.0`、`DATABASE_URL=...` |
   | 容器名称 | 默认即可；后面若数据库也用 1Panel 容器，要记下它 |

4. **验证**：运行环境状态显示「已启动」后，看日志无报错，然后 `curl http://服务器IP:3001/api/health`。
5. **绑定域名**：网站 → 创建网站 → 反向代理 → 代理地址填 `http://127.0.0.1:3001` → 绑定域名 → 在网站配置里开启 HTTPS/SSL。若直接用 IP 访问，记得安全组放行 `3001`。
6. **数据库在容器里时**：`DATABASE_URL` 的主机名要写数据库的**容器名称**（如 `1Panel-mysql-xxxx`），不能写 `localhost`，因为运行环境是独立容器。

更新代码后在面板点「重启」运行环境；若启动命令里带了构建步骤，会自动拉新代码并重新构建。

---

## 4. 如果你说的是 Imbra iPanel

官方流程是：左侧 **Websites → Add Website → Node.js** → 选域名和 Web node → Node.js Configuration 里先保持默认 → Finish Setup。

然后：

1. **Home → Upload files** 上传源码 zip 并解压到网站主目录（不要传 `node_modules`）。
2. **Node.js 选项卡** → 选择 Node.js 版本 22 → Startup file 填启动文件 → 点 **Auto-configure** → **Apply**，等待检测依赖、安装依赖、构建、启动四项全部打勾，状态变为 Running。
3. 密码、API Key、`DATABASE_URL` 等放进 **Environment & secrets**；排错用 **View logs → Application log**。代码更新后点 **Restart**，若 `package.json` 变了先点 **Install dependencies**。

iPanel 的自动构建流程不保证产出 standalone。最稳妥的做法是：本地先执行 `npm run build:standalone`，把整个项目目录（含 `.next/standalone`）上传，Startup file 填 `.next/standalone/server.js`。

---

## 5. 裸云服务器部署（systemd + Nginx）

以下以 Ubuntu/Debian 为例，CentOS 把 `apt` 换成 `dnf/yum`、Nginx 服务名保持 `nginx`。

**① 安装 Node 22**（用 nvm，避免系统源版本过旧）：

```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
source ~/.bashrc
nvm install 22
node -v
which node   # 记下这个绝对路径，systemd 里要用
```

**② 放置代码并构建**：

```bash
sudo useradd -r -s /usr/sbin/nologin nodeapp
sudo mkdir -p /opt/node-project
sudo chown -R nodeapp:nodeapp /opt/node-project
cd /opt/node-project
# git clone <仓库地址> .   或上传源码到这里
sudo -u nodeapp npm install
sudo -u nodeapp npm run build:standalone
```

**③ 环境变量文件**（不要放进代码仓库）：

```bash
sudo tee /etc/node-project.env >/dev/null <<'EOF'
PORT=3000
HOSTNAME=0.0.0.0
DATABASE_URL=你的连接串
EOF
sudo chmod 600 /etc/node-project.env
```

**④ systemd 服务**（把 `ExecStart` 里的 node 路径换成上面 `which node` 的结果）：

```bash
sudo tee /etc/systemd/system/node-project.service >/dev/null <<'EOF'
[Unit]
Description=node-project (Next.js standalone)
After=network.target

[Service]
Type=simple
User=nodeapp
Group=nodeapp
WorkingDirectory=/opt/node-project
EnvironmentFile=/etc/node-project.env
ExecStart=/home/nodeapp/.nvm/versions/node/v22.20.0/bin/node .next/standalone/server.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now node-project
sudo systemctl status node-project
curl http://127.0.0.1:3000/api/health
```

**⑤ Nginx 反向代理 + HTTPS**：

```bash
sudo apt install -y nginx certbot python3-certbot-nginx
sudo tee /etc/nginx/sites-available/node-project >/dev/null <<'EOF'
server {
    listen 80;
    server_name your.domain.com;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
    }
}
EOF
sudo ln -sf /etc/nginx/sites-available/node-project /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d your.domain.com
```

**不想用 systemd，用 PM2 也可以：**

```bash
sudo npm i -g pm2
PORT=3000 HOSTNAME=0.0.0.0 DATABASE_URL=你的连接串 \
  pm2 start .next/standalone/server.js --name node-project
pm2 save
pm2 startup   # 按提示复制生成的命令再执行一次，实现开机自启
```

---

## 6. Docker 部署（可选）

项目根目录已带 Dockerfile，构建的是 standalone 产物：

```bash
docker build -t node-project .
docker run -d --name node-project -p 3000:3000 \
  -e PORT=3000 -e HOSTNAME=0.0.0.0 \
  -e DATABASE_URL=你的连接串 \
  node-project
```

在 1Panel 里也可以用「运行环境」容器挂载项目目录后执行同样的构建/启动命令；宝塔则直接用上面的 Node 项目方式即可。

---

## 7. 更新部署

1. 更新源码（git pull 或重新上传）。
2. 若 `package.json` 有变化，先 `npm install`。
3. 重新 `npm run build:standalone`。
4. 重启服务：宝塔面板点重启 / 1Panel 点重启运行环境 / systemd 用 `sudo systemctl restart node-project` / PM2 用 `pm2 restart node-project` / Docker 用 `docker restart node-project`。

注意：不要在服务运行中删除 `.next`，否则正在请求的资源会 404。

### ETF 份额追踪（Supabase 数据库）

`/etf-share` 页面追踪 9 只核心宽基 ETF（7 只沪市 + 2 只创业板）的每日份额，数据存在 **Supabase（免费 PostgreSQL 云库）**。数据存在云端，不再有本地 `.db` 文件——重新构建、换服务器、容器重建都不会丢失历史。

#### 第一步：创建 Supabase 项目并建表

1. 打开 https://supabase.com ，免费注册并新建一个 Project（选免费套餐即可，区域建议选离你近的，如 Singapore）。
2. 进入项目 → 左侧 **SQL Editor** → 新建查询，粘贴下面建表语句并执行：

```sql
create table if not exists public.etf_share (
  code          text        not null,
  name          text        not null,
  category      text        not null,
  share         double precision not null,
  trade_date    text        not null,
  collected_at  text        not null,
  primary key (code, trade_date)
);

create index if not exists idx_etf_share_trade_date on public.etf_share (trade_date);

-- 开启行级安全，但 service_role 密钥会绕过 RLS，服务端可正常读写
alter table public.etf_share enable row level security;
```

`primary key (code, trade_date)` 保证同一天同一只 ETF 只有一条记录，重复采集会覆盖（upsert）。

#### 建议同时创建 RPC 查询函数（一次请求取完整历史）

Supabase 的 REST 接口单次最多返回 1000 行，而完整历史已超过 3 万行。为了把首次加载从多次分页查询降到 **一次请求**，在同一个 SQL Editor 继续执行：

```sql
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
```

> 这个脚本也已包含在 `supabase-setup.sql` 末尾。函数不写 `SECURITY DEFINER`，沿用调用者权限；服务端 Secret key 可正常读取。函数不存在时代码会自动回退到分页查询，页面不会报错。

#### 第二步：拿到两个凭证

**项目地址**：打开项目 → 点 **Connect** 按钮 → 弹窗里显示 `https://xxxx.supabase.co`，复制。

**服务端密钥**：左侧栏底部 **Project Settings**（齿轮）→ **API Keys**，里面有几类 key：

| 界面名称 | 样子 | 是否使用 |
|----------|------|----------|
| Publishable key | `sb_publishable_...` | ❌ 权限低，不要用 |
| **Secret key** | `sb_secret_...` | ✅ **推荐，用这个** |
| anon key（旧） | `eyJ...` 长串 | ❌ 不要用 |
| service_role key（旧） | `eyJ...` 长串 | ✅ 兼容，但推荐上面的新版 |

对应关系：

| 用途 | 环境变量名 | 取值 |
|------|-----------|------|
| 项目地址 | `SUPABASE_URL` | `https://xxxx.supabase.co` |
| 服务端密钥 | `SUPABASE_SECRET_KEY` | `sb_secret_...`（新版） |
| 或（旧版兼容） | `SUPABASE_SERVICE_ROLE_KEY` | `eyJ...` 开头的 service_role JWT |

> 新版 Dashboard 已没有单独的 Settings → API 页面，密钥统一在 **Settings → API Keys**。代码对新旧密钥都兼容，二选一填即可。
>
> ⚠️ Secret key / service_role 拥有管理员权限、绕过 RLS，**只能放服务端环境变量**，绝不能提交到 Git、绝不能写进前端代码，也不要加 `NEXT_PUBLIC_` 前缀。旧 JWT 版官方计划 2027 年初弃用，优先用 `sb_secret_...`。

#### 第三步：配置环境变量

- **本地开发**：在项目根目录建 `.env.local`（已被 gitignore），填入：

```
SUPABASE_URL=https://xxxx.supabase.co
SUPABASE_SECRET_KEY=sb_secret_xxxxxxxx
# 若用旧版 JWT service_role key，改成填这一行：
# SUPABASE_SERVICE_ROLE_KEY=eyJhbGciOi...
```

- **线上 1Panel**：运行环境 → 环境变量，添加同名两项。若用 Docker/systemd，同样通过环境变量注入。

配好后重启服务，访问 `/etf-share`，点「立即采集」应返回 `采集成功：9 只 ETF`。

#### 定时任务

采集通过 HTTP 接口触发，不需要宿主机装 Node：

```
GET http://127.0.0.1:<主机端口>/api/etf-share/collect
```

`<主机端口>` 是 1Panel 运行环境的端口映射（比如 `3001`）。

**1Panel 计划任务**（推荐）：系统 → 计划任务 → Shell 脚本，Cron 填 `0 16 * * 1-5`（交易日 16:00），脚本：

```bash
curl -s "http://127.0.0.1:3001/api/etf-share/collect"
```

**宝塔/裸服务器 cron（可选，作为进程定时器的外部兜底）**：
```
5 16 * * 1-5 curl -s "http://127.0.0.1:3001/api/etf-share/collect" >> /var/log/etf-collect.log 2>&1
```

当前版本已由 Next.js 进程内定时器在**每天北京时间 16:05**自动采集 ETF 份额，正常情况下无需再配 cron。

**本地开发**可直接跑脚本（需先配 `.env.local`，脚本会读环境变量）：

```bash
npm run etf:collect
```

#### 回补历史份额

**沪市 ETF（51/58 开头）**：可通过上交所官方接口 `query.sse.com.cn` 按任意历史交易日查询份额，脚本默认 3 并发回补：

```bash
node --env-file=.env.local scripts/backfill-etf-share.mjs 2542
```

`2542` 约对应 2020-01-01 至今；只补近 3 个月传 `90` 即可。

**行业主题 6 只**：同一个脚本加 `--sector` 参数即可回补（512480 半导体、512690 白酒、512660 军工、515880 通信、512170 医疗、515790 光伏）：

```bash
node --env-file=.env.local scripts/backfill-etf-share.mjs 2542 --sector
```

**深市 ETF（159 开头）**：深交所没有按单日查询的接口，但可以用官方「基金规模」日频 xlsx 导出按日期区间回补。窗口过大时导出可能漏日期，因此脚本按 60 天分段拉取：

```bash
node --env-file=.env.local scripts/backfill-etf-share-szse.mjs 2020-01-01 2026-12-17
```

当前深市只回补 `159915`、`159977` 两只创业板 ETF；`159919` 未纳入追踪。导出文件的「基金规模(份)」单位是份，脚本会除以 `1e8` 转成亿份后入库。

回补会按 `(code, trade_date)` upsert，与每日采集的数据自动去重覆盖，可安全重复执行。深市 T 日数据以 T+1 早间版本为准，重复回补可修正当日初始值。

**回补 2015–2019 年更早历史**：`backfill-etf-share.mjs` 已支持 `--start` / `--end` 指定闭区间（不加则用原来的「近 N 天」）：

```bash
node --env-file=.env.local scripts/backfill-etf-share.mjs --start 2015-01-01 --end 2019-12-31
node --env-file=.env.local scripts/backfill-etf-share.mjs --start 2015-01-01 --end 2019-12-31 --sector
node --env-file=.env.local scripts/backfill-etf-share-szse.mjs 2015-01-01 2019-12-31
```

当前各数据源的最早日期：上交所历史份额日报实测最早到 **2012-01-04**（2010–2011 返回 0 行，无公开日频份额源）；已回补 2012-01-04 ~ 2014-12-31，各 ETF 起点为 510050 2012-01-04、510300 2012-05-28、510310 2013-03-25、510500 2013-03-15、512100 2016-11-04（上市日）；深交所「基金规模」报表最早到 2016-12-23，故 159915 的 2011–2016 年份额无源可补；159977 自 2019-09-26（上市日）；行业 ETF 按各自上市日。价格侧（`src/lib/index-history/index.ts` 与 `src/lib/etf-price/index.ts` 的 `BEG`）已放开到 2010-01-01、`DATALEN = 5000`，新浪日 K 沪深主要指数覆盖 2010 年至今；宽基页 `HISTORY_DAYS = 6200`（自然日）覆盖 2012 年至今全部份额。

如需重现 2012–2014 沪市份额回补：

```bash
node --env-file=.env.local scripts/backfill-etf-share.mjs --start 2012-01-01 --end 2014-12-31
```

### 行业主题看板（/sector-share）

菜单「行业主题」对应 `/sector-share`，每个方向只选一只 ETF：半导体 512480、白酒 512690、军工 512660、通信 515880、医疗 512170、光伏 515790。份额与宽基共用 `etf_share` 表，但按 `scope=sector` 隔离读取（见 `/api/etf-share/history?days=4500&scope=sector`）；价格走新浪 ETF 日 K，快照落在 `data/etf-price-{code}.json`（不入库）。

- 每日 16:05 的定时任务同时采集宽基与行业份额：宽基走东财，行业走上交所官方接口，避免东财偶发不可达导致行业数据停更。
- 行业 ETF 存在份额折算（价格腰斩、份额同步放大），页面在画图与算信号前会按 `src/lib/sector-share/normalize.ts` 复权，避免把折算日误判成强底部信号。

### 风格轮动（/style-rotation）

菜单「风格轮动」对应 `/style-rotation`，跟踪「创业板指 ÷ 中证红利」比值温度计，并提供 2010-06-01（创业板指发布首日）至今的历史回溯。数据走东财 `push2his`（`0.399006` / `1.000922`，因为新浪中证红利日线只到 2019-01），本地快照 `data/style-ratio-snapshot-v2.json`，服务启动预热；接口 `/api/style-ratio`。页面并列展示原站固定阈值 0.30 / 0.70 与滚动 250 日 10% / 90% 分位，并给出 20 / 60 日相对超额回测。
- 底部信号卡会同时显示该行业的历史回测；若回测未跑赢基准或样本不足，会明确提示“信号仅供参考，不建议据此加仓”。

注意：
1. 首次部署后先手动访问一次 `/api/etf-share/collect`，宽基接口正常时返回 `count:9`，东财不可达时可能只返回行业的 `count:6`（行业数据不受影响）
2. `@supabase/supabase-js` 是纯 JS 依赖，没有 native 模块编译问题，构建/部署不再有 `better-sqlite3` 的坑
3. 免费套餐有用量额度（数据库 500MB、每月 5GB 流量），每日 9 条记录远用不完

### 行情采集与展示解耦

首页/大金融的 10 个行情标的（指数、ETF、个股）已改为**服务端定时采集 + 前端只读展示**：

- **采集**：Next.js 服务启动时由 `src/instrumentation.ts` 注册定时器，每 60 秒拉东方财富并 upsert 写入 `quote_snapshot` 表；每天北京时间 16:05 自动采集 ETF 份额。前端不再触发采集。
- **展示**：`GET /api/quotes` 只从 `quote_snapshot` 表读取，**不再请求第三方**。前端每 60 秒重读该接口刷新显示。
- **状态**：`GET /api/quotes/status` 返回最近一次采集时间；页面右上角只显示倒计时和采集状态。

好处：东财偶发故障或限流时，页面仍显示库里最后一次成功的数据；无论打开多少页面、多少用户访问，都只有服务端一个采集源，不会放大第三方请求。

`quote_snapshot` 表已在 `supabase-setup.sql` 中定义（需先在 SQL Editor 执行建表）。东财拉取失败时服务端日志输出 `[scheduler] 行情采集 失败`，但页面保持上一次成功的数据。

> 采集周期 60 秒（可在 `src/lib/scheduler/index.ts` 的 `QUOTE_INTERVAL_MS` 调整）。前端展示轮询周期在 `Dashboard.tsx` / `FinanceBoard.tsx` 的 `REFRESH_MS` 同步调整。ETF 每日采集时间在同一文件的 `ETF_COLLECT_HOUR` / `ETF_COLLECT_MINUTE` 调整，按北京时间计算。
> 手动补采仍可访问 `GET /api/quotes/collect` 和 `GET /api/etf-share/collect`。
> 如果以后部署多个服务实例，需要把定时器换成外部 cron 或独立 Worker，并加数据库锁避免重复采集。

菜单「定时任务」对应页面 `/tasks`，数据来自 `GET /api/scheduler/status`，简洁展示每个任务的执行周期和最近一次采集是否成功。该状态保存在服务进程内存中，重启服务后状态会重置，但数据库数据不会丢失。

---

## 7.x 菜谱模块与图片存储（Supabase Storage）

菜单「菜谱 /recipes」「餐饮规划 /meal-plan」来自 food-web 迁移：菜谱分类/食材/步骤存 Supabase 表 `recipes`、`categories`、`meal_plans`（建表与默认分类见 `supabase-setup.sql` 末尾，幂等可重复执行）。

图片存在 **Supabase Storage 公开 bucket `recipe-images`**（不在本地 `data/uploads`，部署/重建不会丢）：

- bucket 需提前建好（Dashboard → Storage → New bucket，Public 打开；或脚本 `scripts/migrate-uploads.mjs` 会自动确保存在）
- 环境变量：`SUPABASE_STORAGE_BUCKET=recipe-images`（不配则默认 `recipe-images`）
- 上传接口 `POST /api/upload` 直接返回 Storage 公开 URL，写入 `recipes.image_path` / `steps[].imagePath`；删除/换图时 `src/lib/upload` 会解析 URL 并删除 bucket 内对象
- 上传前在前端压缩（`src/lib/image-compress.ts`）：长边缩到 ≤1600px、转 WebP 质量 0.82，手机原图几 MB 通常压到 100~300KB；GIF 保留原图，压缩失败自动回退原文件
- 旧的 `/api/uploads/<file>` 本地图片仍兼容：路由会先找 `data/uploads/`，找不到则 302 到 Storage 同名对象
- 从旧本地存储迁移：把 `data/uploads/` 拷回项目根目录后执行（先加 `--dry-run` 预览）：

```bash
node --env-file=.env.local scripts/migrate-uploads.mjs --dry-run
node --env-file=.env.local scripts/migrate-uploads.mjs
```

- 免费额度（Free 计划）：1 GB 存储、每月 5 GB 出站 + 5 GB CDN 缓存出站、单文件最大 50 MB；图片多或要绑自定义域名时可换 Cloudflare R2（10 GB 存储、出站免费），只需改 `src/lib/upload/index.ts`。

---

## 8. 常见问题

| 现象 | 原因与处理 |
| --- | --- |
| `'next' 不是内部或外部命令` / `next: command not found` | 没装依赖；在服务器执行 `npm install` |
| 页面能开但样式、JS 全 404 | 漏拷静态资源；改用 `npm run build:standalone` |
| 构建报内存不足 | `NODE_OPTIONS="--max-old-space-size=4096" npm run build:standalone` |
| 浏览器打不开 `IP:3000` | 云厂商安全组、系统防火墙、面板安全页面三处都要放行 |
| 本地 `.env.local` 生效，线上不生效 | 面板/PM2/systemd/Docker 里显式配置环境变量；不要把密钥写进代码 |
| `Worker 找不到脚本` | 保留源码里的 `src/workers/`，且必须用 `build:standalone` 构建（配置中已把该目录纳入产物追踪） |
| 1Panel 里连不上数据库 | 容器网络中 `localhost` 指向容器自身；用数据库容器名作为 host |
| EACCES 权限错误 | 项目目录属主改成运行服务的用户，如 `chown -R nodeapp:nodeapp /opt/node-project` |

## 9. 上线前检查清单

- [ ] `curl http://127.0.0.1:3000/api/health` 返回 `status: ok`
- [ ] `curl http://127.0.0.1:3000/api/demo` 返回 `sum: 15`（多线程可用）
- [ ] 域名 HTTPS 可访问，HTTP 自动跳转 HTTPS
- [ ] `DATABASE_URL` 等敏感信息只存在于环境变量中
- [ ] 云安全组只开放必要端口（80/443，调试期可临时开 3000）
- [ ] 服务已配置开机自启（systemd / PM2 / 面板守护 / Docker restart policy）

---

## 10. Vercel 部署（GitHub 一套，Serverless 模式）

本项目维护两套部署，代码各自独立演进：

| | Gitee 一套（`E:\nodeProject`） | GitHub 一套（本仓库 / `E:\nodeProject-vercel`） |
| --- | --- | --- |
| 代码远端 | Gitee `node-demo.git` | GitHub `node-project.git` |
| 部署方式 | 自有服务器 / 宝塔 / 1Panel / Docker / 本地 | Vercel Hobby（免费版） |
| 定时采集 | `instrumentation.ts` 进程内定时器 | Supabase `pg_cron` + `pg_net` 调接口 |
| 快照缓存 | 本地 `data/*.json` | Supabase Storage 私有 bucket `app-snapshots` |
| 图片上传 | `/api/upload` 服务端中转 | 小图同上，>3.5MB 走签名直传 Storage |

Vercel 环境已自动做了以下适配（代码用 `process.env.VERCEL` 判断，Gitee 一套完全不受影响）：

1. **定时器**：`src/instrumentation.ts` 在 Vercel 下直接 `return`，不启动进程内定时器、不做启动预热（Serverless 无常驻进程，定时器不生效）。
2. **采集接口鉴权**：`/api/quotes/collect`、`/api/etf-share/collect` 配置 `CRON_SECRET` 后，外部调用必须带 `x-cron-secret`（或 `Authorization: Bearer`）；浏览器页面上的「立即采集」按钮是同源请求，直接放行。
3. **函数超时**：所有需要回源第三方或写库的接口/页面都导出 `maxDuration = 60`（Vercel Hobby 上限 60 秒）。
4. **JSON 快照**：`src/lib/snapshot-store.ts` 在 Vercel 下把指数历史 / ETF 价格 / 风格比值快照存到 Supabase Storage 私有 bucket `app-snapshots`（首次写入自动创建），不再依赖会被丢弃的本地磁盘；快照过期或缺失时自动回源重算。自有服务器 / Docker 下仍写本地 `data/`，行为与原来一致。
5. **图片上传**：新增 `POST /api/upload/sign` 返回 Supabase Storage 签名上传地址；`src/lib/upload-client.ts` 在压缩后仍 >3.5MB（例如未压缩的 GIF）时让浏览器 PUT 直传 Storage，绕开 Vercel 函数 4.5MB 请求体上限；直传失败且 ≤4MB 回退 `/api/upload`。
6. **`/tasks` 状态页**：Vercel 下 `mode = external`，不再提示「定时器未启动」，而是展示「最近成功」= 数据库里 `quote_snapshot.synced_at` / `etf_share.collected_at` 的最大值。

### 10.1 前置准备

1. Vercel 已用 GitHub 账号登录，能访问 `wuhanxiaowang/node-project` 仓库。
2. Supabase 项目已执行过 `supabase-setup.sql`（建表）。
3. 本地准备一个随机密钥作为 `CRON_SECRET`（例如 `openssl rand -hex 24` 或随便一串 32 位字符）。

### 10.2 导入项目并配置环境变量

Vercel Dashboard → Add New → Project → Import `wuhanxiaowang/node-project`，**不要改 Root Directory / Build Command**，在 Environment Variables 里填：

| 变量 | 值 | 说明 |
| --- | --- | --- |
| `SUPABASE_URL` | `https://xxxx.supabase.co` | 必填 |
| `SUPABASE_SECRET_KEY` | `sb_secret_...` | 必填（或旧版 `SUPABASE_SERVICE_ROLE_KEY`） |
| `SUPABASE_STORAGE_BUCKET` | `recipe-images` | 菜谱图片公开 bucket |
| `SUPABASE_SNAPSHOT_BUCKET` | `app-snapshots` | 快照私有 bucket，可不填（默认即此值） |
| `CRON_SECRET` | 你生成的随机串 | 必填，并与下一步 SQL 里一致 |

Node.js Version 选 **22.x**。区域（Region）建议选离 Supabase 最近的节点（如 Supabase 在新加坡/Tokyo 就选 `sin1`/`hnd1`），能减少数据库与 Storage 往返延迟。

> 不需要配置 `DATABASE_URL`（已废弃的 SQLite）；也不需要 `PORT` / `HOSTNAME`（Vercel 自动处理）。

### 10.3 部署并配置定时采集（pg_cron）

1. 点 Deploy，等待构建完成，记下生产域名（形如 `https://node-project-xxxx.vercel.app`），可先访问 `/api/health` 确认返回 `{"status":"ok"}`。
2. 打开 `supabase-cron.sql`，把里面的 `你的Vercel域名`、`你的CRON_SECRET` 全部替换成真实值。
3. Supabase Dashboard → SQL Editor → 粘贴执行（重复执行安全，会先删同名任务再建）。
4. 验证：SQL Editor 里执行文件末尾的 `select ... from cron.job`（应有 `collect-quotes` 与 `collect-etf-share` 两条），等 1~2 分钟后执行 `select jobname, status, start_time from cron.job_run_details order by start_time desc limit 10` 看是否成功；再打开 `https://你的域名/tasks`，「行情采集」最近成功时间应在每分钟内更新。

也可以手动测一次采集（应返回 `{"ok":true,...}`）：

```bash
curl -H "x-cron-secret: 你的CRON_SECRET" https://你的域名/api/quotes/collect
curl -H "x-cron-secret: 你的CRON_SECRET" https://你的域名/api/etf-share/collect
# 不带密钥应为 401
```

> pg_cron 运行在数据库里，时区为 UTC：`* * * * *` 每分钟一次；`5 8 * * *` = 北京时间 16:05 每天一次。若想调整时间，改成「目标北京时间 - 8 小时」对应的 UTC 时间即可。

### 10.4 已知差异与注意点

| 项 | 说明 |
| --- | --- |
| 冷启动 | Serverless 实例闲置后会回收，首次访问需冷启动 + 拉快照（几百毫秒~几秒），之后命中 Supabase Storage 快照，不会每次都打上游 |
| 采集延迟 | `pg_net` 是异步发请求，触发时刻与实际写入可能相差 1~5 秒；采集接口内部 10 秒内重复调用会复用上次成功结果 |
| 第一次访问指数/风格比值页 | Storage 里还没有快照，会实时回源新浪/东财并写入 Storage，可能比平时慢几秒；之后 6 小时内直接读快照 |
| AIHOT 榜单代理 | `src/proxy.ts` 里单个上游请求超时 20 秒，若 Vercel 函数默认超时更短可能偶发 504，刷新即可；长期不可用可考虑改成流式转发 |
| 手动「立即采集」 | 浏览器同源请求会被放行，所以公网任何人都能点到页面按钮触发采集（与原项目无登录鉴权一致）；`x-cron-secret` 阻止的是外部脚本直接刷接口 |
| `SUPABASE_STORAGE_BUCKET` 的 CORS | 图片直传只在大文件时触发；若浏览器报 CORS，可在 Supabase Dashboard → Storage → Configuration → CORS 允许你的 Vercel 域名（或先用 <3.5MB 的图绕过） |
| 同源两套代码 | 修复 bug / 新功能需要在 Gitee 与 GitHub 两边各提交一次；只影响 Vercel 的改动（快照存储、上传直传等）用 `process.env.VERCEL` 或独立文件隔离，合并到 Gitee 一套也不会破坏原有部署 |

# 钻石账本 · Diamond Journal

一个记录游戏钻石收入、脚本跑法和开支的多用户账本。记录每天的真实产出，比较哪种跑法更值得继续用。

**在线地址：** <https://diamond.qudao188.cn>

**新手请先看：** [钻石账本使用教程](使用教程.md)（登录、记账、跑法分析、后台管理、常见问题）。

## 界面预览

| 今日记录 | 跑法分析 |
| --- | --- |
| ![今日记录](docs/screenshots/today.png) | ![跑法分析](docs/screenshots/methods.png) |

| 钻石记录 | 后台管理 |
| --- | --- |
| ![钻石记录](docs/screenshots/records.png) | ![后台管理](docs/screenshots/admin.png) |

<img src="docs/screenshots/mobile-today.png" alt="手机端今日记录" width="320">

## 功能

- **今日记录**：在同一页填写日期、钻石数量、跑法、开支、备注；实时预览本笔估值和净收益。
- **钻石记录**：按关键词、跑法、月份筛选，支持日期/新增/开支排序、分页、编辑、删除。
- **跑法分析**：按「均钻 / 总钻 / 次数」排行；标出均钻最高、总钻最多的跑法；改名会同步更新该用户的所有历史记录，可把一种跑法合并到另一种。
- **我的账本**：昵称、历史累计钻石、每 100 钻的估值、修改密码；所有统计按最新设置重新计算。
- **后台管理**：用户概览与搜索、查看用户详情、调整角色、停用/启用、重置密码（一次性临时密码）、解锁账号、删除用户、审计日志。
- **账号安全**：每个账号的钻石记录相互隔离；密码使用 PBKDF2-SHA256 加盐哈希；随机会话 ID 只通过 HttpOnly/Secure/SameSite=Lax Cookie 传输；登录失败限流与临时锁定；写操作校验同源；管理员重置密码后强制用户修改临时密码。
- **PWA**：手机可「添加到主屏幕」，带响应式布局和底部导航。
- 零前端框架、零构建步骤，静态资源由 Worker 直接提供。

## 技术架构

```text
浏览器 PWA (www/)
        │  fetch /api/*
        ▼
Cloudflare Worker (worker/index.js) ── 静态资源绑定 ASSETS (www/)
        │  D1 binding DB
        ▼
Cloudflare D1（SQLite）
```

- 运行时：Node.js 24（本机） / Cloudflare Workers
- 数据库：Cloudflare D1，迁移文件在 `migrations/`
- 前端：原生 HTML + CSS + ES Modules（`www/`）
- 测试：Node 内置测试运行器 + 真实的 Worker `fetch` 处理函数（`tests/app-server.mjs` 用 `node:sqlite` 模拟 D1）

## 目录结构

```text
diamond-tracker/
├─ wrangler.jsonc            Worker、静态资源、D1 绑定、自定义域名
├─ package.json              脚本与 wrangler 开发依赖
├─ migrations/
│  └─ 0001_init.sql          users / sessions / settings / records / audit_logs / rate_limits
├─ worker/
│  ├─ index.js               Worker 入口：API 路由、权限、会话、统计、静态资源回退
│  └─ lib.js                 密码哈希、校验、纯函数统计辅助
├─ scripts/
│  └─ create-admin.mjs       远程 D1 一键创建/重置管理员，打印一次性临时密码
├─ tests/
│  ├─ app-server.mjs         本地 Node HTTP 测试服务器（真实 Worker + SQLite 模拟 D1）
│  └─ api.test.mjs           API、权限、统计、后台管理回归测试
└─ www/
   ├─ index.html             PWA 外壳
   ├─ app.js                 单页应用（hash 路由）
   ├─ app.css                设计系统、响应式与动效
   ├─ favicon.svg / manifest.webmanifest
```

## 本地运行与测试

要求 Node.js 24+（内置 `node:sqlite`）。

```powershell
npm install                 # 安装 wrangler 用于真实 Cloudflare 开发/部署
npm test                    # API 测试；不需要网络、不需要 Cloudflare 登录
npm run check               # JS 语法检查
node tests/app-server.mjs   # 不依赖 wrangler 的本地预览：http://127.0.0.1:8799
```

`node tests/app-server.mjs` 首次运行会在 `tests/.tmp/` 创建本地 SQLite 并写入测试管理员 `admin / AdminPass123`；也支持 `ADMIN_USERNAME`、`ADMIN_PASSWORD`、`PORT` 环境变量。它只用于本地预览，数据不在生产环境。

标准 Cloudflare 本地开发流程（需要 `wrangler login`）：

```powershell
npx wrangler d1 migrations apply DB --local
npm run dev
```

> 如果 Windows 中文用户名/中文临时目录导致 `workerd` 报 `SQLITE_CANTOPEN`，可直接用 `node tests/app-server.mjs` 预览，或把 `TMP`、`TEMP` 指向纯 ASCII 目录后再试 wrangler。本机曾遇到该问题；Node 测试服务器不受影响。

## 部署到 Cloudflare

本项目已部署在账号 `1193100555@qq.com` 的 Cloudflare 账户下：

| 项目 | 值 |
| --- | --- |
| Worker | `diamond-tracker` |
| 生产地址 | <https://diamond.qudao188.cn>（自定义域名，由 Worker 自动管理证书） |
| D1 数据库 | `diamond-tracker-db-20261227` |
| D1 ID | `40420472-ceb9-4b08-8252-794909c2e47a` |

日常发布新版本：

```powershell
npm run deploy
```

它会自动上传 `www/` 静态资源并发布 Worker。**不需要重新构建 APK，也不需要 GitHub Actions。**

首次在别的账号部署：

```powershell
npx wrangler login
npx wrangler d1 create diamond-tracker-db
# 把新数据库的 database_id 填进 wrangler.jsonc，并按需修改 routes 中的自定义域名
npm run db:migrate:remote
$env:WRANGLER_CLI = "node_modules/wrangler/bin/wrangler.js"
node scripts/create-admin.mjs --username admin --nickname 站长
npm run deploy
```

- 数据库迁移：`npm run db:migrate:remote`
- 创建管理员（随机临时密码，首次登录强制修改）：`npm run create-admin -- --username admin --nickname 站长`
- 重置已有管理员：`npm run create-admin -- --username admin --reset`

如果使用 `workers.dev` 域名，当前配置里的自定义域名 `routes` 会让 Worker 不再发布 `workers.dev` 地址；要在国内网络稳定访问，建议保留已绑定的自定义域名。

## 修改后如何同步到 GitHub

仓库：<https://github.com/qq1193100555/-> （分支 `main`）。v2 的代码根目录就是本 `diamond-tracker` 文件夹，不是 `www/` 子目录。

### 方法 A：用 Git（推荐）

```powershell
git clone https://github.com/qq1193100555/-.git diamond-account-book
# 将本 diamond-tracker 里的项目文件复制进 diamond-account-book（覆盖旧文件）
cd diamond-account-book
git add -A
git commit -m "升级为钻石账本 v2：多用户同步、跑法分析、后台管理"
git push origin main
```

### 方法 B：直接更新已下载的本文件夹

```powershell
cd diamond-tracker
git init
git remote add origin https://github.com/qq1193100555/-.git
git add -A
git commit -m "升级为钻石账本 v2"
git branch -M main
git push -u origin main --force
```

`--force` 会覆盖远端 `main` 历史；只有在确认不带 `--force` 推送被拒绝（远端已有不同提交）时才使用。

### 方法 C：GitHub 网页

1. 打开自己的仓库，点进目标文件 → 右上角铅笔图标编辑 → 粘贴新内容 → 提交。
2. 新文件用 **Add file → Create new file**，文件名里可直接写目录，如 `worker/index.js`。
3. v2 不再使用 Capacitor，请删除仓库里遗留的 `capacitor.config.json`、`.github/workflows/build.yml` 和旧 `www/index.html`；重新上传本 `www/` 的全部文件。
4. 也可以从 **Actions** 页面查看历史构建记录，但 v2 的正确部署入口是本机 `npm run deploy`。

> GitHub 仓库是公开的，但数据库不在仓库里；线上数据只存在 Cloudflare D1。

## 数据与权限说明

- 金额/估值计算使用整数分或高精度舍入，显示为两位小数；每条记录的钻石数和开支单独保存，钻石估值与净收益按当前每 100 钻估值实时重算。
- 跑法是用户维度的字符串标签；改名同步更新该用户所有历史记录。合并到已存在的跑法名时，Records 全部归并到目标跑法。
- 管理员可查看所有用户的记录统计与部分明细、管理账号并查看操作审计；普通用户只能访问自己的账本和管理员公开的运营设置（如每 100 钻估值默认值）。
- 保持管理员账号安全：`create-admin` 打印的临时密码只显示一次；首次登录必须设置自己的新密码。

## 版本

- **v2（当前）**：从单文件本地 HTML 升级为完整多用户记账 PWA；Cloudflare Workers + D1；账号/会话/后台；跑法排行与合并。
- **v1**：Capacitor 包装的单文件 HTML 原型（仓库历史中保留了早期提交；APK 构建流程在 v2 起退役）。

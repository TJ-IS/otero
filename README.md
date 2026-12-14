# Otero

面向 **AIS Senior Scholars' Basket of Journals**（信息系统协会资深学者推荐期刊，共 11 本）的文献收录与全文管理系统。数据模型仿 Zotero EAV；元数据存 **PostgreSQL**；PDF 与全文资产存 **本地磁盘** 或 **Cloudflare R2**（S3 兼容 API）；全文解析走 [MinerU](https://mineru.net)；Web 端支持浏览、检索、仪表盘、作者图谱与钱包编辑鉴权。

## 收录期刊

通过 `src/services/journalWhitelist.js` 对入库文献做**虚拟分类**：原始 `publicationTitle` 永不改写；不在白名单（或缺省）的条目在查询时归入「待归档」。

| #   | 期刊                                               |
| --- | -------------------------------------------------- |
| 1   | MIS Quarterly                                      |
| 2   | Information Systems Research                       |
| 3   | Journal of Management Information Systems          |
| 4   | Journal of the Association for Information Systems |
| 5   | Information Systems Journal                        |
| 6   | European Journal of Information Systems            |
| 7   | Information and Organization                       |
| 8   | Decision Support Systems                           |
| 9   | Journal of Information Technology                  |
| 10  | The Journal of Strategic Information Systems       |
| 11  | Information & Management                           |

## 功能特性

- **EAV 题录**：`items` + `itemData` + `itemDataValues`，适配多种条目类型。
- **PDF 导入**：抽取内嵌元数据与首页文本，再按 DOI / arXiv / ISBN 向 CrossRef、arXiv、OpenLibrary 补全。
- **对象存储**：`STORAGE_TYPE=filesystem` 或 `s3`（Cloudflare R2 / 任意 S3 兼容端点）。
- **MinerU 全文**：PDF → Markdown + 图片；批量提交、配额感知、429 退避、后台 Worker 轮询落盘。
- **期刊筛选 / 全文阅读 / 任务日志**：按期刊浏览；Markdown 渲染；MinerU 队列状态与失败重试。
- **仪表盘**：概览、期刊、时间线、DOI 覆盖、入库与全文统计。
- **作者图谱**：合作网络与作者详情页。
- **Merkle 完整性**：文献集合 Merkle 根查询、存在性证明与重建。
- **LLM 能力**：题录校准、字段抽取、条目对话（OpenAI 兼容 API）。
- **导出**：BibTeX / RIS。
- **编辑鉴权**：以太坊钱包签名登录；白名单地址可写，其余只读。
- **Docker**：单镜像运行 Next.js 与 Go API，启动时由 Node 脚本执行迁移和 seed，数据库自备（PostgreSQL 18）。

## 技术栈

| 层   | 技术                                                                           |
| ---- | ------------------------------------------------------------------------------ |
| 后端 | Go 1.26 完整 API，Node.js ≥ 22 用于数据库迁移、seed 与一次性运维脚本           |
| 前端 | Next.js 15 + React 19 + OneMoreThink Liquid Glass，Recharts / d3-force / KaTeX |
| 数据 | PostgreSQL 18，对象存储 filesystem 或 Cloudflare R2                            |
| 外部 | MinerU、DeepSeek/OpenAI 兼容 LLM、CrossRef / arXiv / OpenLibrary               |

## 目录结构

```
data/                 运行时数据（gitignored）
  storage/            STORAGE_TYPE=filesystem 时的 PDF / 全文
src/
  db/                 schema、migrate、seed（容器启动时由 Node 执行）
  models/             Node 数据模型参考实现
  repositories/       Node SQL 参考实现
  services/           旧 Node 业务参考实现；运行期由 Go 原生实现承接
  api/                Express 参考路由；生产容器不启动 Node API
  cli/                commander CLI
  config.js           .env + 默认值（DATABASE_URL 必填）
server/               Go API（Open API、工作台、导入、LLM、全文、Admin）
web-mui/              Next.js + Liquid Glass 文献站与工作台
scripts/              parity、smoke、批量导入与维护脚本
docs/                 设计参考与部署文档
deps/zotero/          Zotero 参考源码（submodule）
Dockerfile / docker-compose.yml / docker-entrypoint.sh
```

根目录另有若干一次性运维脚本（`import_all.mjs`、`enrich_all.mjs`、`extract_all.mjs` 等），路径与并发写死在脚本内，按需改后使用。

## 环境变量

复制 `.env.example` 为 `.env`。完整键名以 `.env.example` 和 Go 的
`server/internal/config/config.go` 为准，常用项：

```env
# PostgreSQL 18（必填，唯一数据库配置入口）
DATABASE_URL=postgresql://otero:otero-secret-change-me@127.0.0.1:5432/otero

# 对象存储：filesystem | s3（R2 等）
STORAGE_TYPE=s3
S3_ENDPOINT=<ACCOUNT_ID>.r2.cloudflarestorage.com
S3_PORT=443
S3_USE_SSL=true
S3_ACCESS_KEY=
S3_SECRET_KEY=
S3_BUCKET=otero-pdfs
S3_REGION=auto
S3_CREATE_BUCKET=false

# MinerU
OTERO_MINERU_TOKEN=
# OTERO_MINERU_TOKEN_2=          # extra keys; rotate on 429 / quota
# OTERO_MINERU_TOKENS=tokA,tokB  # or a comma-separated pool
OTERO_MINERU_MODEL=vlm
OTERO_MINERU_POLL_MS=15000
OTERO_MINERU_MAX_CONCURRENT=3
OTERO_MINERU_BATCH_SIZE=200

# LLM（校准 / 抽取 / 对话）
OPENAI_API_KEY=
OPENAI_BASE_URL=https://api.deepseek.com/v1
OPENAI_MODEL=deepseek-v4-flash

# 钱包编辑白名单（逗号分隔）与 JWT
OTERO_EDITOR_WHITELIST=0x...
OTERO_AUTH_SECRET=change-me-in-production

# 服务监听（本地开发）
OTERO_PORT=3000
OTERO_HOST=127.0.0.1
```

> `.env` 已在 `.gitignore` 中，勿提交真实密钥。R2 请使用 **S3 API 端点**（`*.r2.cloudflarestorage.com`），不要用公共自定义域名。

## Go 与 Liquid Glass

Go 后端和 Next.js 提供统一的双语文献站与管理台。公共页面、文献库、仪表盘和管理页面共用 OneMoreThink Liquid Glass 控件、导航、主题与语言切换。Go 提供 API。Next.js 负责页面渲染，数据库迁移和 seed 由 Node 脚本执行。启动方式见 [`web-mui/README.md`](web-mui/README.md)，组件清单见 [013](plans/013-liquid-glass-migration.md)。

Go 与 Next.js 启动后可用冒烟脚本验证同源入口（`/health`、Open API、双语页面、404、重定向与 SEO）：

```bash
npm run smoke -- --base http://127.0.0.1:3100
```

CI 会运行 Node 测试、Go 的 test/vet/build、PostgreSQL 18 上的 Go 集成与 parity、前端 lint、组件检查、类型检查与构建、
Docker 镜像构建，以及这条冒烟链路。逐字节契约任务需要配置
`OTERO_CONTRACT_DATABASE_URL`、`OTERO_CONTRACT_ADMIN_TOKEN` 和
`OTERO_CONTRACT_AUTH_SECRET` 后才会执行。

## 安装与运行

### 本地开发

```bash
# 先准备你自己的 PostgreSQL 18，并在 .env 中填好 DATABASE_URL
cp .env.example .env
npm install
npm --prefix web-mui ci
npm run migrate                 # 应用 schema.postgres.sql
npm run seed                    # itemTypes / fields / creatorTypes（幂等）
```

随后按 [`web-mui/README.md`](web-mui/README.md) 启动 Go API 与 Next.js 前端。
Node 只在迁移和 seed 时运行；Next.js 是唯一 Web 入口，`/api`、`/.well-known`
和 `/health` 由 Next 同源代理到 Go。

测试：`DATABASE_URL=... npm test`（不会 TRUNCATE 业务表）。

### Docker（一键）

```bash
# 根目录准备好 .env（含 DATABASE_URL、S3/R2、MinerU、AUTH 等；数据库由你自备）
docker compose up -d --build
# 宿主访问 http://localhost:4321 （映射容器 3000）
```

`./data` 挂载到容器 `/app/data`（含可选 `storage/`，不含数据库）。入口脚本会先
`migrate` + `seed`，再启动 Go API 和 Next.js；对外只暴露 Next 的 `3000`
端口。任一进程退出时容器会整体退出，交由 compose 重启。

### 生产部署（Docker 镜像）

服务器只需 Docker Engine + Docker Compose，**不需要 Node.js、不需要 clone 源码或在本地构建**，但需要**自备一个可访问的 PostgreSQL 18**（schema v6，应用启动时自动迁移），连接方式由 `.env` 的 `DATABASE_URL` 提供。GitHub Actions 会把多架构镜像（`linux/amd64` + `linux/arm64`）推送到 Docker Hub 的 `sitdownkevin/otero`；服务器按自身架构自动拉取。

```bash
mkdir -p /opt/otero && cd /opt/otero
curl -fsSLO https://raw.githubusercontent.com/TJ-IS/otero/main/docker-compose.prod.yml
curl -fsSL https://raw.githubusercontent.com/TJ-IS/otero/main/.env.prod.example -o .env
chmod 600 .env
# 编辑 .env：至少填写 DATABASE_URL、OTERO_AUTH_SECRET 及各项外部服务密钥
docker compose -f docker-compose.prod.yml up -d
```

- 数据库：不在 compose 内，由 `.env` 的 `DATABASE_URL` 指向你自备的 PostgreSQL（同机可用 `host.docker.internal`）。
- 数据卷：`./data` 用于 filesystem 存储与运行时数据（不含数据库）。
- 迁移：入口脚本在容器启动时自动执行 `migrate` + `seed`，无需手动操作。
- 升级：`docker compose -f docker-compose.prod.yml pull && docker compose -f docker-compose.prod.yml up -d`。
- 回滚：在 `.env` 中把 `OTERO_IMAGE_TAG` 固定/改回具体版本（如 `1.2.3` 或 `sha-<短 SHA>`；git tag `v1.2.3` 对应的镜像标签是 `1.2.3`）后重新 `pull` + `up -d`。

完整步骤（首次部署、升级、备份、回滚注意事项）见 [`docs/deploy.md`](docs/deploy.md)。

## 使用方式

### CLI

```bash
npm run cli -- import path/to/a.pdf path/to/b.pdf
npm run cli -- list
npm run cli -- list --type journalArticle
npm run cli -- parse <ITEM_KEY> --wait
npm run cli -- parse-all
npm run cli -- parse-status
npm run cli -- serve --port 3000
```

### 批量入库（DOI 文件名）

```bash
# 默认扫描 data/downloads/{unpaywall,scihub}；文件名 = DOI 且 '/' → '_'
node scripts/import-downloads-to-db.mjs
node scripts/import-downloads-to-db.mjs --dir /path/to/pdfs --concurrency 4
node scripts/import-downloads-to-db.mjs --dry-run
```

### 全文解析

- Web：条目详情「解析全文」，或 MineruTaskLog 批量提交 / 重试失败项。
- API：`POST /api/fulltext/parse-batch`、`POST /api/items/:key/fulltext/parse`。
- Worker 按 `OTERO_MINERU_POLL_MS` 轮询并下载结果到当前存储后端。

### Web 路由

| 路径                                            | 说明                              |
| ----------------------------------------------- | --------------------------------- |
| `/`、`/en`、`/zh-CN`                            | 按语言跳转至文库，保留查询参数    |
| `/{locale}/library`、`/{locale}/journals`       | 阅读列表、筛选与期刊浏览          |
| `/{locale}/search`                              | 检索                              |
| `/{locale}/items/:key`、`/{locale}/authors/:id` | 条目与作者详情                    |
| `/{locale}/dashboard/*`                         | 概览、期刊、时间线、作者与 Merkle |
| `/{locale}/admin/*`                             | 钱包登录后按权限访问管理功能      |
| `/{locale}/docs/api`、`/{locale}/docs/agents`   | Open API 与 Agent skill 文档      |

旧 `/workbench/*` 地址会以 `308` 永久重定向到对应的 `/{locale}/*`，查询参数保持不变。

## REST API（摘要）

| 方法                  | 路径                                                          | 说明（均由 Go 提供）                                          |
| --------------------- | ------------------------------------------------------------- | ------------------------------------------------------------- |
| GET                   | `/health`                                                     | 健康检查                                                      |
| GET/POST              | `/api/auth/nonce`、`/verify`、`/me`                           | 钱包登录                                                      |
| GET/POST/PATCH/DELETE | `/api/items…`                                                 | 条目 CRUD、导出、附件列表                                     |
| POST                  | `/api/import/pdf`                                             | multipart 上传 PDF                                            |
| GET                   | `/api/journals`                                               | 期刊 + 待归档计数                                             |
| GET                   | `/api/authors/graph`、`/api/authors/:id`                      | 作者                                                          |
| GET                   | `/api/stats/*`                                                | overview、doi-coverage、years、journals、fulltext、ingestion… |
| GET/POST/DELETE       | `/api/fulltext…`、`/api/items/:key/fulltext…`                 | 全文队列与内容                                                |
| GET                   | `/api/attachments/:key/file`                                  | 短时签名 PDF 流（需 `exp`+`sig`）                             |
| GET                   | `/api/attachments/:key/fulltext/*`                            | 全文静态资源                                                  |
| POST                  | `/api/items/:key/calibrate`、`/extract`、`/chat`、`/crossref` | LLM / Crossref                                                |
| GET/POST              | `/api/merkle/*`                                               | root / exists / verify / rebuild                              |
| —                     | `/api/collections`                                            | 集合 CRUD                                                     |

写操作需编辑者 JWT（`Authorization: Bearer …`）；未登录可读。

## Agent Skill

外部 Agent 通过 skills CLI 安装只读 Open API skill（必须带协议前缀，裸域名会被当成 GitHub 仓库）：

```bash
npx skills add https://ais-basket.xyz
npx skills update
```

发现索引：`GET /.well-known/agent-skills/index.json`。实时正文：`GET /api/open/v1/SKILL.md`。页面说明见 `/docs/agents`。自托管实例把 origin 换成自己的站点即可。

## 设计文档

- [`docs/zotero-data-format-analysis.md`](docs/zotero-data-format-analysis.md) — Zotero EAV / 存储模型分析（Otero schema 的设计依据）
- [`docs/zotero-pdf-metadata-extraction.md`](docs/zotero-pdf-metadata-extraction.md) — Zotero PDF 识别流水线；文末对照 Otero 实现
- [`transfer/RESTORE.md`](transfer/RESTORE.md) — 当前栈下的备份与恢复说明（`transfer/` 目录本身 gitignore）

## 备份与数据

| 组件       | 位置                                        | 备份建议                                  |
| ---------- | ------------------------------------------- | ----------------------------------------- |
| 元数据     | 自备的 PostgreSQL 18 实例                   | `pg_dump` / `pg_restore`                  |
| PDF + 全文 | R2 bucket，或 `data/storage/`（filesystem） | R2 侧版本/复制；本地则打包 `data/storage` |

历史「SQLite + 本地 MinIO」迁移脚本与文档已移除；勿再按旧流程操作。

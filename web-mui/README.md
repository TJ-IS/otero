# Otero 文献站与工作台

Next.js + MUI 提供公共文献站。Go 提供 `/api/open/v1`、健康检查和签名 PDF 下载。启用工作台时，Go 把其他内部 API 和 `/workbench` 请求交给原有 Node 服务。这让公共浏览和原有工作流程可以共用域名、文献数据和钱包会话。

| 入口                                               | 功能                                                                                 |
| -------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `/library`、`/search`、`/journals`、`/authors/:id` | 浏览、期刊与年份筛选、全文检索、作者详情                                             |
| `/items/:key`                                      | 摘要、全文、目录、图表、签名 PDF、BibTeX/RIS                                         |
| `/workbench/library`                               | 虚拟滚动与列排序、收藏集合、手工建条目、上传 PDF、编辑题录、元数据校准与 MinerU 任务 |
| `/workbench/items/:key`                            | 阅读器、附件、文献对话                                                               |
| `/dashboard`、`/workbench/dashboard`               | 覆盖率、入库统计、详细时间线、作者网络与统计、Merkle                                 |
| `/workbench/admin`                                 | 登录钱包后按现有权限访问状态、账号、日志、查重、存储对账、回收站                     |

## 启动

需要 Go 1.26、Node.js 22 或更高版本，以及 PostgreSQL 18。三个进程应使用同一开发库。Go 与 Node 共享认证和 PDF 签名密钥以及学习环境的对象存储配置。使用下面的命令前，在各终端设置所需环境变量。

```sh
# 在仓库根目录构建工作台
npm ci
npm --prefix web ci
npm --prefix web run build:workbench
npm --prefix web-mui ci

# 终端一。Node 启动时迁移和初始化开发库。
OTERO_PORT=8091 OTERO_HOST=127.0.0.1 \
  OTERO_WORKBENCH_DIST="$PWD/web/build/workbench" npm run serve

# 终端二。Go 直接使用已初始化的开发库。
(cd server && OTERO_PORT=8090 OTERO_OPERATIONS_ORIGIN=http://127.0.0.1:8091 go run ./cmd/otero)

# 终端三。默认 Go 地址为 127.0.0.1:8090。
OTERO_WORKBENCH_ENABLED=1 npm --prefix web-mui run dev
```

MUI 地址默认是 `http://localhost:3100`。可以用 `OTERO_GO_ORIGIN` 自定义 Go 地址，用 `PUBLIC_BASE_URL` 设置显示在站点元数据和 Agent 文档里的外部地址。生产构建时同样设置 `OTERO_WORKBENCH_ENABLED=1`。如只需公共站，可跳过工作台构建与 Node 服务，从根目录单独用 `npm run migrate` 和 `npm run seed` 初始化数据库。

本地文件需要对两项服务设置同一个绝对 `OTERO_STORAGE_DIR`。S3/R2 沿用 `STORAGE_TYPE=s3` 和 `S3_*`。开发场景可以在两个服务中使用同一个 `OTERO_STORAGE_OVERLAY_DIR`，读取从本地覆盖层回退到源桶，上传、删除和任务产物只保存在覆盖层中。存储对账比较工作台当前可见的对象列表。

账户权限沿用当前数据库中的角色与 `OTERO_EDITOR_WHITELIST`。PDF 解析需要 `OTERO_MINERU_TOKEN`，校准、抽取和对话需要 `OPENAI_API_KEY` 以及对应的模型设置。

## 验证

```sh
(cd server && go test -mod=readonly ./... && go vet -mod=readonly ./...)
npm --prefix web run lint
npm --prefix web-mui run lint
OTERO_WORKBENCH_ENABLED=1 npm --prefix web-mui run build
```

从前端同源访问 `/health`、`/api/open/v1/journals` 和 `/workbench/library` 可验证 Go、公开 API 和工作台资源。工作台复用现有 React 业务页面和部分现有交互组件，主要按钮、面板及新增集合操作使用 MUI。原 Docker 入口及其他内部功能的 Go 原生迁移属于后续工作。

三个进程启动后，也可以从仓库根目录执行：

```sh
npm run smoke -- --base http://127.0.0.1:3100 --timeout 90000
```

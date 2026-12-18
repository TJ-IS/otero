# Otero 文献站与管理台

React Router 8（Framework Mode）+ Vite 8 + React 19 使用 [OneMoreThink Liquid Glass](https://liquidglass.onemorethink.dev/docs/slide-to-confirm) 统一文献库、阅读器、仪表盘、管理台和文档。`web-mui` 是沿用的目录名。Go 提供 API；React Router 负责服务端渲染、动态 metadata、真实 `404` 与 Go API 同源代理，数据库迁移与 seed 使用 Node 脚本。

| 入口                                          | 功能                                                         |
| --------------------------------------------- | ------------------------------------------------------------ |
| `/en`、`/zh-CN`                               | 以 `307` 跳转至对应语言的文库，保留查询参数                  |
| `/{locale}/library`、`/{locale}/journals`     | 阅读列表、期刊与年份筛选、期刊书架                           |
| `/{locale}/search`、`/{locale}/authors/:id`   | 全文检索、期刊联想与作者详情                                 |
| `/{locale}/items/:key`                        | 摘要、全文、目录、图表、签名 PDF、BibTeX/RIS 与文献对话      |
| `/{locale}/dashboard/*`                       | 覆盖率、入库统计、详细时间线、作者网络与统计、Merkle         |
| `/{locale}/admin/*`                           | 登录钱包后按权限访问状态、账号、日志、查重、存储对账、回收站 |
| `/{locale}/docs/api`、`/{locale}/docs/agents` | Open API 与 Agent skill 文档                                 |

访问 `/` 时，服务器根据语言 cookie 和 `Accept-Language` 直接进入文库。桌面侧栏通过工具栏或 ⌘/Ctrl + B 切换。手机端使用悬浮的 Liquid Glass 底部导航，列表末项可滚动到导航上方。进入文献预览或专注阅读时，底部导航自动隐藏。

右上角的期刊范围菜单可切换 AIS Basket、UTD24、FT50 和全部期刊。检索页默认展示当前范围的前六本期刊。输入关键词后，按回车检索文献，或用方向键选中匹配的期刊再按回车。期刊名称和缩写在本地匹配。点击「查看全部」可浏览当前范围的全部期刊，点击封面进入按刊筛选的文库。公开书架计数和文章检索均排除缺少 DOI 的 `journalArticle`。

在文库或检索结果中选中论文后，桌面右栏和手机详情页直接显示全文。优先显示 Markdown，缺少排版文件时显示已索引的纯文本。摘要可以单独展开，没有全文时自动展示。右下角的专注阅读按钮在当前标签页打开独立阅读页，返回时恢复结果、选中条目、摘要展开状态和滚动位置。浏览快照仅保存在当前标签页的内存中，切换账户后清除。

已移除独立的 `/workbench` SPA。旧地址会以 `308` 重定向到对应 locale 路由，查询参数保持不变。

## 启动

需要 Go 1.26、Node.js 22.22 或更高版本，以及 PostgreSQL 18。两个常驻进程（Go 与 React Router Web 服务）使用同一开发库。使用下面的命令前，在各终端设置所需环境变量。

```sh
# 在仓库根目录安装依赖
npm ci
npm --prefix web-mui ci

# 终端一。Node 只运行一次迁移和 seed，随后可退出。
npm run migrate
npm run seed

# 终端二。Go 提供完整 API。
(cd server && OTERO_PORT=8090 go run ./cmd/otero)

# 终端三。默认 Go 地址为 127.0.0.1:8090。
npm --prefix web-mui run dev
```

前端默认地址为 `http://localhost:3100`。可以用 `OTERO_GO_ORIGIN` 自定义 Go 地址，用 `PUBLIC_BASE_URL` 设置显示在站点元数据和 Agent 文档里的外部地址。开发模式由 Vite 代理 `/api`、`/.well-known` 和 `/health`。

生产构建与启动使用同一套路由和代理逻辑：

```sh
npm --prefix web-mui run build
OTERO_GO_ORIGIN=http://127.0.0.1:8090 npm --prefix web-mui run start
```

构建产物位于 `build/client` 与 `build/server`，`server.mjs` 提供生产 HTTP 入口，可用 `HOST`、`PORT`（默认 `0.0.0.0:3100`）调整监听地址。生产构建和启动时保持 `OTERO_GO_ORIGIN` 与 `PUBLIC_BASE_URL` 一致。

本地文件存储由 Go 使用绝对 `OTERO_STORAGE_DIR`。S3/R2 沿用 `STORAGE_TYPE=s3` 和 `S3_*`。开发场景可以设置 `OTERO_STORAGE_OVERLAY_DIR`，读取从本地覆盖层回退到源桶，上传、删除和任务产物只保存在覆盖层中。存储对账比较工作台当前可见的对象列表。

账户权限沿用当前数据库中的角色与 `OTERO_EDITOR_WHITELIST`。PDF 解析需要 `OTERO_MINERU_TOKEN`，校准、抽取和对话需要 `OPENAI_API_KEY` 以及对应的模型设置。

## 组件及样式

`components/liquid-glass` 按上游源码方式引入，固定在 [ce60ac1](https://github.com/bilalgursen/liquid-glass/tree/ce60ac1563d41a28db965233eeb793e6608b7774/src/components/liquid-glass)。保留上游 MIT 许可。升级时同步控件、引擎、相对导入与 `@ui-sdk` 依赖，重新验证键盘、触屏、WebGL 及降级显示。

`components/glass/actions.jsx` 组合操作控件、搜索、菜单、多行输入与弹窗。`components/glass/data.jsx` 提供语义表格、指标、状态与图表提示。`SearchLanding.jsx` 使用上游 `GlassSearch`，与期刊页共用 `JournalShelf.jsx` 和 `JournalCover.jsx`。`app/glass.css` 引入基础主题和 `library.css`、`discovery.css`、`reading.css`、`workspace.css`。Tailwind 4 经 `@tailwindcss/vite` 随 Vite 编译。详细映射见 [组件清单](../plans/013-liquid-glass-migration.md)。

`components/glass/materials.js` 管理搜索、表单、浮层、移动导航和选中项的材质。`components/glass/toolbar.jsx` 提供共享工具组、行内操作和分页。组件映射和验收步骤见 [015](../plans/015-apple-design-liquid-glass.md)，布局和阅读返回见 [014](../plans/014-library-workspace.md)。

`smoke:ui` 默认禁用 WebGL2，检查 CSS 降级后的菜单、复选框和范围滑块。`--webgl` 使用 Chromium 的 SwiftShader 检查画布就绪、键盘焦点和滚动位置。两种模式都覆盖增强对比度和减少透明度。

## 验证

```sh
(cd server && go test -mod=readonly ./... && go vet -mod=readonly ./...)
npm --prefix web-mui run lint
npm --prefix web-mui run check:ui
npm --prefix web-mui run build
```

启动 Go 和 React Router Web 服务后，从仓库根目录运行冒烟测试。

```sh
npm run smoke -- --base http://127.0.0.1:3100 --timeout 90000
npm run smoke:ui -- --base http://127.0.0.1:3100 --artifacts artifacts/glass/smoke
npm run smoke:ui -- --base http://127.0.0.1:3100 --webgl --artifacts artifacts/glass/smoke-webgl
```

冒烟链路会检查 `/health`、`/api/open/v1/journals`、`/en`、`/zh-CN/library`、缺失条目的真实 `404`、旧 `/workbench/*` 的 `308`、`/en/docs` 重定向和 SEO 端点。

`smoke:ui` 需要 Chrome 或 Chromium，可以设置 `CHROME` 指定浏览器。默认通过公开 API 读取样本，浏览器拦截私有数据与写操作并模拟编辑权限。空库会使用本地示例条目，跳过依赖真实条目的独立阅读页与作者页。CI 的 `--require-auth` 另在一次性测试库中校验钱包登录和会话恢复。滑动提交始终在浏览器拦截，测试不会启动解析任务。

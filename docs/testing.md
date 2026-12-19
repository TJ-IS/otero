# 测试与验收

检查前从仓库根目录执行 `npm ci` 和 `npm --prefix web ci`。CI 入口见 [ci.yml](../.github/workflows/ci.yml)。对外研究查询遵守 [Agent 访问约定](../AGENTS.md)。涉及数据库写入、身份验证和内部响应的自动化用例在隔离测试环境运行。

## 静态检查和单元测试

```sh
gofmt -l server
go -C server vet -mod=readonly ./...
go -C server test -count=1 -mod=readonly ./...
npm run format:check
npm run lint
npm test
npm --prefix web run lint
npm --prefix web run check:ui
npm --prefix web run build
```

`gofmt -l` 应无输出。根 `npm test` 覆盖 JavaScript 工具及展示数据。前端 `check:ui` 运行控件约束和 TypeScript 检查。Go 测试会在缺少 `OTERO_TEST_DATABASE_URL` 时跳过依赖 PostgreSQL 的用例。

## 隔离 PostgreSQL

按 [测试环境模板](../.env.test.example) 顶部命令准备独立 PostgreSQL 18。将模板复制为 `.env.test`，确认两个连接串都指向可丢弃的测试库。Go 启动命令主动读取 `.env`，在测试终端显式加载测试变量，并清空可选的外部凭据。以下命令使用 Bash。

```bash
cp -n .env.test.example .env.test
set -a
. ./.env.test
set +a
export OTERO_STORAGE_DIR="$PWD/artifacts/test-storage"
export OTERO_MINERU_TOKEN='' OTERO_MINERU_TOKENS='' OPENAI_API_KEY=''
go -C server build -mod=readonly -o ../artifacts/otero ./cmd/otero
./artifacts/otero catalog validate
./artifacts/otero seed
./artifacts/otero catalog diff
go -C server test -race -count=1 -mod=readonly ./...
psql "$OTERO_TEST_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f server/internal/testdata/smoke.sql
```

数据库回归用例在独立 schema 模拟旧版本缺列和并发升级。批量导入与修复测试使用临时目录和本地 HTTP 模拟服务，核对同 DOI 并发、预览报告、缺失外部记录和写入结果。真实升级演练使用 [数据库备份副本](database.md)。

## 页面和浏览器

[页面样本](../server/internal/testdata/smoke.sql) 提供两篇可见文章和一位作者。在刚加载测试环境的终端中运行 `./artifacts/otero serve --host 127.0.0.1 --port 8090`。另开终端运行 `HOST=127.0.0.1 PORT=3100 npm --prefix web run start`。在第三个终端执行下列检查。

```sh
npm run smoke -- --base http://127.0.0.1:3100
npm run smoke:ui -- --base http://127.0.0.1:3100 --artifacts artifacts/ui
npm run smoke:ui -- --base http://127.0.0.1:3100 --webgl --artifacts artifacts/ui-webgl
```

路由检查覆盖双语页面、重定向和站点发现文件。浏览器检查使用 Chrome 或 Chromium，可通过 `CHROME` 指定可执行文件。默认使用本地角色和模拟的私有数据，验证文库筛选、输入法、首篇和手选文章返回、导出、作者图和移动端操作。失败时检查对应目录的 `failure.png` 和终端中最后一条通过的记录。

CI 的独立测试钱包配合 `npm run test:auth-contract` 和 `smoke:ui --require-auth` 验证签名与登录。复现时使用 CI 测试库、钱包和对应的管理员白名单配置，见 [工作流](../.github/workflows/ci.yml)。

## 固定数据集与搜索

[contract/golden](../contract/golden/) 的 64 个响应快照依赖采集时的固定数据集和对应身份。上面的两条样本只用于页面测试。CI 的快照任务读取 `OTERO_CONTRACT_DATABASE_URL`、`OTERO_CONTRACT_ADMIN_TOKEN` 和 `OTERO_CONTRACT_AUTH_SECRET`。本地复查时让独立 Go 进程连接对应副本，为验证脚本设置 `OTERO_ADMIN_TOKEN`，从根目录运行 `npm run test:contract -- --base http://127.0.0.1:8090`。

[验证脚本](../scripts/contract/verify.mjs) 处理本地地址、时间和易变标记后比较响应。出现差异时先核对数据集、范围、字段顺序和权限。若接口契约有意调整，在对应固定数据副本上使用 [采集脚本](../scripts/contract/capture.mjs) 的 `--out artifacts/contract-review` 将结果写入独立目录，再核对差异。大响应的摘要覆盖规范化后的完整文本，包括末尾换行。

搜索复测可从 `npm run benchmark:search -- --base http://127.0.0.1:8090 --out artifacts/search/current` 开始。已知文献排名、结果集合和计时条件见 [搜索基准](search-performance.md)。

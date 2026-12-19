# 本地开发

从仓库根目录运行命令。根目录和 [web](../web/) 各有一份 npm 锁文件，Go 模块在 [server](../server/)。使用 Node.js 22.22+、Go 1.26 和 PostgreSQL 18。若只修改 Go 服务，直接构建 Go 模块即可。

## 首次启动

1. 创建数据库和拥有建表权限的应用用户。复制 [开发配置](../.env.example) 为 `.env`。设置 `DATABASE_URL` 和 `OTERO_AUTH_SECRET`，按需要填写管理员钱包地址。变量读取顺序见 [配置](configuration.md)。
2. 安装依赖，构建后端，初始化数据库并启动 API。

```sh
npm ci
npm --prefix web ci
go -C server build -mod=readonly -o ../artifacts/otero ./cmd/otero
./artifacts/otero catalog validate
./artifacts/otero seed
./artifacts/otero serve --host 127.0.0.1 --port 8090
```

3. 在第二个终端启动 Vite。使用 [中文文库](http://127.0.0.1:3100/zh-CN/library) 或 [英文文库](http://127.0.0.1:3100/en/library)。

```sh
HOST=127.0.0.1 OTERO_GO_ORIGIN=http://127.0.0.1:8090 npm --prefix web run dev
```

在第三个终端运行 `curl -fsS http://127.0.0.1:3100/health` 检查代理。空库初始只有名单、字典和配置的管理员。使用隔离测试数据走通页面请看 [测试](testing.md)，实际导入见 [导入与修复](ingestion.md)。

## 日常修改

- Go 服务开发可运行 `go -C server run ./cmd/otero serve --port 8090`。SQL、期刊 JSON 和技能模板通过 `go:embed` 编译进程序，修改后重新构建。更新名单还需执行 [目录同步](journal-scopes.md)。
- Web 页面放在 `web/features` 的对应功能目录。把路径挂到 [路由表](../web/app/routes.js)，同步更新英文和中文文案，检查直接刷新、站内导航、返回、窄屏和键盘操作。使用 [Web 开发指南](../web/README.md) 核对共享组件和样式。
- 修改公开字段时，联查 [Open API](api.md)、站内文档和英文技能，校验查询范围、资源标记、分页、错误响应和导出。测试和临时文件分别放在对应 Go 包、根 `test/` 和忽略的 `artifacts/`。
- Go 使用 `gofmt`。根目录 ESLint 检查工程工具和 Node 测试，前端单独执行 lint 和控件检查。对本次修改的文本使用 `npx prettier --write 路径`。Liquid Glass 副本和代理技能按上游版本维护。

## 常见故障

| 现象                          | 检查                                                                             |
| ----------------------------- | -------------------------------------------------------------------------------- |
| 页面显示 502 或服务端渲染失败 | 分别请求 8090 和 3100 的 `/health`，核对 `OTERO_GO_ORIGIN` 与监听地址            |
| 页面能打开，列表为空          | 检查所选 `scope`、`catalog diff`、`catalog backfill`，再检查题录的期刊归属和 DOI |
| CLI 读到意外的库或文件        | 核对启动目录及进程已经导出的变量，核实 `DATABASE_URL` 中的主机和库名             |
| 题录有 PDF 标记但无法打开     | 对照附件路径检查文件挂载、桶、读取权限和短链过期时间                             |
| 权限变化未生效                | 检查 `accounts` 中实际角色、白名单及运行进程的签名密钥                           |

[架构](architecture.md) · [CLI](cli.md) · [验证步骤](testing.md)

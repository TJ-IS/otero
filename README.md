# Otero

Otero 用于检索、阅读和维护 AIS Basket、UTD24 与 FT50 的文献。读者可以按期刊、年份、作者和主题找到论文，查看可用的全文与 PDF，导出 BibTeX 或 RIS。网站提供中文和英文界面，开发者和研究代理使用只读 Open API。

## 在本地启动

准备一个可写的 PostgreSQL 18 数据库、Go 1.26 和 Node.js 22.22 或更高版本。下面的命令从仓库根目录执行。

```sh
cp -n .env.example .env
npm ci
npm --prefix web ci
go -C server build -mod=readonly -o ../artifacts/otero ./cmd/otero
```

在 `.env` 中填写 `DATABASE_URL`，设置独立的 `OTERO_AUTH_SECRET` 和自己的 `OTERO_EDITOR_WHITELIST`。空白名单适合只读新库。使用本地文件存储即可浏览题录。首次运行会建立表、期刊目录和字典。要看到文章，还需导入文献或恢复数据备份。

```sh
./artifacts/otero seed
./artifacts/otero serve --port 8090
```

在另一终端执行 `npm --prefix web run dev`，打开 [中文文库](http://127.0.0.1:3100/zh-CN/library) 或 [English library](http://127.0.0.1:3100/en/library)。通过代理检查服务和名单版本。

```sh
curl -fsS http://127.0.0.1:3100/health
curl -fsS 'http://127.0.0.1:3100/api/open/v1/scopes?view=compact'
```

## 按任务查找

| 任务                            | 入口                                                                                   |
| ------------------------------- | -------------------------------------------------------------------------------------- |
| 了解进程、请求和数据流向        | [架构](docs/architecture.md) · [Go 后端](server/README.md) · [Web 前端](web/README.md) |
| 搭建环境、修改配置              | [开发](docs/development.md) · [配置](docs/configuration.md)                            |
| 查询文献，接入研究代理          | [公开 API](docs/api.md) · [Agent 使用约定](AGENTS.md)                                  |
| 从旧 npm 命令迁移，批量处理文件 | [命令对照](docs/cli.md) · [导入与修复](docs/ingestion.md)                              |
| 管理期刊版本、升级 PostgreSQL   | [期刊名单](docs/journal-scopes.md) · [数据模型与迁移](docs/database.md)                |
| 解析、索引、恢复全文            | [全文与归档](docs/fulltext.md)                                                         |
| 运行检查、复测查询              | [测试](docs/testing.md) · [搜索性能](docs/search-performance.md)                       |
| 构建镜像、部署和恢复            | [部署](docs/deploy.md)                                                                 |

## 部署入口

本地镜像使用 `docker compose up -d --build`，默认入口为 [localhost:4321](http://localhost:4321/)。容器中的 `DATABASE_URL` 需指向容器可达的 PostgreSQL 主机。生产镜像和面板部署分别使用 [生产 Compose](docker-compose.prod.yml) 和 [1Panel 模板](docker-compose.1panel.yml)。

# Go 后端

入口 [cmd/otero/main.go](cmd/otero/main.go) 接收中断信号，创建服务并执行优雅关闭。[cli.Run](internal/cli/commands.go) 分发子命令。无参数运行等同于 `serve`。数据库、目录、批量任务和归档命令都可独立运行。

在仓库根目录执行下面的命令。`catalog validate` 和 `--help` 可离线使用。

```sh
go -C server build -mod=readonly -o ../artifacts/otero ./cmd/otero
./artifacts/otero --help
./artifacts/otero catalog validate
./artifacts/otero seed
./artifacts/otero serve --port 8090
```

## 修改位置

| 包                                                                             | 职责和入口                                        |
| ------------------------------------------------------------------------------ | ------------------------------------------------- |
| [config](internal/config/)                                                     | 加载本地环境与进程变量，解析存储、识别和轮询配置  |
| [database](internal/database/) · [catalog](internal/catalog/)                  | 嵌入式 SQL、期刊 JSON、升级、差异与名单固定       |
| [httpapi](internal/httpapi/server.go)                                          | 路由、鉴权、范围解析、参数检查、响应和缓存        |
| [store](internal/store/)                                                       | PostgreSQL 查询、字典、事务、题录、统计和全文状态 |
| [ingest](internal/ingest/) · [metadata](internal/metadata/)                    | PDF、标识符识别、外部元数据映射、附件与父记录     |
| [fulltext](internal/fulltext/) · [mineru](internal/mineru/)                    | 提交队列、轮询、归档、读取、索引和 MinerU 客户端  |
| [llm](internal/llm/)                                                           | 提示词、提取结果解析、校准与按置信度写入          |
| [storage](internal/storage/)                                                   | 文件系统、S3、覆盖目录与读取缓存                  |
| [auth](internal/auth/) · [graph](internal/graph/) · [merkle](internal/merkle/) | 钱包与签名、作者网络、DOI 成员证明                |

修改公开查询时同时检查列表、详情、分面、统计与导出。字段顺序是已有快照的一部分，使用 `store.OrderedObject` 构造题录字段。HTTP 和 CLI 共用业务服务，批量任务的候选筛选由 [maintenance.go](internal/store/maintenance.go) 负责。

运行 `go -C server test -mod=readonly ./...` 和 `go -C server vet -mod=readonly ./...`。数据库集成用例读取单独的 `OTERO_TEST_DATABASE_URL`。[隔离测试库](../docs/testing.md) · [命令参考](../docs/cli.md) · [Web 前端](../web/README.md)

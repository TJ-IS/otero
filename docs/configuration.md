# 配置参考

Go 从进程环境读取配置，并用仓库根目录的 `.env` 补充缺少的变量。从 `server/` 中运行时会向上定位仓库。每行写 `NAME=value`，可以用成对的单引号或双引号包围值。进程中已经设置的变量优先。Web 入口读取自己的进程环境，单独启动时请把站点地址和代理地址传给相应进程。

[开发模板](../.env.example) · [生产模板](../.env.prod.example) · [测试模板](../.env.test.example) · [Go 配置实现](../server/internal/config/config.go)

## 服务和数据库

| 变量                                                          | 默认值与用途                                                                                   |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                | PostgreSQL 18 连接串。除帮助和离线目录校验外，Go 命令都需要它。对密码中的特殊字符进行 URL 编码 |
| `OTERO_HOST`、`OTERO_PORT`                                    | Go 默认 `127.0.0.1:3000`。本地示例使用 8090，`serve --host` 和 `--port` 优先                   |
| `HOST`、`PORT`                                                | Web 默认 `0.0.0.0:3100`，镜像中为 `0.0.0.0:3000`                                               |
| `OTERO_GO_ORIGIN`                                             | 开发及生产 Web 的 Go 上游，默认 `http://127.0.0.1:8090`                                        |
| `PUBLIC_BASE_URL`                                             | 外部访问的站点源，默认 `https://ais-basket.xyz`。配置协议与域名，去掉尾斜杠                    |
| `OTERO_SEARCH_PIPELINE`                                       | 默认 `staged`，可切换 `legacy`。限定字段查询走分阶段搜索                                       |
| `OTERO_PG_RANDOM_PAGE_COST`                                   | 会话级随机页成本，默认 `1.1`，须为正数。见 [搜索复测](search-performance.md)                   |
| `OTERO_TARGET_DOIS_PATH`、`OTERO_TARGET_DOIS_PATH_<范围大写>` | 覆盖率目标清单。AIS 默认使用仓库中的 `target_dois.txt`，其他范围单独配置                       |

## 账户和下载

`OTERO_EDITOR_WHITELIST` 接受逗号分隔的钱包地址，程序会去空格并转为小写。迁移会把名单中的地址写为管理员。空名单适用于全新只读库。在已有数据库上移出白名单后，仍需核对 `accounts` 中的持久角色。

`OTERO_AUTH_SECRET` 签发登录令牌。每套部署独立生成并为同一部署的实例提供一致的密钥。`OTERO_AUTH_JWT_TTL_SEC` 默认为 604800 秒，`OTERO_AUTH_NONCE_TTL_SEC` 为 300 秒。PDF 短链可单独设置 `OTERO_PDF_SIGNING_SECRET`，默认使用登录签名密钥。`OTERO_PDF_URL_TTL_SEC` 默认为 600 秒。

## 存储

- `STORAGE_TYPE=filesystem` 使用 `OTERO_STORAGE_DIR`，默认 `data/storage`。容器里对应 `/app/data/storage`。
- `STORAGE_TYPE=s3` 使用 `S3_ENDPOINT`、`S3_PORT`、`S3_USE_SSL`、`S3_ACCESS_KEY`、`S3_SECRET_KEY`、`S3_BUCKET`、`S3_REGION`。端点填对象存储 API 主机。R2 常用 443、`true` 和 `auto`。默认桶为 `otero-pdfs`。同名后缀的 `MINIO_*` 变量可作为后备。已有桶使用 `S3_CREATE_BUCKET=false`，设为 `true` 时允许应用按需建桶。
- `OTERO_STORAGE_OVERLAY_DIR` 启用本地覆盖层，读请求可以回源 S3，写入和删除落在本地。联调时数据库也要指向测试副本。
- S3 读取缓存默认放在 `OTERO_CACHE_DIR=data/cache`。`OTERO_CACHE_BYTES` 默认 16 GiB，由 PDF 和图片平分，设为 0 可关闭。`OTERO_CACHE_RESERVE_BYTES` 默认预留 10 GiB。两个容量均填写字节数。

## 外部服务

| 用途           | 配置                                                                                                                                                                  |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PDF 识别       | `OTERO_CROSSREF_URL`、`OTERO_ARXIV_URL`、`OTERO_OPENLIBRARY_URL` 可覆盖服务地址。`OTERO_RECOGNIZER_USER_AGENT` 设置请求标识，`OTERO_RECOGNIZER_TIMEOUT_MS` 默认 15000 |
| MinerU 连接    | `OTERO_MINERU_ENDPOINT`、`OTERO_MINERU_TOKEN`、编号变量如 `OTERO_MINERU_TOKEN_2` 以及列表 `OTERO_MINERU_TOKENS`。令牌去重轮换                                         |
| 解析参数       | `OTERO_MINERU_MODEL=vlm`、`OTERO_MINERU_LANGUAGE=ch`，`OTERO_MINERU_FORMULA` 和 `OTERO_MINERU_TABLE` 默认启用                                                         |
| 轮询           | `OTERO_MINERU_POLL_MS=15000`、`OTERO_MINERU_MAX_CONCURRENT=3`                                                                                                         |
| 提交与重试     | `OTERO_MINERU_SUBMIT_` 前缀下的 `CONCURRENCY=2`、`INTERVAL_MS=800`、`MAX_RETRIES=5`、`RETRY_BASE_MS=2000`、`RETRY_MAX_MS=60000`                                       |
| 题录提取与校准 | `OPENAI_API_KEY`、`OPENAI_BASE_URL`、`OPENAI_MODEL` 指向兼容的聊天补全服务。基址包含 API 版本。`OTERO_LLM_TIMEOUT_MS=90000`，`OTERO_LLM_MAX_CHARS=16000`              |

需要禁用可选集成时将令牌和密钥留空。容器配置变更后重新创建服务，命令见 [部署](deploy.md)。

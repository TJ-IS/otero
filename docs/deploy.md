# 部署、升级与恢复

单个应用镜像包含 Go API、全文 Worker 和 React Router 网页。PostgreSQL 18 由部署方提供。容器启动先执行 `otero-go seed`，随后在 `127.0.0.1:8090` 启动 Go。健康检查通过后 Web 在 3000 端口提供服务。Compose 默认将主机 4321 映射到网页端口。

## 准备环境

1. 创建数据库和应用账号，授予建表、建索引和更新已有对象所需权限。可提前启用 `pg_trgm`。使用同机数据库时，模板中的 `host.docker.internal` 指向宿主机网关。让 PostgreSQL 监听可达的接口，并在 `pg_hba.conf` 中为应用网络设置访问规则。
2. 配置 `DATABASE_URL`、`PUBLIC_BASE_URL`、`STORAGE_TYPE` 和签名密钥。可用 `openssl rand -hex 32` 生成独立的 `OTERO_AUTH_SECRET`。为可选服务填入实际凭据或将对应变量留空。详见 [配置](configuration.md)。
3. 将 `./data` 挂载到 `/app/data`。文件系统模式需保证存储目录可写，S3 模式需提供可访问的桶。备份范围包括数据库和真实对象，缓存可重新生成。

## 选择部署方式

| 场景       | 文件                                                                           | 启动                                                 |
| ---------- | ------------------------------------------------------------------------------ | ---------------------------------------------------- |
| 源码构建   | [本地 Compose](../docker-compose.yml) 和 [开发模板](../.env.example)           | 填好 `.env` 后执行 `docker compose up -d --build`    |
| 预构建镜像 | [生产 Compose](../docker-compose.prod.yml) 和 [生产模板](../.env.prod.example) | 固定 `OTERO_IMAGE_TAG`，执行下面的拉取和启动命令     |
| 面板       | [1Panel 模板](../docker-compose.1panel.yml)                                    | 在面板替换镜像标签、凭据、域名和持久卷路径，应用编排 |

生产 Compose 使用 `sitdownkevin/otero`。首次部署可用 `cp -n .env.prod.example .env` 生成配置并设置 `chmod 600 .env`。以下命令在包含生产 Compose 与已填写配置的目录运行。

```sh
docker compose -f docker-compose.prod.yml config --quiet
docker compose -f docker-compose.prod.yml pull otero
docker compose -f docker-compose.prod.yml up -d otero
docker compose -f docker-compose.prod.yml logs --tail=80 otero
curl -fsS http://127.0.0.1:4321/health
curl -fsS 'http://127.0.0.1:4321/api/open/v1/scopes?view=compact'
docker compose -f docker-compose.prod.yml exec -T otero otero catalog diff
```

容器中 `otero` 指向 `/app/otero-go`。用 `docker compose -f docker-compose.prod.yml run --rm otero catalog validate` 可直接运行一次性命令。反向代理指向 Web 的 4321 端口，转发 Host 和原始协议，允许 PDF 范围读取。按最大文件和流式响应需要配置请求体限制、缓冲与超时。仅供同机反向代理使用时可把端口绑定到 `127.0.0.1:4321:3000`。

## 升级演练

记录当前镜像标签或摘要、环境配置与卷映射。在维护窗口暂停写入，备份数据库、原始 PDF、全文目录和版本化 ZIP。下面的备份命令从能连接目标数据库的主机执行，`DATABASE_URL` 和 `RESTORE_URL` 分别指向来源库和新建的空副本。

```sh
mkdir -p backups
pg_dump -Fc --file backups/otero.dump "$DATABASE_URL"
pg_restore --exit-on-error --no-owner --dbname "$RESTORE_URL" backups/otero.dump
```

在副本演练 [数据库升级](database.md)，核对字典、题录、附件、全文数和期刊版本。确认恢复可用后，在目标环境切换到新镜像，重复拉取、启动和健康检查。更新环境文件时可使用 `up -d --force-recreate otero`。

检验各范围的期刊计数、文章详情、检索、导出、PDF 和正文。目录版本变更执行 [同步与回填](journal-scopes.md)。旧全文可单独安排 [分批归档](fulltext.md)。

## 回退

仅名单需要回退时可用 `otero catalog rollback FT50 2016` 固定历史版本。回退部署时暂停写入，保留故障现场和新增数据，恢复之前的镜像标签。需要回退数据库时，将升级前快照还原至独立实例，配对相应对象版本，核查后切换 `DATABASE_URL`。重新创建容器，检查健康、范围、题录及文件读取后恢复业务。

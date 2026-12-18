# 期刊范围与数据库升级

## 数据和显示规则

同一期刊只分配一个本库的 `journal_id`。文章、作者、PDF 和全文使用原有记录。`journal_list_members` 将期刊关联到一个或多个名单版本。`catalog_members` 选取每份名单当前启用的版本。`all` 按期刊 ID 取并集。成员关系适用于所有发表年份，年份筛选只作用于文章。

| 网页选项   | `scope` | 初始版本       | 期刊数 |
| ---------- | ------- | -------------- | -----: |
| AIS Basket | `ais`   | v1             |     11 |
| UTD24      | `utd24` | v1             |     24 |
| FT50       | `ft50`  | 2026           |     50 |
| 全部期刊   | `all`   | 以上版本的并集 |     59 |

网页优先使用 URL 中的 `scope`，其次使用 `otero-scope` Cookie，默认 AIS。编辑者可以选择全库维护，退出后恢复最近的普通范围。编辑者在普通范围也能处理该范围内缺 DOI 的题录。管理任务面向全库。旧 `collection` 链接仍能在所选范围内筛选，切换范围时清除集合与分页参数。

开放 API 默认为 `ais`。先用 `GET /api/open/v1/scopes` 获取版本和成员，再用 `GET /api/open/v1/journals?scope=ft50` 确认精确刊名。查询文章、作者、统计、导出、按 key 或 DOI 读取时都应传入同一个 `scope`。开放接口只返回已归属到范围内的未删除顶层条目，期刊论文还需有非空 DOI。`resources=1` 返回标准刊名、PDF 附件记录和全文解析状态。存储端文件可读性须单独验证。

## 本地升级演练

使用数据库快照恢复到独立 PostgreSQL 18 实例，将 `DATABASE_URL` 指向副本。使用 Node.js 22 或更新版本。在仓库根目录执行以下命令。

```sh
npm ci
npm run catalog:validate
npm run migrate
npm run seed
npm run catalog:diff
npm run catalog:backfill
```

`migrate` 从 v6、v7、v10 或空库升级到 v11。它补齐期刊表、索引、视图和触发器，在空目录中写入随代码发布的名单，复用已有成员和 ID。迁移事务只回填有唯一匹配且缺少关联的顶层题录。重复执行时已完成的版本会跳过。升级完成后再启动新版 API 和网页。

`catalog:diff` 显示新增期刊、元数据、名单版本和固定版本。旧库的 AIS 期刊可能缺少主页链接，网页可使用内置链接。`catalog:backfill` 默认仅输出可匹配数量及需复核的 key、已有 ID、候选 ID 和冲突标记。导出的报告应保留在管理员可访问的位置。

人工核对 `publicationTitle`、历史别名及 ISSN。迁移保留已有 ID，冲突和无法识别的题录交给编辑者核查。后续新增或更正刊名、ISSN 时，数据库触发器重新计算归属。原始题录中的刊名保持原样。

## 添加或更新期刊范围

1. 在 `src/catalog/journals.json` 登记新增期刊，核对标准名、简称、别名、ISSN 与主页。复用已有期刊，不复制条目或附件。
2. 在 `src/catalog/lists/<范围代码>/` 添加版本 JSON。使用大写 `code`、`name`、唯一 `version`、`from`、`to`、来源链接 `source` 和按展示顺序排列的标准刊名 `members`。`ALL` 和 `MAINTENANCE` 为保留代码。
3. 调整成员时保留历史版本，将上版 `to` 设为新版 `from` 前一天，新版 `to` 为 `null`。每份名单只有一个开放版本。发布新版时将需要退出的期刊从新版成员中去掉，历史版本仍可回退。
4. 在副本运行以下命令。确认变更符合预期后，再在目标环境执行同样的变更。目录应用、回填和版本切换各自使用事务和同一把 PostgreSQL 咨询锁。

```sh
npm run catalog:validate
npm run catalog:diff
npm run catalog:apply
npm run catalog:backfill
npm run catalog:backfill -- --apply
npm run catalog:diff
```

`catalog:apply` 按配置更新期刊及各版本的成员，保留库中独立维护的别名和 ISSN。新增范围从 API 自动发现，刷新网页后可选。应用目录或补录数据后重启 API 以重建内存中的 DOI 树。目标 DOI 文件按范围设置 `OTERO_TARGET_DOIS_PATH_UTD24`、`OTERO_TARGET_DOIS_PATH_FT50` 或 `OTERO_TARGET_DOIS_PATH_ALL` 等环境变量。AIS 默认读取 `target_dois.txt`。未配置的范围显示目标清单缺失，其他统计照常可用。

## Oracle-JP 发布与回退

使用目标主机现有部署目录和环境配置。以下步骤适用于仓库的 `docker-compose.prod.yml`。发布前记录旧镜像的固定标签或摘要，备份 `.env`、Compose 配置与存储映射。在维护窗口暂停写入，创建 PostgreSQL 快照或使用 `pg_dump -Fc` 备份并验证可还原性。对比升级前后的题录、附件、全文记录数量。先在副本演练，确认 `DATABASE_URL` 指向预期库。

在部署配置中把 `OTERO_IMAGE_TAG` 固定到已验证的新镜像。容器入口在启动 Go 和 React Router Web 服务前执行迁移和字典初始化。

```sh
docker compose -f docker-compose.prod.yml pull otero
docker compose -f docker-compose.prod.yml up -d otero
docker compose -f docker-compose.prod.yml logs --tail=80 otero
docker compose -f docker-compose.prod.yml exec -T otero node src/catalog/cli.js diff
docker compose -f docker-compose.prod.yml exec -T otero node src/catalog/cli.js backfill
```

用开放 GET 接口复核 `/scopes`。逐个范围比对 `/journals` 的 `itemCount` 合计、`/articles` 的 `total`、`/facets` 的期刊分面合计及 `/stats/overview` 的 `totalItems`。检查重叠期刊在 `all` 中的计数、零篇期刊、跨范围详情 404 和缺失 PDF 时的引用导出。以目标库的实际数据为准。

仅需切换 FT50 名单时，在运行中的容器执行第一条命令可固定到 2016 版。第二条命令恢复现行版。固定版本保存在数据库中，刷新网页后生效。

```sh
docker compose -f docker-compose.prod.yml exec -T otero node src/catalog/cli.js rollback FT50 2016
docker compose -f docker-compose.prod.yml exec -T otero node src/catalog/cli.js rollback FT50 current
```

若需回退整个发布，暂停写入并保存故障现场，将 `OTERO_IMAGE_TAG` 恢复为旧版本。若数据库也需回退，将升级前的快照还原到独立实例，核对并保留窗口内新增数据，再将 `DATABASE_URL` 切回已验证的实例。执行 `docker compose -f docker-compose.prod.yml up -d --force-recreate otero`，用旧版开放接口及 AIS 题录复核后恢复服务。

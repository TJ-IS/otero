# PostgreSQL 数据模型与升级

Otero 的目标版本为 PostgreSQL 18、应用结构 v12。SQL 由 [database](../server/internal/database/database.go) 嵌入 Go 二进制。`migrate` 负责升级和管理员初始化，`seed` 在同一事务中继续填充基础字典。首次启动新库使用 `seed`。独立运行 `serve` 前先完成初始化，镜像入口会自动执行这一步。

## 数据关系

| 内容       | 关键关系                                                                                                                                        |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| 题录       | `items` 的 `itemID` 是库内连接键，八位 `key` 用于链接和接口。`parentItemID` 指向父记录，`deleted` 标记软删除                                    |
| 字段       | `itemTypes`、`fields`、`itemTypeFields` 定义类型和允许字段。`itemData` 引用 `itemDataValues` 中的共享值。要修改一条记录，应更新该记录的字段关联 |
| 作者       | `itemCreators` 用 `creatorTypeID` 和 `orderIndex` 记录角色和署名次序，`creators` 保存姓名。机构作者可用单字段模式                               |
| 集合与期刊 | `collectionItems` 记录集合成员。`items.journal_id` 关联唯一标准期刊，名单版本决定公开范围。详见 [期刊目录](journal-scopes.md)                   |
| 文件       | `itemAttachments` 记录 PDF 路径和文件信息。`itemFullText` 记录批次、状态、文本和搜索向量，`itemFullTextContent` 保存各版本压缩内容及 ZIP 清单   |
| 账户       | `accounts` 保存钱包与角色，`activityLogs` 记录活动。迁移会把配置的白名单地址设为管理员                                                          |

字段和附件设计沿用 Zotero 的若干约定。对照结构或 PDF 识别逻辑时使用 [Zotero 固定版本](https://github.com/zotero/zotero/tree/e2db3c79663455d364d56af12cec95c3ee796917)。Otero 的表、索引和版本演进以 [schema.sql](../server/internal/database/schema.sql) 为准。

## 升级操作

先将备份恢复到隔离副本，使用相同版本的对象存储副本。确认 `DATABASE_URL` 已在当前终端导出。以下命令适合比较升级前后的已有库。

```sh
psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -c 'SELECT current_database(), max(version) FROM "schemaVersion"'
psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -c 'SELECT count(*) AS items, count(*) FILTER (WHERE "parentItemID" IS NULL) AS roots FROM items'
./artifacts/otero seed
./artifacts/otero catalog diff
./artifacts/otero catalog backfill
psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -c 'SELECT max(version) FROM "schemaVersion"'
```

迁移与目录命令拿同一把事务级咨询锁。基础建表和 [增量 SQL](../server/internal/database/additive.sql) 依次执行，先补列再创建相关索引。`pg_trgm` 权限或安装条件不足时会记录告警并跳过三元组索引。数据库管理员启用扩展后重跑迁移即可补齐 [搜索索引](../server/internal/database/trigram.sql)。

- 版本低于 11 时，安装期刊关联、视图和触发器。在成员表为空时写入嵌入目录，再回填唯一确定的期刊关系。
- v12 增加版本化全文内容。已有散文件可以继续读取。批量转为 ZIP 需独立执行 [归档迁移](fulltext.md)。
- 已初始化的目录通过 `catalog diff` 和 `catalog apply` 同步版本。`seed` 可重复执行，基础字典包含 8 类条目、37 个字段和 11 类创建者。见 [seed.sql](../server/internal/database/seed.sql)。

核对版本号、题录和附件数、完成的全文数、名单成员以及跨范围的检索结果。失败时先确认事务错误和扩展权限，再重跑。完整回退通过 [数据库和对象存储备份](deploy.md) 恢复。

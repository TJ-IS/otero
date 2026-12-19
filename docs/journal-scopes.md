# 期刊名单与版本

每本期刊只有一个 `journal_id`，可同时属于多份名单。`journal_list_members` 保存版本中的成员及顺序，`catalog_members` 选取启用版本，`all` 取并集。当前版本对所有发表年份生效，年份筛选作用于文章。

| 范围       | 参数    | 随代码提供的当前版本 | 期刊数 |
| ---------- | ------- | -------------------- | -----: |
| AIS Basket | `ais`   | v1                   |     11 |
| UTD24      | `utd24` | v1                   |     24 |
| FT50       | `ft50`  | 2026                 |     50 |
| 全部       | `all`   | 当前名单并集         |     59 |

部署可以固定历史版本。实际版本以 `GET /api/open/v1/scopes?view=compact` 为准。网页优先采用 URL 的 `scope`，其次使用 `otero-scope` Cookie，默认 AIS。公开 API 每次请求都应携带同一个范围，详见 [公开查询](api.md)。

## 归属与冲突

[匹配视图和触发器](../server/internal/catalog/schema.sql) 从 `publicationTitle`、别名和 ISSN 生成候选。名称比较处理大小写、标点、空白和 `&`。原始刊名可以与标准展示名不同。新写入或修改刊名、ISSN 时，触发器同步归属。匹配到多个不同期刊时要核查原始证据。

```sh
./artifacts/otero catalog diff
./artifacts/otero catalog backfill
./artifacts/otero catalog backfill --apply
```

`diff` 列出新增期刊、元数据更新、版本差异和已固定版本。`backfill` 默认只输出可匹配数量与待核查明细。加 `--apply` 只填充未删除顶层记录中缺少关联且匹配唯一的项。`review` 包含文献键、当前 ID、候选 ID 和冲突标记，已有归属与候选不一致时先人工核对。

## 发布新版本

1. 在 [journals.json](../server/internal/catalog/journals.json) 维护标准名、简称、出版社、主页、别名和 ISSN。已有期刊复用原记录。
2. 在 [lists](../server/internal/catalog/lists/) 增加版本文件，填写大写 `code`、`name`、唯一 `version`、`from`、`to`、`source` 和按展示顺序排列的 `members`。成员使用精确标准名。`ALL` 和 `MAINTENANCE` 是保留代码。
3. 保留历史版本。上一版 `to` 为新版本开始日前一天，每份名单仅一个版本的 `to` 为 `null`。示例见 [FT50 2016](../server/internal/catalog/lists/ft50/2016.json) 和 [FT50 2026](../server/internal/catalog/lists/ft50/2026.json)。
4. 重新构建 Go。Web 离线展示也读取仓库目录，变更后同步构建 Web。先在独立库检查差异，再应用到目标库。

```sh
go -C server build -mod=readonly -o ../artifacts/otero ./cmd/otero
./artifacts/otero catalog validate
./artifacts/otero catalog diff
./artifacts/otero catalog apply
./artifacts/otero catalog diff
./artifacts/otero catalog backfill
```

`validate` 离线检查嵌入数据。`apply` 在事务中同步期刊和名单，输出应用前的差异，保留库中额外维护的别名和 ISSN。核对回填预览后再决定是否执行写入。重启 Go 可重建内存中的 DOI 树与统计缓存。

## 切换 FT50

```sh
./artifacts/otero catalog rollback FT50 2016
./artifacts/otero catalog rollback FT50 current
```

第一条将名单固定为 2016 版，第二条解除固定，跟随当前版本。数据库保留版本有效期和历史成员。切换后核查各范围的期刊数、题录总数、交叉期刊去重、零篇期刊和跨范围详情 404。目标 DOI 清单按范围配置，见 [配置](configuration.md)。

# 全文解析、索引和归档

## 提交和排查

先确认题录关联的 PDF 可读，并设置 [MinerU 参数](configuration.md)。以下命令中的 `ITEM_KEY` 是题录键。`serve` 在配置令牌后启动常驻 Worker，负责恢复和轮询任务。

```sh
./artifacts/otero fulltext parse "$ITEM_KEY" --wait
./artifacts/otero fulltext status
./artifacts/otero fulltext parse-all --type journalArticle
./artifacts/otero fulltext index --limit 100 --concurrency 4
```

- `parse` 同步提交并持久化批次。加 `--wait` 时，当前命令每三秒推进这篇文章的任务，直到完成或失败。省略时让常驻 Worker 继续处理。
- `parse-all` 逐条提交未删除顶层记录，可按类型限制。缺少可用 PDF 的记录会报告错误。两个提交命令默认复用运行中或已完成的任务。`--force` 会重新提交。
- `status` 按修改时间列出键、状态、模型和错误。提交失败先检查 PDF 路径与读取权限，再核查令牌、额度和连通性。已有远端批次时先核对其状态，避免重复提交。
- `index` 默认处理已完成、有 Markdown 路径且缺少搜索向量的记录，`--force` 可重建已有索引。写入前复核状态和路径，更新 `plainText`、`tsv` 和 `indexedAt`。它直接写库，默认并发 4。

## v12 存储布局

新解析完成后将压缩的正文、结构与激活版本写入 `itemFullTextContent`，搜索文本和向量写入 `itemFullText`。`markdownPath` 是逻辑路径。原 PDF 单独保存。归档路径为 `<分片>/<文献键>/fulltext/.archives/<SHA-256>.zip`。ZIP 里有恢复清单，图片按范围读取。仅在转换后的 v2 内容与 v1 逐块等价时省略 v1。

[读取服务](../server/internal/fulltext/read.go) 兼容旧散文件、预热内容和已激活归档。排查时分别检查题录、解析状态、Markdown、结构和图片。空提纲或缺失资源可以与已有题录同时出现。

## 从散文件迁移到 ZIP

备份数据库、原始 PDF、散文件和已有 ZIP。批量迁移面向公开范围内已完成解析的文献。以下示例在生产 Compose 的部署目录执行。本地演练可将函数体换为 `./artifacts/otero archive "$@"`。

```sh
otero_archive() {
  docker compose -f docker-compose.prod.yml exec -T otero otero archive "$@"
}
otero_archive audit
otero_archive warm --limit 100
otero_archive warm --limit 100 --apply
otero_archive verify --limit 100
otero_archive migrate --limit 100 --apply
otero_archive verify --limit 100
```

`audit` 按名称和大小统计未匹配对象。`warm` 预载压缩文本，`migrate` 写入 ZIP 并回读校验后逐篇切换。省略 `--apply` 可先检查。核查试点文章的 Markdown、结构、图片和 PDF 后扩大批次。

```sh
otero_archive warm --limit 500 --all --apply
otero_archive migrate --limit 500 --all --apply
otero_archive verify --limit 500 --all
```

每批 1 至 500 篇，默认 100。`--workers` 支持 1 至 8，默认 2。每批输出一行 JSON。中断后可重跑 `warm` 或 `migrate`，会跳过已完成项。`verify --after ID` 可从上一批的 `lastID` 后继续。单篇使用 `--key`。

## 回退、恢复与清理

旧文件完整时，`rollback` 核验哈希后切回原目录。恢复指定 ZIP 前先恢复题录、附件关系和 `itemFullText` 行，使用 ZIP 文件名中的 SHA-256 重建压缩内容与索引。

```sh
otero_archive rollback --key "$ITEM_KEY" --apply
otero_archive restore --key "$ITEM_KEY" --version "$ZIP_SHA256" --apply
otero_archive verify --key "$ITEM_KEY"
```

旧文件自归档激活起保留 30 天。到期后先预检，再执行清理。程序核对 ZIP、内容、PDF 校验值和图片范围读取，只清理清单内哈希仍匹配的旧文件。中断后可重跑。清理后使用 `restore` 恢复归档版本。

```sh
otero_archive prune --limit 500 --all
otero_archive prune --limit 500 --all --apply
otero_archive audit
```

需要手动发布已有解析目录时，`archive publish --key KEY --batch BATCH --dir DIR --markdown full.md --apply` 要求指定对应远端批次和本地来源目录。该操作直接发布，执行前核对文献和批次。[归档命令实现](../server/internal/fulltext/command.go)

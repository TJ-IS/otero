# Go 命令与旧脚本迁移

示例从仓库根目录运行。用 `go -C server build -mod=readonly -o ../artifacts/otero ./cmd/otero` 生成二进制，`./artifacts/otero --help` 查看入口。在容器中可用 `docker compose exec -T otero otero --help`。下表列出二进制名之后的参数。

## 旧命令对照

| 原入口                                          | 新参数                                                      | 执行效果                                                               |
| ----------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------- |
| `npm start`、`npm run serve`                    | `serve --port 8090`                                         | 启动 API 和全文 Worker。Web 另用 `npm --prefix web run dev` 或 `start` |
| `npm run migrate`、`npm run seed`               | `migrate`、`seed`                                           | 迁移数据库，`seed` 同时初始化字典                                      |
| `npm run catalog:*`                             | `catalog validate`、`diff`、`apply`、`backfill`、`rollback` | 见 [目录操作](journal-scopes.md)                                       |
| `npm run cli -- list`、`collections`            | `list`、`collections`                                       | 查看顶层记录或集合                                                     |
| `npm run cli -- import`                         | `import [--no-recognize] FILE...`                           | 直接导入，可仅保存附件                                                 |
| `scripts/import-downloads-to-db.mjs`            | `import-downloads [--dir DIR]`                              | 根据文件名 DOI 批量预览                                                |
| `npm run cli -- repair-metadata`                | `metadata repair [--phase 2,3,4]`                           | 预览规则修复，默认 `all`                                               |
| `repair_doi_archive.mjs`                        | `metadata repair-doi`                                       | 根据全文页眉页脚核查 DOI 和期刊                                        |
| `enrich_all.mjs`                                | `metadata enrich [--delay 200]`                             | 预览 Crossref 映射，批次间延迟单位为毫秒                               |
| `extract_all.mjs`                               | `metadata extract`                                          | 预览全文题录提取结果                                                   |
| `npm run cli -- extract-abstracts`              | `metadata abstracts --method rules`                         | 从结构、Markdown 和纯文本提取摘要                                      |
| `scripts/extract-missing-abstracts.mjs`         | `metadata abstracts --method llm`                           | 用模型提取缺失或占位摘要                                               |
| `npm run cli -- parse`、`parse-all`             | `fulltext parse KEY`、`fulltext parse-all`                  | 提交远端解析                                                           |
| `npm run cli -- parse-status`、`index-fulltext` | `fulltext status`、`fulltext index`                         | 查看状态、写入索引                                                     |

## 常用操作

```sh
./artifacts/otero collections
./artifacts/otero list --type journalArticle
./artifacts/otero list --collection "$COLLECTION_KEY" --include-deleted
./artifacts/otero import paper.pdf
./artifacts/otero import --no-recognize appendix.pdf
./artifacts/otero import-downloads --dir data/inbox --limit 20 --log data/import.jsonl
./artifacts/otero metadata repair --keys "$ITEM_KEY" --phase 2,3
./artifacts/otero metadata enrich --limit 10 --concurrency 2 --delay 500
./artifacts/otero metadata extract --threshold 0.8 --type-threshold 0.9 --limit 5
./artifacts/otero metadata abstracts --method rules --limit 100
```

`list` 按页遍历并打印键、类型、标题和作者。`import` 按文件顺序执行，输出文件名、生成的键和识别来源。参数放在文件名前。

## 批量预览、写入和重试

`import-downloads` 和全部 `metadata` 子命令默认预览，也可显式传 `--dry-run`。预览会生成报告，元数据任务还可能调用 Crossref 或模型。核查报告后，使用同一组筛选参数加 `--apply` 执行。应用时重新读取候选和外部结果。`--apply` 与 `--dry-run` 互斥。

- `--keys K1,K2` 仅限元数据任务，与各动作的候选条件取交集。`--limit N` 控制扫描数量，默认 0 表示全部。`--concurrency N` 控制并发，至少为 1。
- `--threshold` 默认 0.8。`extract` 的类型阈值 `--type-threshold` 默认 0.9，允许 `--overwrite` 覆盖现有值。各任务的筛选和覆盖规则见 [导入与修复](ingestion.md)。
- `--log PATH` 追加到指定文件，`.csv` 使用 CSV，其他后缀使用 JSON Lines。省略时在当前目录下的 `data/` 按动作和 UTC 时间创建报告。`enrich`、`extract`、`repair-doi` 默认 CSV，其他任务默认 JSON Lines。
- 迁移旧报表读取程序时，按 `at`、`apply`、`key`、`action`、`result`、`error` 读取。CSV 的 `result` 为 JSON，JSON Lines 可省略空的结果或错误。下载任务的 `key` 是源文件路径。
- 每条记录独立处理，发生错误后继续处理其他记录，最终以非零状态退出。根据报告筛出失败项，核实已成功的部分后重试。

`catalog backfill` 和归档命令有各自的预检规则。`fulltext parse`、`parse-all` 和 `index` 直接执行，参数、队列和恢复见 [全文与归档](fulltext.md)。

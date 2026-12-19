# 导入 PDF 与维护题录

## 识别一个文件

```sh
./artifacts/otero import paper.pdf
./artifacts/otero import --no-recognize attachment.pdf
```

第一条命令读取 PDF 信息和前几页文字，依次尝试 arXiv、DOI / Crossref 和 ISBN / Open Library。外部识别未命中时，使用本地提取出的标题、年份、DOI、摘要和作者候选。第二条只创建附件。两种形式都直接写入，逐个文件报告结果。

[识别](../server/internal/metadata/recognizers.go) 和 [字段映射](../server/internal/ingest/mapping.go) 供 CLI 与 HTTP 共用。附件使用独立键和对象路径，记录校验值和修改时间。父题录、附件和关联放在同一数据库事务中。提交结果不确定时，程序会复查对象引用，确认没有引用后再删除上传对象。数据关系见 [数据库](database.md)。

## 批量导入

```sh
./artifacts/otero import-downloads --dir data/inbox --limit 20 --log data/preview.jsonl
./artifacts/otero import-downloads --dir data/inbox --limit 20 --apply --log data/applied.jsonl
```

`--dir` 扫描单层目录。省略时依次检查 `data/downloads/unpaywall` 和 `data/downloads/scihub`。文件名形如 `10.1234_paper_one.pdf`，一般将第一个下划线还原为斜杠。`10.25300_` 开头的文件按历史约定还原所有下划线。

预览核对文件名和数据库已有 DOI。写入时再请求 Crossref，检查返回的规范 DOI，按固定顺序锁定两种 DOI 并在事务内重新查重。库内既有的 DOI 链接和 `doi:` 前缀也参与匹配。查重范围为未删除的顶层记录。不同路径可能指向同一规范 DOI，实际新增量以执行报告为准。网络、限流和服务器故障最多尝试四次。

## 选择维护任务

| 命令                  | 候选与修改                                                                                                                                                                |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `metadata repair`     | AIS 顶层题录。阶段 2 清理 DOI URL 和已知格式错误。阶段 3 通过 Crossref 核查异常标题、日期、作者和占位摘要。阶段 4 处理缺失作者，Crossref 未提供人名时可从已完成的全文提取 |
| `metadata repair-doi` | 全文已完成且期刊缺失、DOI 缺失或末尾疑似截断。检查前两页页眉、页脚，补空值或延长已有前缀，尝试匹配 AIS 刊名                                                               |
| `metadata enrich`     | 有 DOI 的顶层记录。按 Crossref 映射更新类型、字段和可用的作者列表，已有值可能被覆盖                                                                                       |
| `metadata extract`    | 有已完成全文且缺少期刊归属。模型返回类型、字段、作者和置信度。写入时校验字段是否适用于目标类型，默认保护已有字段与作者。高置信度 DOI 或刊名也能支持学术文献类型的判断     |
| `metadata abstracts`  | AIS 已完成全文。先识别空值和占位文本，再按 `--method rules` 或 `--method llm` 提取。正常摘要会跳过                                                                        |

先用单条记录检查结果，再对选定记录执行写入。`--keys` 与候选条件同时生效。执行示例如下。

```sh
./artifacts/otero metadata repair --keys "$ITEM_KEY" --phase 2
./artifacts/otero metadata repair --keys "$ITEM_KEY" --phase 2 --apply
./artifacts/otero metadata repair-doi --limit 10
./artifacts/otero metadata abstracts --method llm --threshold 0.9 --limit 5
```

模型模式使用 [外部服务配置](configuration.md)。`repair` 在阶段 4 已配置模型且有可用全文时，预览也会请求模型。若需只检查本地 DOI 规则，指定 `--phase 2`。原先针对个别文献键的一次性更正已移除。任意维护任务完成后按 [报告字段](cli.md) 复核，涉及期刊关联时再执行 `catalog backfill` 查看冲突。

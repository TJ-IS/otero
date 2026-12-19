# 搜索实现与历史基准

以下数值来自分阶段搜索上线前的固定数据集实验。评估其他版本时需保留数据快照、名单版本和硬件条件，并单独记录结果。

2026 年 12 月 18 日，使用同一份本地 PostgreSQL 快照对比旧版 Go 服务 `9766877` 和新版 `staged`。范围为 `all`，版本为 `ais@v1,utd24@v1,ft50@2026`。59 本期刊合计 67,943 条可见记录，其中 14,352 条有全文。测试机为 Linux x86-64、Ryzen 7 5700X、16 个逻辑 CPU。PostgreSQL 18.7 在本机 Docker 中运行，`shared_buffers=128MB`、`work_mem=4MB`。生产机为 2 vCPU ARM64，线上数据规模和缓存条件均有差异，线上延迟需在发布后单独测量。

## 历史结果与召回

在 [55 组查询](../scripts/benchmark/search-queries.json) 中，6 篇已知论文各用 DOI、DOI 链接和完整标题检索一次。Hit@1 从 5/18 提升到 18/18，MRR@10 从 0.3343 提升到 1.0000。该指标反映已知论文的定位能力。主题检索的相关性仍需人工标注样本才能评价。

| 查询方式 | 旧版首位命中 | 新版首位命中 |
| -------- | -----------: | -----------: |
| DOI      |          3/6 |          6/6 |
| DOI 链接 |          0/6 |          6/6 |
| 完整标题 |          2/6 |          6/6 |

逐页比对 24 组查询的全部文献键。按查询分别计数，旧版共 8,832 条，新版共 8,838 条，移除 0 条。5 个 DOI 链接和 1 个带末尾句号的 DOI 各补回目标论文。其余 49 组查询的总数与旧版相同。以 `10.2307/249008` 为例，目标论文从第 7 位升至首位，另外 6 条匹配项仍可浏览。用完整标题检索时，该论文从前 20 名之外升至首位，总数为 1,493。

对 `blockchain`、带年份和全文筛选的 `digital transformation`、`10.2307/249008` 分别导出 RIS 和 BibTeX，记录数依次为 507、1,704、7。两端导出内容逐字节相同，且与列表首页的文献顺序一致。

## 历史响应时间

使用本机 HTTP 请求，计时包含 API、数据库、传输和 JSON 解析。每个核心用例、每档并发先预热 5 次，再测 30 次，按成功样本的最近秩计算分位数。下表为单并发，单位为毫秒。两版的核心用例均为零请求错误。

| 用例                              |   旧 P50 | 新 P50 |   旧 P95 | 新 P95 | P95 变化 |
| --------------------------------- | -------: | -----: | -------: | -----: | -------: |
| DOI 定位 `/items/by-doi`          |   260.45 |   4.95 |   290.48 |   5.69 |   −98.0% |
| DOI 通用检索                      |   124.35 |  47.46 |   127.92 |  49.48 |   −61.3% |
| 完整长标题 `title-1`              | 1,413.78 | 474.69 | 1,514.17 | 578.20 |   −61.8% |
| `digital transformation` 前 20 条 |   475.97 |  58.98 |   530.97 |  60.56 |   −88.6% |
| 同主题前 50 条                    |   745.25 |  61.84 |   834.75 |  66.02 |   −92.1% |
| `blockchain` 文献及作者 `/search` |   370.74 |  16.02 |   454.42 |  16.72 |   −96.3% |
| 零结果 `数字化转型`               |   148.05 |   4.44 |   174.86 |   4.84 |   −97.2% |
| `digital transformation` 分面     |    62.37 |  73.94 |    67.08 |  78.13 |   +16.5% |
| 无关键词浏览                      |   240.19 | 217.14 |   313.54 | 268.85 |   −14.3% |

| 用例         | 并发 2 旧 / 新 P95 | 并发 4 旧 / 新 P95 | 并发 8 旧 / 新 P95 |
| ------------ | -----------------: | -----------------: | -----------------: |
| 主题前 20 条 |     613.89 / 62.57 |     676.35 / 69.91 |    805.19 / 133.50 |
| 文献及作者   |     485.11 / 17.00 |     389.30 / 24.03 |     531.07 / 40.75 |
| 零结果       |      203.05 / 4.85 |      166.42 / 8.77 |     206.37 / 13.46 |

单并发分面 P95 增加 11.05 毫秒，双并发从 77.17 变为 75.28 毫秒。分面沿用相同的候选集合，需要处理额外的标题空白和 DOI 规范化匹配。两项通配符查询 `%` 和 `_` 均匹配全部 67,943 条记录，新版单次耗时分别约 947 毫秒和 778 毫秒。

另对主题前 20 条做一轮串行资源采样。预热 5 次后连续请求 30 次，PostgreSQL 容器消耗的 CPU 时间从 18.02 秒降至 1.72 秒。两轮新增数据库临时文件均为 0。容器匿名内存在两轮起止时分别为 170 / 166 MiB 和 170 / 170 MiB，仅代表采样时刻。CPU 统计覆盖整个数据库容器。

## 实现

- Go 在 [查询构造器](../server/internal/store/search.go) 中组合 [候选查询](../server/internal/store/sql/search_hits.sql)、[分页排序](../server/internal/store/sql/search_page.sql) 和 [全文摘录](../server/internal/store/sql/search_snippet.sql)。复用 `itemFullText_tsv_gin`、`itemDataValues_value_trgm_idx`、`creators_name_trgm_idx`。部署沿用现有数据库结构和索引。
- 先合并全文、元数据和作者命中，再按文献 ID 去重。优先级依次为精确 DOI、精确标题、标题子串、作者、摘要、期刊、DOI 子串、纯全文。标题精确匹配折叠空白并忽略大小写。DOI 链接及末尾标点规范化仅补充精确匹配，原查询继续用于查找引用。范围、公开可见性、资源和年份过滤均在计数与分页前应用。
- 当目标页需要全文结果时才给纯全文候选计算 `ts_rank`。若存在精确标题，评分使用原词并去掉英文停用词，全部为停用词时用回原查询。召回与摘录始终使用完整查询。以修改时间和文献 ID 打破同分，保证固定数据集下跨页顺序稳定。
- 只有当前页的纯全文命中才执行 `ts_headline`。同时命中元数据和正文的论文返回 `fulltextHit=true`、`fulltextSnippet=null`。网页优先显示含检索词的摘要片段，其次为正文摘录，再次为摘要开头。关键词导出在一条 SQL 查询中完成排序，跳过摘录。Go 每 200 条编码一次，最终响应仍保存在内存中。

## 配置与回退

默认使用 `OTERO_SEARCH_PIPELINE=staged`、`OTERO_PG_RANDOM_PAGE_COST=1.1`。新连接在会话内设置随机页成本，包括断线后重建的连接。该参数影响同一连接的全部查询。部署后可用下方命令对比相同版本期刊范围和同一批文献，重点复查分面、长标题与资源消耗。

将 `OTERO_SEARCH_PIPELINE` 设为 `legacy` 并重启服务可恢复默认检索的旧排序和摘录。显式指定 `searchIn` 时仍使用分阶段检索。若还需恢复原 Go 服务的执行计划环境，将 `OTERO_PG_RANDOM_PAGE_COST` 设为数据库原值，本次基线为 `4`。按这两个参数回退后，55 组查询的总数与全部已知论文名次均与旧版吻合。

## 在同一快照上复测

在同一份只读快照上分别启动旧版和新版 Go 服务。以下命令假设其端口为 18081、18082。[基准脚本](../scripts/benchmark/search.mjs) 只调用 `/api/open/v1` 的 GET 端点，先发现范围和期刊。JSON 包含每次请求耗时，CSV 为汇总。`rank=0` 表示目标论文在返回页中缺席。

```sh
node scripts/benchmark/search.mjs --base http://127.0.0.1:18081 --out artifacts/search/base
node scripts/benchmark/search.mjs --base http://127.0.0.1:18082 --out artifacts/search/staged --compare artifacts/search/base.json

for concurrency in 1 2 4 8
do
  queries=core
  if [ "$concurrency" -gt 2 ]; then queries=topic20,combined,zero; fi
  node scripts/benchmark/search.mjs --base http://127.0.0.1:18081 --queries "$queries" --warmup 5 --repeat 30 --concurrency "$concurrency" --out "artifacts/search/base-$concurrency"
  node scripts/benchmark/search.mjs --base http://127.0.0.1:18082 --queries "$queries" --warmup 5 --repeat 30 --concurrency "$concurrency" --out "artifacts/search/staged-$concurrency" --compare "artifacts/search/base-$concurrency.json"
done

queries=doi-1,doi-2,doi-3,doi-4,doi-5,doi-6,url-1,url-2,url-3,url-4,url-5,url-6,title-1,title-2,title-3,title-4,title-5,title-6,topic20,combined,year,range,zero,term-49
node scripts/benchmark/search.mjs --base http://127.0.0.1:18081 --queries "$queries" --sets --out artifacts/search/base-sets
node scripts/benchmark/search.mjs --base http://127.0.0.1:18082 --queries "$queries" --sets --out artifacts/search/staged-sets --compare artifacts/search/base-sets.json
```

逐项检查 CSV 中的错误率、总数变化、目标名次和分位数。用 `--sets` 对比适用查询的全部文献键，查看新增和移除项。公开接口的固定快照检查见 [测试指南](testing.md)。

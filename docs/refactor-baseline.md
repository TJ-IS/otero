# 性能基线（Phase 1 完成后）

环境：本机沙箱库 `otero_refactor`（postgres:18-alpine @ 5433，已加 2 索引 + PG 参数调优）
对比：同一台机、同一个库，Node 实现 vs Go 实现，各端点 5 次取中位数

## 接口延迟（ms）

| 端点 | Node | Go | 差异 |
|---|---|---|---|
| `/journals` | 437 | 417 | -5% |
| `/facets` | 566 | 574 | +1% |
| `/stats/overview` | 410 | 422 | +3% |
| `/stats/timeline` | 431 | 433 | ±0% |
| `/articles?pageSize=20` | 351 | 366 | +4% |
| `/articles?q=blockchain` | 335 | 332 | -1% |

**关键结论：延迟基本持平。**

这不是 Go 实现的问题，而是验证了计划 §0 的判断——**500ms 级的耗时几乎全部在 PostgreSQL**，
不在运行时。同样的 SQL 用两种语言跑，差异落在噪声范围内。

## 运行时资源

| 指标 | Node | Go | 改善 |
|---|---|---|---|
| 常驻内存 | 442 MiB | **24 MiB** | **-95%** |
| 产物体积 | 650 MB 镜像 | **16 MB** 静态二进制 | -97% |
| 冷启动 | ~3–8 s | **0.47 s** | -90% |

## 交付价值排序（修正后）

1. **契约一致性**：55/55 byte-identical —— 重构不改变对外行为
2. **资源效率**：内存降 95%，镜像降 97%，冷启动降 90% —— 这决定了单机能承载多少实例、能否快速水平扩展
3. **延迟**：持平。要降延迟必须动物化视图 / 查询形状，那是 Phase 5

## 若要真正降延迟（留待 Phase 5）

- `facets` 566ms 的构成：遍历 68,148 条目的 136,281 行字段聚合
- `stats/overview` 410ms：5 个 COUNT + 3 个 LEFT JOIN
- 唯一出路：物化视图 `mv_facets` / `mv_item_summary`，`REFRESH CONCURRENTLY` 调度
- 预期：`facets` 566 → < 30 ms，`overview` 410 → < 50 ms

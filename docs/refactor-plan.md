# Otero 重构实施计划（Go 后端 + MUI 前端）

状态：草案 v1　｜　编写依据：2026-12 对生产库 `82,654 items` 与线上服务的实测
本文记录最初的重构方案。当前实现见 [Go 后端](../server/README.md) 和 [Next.js 与 Liquid Glass 前端](../web-mui/README.md)。

---

## 0. 先读这一段：实测结论改变计划的形状

计划的目标是「提升性能」。所以在排期之前，先把性能到底卡在哪里测清楚。结论和直觉相反：

**当前 0.5–0.8 秒的服务端耗时，主要不是 Node.js 造成的，是 EAV 查询形状 + 缺索引造成的。**
换成 Go 而不动查询，延迟基本不会变。

### 实测基线（2026-12）

| 位置                        | 端点                                | TTFB         |
| --------------------------- | ----------------------------------- | ------------ |
| 容器内直连 `127.0.0.1:4321` | `/api/open/v1/articles?pageSize=20` | 510 ms       |
| 同上                        | `/api/open/v1/search?q=blockchain`  | 550 ms       |
| 同上                        | `/api/open/v1/stats/overview`       | 597 ms       |
| 同上                        | `/api/open/v1/journals`             | 674 ms       |
| 同上                        | `/api/open/v1/facets`               | 776 ms       |
| 公网 `ais-basket.xyz`       | 同上区间                            | 829–1,754 ms |

容器内 → 公网差约 **250 ms**，是 Cloudflare 隧道开销；剩下的 **500–780 ms 全部在服务端**。

主机是 **2 vCPU aarch64 / 11 GB**，`otero` 容器空闲时 CPU 0.01%、内存 180 MiB。
CPU 几乎不动 → 说明时间花在等 PostgreSQL，不是在算。

### 两个用 EXPLAIN ANALYZE 定位到的真因

**① `facets` = 462 ms，`itemData` 全表扫 + 磁盘外部排序**

```
Seq Scan on items          (68,148 rows)
Parallel Seq Scan on itemData  (778,835 rows, 3 workers)
Sort  rows=136,281  Sort Method: external merge  Disk: 5000kB
Execution Time: 462.466 ms
```

`itemData` 上只有 `pkey(itemID, fieldID)` 和 `value_idx(valueID)`，**没有 `(fieldID)` 前导索引**。
所以「取全部条目的 publicationTitle / date」只能扫 778k 行再按 13.6 万组排序溢出到磁盘。

**② `journals` 等所有题录筛选用 GIN 三元组索引做等值匹配**

```
Bitmap Index Scan on "itemDataValues_value_trgm_idx"  (20.888 ms)
  Index Cond: (value = target.name)
  Rows Removed by Index Recheck: 1,242
```

`itemDataValues.value` 上有 `md5(value)` 唯一索引和 GIN trgm，**没有普通 btree**。
但 `value` 是整个 EAV 模型里被等值查询最多的列（期刊名、DOI、年份都在这）。

### ③ 第三个真因：生产 PG 是默认配置，没有按 11GB 内存调优

```
work_mem            4MB        ← 导致聚合排序溢出到磁盘
shared_buffers    128MB        ← 主机 11GB，只用了 1%
effective_cache_size 4GB
```

会话级实测（不改任何 schema、不改任何配置文件，仅设置参数）：

| 场景                                     | facets 核心聚合                                    |
| ---------------------------------------- | -------------------------------------------------- |
| 现状（work_mem 4MB）                     | 232 ms，`Sort Method: external merge Disk: 5000kB` |
| `work_mem=32MB`                          | 135 ms，`HashAggregate`，无磁盘溢出                |
| `work_mem=64MB` + `random_page_cost=1.1` | 180 ms                                             |

`work_mem=32MB` 是拐点：排序在内存内完成后计划器改用 HashAggregate，省掉 5MB 磁盘溢出。

**这是三个真因里成本最低、风险最小的一个**：只是 `postgresql.conf` 的参数，
不碰表、不碰列、不碰数据。改完重启 PG 生效，随时可回退。

### 索引实测：收益小于预期，必须诚实记录

在沙箱库上实际执行了 D1-B 提出的两条索引：

| 端点       | 加索引前 | 加索引后   | 改善     |
| ---------- | -------- | ---------- | -------- |
| `facets`   | 838 ms   | 604–638 ms | **-25%** |
| `journals` | 446 ms   | 430–437 ms | -3%      |

原因：`facets` 的瓶颈是「扫全部 68k 条目的字段值再聚合」，索引只能加速
「找到期刊名是哪一行」，无法避免「遍历全部 136k 行做分组」。真正解决它的是
**物化视图 / 预聚合**（Phase 5），不是索引。

所以 D1 的决策需要修正：**两条索引不是银弹，`work_mem` 和物化才是。**

### 这对计划意味着什么

- 如果目标是「同样的查询用 Go 跑快一点」：收益是序列化、GC、冷启动，乐观估计 20–30%，**到不了 100 ms 级别**。
- 真正的数量级提升来自两处：**索引**（不改表结构，纯附加）和 **查询形状重写**（把 EAV pivot 收敛成少数几条固定查询 / 物化视图 / 读模型表）。
- 而你设的约束是「重构完成前数据库不动」。这两件事直接冲突，**必须在 Phase 0 决策**（见 §3）。

我把这条写成计划的第一条，因为如果按「直接翻语言」的思路排期，重构完成后会发现性能没达标，而那时约束已解除，等于白走一遍。

---

## 1. 现状盘点

### 后端（待替换）

| 项         | 数值                                                                          |
| ---------- | ----------------------------------------------------------------------------- |
| 代码量     | 15,878 行 ESM JavaScript                                                      |
| 路由处理器 | 23 个（`src/api/routes/*.js`）                                                |
| Service    | 29 个（`src/services/*.js`，8,261 行）                                        |
| Repository | 8 个（`src/repositories/*.js`，2,969 行）                                     |
| 最大单文件 | `itemRepo.js` 1,092 行、`adminService.js` 979 行、`fulltextService.js` 868 行 |
| 对外契约   | `/api/open/v1` 18 个 GET，被 `AGENTS.md` 定义为**稳定契约**                   |
| 测试       | 148 个用例，全部需要真 PG                                                     |

### 前端（待替换）

| 项       | 数值                                                                                |
| -------- | ----------------------------------------------------------------------------------- |
| 代码量   | 16,486 行 JSX                                                                       |
| 组件     | 40+ 业务组件 + 22 个 shadcn/ui 基础组件                                             |
| 产物体积 | `web/dist` 8.5 MB / 209 个 chunk，主 chunk 540 KB                                   |
| 依赖     | React 19 + Radix(17 个包) + Tailwind + recharts + d3-force + KaTeX + i18next + viem |

### 数据库（冻结对象）

PostgreSQL 18.6，36 张表：

| 表                 | 行数                  |
| ------------------ | --------------------- |
| `items`            | 82,654（可见 68,148） |
| `itemData`         | 778,835               |
| `itemDataValues`   | 307,599               |
| `itemCreators`     | 173,208               |
| `item_identifiers` | 121,725               |
| `creators`         | 66,984                |
| `itemAttachments`  | 14,436                |
| `itemFullText`     | 14,433                |

**遗留问题（重构期间只记录、不处理）**：14 张表在生产有真实数据（`journals` 76 行、`item_identifiers` 12 万行）但**没有任何代码读写**，且全盘找不到建表脚本。Go 侧不要顺手实现它们，等业务决定。

---

## 2. 约束与设计原则

| #   | 约束                          | 落实方式                                                                  |
| --- | ----------------------------- | ------------------------------------------------------------------------- |
| C1  | 重构完成前不改数据库          | Phase 0 固化快照；Go 只做与 Node 完全相同的 SQL；DDL 变更全部列入 Phase 5 |
| C2  | `/api/open/v1` 是对外稳定契约 | 用 golden JSON 快照做逐字节比对，先固化再动代码                           |
| C3  | 重构期间站点不停服            | 双跑 + 按路径灰度，Node 保留为回滚路径直到 Phase 5 结束                   |
| C4  | 数据继续只增不减              | Phase 0 之后生产库设为只读（除既有写入路径），重构不写任何业务数据        |
| C5  | 前端必须用 MUI                | MUI 只支持 React → 框架选型收窄为 Next.js / Vite+React                    |

### 一条不做的事

**不做「先 Go 后前端」的串行**。前端重构只依赖 HTTP 契约，不依赖后端语言，可以和 Go 并行推进。
串行会让周期翻倍，而两者唯一的耦合点（JSON 字段形状）用 C2 的 golden 快照就锁死了。

---

## 3. Phase 0：冻结与基线（2 周）

目的：让「重构」成为一个可以判定成功与否的工程，而不是一次信仰跳跃。

### 0.1 数据库快照

- [ ] `pg_dump -Fc` 全量 + `pg_dump --schema-only` 各一份，落到独立存储（当前 799 MB 级别的库，压缩后约 200 MB）
- [ ] 用 `postgres:18-alpine` 起**快照沙箱**（本地 5433 那套 `otero-test-db` 已有基础，扩成 `otero-refactor-db` 并导入全量）
- [ ] 沙箱给 Go 开发和压测用；生产库在 Phase 0 结束后**只读**
- [ ] 确认生产 `schemaVersion` 现状（当前同时存在 `6` 和 `10` 两行），**记录但不整理**——这就是 C1

> ⚠️ 我这轮已经把 `schemaVersion` 在代码里推到 7 并把 14 张表写进了 `src/db/schema.postgres.sql`。
> **这属于代码侧变更，生产库未动。但在这份计划里它现在是一个冻结项**：不要把这版镜像部署到生产，
> 否则 `migrate` 会往生产的 `schemaVersion` 插一行 7，等于破了 C1。要么回滚这一处，要么 Phase 5 一起上。

### 0.2 契约快照（这是整个计划的安全网）

- [ ] 写一个抓取脚本：对 `/api/open/v1` 全部 18 个端点 + 内部读接口，用固定参数集（覆盖空结果、单页、满页、筛选组合、404）请求生产，把 `status + headers + body` 存成 golden 文件
- [ ] 参数矩阵至少覆盖：`journal` / `journals` / `year` / `yearFrom` / `yearTo` / `type` / `page` / `pageSize=100` / `q` / `format=bibtex|ris`
- [ ] 产物入库到 `test/contract/golden/*.json`，作为 Go 实现的验收标准
- [ ] 同样为 `seoService`（sitemap.xml / robots.txt / llms.txt / 11 个页面的 SSR shell）抓快照

### 0.3 压测基线

- [ ] 用 `k6` 或 `oha` 对沙箱跑固定场景：列表分页、facets、search、单条详情、作者图谱
- [ ] 记录 **p50/p95/p99、RPS、内存占用**，作为 Go 版的对照
- [ ] 场景脚本入库 `perf/k6/*.js`

### 0.4 关键决策（必须在本阶段结束前定）

**决策 D1：索引例外是否放行？**

**（决策已执行，以下为实测后的修正版）**

用户在 Phase 0 授权：把生产数据搬到本机重构，不动生产环境；索引决策由我按最佳实践定。

在沙箱库上实测后，确定的方案是 **D1-C**：

| 方案                            | 内容                              | 实测后果                                                                         |
| ------------------------------- | --------------------------------- | -------------------------------------------------------------------------------- |
| ~~D1-A 严格不动~~               | 不碰 DB                           | `facets` 838 ms，不达标                                                          |
| ~~D1-B 仅加 2 个索引~~          | 两条 `CREATE INDEX CONCURRENTLY`  | **仅 -25%**（838→630 ms），远不如预期                                            |
| **D1-C 索引 + PG 参数（采纳）** | 2 条索引 + `work_mem=32MB` 等参数 | 索引 -25%；`work_mem` 再让聚合 232→135 ms。两者叠加约把 `facets` 压到 350–400 ms |

**关键认知修正**：`facets` 的真正瓶颈是「扫全部 68k 条目的字段值再聚合 136k 行」，
索引无法避免这个遍历。**要进 100 ms 级别只能靠物化视图**，那属于 Phase 5。
因此 Phase 1–4 的性能目标按 D1-C 重设（见 §7）。

PG 参数调整（`postgresql.conf`，非 schema 变更）：

```ini
work_mem = 32MB              # 4MB → 32MB，消除聚合排序的磁盘溢出
shared_buffers = 2GB         # 128MB → 2GB，主机 11GB，约 20%
effective_cache_size = 6GB   # 4GB → 6GB
random_page_cost = 1.1       # 4 → 1.1，SSD 存储
maintenance_work_mem = 512MB # 加速 VACUUM / CREATE INDEX
```

注意：`work_mem` 是「每个排序/哈希操作」的上限，不是进程总量。设为 32MB 时
若单查询有 4 个并发排序，最坏占用 128MB。以本库的查询形状（最多 2–3 个聚合）
和 11GB 内存，这个值安全。

推荐 B，理由是这两个索引**不改 schema 形状**，只补 PostgreSQL 的访问路径，和「数据库不变动」的意图不冲突（数据、列、表、外键全部原样）：

```sql
-- ① 补 itemDataValues.value 的等值访问路径（目前只有 md5 唯一索引 + GIN trgm）
CREATE INDEX CONCURRENTLY IF NOT EXISTS "itemDataValues_value_btree_idx"
  ON "itemDataValues" USING btree (value);

-- ② 补 itemData 的 fieldID 前导路径（facets / 时间线 / 期刊分布全依赖）
CREATE INDEX CONCURRENTLY IF NOT EXISTS "itemData_field_idx"
  ON "itemData" USING btree ("fieldID", "valueID");
```

`CONCURRENTLY` 不锁表，可在线执行；单条几秒到几十秒。**这是整个计划里性价比最高的两个动作。**

若选 A，请在 §7 的验收指标里把 `facets` p95 目标从 100 ms 改为 500 ms，并接受「重构后仍需一次 DB 优化」。

**决策 D2：前端框架**
必须用 MUI → 只剩 React 阵营。选项见 §5.2，建议 Next.js App Router。

**决策 D3：`itemRepo.js` 是否在 Go 侧重新设计查询形状**
建议**不**在 Phase 1-4 重写，先 1:1 移植拿到性能对照；查询形状优化进 Phase 5。否则无法归因「是 Go 快的还是 SQL 改快的」。

### Phase 0 出口条件

- 沙箱库可连接、行数与生产一致
- golden 快照覆盖 18 个端点，用 Node 版跑能 100% 复现
- 压测脚本能产出 p50/p95 报告
- D1/D2/D3 已签字

---

## 4. 后端：Go 重构

### 4.1 技术选型

| 关注点     | 选型                                                                             | 理由                                                                  |
| ---------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| HTTP       | `chi` + `net/http`                                                               | 标准库兼容、中间件模型简单；不需要 gin 的绑定魔法                     |
| 数据库     | `pgx/v5` + `pgxpool`                                                             | 原生 PG 协议、COPY 批量、`pgx.Rows` 零反射                            |
| 查询层     | `sqlc`                                                                           | 从 SQL 生成类型化 Go 代码，杜绝字符串拼 SQL；与"查询形状审计"天然契合 |
| 校验       | `go-playground/validator`                                                        | 替代 zod 的 schema 校验                                               |
| 鉴权       | `lestrrat-go/jwx/v2`（EIP-191 验签 + JWT）+ `ethereum/go-ethereum` 的 `accounts` | 对应现有 `viem` + `jose`                                              |
| 对象存储   | `minio-go/v7`                                                                    | 与现有 `minio` SDK 同协议，R2 兼容                                    |
| PDF 元数据 | `pdfcpu`（结构）+ 保留 MinerU HTTP 做全文                                        | 现有 `pdfjs-dist` 只用于抽取内嵌元数据与首页文本                      |
| 迁移       | `golang-migrate`                                                                 | **但 Phase 0–4 不启用**，DDL 全部走既有 schema，Phase 5 再接管        |
| 日志       | `slog`                                                                           | 标准库，结构化                                                        |
| 测试       | `go test` + `httptest` + `testcontainers-go`                                     | 契约测试直接吃 §0.2 的 golden                                         |

### 4.2 模块映射

| 现行 JS                                               | Go 包                                      | 行数   | 备注                           |
| ----------------------------------------------------- | ------------------------------------------ | ------ | ------------------------------ |
| `src/api/*`                                           | `internal/httpapi/`                        | 2,190  | 路由 + 中间件                  |
| `src/db/*`                                            | `internal/store/pg/`                       | 909    | sqlc 生成                      |
| `src/models/*`                                        | `internal/domain/`                         | 591    | 纯结构体                       |
| `src/repositories/*`                                  | `internal/store/`                          | 2,969  | 逐文件对应，SQL 原样搬         |
| `src/services/openApiService.js`                      | `internal/openapi/`                        | 519    | 契约相关，最高优先             |
| `src/services/seoService.js`                          | **删除**（若选 Next.js）或 `internal/seo/` | 815    | 见 §5.2                        |
| `src/services/fulltext*.js`                           | `internal/fulltext/`                       | 1,046  | MinerU 客户端 + worker         |
| `src/services/import/crossref/extract/calibrate/chat` | `internal/ingest/` `internal/llm/`         | ~2,000 |                                |
| `src/services/merkleService.js`                       | `internal/merkle/`                         | 220    | 注意与现有根哈希算法逐字节一致 |
| `src/services/graphAnalysis.js`                       | `internal/graph/`                          | 275    | Louvain → `gonum` 或移植       |
| 根目录一次性脚本 `*.mjs`                              | `cmd/` 子命令                              | —      | 顺带收敛掉                     |

### 4.3 分阶段与出口条件

**Phase 1（3 周）：只读 Open API**

范围：`/api/open/v1` 全部 18 个端点 + 健康检查。
方法：SQL 从 `openApiRepo.js` **逐字搬**（D3），sqlc 生成，golden 比对。
出口：

- [ ] 18 个端点 golden 全部 byte-identical
- [ ] p95 不劣于 Node（同 SQL 下应更优）
- [ ] 灰度：Nginx 按 `X-Otero-Backend` header 或 5% 流量分流，线上对比 24h

**Phase 2（4 周）：只读内部 API + 鉴权**

范围：items / collections / journals / authors / stats / merkle / fulltext 读 / seo
出口：

- [ ] 钱包签名登录（EIP-191）与 JWT 签发验证通过，旧 token 仍有效
- [ ] PDF 短链签名（HMAC + TTL）与 Node 版互认
- [ ] 作者图谱接口返回结果与 Node 完全一致（同构图，节点顺序可比）

**Phase 3（4 周）：写路径**

范围：import / PDF 上传 / MinerU worker / extract / calibrate / chat(SSE) / admin
出口：

- [ ] 在沙箱库上跑一轮完整导入（≥1,000 条），与 Node 版结果逐字段 diff
- [ ] MinerU 任务队列断点续跑
- [ ] LLM 流式（SSE）行为一致

**Phase 4（3 周）：双跑与切换**

- [ ] 全量流量切 Go，Node 保留容器但只接 internal
- [ ] 观察 2 周，无 P1 故障后下线 Node

---

## 5. 前端：MUI 重构

### 5.1 先修一个隐含前提

现行 `web/dist` 8.5 MB / 209 chunk，主 chunk 540 KB。但**这不是前端慢的主因**——线上 TTFB 主要耗在服务端（见 §0）。
前端重构的收益是：首屏、交互流畅度、移动端、可维护性，以及**顺带消灭 815 行服务端 SEO 拼装代码**。

### 5.2 框架选型（D2）

| 方案                              | 性能                  | MUI            | SEO                  | 迁移成本 | 结论                                                       |
| --------------------------------- | --------------------- | -------------- | -------------------- | -------- | ---------------------------------------------------------- |
| **Next.js 15 App Router（推荐）** | RSC + 流式 + 自动分包 | ✅ v7 完整支持 | 服务端渲染原生       | 中       | `seoService.js` 全部删掉，sitemap/llms.txt 用 metadata API |
| Vite + React 19 + React Compiler  | 客户端最优，无 RSC    | ✅             | 需保留后端 SSR shell | 低       | 改动最小，但 SEO 那 815 行还要留                           |
| SvelteKit / SolidStart            | 更优                  | ❌ 无 MUI      | 好                   | 高       | **排除**——与 MUI 要求冲突                                  |

**推荐 Next.js**，决定性理由不是性能，是它能吃掉 `seoService.js` 这 815 行：
现在的架构是「Node 后端手工拼 sitemap.xml + robots.txt + llms.txt + 11 个页面的 HTML shell 给爬虫」，
Next.js 的 metadata / `sitemap.ts` / `robots.ts` 让这些变成声明式，且天然与页面内容同步。

### 5.3 组件映射（Radix + Tailwind → MUI）

| 现行                                                | 目标                                           |
| --------------------------------------------------- | ---------------------------------------------- |
| 22 个 `web/src/components/ui/*.jsx`（shadcn）       | MUI 原生组件，删除整层                         |
| Tailwind 主题（`index.css` + `tailwind.config.js`） | `createTheme()` + `ThemeProvider`，CssBaseline |
| `next-themes`                                       | `useColorScheme` (MUI v7)                      |
| `sonner`                                            | `Snackbar` / `Alert`                           |
| `@tanstack/react-virtual`                           | 保留（MUI 无等价物）                           |
| `recharts`                                          | 保留或换 MUI X Charts                          |
| `d3-force` 作者图谱                                 | 保留 d3-force，仅换外壳                        |
| `react-markdown` + `katex`                          | 保留                                           |
| `i18next`                                           | 保留                                           |
| `viem`                                              | 保留（钱包签名）                               |

`plans/001..010` 里那 10 个动效计划是给当前 shadcn/Tailwind 体系写的，**不能平移**：
Radix 的 `data-state` 动画钩子在 MUI 里不存在。MUI 用 `theme.transitions` + `Fade/Grow/Zoom`。
这些 plan 要么废弃，要么在 MUI 体系下重写为 `theme.transitions.create()` + `Motion`（若引 framer-motion）。

### 5.4 分阶段

| 阶段 | 内容                                                                             | 出口条件                                    |
| ---- | -------------------------------------------------------------------------------- | ------------------------------------------- |
| F0   | 契约 golden（与 §0.2 共用）+ 组件清点                                            | 每个页面依赖的接口字段有快照                |
| F1   | Next.js 骨架 + MUI 主题 + 布局壳 + i18n                                          | 静态页可渲染，主题与现网视觉对齐            |
| F2   | 只读页面：`/`、`/library`、`/journals`、`/search`、`/items/:key`、`/authors/:id` | 逐页与现网视觉 diff < 阈值，Lighthouse 达标 |
| F3   | 仪表盘 + 管理后台                                                                | 图表、图谱、Merkle 视图功能对齐             |
| F4   | 写路径页：导入、校准、抽取、聊天                                                 | SSE 流式正常                                |
| F5   | SEO 迁移：删 `seoService`，改 Next metadata                                      | sitemap/robots/llms.txt 与旧版等价          |

前端可与 Phase 1 并行（契约已锁）。

---

## 6. 数据库计划（严格冻结版）

### 6.1 冻结规则

1. **不新增/删除/改名任何表、列、外键、约束、枚举值**
2. **不写任何 DDL**，唯一例外是 D1 若选 B 的那两条 `CREATE INDEX CONCURRENTLY`
3. **不启用 `golang-migrate`**，Phase 0–4 Go 侧只读既有 schema
4. **不部署本轮我改的 schema v7 代码**（会往 `schemaVersion` 写行）
5. `schemaVersion` 的两行 `6` / `10` 保持原样

### 6.2 Go 侧如何在不改库的前提下保证正确性

| 风险                                        | 对策                                                     |
| ------------------------------------------- | -------------------------------------------------------- |
| sqlc 需要知道列类型                         | 对沙箱库跑 `sqlc generate`，生产同构，类型必然一致       |
| EAV 动态字段（`itemDataValues` 任意字符串） | 保持现有「`fields` 表查 fieldID + 拼 SQL」模式，不改模型 |
| `tsvector` / `pg_trgm` 全文检索             | 继续用现有 `itemFullText.tsv` + GIN，Go 只改调用方       |
| 并发写                                      | Phase 0 后生产只读，不存在并发写入问题                   |
| 现有 schema 里没有的列                      | 若 Go 侧发现需要新列，**记入 Phase 5 backlog，不实现**   |

### 6.3 Phase 5（重构完成后）才允许做的事

按 ROI 排序：

1. **索引补齐**（若 D1 选 A，这两条挪到这里）
   - `itemDataValues.value` btree
   - `itemData(fieldID, valueID)` btree
2. **读模型表 / 物化视图**
   - `mv_item_summary`：条目 + 期刊 + 年份 + DOI + 有无 PDF/全文，一条 SQL 出列表页
   - `mv_facets`：期刊/年份/类型分布预聚合，`REFRESH CONCURRENTLY` 调度
   - 这一步能把 `facets` 从 462 ms 压到个位数 ms，且是**纯新增**，不动现有表
3. **EAV 收敛**
   - 把 822k `itemData` 的高频字段（publicationTitle、date、DOI、title、authors）投影成宽表 `item_search`
   - 这是真正的数量级收益，也是唯一值得「改数据库」的改动
4. **`item_identifiers` 接入查询路径**（已有 12 万行数据，白捡）
5. **那 14 张孤儿表**：要么接入 `journals` 作为期刊权威源，要么归档删除

### 6.4 数据回归护栏

Phase 5 任何 DDL 前置条件：

- [ ] 有 Phase 0 的 `pg_dump` 快照
- [ ] 有 golden 契约测试全绿
- [ ] 有 `EXPLAIN ANALYZE` 前后对照表
- [ ] 变更走 `CONCURRENTLY` / 可回滚脚本
- [ ] 选在无写入窗口执行（届时你还没恢复导入，天然满足）

---

## 7. 验收指标

基线为 §0 实测（容器内直连）。目标列分「不动 DB」与「动了索引」两档，对应 D1。

| 指标 | 现状（生产） | D1-C 重构后目标 | Phase 5 物化后目标 |
|---|---|---|---|---|
| `facets` p95 | 776 ms | **≤ 400 ms** | ≤ 80 ms |
| `journals` p95 | 674 ms | **≤ 300 ms** | ≤ 80 ms |
| `articles` 列表 p95 | 510 ms | **≤ 200 ms** | ≤ 120 ms |
| `search` p95 | 550 ms | **≤ 300 ms** | ≤ 200 ms |
| 进程常驻内存 | 180 MiB | ≤ 60 MiB | ≤ 60 MiB |
| 冷启动到可服务 | ~3–8 s | ≤ 300 ms | ≤ 300 ms |
| 二进制/镜像体积 | ~650 MB 镜像 | ≤ 40 MB | ≤ 40 MB |
| 前端首屏 LCP（4G） | 待测 | ≤ 1.8 s | ≤ 1.8 s |
| 前端主 chunk | 540 KB | ≤ 200 KB | ≤ 200 KB |

契约指标（不可妥协）：

- [ ] `/api/open/v1` 18 个端点 golden byte-identical
- [ ] sitemap.xml / robots.txt / llms.txt / SKILL.md 与旧版等价
- [ ] 钱包鉴权、PDF 短链签名与旧版互认
- [ ] BibTeX / RIS 导出逐字节一致

---

## 8. 风险登记

| 风险                                          | 影响 | 缓解                                      |
| --------------------------------------------- | ---- | ----------------------------------------- |
| **只换语言不换查询，性能未达预期**            | 高   | §0 已量化；D1 决策优先解决                |
| golden 快照不完整，Go 版静默偏离契约          | 高   | §0.2 参数矩阵；双跑期做 body diff 告警    |
| Merkle 根哈希实现与旧版不一致                 | 高   | 用生产现有集合做交叉验证，必须逐字节相同  |
| `seoService` 逻辑复杂（815 行）迁移遗漏       | 中   | Next.js 方案下按页面枚举 + 快照比对       |
| 双跑期两份代码各自演化，收敛不可控            | 中   | 冻结 Node 侧，只修 P0 bug                 |
| 2 vCPU 主机同时跑 Node + Go + PG 导致压测失真 | 中   | 压测在沙箱库 + 独立机器上做，不在生产主机 |
| 那 14 张孤儿表后续接入，与 Go 实现冲突        | 低   | 明确本计划不实现它们                      |

---

## 9. 里程碑总览

```
Phase 0        冻结+契约+压测+决策           2 周
Phase 1        Go 只读 Open API             3 周   ┐
Phase 2        Go 只读内部+鉴权             4 周   │ 后端
Phase 3        Go 写路径                    4 周   │
Phase 4        双跑+切换                    3 周   ┘
F1–F5          Next.js + MUI 前端           12 周  （与 Phase 1 并行）
Phase 5        DB 优化（约束解除后）         2 周
-----------------------------------------------------
关键路径       Phase 0 → 1 → 2 → 4 = 16 周
整体交付       约 16–18 周（前端并行，不占关键路径）
```

前置条件：Phase 0 的 D1/D2/D3 决策、快照完成、golden 覆盖 18 端点。
数据恢复导入：**Phase 5 完成之后**，符合你「重构完成、性能达标后再扔文献」的要求。

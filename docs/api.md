# 公开文献 API

网站和研究代理使用 `/api/open/v1` 下的只读 GET 接口。公开结果只包含所选范围内未删除的顶层记录，期刊文章还需要非空 DOI。研究代理的访问边界见 [AGENTS.md](../AGENTS.md)。完整英文说明由 Go 在 `/api/open/v1/SKILL.md` 与 `/.well-known/agent-skills/otero-open-api/SKILL.md` 提供。

## 一次主题检索

先发现名单和精确期刊名。按研究要求选择 `ais`、`utd24` 或 `ft50`，没有名单限制时显式使用 `all`。省略范围会使用 `ais`。检索、详情、资源、导出和统计始终沿用所选范围。

```sh
api=http://127.0.0.1:3100/api/open/v1
scope=all
curl -fsS "$api/scopes?view=compact"
curl -fsS "$api/journals?scope=$scope"
curl -fsSG "$api/articles" --data-urlencode "scope=$scope" --data-urlencode "q=digital transformation" --data "searchIn=titleAbstract&match=phrase&view=compact&resources=1"
```

逐条核对 `key`、`fields.title`、`fields.DOI`、`fields.date` 和 `creators`。`resources.journal` 为标准期刊，原始 `fields.publicationTitle` 可能保留别名。紧凑结果的 `matchedFields` 和 `snippet` 用于定位命中位置。补充全文命中时区分主题研究和文中提及，按键及规范化 DOI 去重。

## 查询路径

下表路径均相对 `/api/open/v1`。将花括号替换为实际键或作者 ID，DOI、期刊名与查询词使用 URL 编码。

| 目标               | 路径与常用参数                                                                                     |
| ------------------ | -------------------------------------------------------------------------------------------------- |
| 同时查找论文和作者 | `/search?q=...`，分别读取 `articles.items` 和 `authors.items`                                      |
| DOI 定位           | `/items/by-doi?doi=...&resources=1`，继续使用返回的 `item.key`                                     |
| 作者消歧           | `/authors?q=...`，随后用 `/authors/{id}/items` 核对作品和署名                                      |
| 题录               | `/items/{key}?resources=1`                                                                         |
| 内容和证据         | `/items/{key}/markdown`、`/items/{key}/structure?parts=outline,references`、`/items/{key}/pdf-url` |
| 规模和筛选         | `/stats/overview`、`/facets`、`/stats/timeline`。分面年份用 `value`，时间线用 `year`               |
| 导出               | `/items/{key}/export?format=bibtex` 或 `/articles/export?format=ris`。批量导出包含全部匹配项       |
| 期刊资源缺口       | `/journals/missing-pdf-dois?journal=...`                                                           |

## 参数和错误处理

- `page` 从 1 开始，`pageSize` 默认 20，上限 100。列表可加 `view=compact`。`journal` 与 `journals` 互斥。年份、类型使用 `year`、`yearFrom`、`yearTo`、`type`。
- 列表、批量导出、分面和时间线的 `searchIn` 需要 `q`。`titleAbstract` 搜索标题及摘要，`fullText` 搜索索引文本。`match=all` 可以跨标题和摘要匹配，`phrase` 要求在同一字段连续出现。
- `resources=1` 返回 PDF 与全文的独立标记。`hasPdf` 和 `hasFullText` 接受 1 或 0。结果为空时，用相同检索条件去掉资源过滤再查分面，核实覆盖率。
- 请求错误 400 可根据 `param`、`hint` 和 `suggestions` 修正。题录 404 要核对所选范围。资源 404 时仍可保留已验证题录。结构需检查 `state` 和实际内容，页码索引从 0 起算。PDF 地址有时效，引用时使用 DOI。

[英文技能模板](../server/internal/httpapi/otero-open-api/SKILL.md) · [站内双语文档](../web/features/docs/) · [搜索性能与复测](search-performance.md)

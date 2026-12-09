# Otero Go 后端（Phase 1 完成）

Read-only Open API 的 Go 实现，与 Node 版本 **55/55 契约逐字节一致**。

## 结构

```
cmd/otero/main.go              启动、优雅退出
internal/config/               环境变量
internal/store/                PostgreSQL 访问层（SQL 与 Node 逐字对应）
  items.go                     listItems / 文章列表 / 详情
  openwhere.go                 buildOpenWhere（筛选条件构建）
  filters.go                   query 参数解析（含 JS falsy 语义）
  stats.go                     facets / overview / timeline
  authors.go                   作者搜索
  export.go                    BibTeX / RIS
  orderedjson.go               保序 JSON 对象（关键：map 会打乱键序）
internal/httpapi/              路由与处理器
```

## 关键实现约束

这些不是风格选择，是契约要求：

1. **JSON 不转义 HTML**：Go 默认把 `&` 写成 `\u0026`，`JSON.stringify` 不会。
   用 `SetEscapeHTML(false)`，否则 "Information & Management" 就对不上。
2. **字段对象保序**：`fields` 来自 `json_object_agg`，键序是 PostgreSQL 产出的顺序。
   Go 的 `map` 会按字典序重排，必须用 `OrderedObject`。
3. **用 RawValues 而非 Values**：`rows.Values()` 会把 json 解码成 map，丢键序。
   `rows.RawValues()` 保留原始字节，但数字需按二进制格式解码。
4. **JS 的 falsy 语义**：`Math.max(1, parseInt(v) || 20)` 里 `pageSize=0` 落回 **20** 而不是 1。
5. **空页仍报 total**：页码越界时 CTE 的窗口 COUNT 不产生行，需单独 count。

## 构建与运行

```bash
go build -o otero ./cmd/otero

export DATABASE_URL='postgresql://otero:***@127.0.0.1:5433/otero_refactor?sslmode=disable'
export OTERO_PORT=8090
./otero
```

## 验收

```bash
# 必须输出 55/55 通过
cd /mnt/data_sdb1/projects/otero
node scripts/verify-contract.mjs --base http://127.0.0.1:8090
```

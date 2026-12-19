# 架构与数据流

Otero 的两个常驻进程分别负责网页和业务。Go 二进制还提供运维命令。PostgreSQL 保存题录、作者关系、名单版本、全文状态及索引。原始 PDF、解析图片和归档 ZIP 保存在文件系统或 S3。

```mermaid
flowchart LR
    Browser[读者与研究代理] --> Web[React Router]
    Web -->|SSR 与同源代理| API[Go HTTP]
    CLI[Go CLI] --> Services[导入、目录与全文服务]
    API --> Services
    API --> Store[store]
    Services --> Store
    Store --> PG[(PostgreSQL 18)]
    Services --> Objects[(文件系统或 S3)]
    Services --> External[Crossref、MinerU、LLM 等]
```

## 一次文献查询

1. [Web 路由](../web/app/routes.js) 解析语言与页面。首次渲染从 [server-scope.js](../web/lib/server-scope.js) 取得当前名单，浏览器请求携带所选范围。
2. [HTTP 中间件](../server/internal/httpapi/server.go) 识别可选身份、校验权限和查询参数、解析范围。公开 API 始终按公开条件过滤。
3. [范围条件](../server/internal/store/scopes.go) 在计数和翻页前约束候选。搜索从元数据、作者和全文生成候选，排序后仅装配需要的题录。[查询模板](../server/internal/store/sql/)
4. [统计缓存](../server/internal/httpapi/stat_cache.go) 对可缓存的统计响应复用结果，默认五分钟。带关键词的请求直接查询。CLI 和 API 是不同进程，批量写入后要立即刷新内存中的统计和 DOI 树时可重启 API。

## 写入与恢复

[导入服务](../server/internal/ingest/pdf.go) 先保存 PDF，再以事务写题录和附件关系。批量入库在事务内按顺序锁定文件名 DOI 和规范 DOI。事务失败后复查对象引用，再清理孤立上传。

[全文服务](../server/internal/fulltext/) 从数据库恢复提交任务，按远端批次轮询。成功后校验归档、发布正文和结构并更新索引。读取兼容旧目录和版本化归档。任务中断时按批次和文献键定位，操作步骤见 [全文与归档](fulltext.md)。

## 代码边界

请求解析和响应编码放在 `httpapi`，命令参数与报告放在 `cli`。复用的识别、映射和写入逻辑归属对应业务包。数据库升级由 `database` 编排，期刊版本由 `catalog` 管理，日常数据访问放在 `store`。

根目录的 Node 工具负责质量检查、浏览器测试、接口快照和搜索基准。前端生产进程使用 Express 适配器提供 React Router 渲染、静态文件和代理。[Web 入口](../web/server.mjs) · [Go 入口](../server/cmd/otero/main.go)

# Web 前端

React Router 8、Vite 8 和 React 19 提供服务端渲染、路由与交互。开发代理和生产入口都把 `/api`、`/.well-known` 和 `/health` 转发给 Go。默认上游为 `http://127.0.0.1:8090`，网页端口为 3100。

## 启动与检查

先按 [项目首页](../README.md) 启动 Go，然后从仓库根目录执行。

```sh
npm --prefix web ci
npm --prefix web run dev
```

本地复现生产页面时先结束开发进程，再构建并启动。

```sh
npm --prefix web run lint
npm --prefix web run check:ui
npm --prefix web run build
OTERO_GO_ORIGIN=http://127.0.0.1:8090 npm --prefix web run start
```

## 源码位置

- [路由表](app/routes.js) 定义 `/en` 和 `/zh-CN` 下的文库、检索、期刊、阅读、作者、仪表盘、管理和文档页面。[根布局](app/root.jsx) 负责语言、主题、范围和导航。
- [features](features/) 下的 `library`、`reader`、`authors`、`journals`、`search`、`dashboard`、`admin` 和 `docs` 各自维护页面、局部组件和专用逻辑。作者网络的计算通过 Worker 运行，公式与大型图表按需加载。
- [共享组件](components/) 提供导航、主题、阅读返回状态和控件。[样式入口](app/glass.css) 固定 CSS 层叠顺序，具体规则在 [styles](app/styles/)。新增组件目录时检查 Tailwind 的 `@source` 和 [控件检查](../scripts/check-glass.mjs)。
- [服务端读取](lib/api.js) 访问 Open API。[浏览器请求](api/client.js) 处理登录状态、翻页与浏览缓存。名单由服务端发现，AIS 备用展示数据取自 [后端目录](../server/internal/catalog/)。构建时需保留仓库的相对目录。
- [语言资源](locales/) 按语言和页面分组。新增文案同时更新两种语言。公开接口变更同步检查 [端点列表](features/docs/endpoints.js)、[示例](features/docs/examples.js) 和 [英文技能模板](../server/internal/httpapi/otero-open-api/SKILL.md)。

## Liquid Glass

[上游源码](https://github.com/bilalgursen/liquid-glass/tree/ce60ac1563d41a28db965233eeb793e6608b7774/src/components/liquid-glass) 固定在 `ce60ac1`。[本地副本](components/liquid-glass/) 含上游许可。业务组件通过 [glass](components/glass/) 使用共享按钮、表单、工具栏和面板。升级时核对 `@ui-sdk` 依赖、键盘和触屏操作、WebGL 与降级渲染。浏览器验证见 [测试指南](../docs/testing.md)。

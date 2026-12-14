# 013 · Otero 的 OneMoreThink Liquid Glass 迁移清单

范围为 `refactor/go-backend-and-mui-frontend` 的 `web-mui`。本次以 `823db33` 的 83 个组件文件核对代码，以此前运行的 012 版界面作为视觉对照。两者基线不同。旧版的未提交改动已经包含一次 Glisse 改造。

## 组件来源

[OneMoreThink Liquid Glass](https://liquidglass.onemorethink.dev/docs/slide-to-confirm) 以源码形式安装在 `web-mui/components/liquid-glass/`。固定上游 [ce60ac1563d41a28db965233eeb793e6608b7774](https://github.com/bilalgursen/liquid-glass/tree/ce60ac1563d41a28db965233eeb793e6608b7774/src/components/liquid-glass)。28 个 TypeScript 模块与 MIT 许可证已逐文件比对。`@ui-sdk/core` 和 `@ui-sdk/react` 均锁定为 `0.1.0-beta.13`。

应用直接使用 14 个上游模块。操作和表单使用 `GlassButton`、`GlassButtonGroup`、`GlassInput`、`GlassSelect`、`GlassTabs`、`Checkbox`、`RangeSlider`、`GlassSlideToConfirm`。浮层和反馈使用 `GlassDialog`、`GlassMenu`、`GlassToaster`、`GlassBadge`。数据面板、指标、状态标签、悬浮提示和移动导航使用 `GlassCard`、`GlassLayer`。

`components/glass/actions.jsx` 和 `components/glass/data.jsx` 统一组合这些控件。侧栏、吸顶工具栏、当前导航、文献选中行、提示、加载占位、空状态图标和覆盖率进度条使用 `GlassLayer`。正文、链接、表格、字段标签和滚动区沿用有语义的 HTML。多行编辑使用 `GlassCard` 内的 `textarea`，文件导入使用隐藏的文件选择器。Recharts、d3-force 和 KaTeX 继续负责图表、布局计算和公式排版。文献列表仅对选中行绘制玻璃，减少长列表的画布开销。

`Checkbox` 与 `RangeSlider` 的上游实现依赖 WebGL2。画布尚未初始化或设备无法启用 WebGL2 时，`app/glass.css` 根据原控件的选中状态和滑块位置显示勾选标记、轨道与滑块。交互、表单值、键盘操作继续由同一个上游控件管理。升级组件库时需要复查画布的尺寸属性和 `data-slot`。

主题入口为 `app/glass.css`，文献浏览、阅读和工作区布局分别在 `app/library.css`、`app/reading.css`、`app/workspace.css`。移除原有 MUI、Emotion、Glisse 依赖、旧主题及整套 `components/ui`、`components/apple` 实现。`web-mui` 目录名和旧主题偏好读取保留兼容性。

## 组件去向

以下路径相对 `web-mui/components/`。原有文件中 51 个更新，31 个删除或合并。`MathMarkdown.jsx` 是唯一保留原文件的模块，它提供无界面的数学排版，视觉与交互由阅读器统一提供。

### 应用与业务组件共 44 个

| 原文件                                                                                             | 处理结果                                                                                      |
| -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `app-shell.jsx`、`app-header.jsx`、`app-footer.jsx`                                                | 收拢到 `app-shell.jsx` 与 `lib/navigation.jsx`，共用侧栏、工具栏、抽屉和移动底栏              |
| `app-providers.jsx`、`locale-context.jsx`、`page-actions.jsx`                                      | 通知中心、独立的双语渲染实例、页面操作和未保存状态                                            |
| `theme.jsx`、`theme-menu.jsx`、`LanguageSwitcher.jsx`、`language-switcher.jsx`、`WalletButton.jsx` | `theme-provider.jsx` 管理系统、浅色和深色。两个语言切换器合并为一个，钱包、语言和外观共用菜单 |
| `PageHeader.jsx`、`ResearchPortal.jsx`、`catalog.jsx`、`JournalsPage.jsx`                          | 页面标题、检索、指标、期刊目录和时间分布。移除旧目录实现                                      |
| `SearchPage.jsx`、`AuthorPage.jsx`、`AuthorLinks.jsx`                                              | 检索、作者链接与作者作品列表，结果复用文献预览                                                |
| `LibraryView.jsx`、`LibraryWorkbench.jsx`、`LibraryToolbar.jsx`、`library-filters.jsx`             | 统一期刊、年份、集合、检索和选中记录，合并筛选器，重写新建、导入、批量确认和集合管理          |
| `LibraryList.jsx`、`ItemTable.jsx`                                                                 | 阅读列表与虚拟化表格共用选中状态、键盘操作和排序提示                                          |
| `ItemDetailDialog.jsx`、`ItemPublicCard.jsx`、`ItemDetail.jsx`                                     | `ArticleInspector.jsx` 接管预览、编辑、弹层和手机返回。编辑期间保护草稿和滚动位置             |
| `ItemPage.jsx`、`article-structure.jsx`、`pdf-button.jsx`、`ReaderToc.jsx`                         | 独立阅读页整合 PDF、目录、文献图表和参考文献。目录仅绑定已挂载的正文标题                      |
| `FullTextView.jsx`、`FulltextMarkdown.jsx`、`MathMarkdown.jsx`、`CitationRef.jsx`                  | 全文状态、公式、引用浮层及跳转。`ArticleImage.jsx` 统一正文图片、提取图片和放大预览           |
| `ChatPanel.jsx`、`CrossrefPanel.jsx`、`CalibratePanel.jsx`、`MineruTaskLog.jsx`                    | 对话面板、清空确认、条目校对和任务日志共用新表单、提示与弹窗                                  |
| `AuthorGraph.jsx`、`AuthorGraphCanvas.jsx`、`MerkleTreeView.jsx`                                   | 网络筛选、缩放、搜索、节点详情、图例和证明路径                                                |
| `OpenApiDocsPage.jsx`、`AgentsMdPage.jsx`                                                          | 示例、复制、表格与文档链接共用站内样式                                                        |

### 已删除的 22 个基础组件

| 原文件                                                          | 当前实现                                                                    |
| --------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `ui/button.jsx`、`ui/input.jsx`、`ui/select.jsx`                | `GlassButton`、`GlassButtonGroupItem`、`GlassInput`、`GlassSelect`          |
| `ui/checkbox.jsx`、`ui/label.jsx`、`ui/textarea.jsx`            | `Checkbox`、语义标签、`NoteField`                                           |
| `ui/dialog.jsx`、`ui/alert-dialog.jsx`、`ui/sheet.jsx`          | `GlassDialog`、警告模式、`PanelDialog` 与导航抽屉                           |
| `ui/dropdown-menu.jsx`、`ui/navigation-menu.jsx`、`ui/tabs.jsx` | `GlassMenu`、分组导航、`GlassTabs`                                          |
| `ui/card.jsx`、`ui/stat-tile.jsx`、`ui/chart-tooltip.jsx`       | `GlassCard` 支撑的 `DataPanel`、`Metric` 和 `ChartReadout`                  |
| `ui/avatar.jsx`、`ui/badge.jsx`、`ui/sonner.jsx`                | 作者身份图标、`GlassLayer` 静态状态、`GlassBadge` 动态计数和 `GlassToaster` |
| `ui/async-states.jsx`、`ui/skeleton.jsx`                        | `Notice`、`Progress`、`Placeholder`、`EmptyState` 和 `ErrorState`           |
| `ui/scroll-area.jsx`、`ui/separator.jsx`                        | 可聚焦的滚动区域、原生分隔和玻璃菜单分隔线                                  |

### 仪表盘、后台及路由共 17 个

| 原文件                                                                                                  | 处理结果                                                          |
| ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `dashboard/DashboardOverview.jsx`、`dashboard/DashboardJournals.jsx`、`dashboard/DashboardTimeline.jsx` | 共用指标面板、图表提示和窄屏数据表                                |
| `dashboard/DoiCoverageVenn.jsx`、`dashboard/BasketCoveragePanel.jsx`、`dashboard/MissingDoisModal.jsx`  | DOI 覆盖、按年份展开、缺失清单与导出弹窗                          |
| `dashboard/DashboardAuthorStats.jsx`、`dashboard/AuthorAnalyticsPanel.jsx`                              | 作者指标、图表和可操作排行                                        |
| `admin/AccountsPanel.jsx`、`admin/LogsPanel.jsx`、`admin/TrashPanel.jsx`                                | 角色、筛选、分页和删除确认。手机端按字段名堆叠显示                |
| `admin/DuplicatesPanel.jsx`、`admin/StorageReconciliationPanel.jsx`、`admin/SystemStatusPanel.jsx`      | 查重分段、明细预览、对账复选和系统状态面板                        |
| `unified/admin-page.jsx`、`unified/dashboard-page.jsx`、`unified/docs-page.jsx`                         | 共用路由外壳、权限状态和缺失页。站点 `app/not-found.jsx` 同步更新 |

## 验证范围

| 分组         | 测试路径，均以 `/en` 或 `/zh-CN` 开头                                                                                             |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| 浏览与阅读   | `/`、`/library`、`/journals`、`/search?q=information`、`/items/64ZFD47Q`、`/authors/49184`                                        |
| 仪表盘       | `/dashboard`、`/dashboard/journals`、`/dashboard/timeline`、`/dashboard/authors`、`/dashboard/authors/stats`、`/dashboard/merkle` |
| 管理台       | `/admin`、`/admin/accounts`、`/admin/logs`、`/admin/duplicates`、`/admin/reconcile`、`/admin/trash`                               |
| 文档与缺失页 | `/docs/api`、`/docs/agents`、`/unknown-page`                                                                                      |

21 个页面状态 × 2 种语言 × 2 种外观 × 3 个视口得到每组 252 张截图。视口为 1440 × 1000、1024 × 768 和 390 × 844。当前工作区 `artifacts/glass/index.html` 可并排查看旧版 Chrome、新版 Chrome 和新版 WebKit。目录仅在本地生成，未打入站点。自动检查记录页面宽度、内容和浏览器异常，人工抽查对照图。

截图使用减少动态效果，Chrome 截图组关闭 WebGL 以覆盖降级渲染。另在启用 WebGL 的 Chrome 中检查控件、菜单和数据面板。手机和平板尺寸通过浏览器模拟，WebKit 测试使用 Linux 上的 Playwright。未做实体 iPhone、iPad 或 macOS Safari 验收。

双浏览器交互检查覆盖列表与表格、检索清空、年份深链、选中与关闭后的滚动位置、导出、编辑保护、表单值、删除取消、查重页签、作者网络、移动目录以及滑动确认的失败、重试和成功状态。另检查校对弹窗、长 DOI、助手历史、网络空状态、全文失败与后台连接异常。编辑表单在 320、375、390、430、768、1024、1440 像素宽度下逐项检查字段越界、链接重叠和横向滚动。

公开样本可用时，本次运行包含 15 项路由与 API 冒烟检查、29 项浏览器检查。浏览器脚本验证渲染后的玻璃图层、输入框名称、无 WebGL 时的勾选与滑动操作、跨断点草稿保留、双语助手和目录跳转。另以 48 个并发请求检查中英文服务端渲染。

仅从 `/api/open/v1` 读取公开样本与统计。截图中的文献列表取 45 条公开样本。浏览器拦截私有接口和提交，编辑身份、管理数据、提取结果及任务响应使用模拟值。未使用真实钱包、写入业务数据、发送对话或启动批量任务。

## 本地复查

在仓库根目录安装依赖。执行冒烟测试前启动 Go 和前端，按实际监听地址调整 `--base`。

```sh
npm ci
npm --prefix web-mui ci
npm --prefix web-mui run check:ui
npm --prefix web-mui run lint
npm --prefix web-mui run build
npm run smoke -- --base http://127.0.0.1:3100
npm run smoke:ui -- --base http://127.0.0.1:3100 --artifacts artifacts/glass/smoke
```

`scripts/check-glass.mjs` 检查应用代码的旧库引用、旧组件目录、可见原生表单控件和必要的 Liquid Glass 导入。TypeScript 检查上游模块和生成的 Next.js 类型。`scripts/smoke-ui.mjs` 的默认模式使用模拟权限，`--require-auth` 仅用于隔离的 CI 测试库。

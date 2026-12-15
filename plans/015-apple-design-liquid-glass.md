# 015 · Otero Apple Design 与 Liquid Glass 深度改造

沿用 [014 的文库布局和阅读返回逻辑](./014-library-workspace.md) 和 [013 引入的 OneMoreThink Liquid Glass](./013-liquid-glass-migration.md)。桌面侧栏贴边，文库保留导航、文献列表和预览三栏。玻璃用于操作、浮层和选中反馈，正文、表格和统计面板使用稳定的背景。

## 文库搜索框

原来的 `QueryField` 已经调用 `GlassInput`，但文库 CSS 将圆角覆盖成 12px，局部光学参数又弱化了边缘。搜索框实际高度为 40px，旁边的筛选按钮为 36px。现在由 `components/glass/materials.js` 定义搜索和表单材质，`components/glass/actions.jsx` 统一选择尺寸和清空标签。搜索框和筛选按钮在桌面上均高 40px，手机上均高 48px，间隔 8px。检索首页的 `GlassSearch` 保持 48px，支持文献和期刊建议。

输入停顿 300ms 后筛选文库，中文组词期间暂停筛选。确认组词后按 Enter 跳转到检索页。清空后焦点回到输入框。编辑有未保存的修改时继续锁定筛选。

## 改造清单

| 范围           | 组件                                                                                                        | 实现与验收                                                                                            |
| -------------- | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 检索入口       | `LibraryToolbar`、`SearchPage`、`SearchLanding`                                                             | 共享搜索材质。检查输入、清空、回车、建议和期刊与年份组合筛选。                                        |
| 导航           | `app-shell`、`ReaderToc`、`OpenApiDocsPage`                                                                 | 侧栏开关和返回按钮使用 `Action`。侧栏、底部导航、阅读目录和文档目录标明当前位置。                     |
| 文献列表       | `ArticleRow`、`ItemTable`、`AuthorLinks`                                                                    | 标题、排序和作者链接保留各自语义。列表只在选中行绘制玻璃，切换末行时限制画布对滚动范围的影响。        |
| 预览与阅读     | `ArticleInspector`、`ItemPublicCard`、`ItemPage`、`CitationRef`、`FulltextMarkdown`                         | 引用、PDF 和编辑共用工具组。检查键盘遍历、图片放大、引用提示、导出和返回后的滚动位置。                |
| 编辑与收藏     | `LibraryView`、`LibraryWorkbench`、`ItemDetail`、`FullTextView`                                             | 收藏使用 `GlassPopover`。字段、长文本、作者排序、附件、删除和放弃修改确认共用表单或浮层材质。         |
| 助手与批量处理 | `ChatPanel`、`CalibratePanel`、`CrossrefPanel`、`MineruTaskLog`                                             | 清空与关闭、批量选择、查看与重试、翻页使用工具组。检查禁用、等待和确认状态。                          |
| 合作网络       | `AuthorGraph`、`AuthorGraphCanvas`                                                                          | 搜索使用可键盘操作的组合框，方向键选作者、回车定位、Escape 收起。筛选、缩放、详情和图例使用统一材质。 |
| 数据分析       | `AuthorAnalyticsPanel`、`BasketCoveragePanel`、`DoiCoverageVenn`、`MissingDoisModal`、`MerkleTreeView`      | 作者使用链接，数据下钻与复制使用行内按钮。DOI 筛选和验证使用共享搜索框，虚拟列表按视口调整行高。      |
| 管理           | `AccountsPanel`、`LogsPanel`、`DuplicatesPanel`、`RecordFields`、`StorageReconciliationPanel`、`TrashPanel` | 统一账号搜索、日志筛选、分页、记录操作及确认弹窗。                                                    |

`components/glass/toolbar.jsx` 用 `GlassButtonGroup` 承载相关操作，每组使用一个画布和一个 Tab 入口，支持方向键、Home 和 End。行内按钮使用 UI SDK 的 `Button`，与所在行共用背景。`components/glass/data.jsx` 区分选中项、标签和图表提示的材质。

## 回归检查

按[前端验证步骤](../web-mui/README.md#验证)运行静态检查和两种渲染模式的交互测试。默认测试从公开只读 API 取样，权限、私有数据和写入结果由浏览器模拟。检查以下状态。

- Chromium、WebKit，中英文、浅深色、手机、平板和桌面。检查窄屏文本、按钮热区、分栏宽度、长列表和文档目录。
- 开启 WebGL 时验证搜索框画布就绪和键盘焦点环。关闭 WebGL 时验证磨砂背景、复选框、滑块与菜单。
- 开启减少透明度或增强对比度，检查实色背景、选中项、筛选按钮图标和菜单文字。开启减少动态效果后验证清空、转场和目录定位。

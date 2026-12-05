# Excalidraw 本地项目与审阅开发文档

本项目参加“协同码力实践挑战”赛道二。上游为 [excalidraw/excalidraw](https://github.com/excalidraw/excalidraw)，基准提交 `30a4c631a5e4ffc1c1f9dab6a54b6dca495bc676`，保留 MIT 许可证。运行方式与用户入口见[README](../README.md)。

## 1. 范围与已实现行为

前一阶段实现 Frame 演示及本地画布批注。本轮继续解决附加数据分别存储、移交画布时材料不完整，以及页面与审阅线程难以关联的问题：

- 完整项目包同时携带图形、图片、演示配置及批注。
- 按 `documentId` 隔离本地项目，提供命名、新建、打开、下载和最近项目切换。
- 原生绘图文件导入通过可选 SDK 钩子衔接项目管理，保留标准文件序列化格式。
- 批注按 Frame 归页，可组合状态筛选、定位下一未解决问题，并导出 HTML 审阅报告。

这些能力面向本地项目和离线审阅。未实现实时评论协作、多人独立画布修改合并、账号权限系统或通用版本快照。上游实时协作会话期间暂停本地项目切换流程；项目导入的旧内容副本保护不等同于版本历史。

## 2. 模块与集成边界

业务模块主要位于 `excalidraw-app`。保留 fork 已有的 `AppState.canvasId`、原生文件可选 `customData` 扩展、双屏演讲与中英文界面。本轮在 SDK 增加可选 `onBeforeSceneLoad` 回调，以便应用在原生 Open／场景替换拖放／清空画布前保存和切换附加数据；核心绘图能力继续通过公开 API 使用，默认导入路径单独回归。

| 模块 | 主要职责 |
| --- | --- |
| `presentation/` | Frame 编排、演示状态、讲义导出、按文档保存演示配置 |
| `comments/` | 线程、回复、状态、插针、批注 JSON 交换、按文档保存线程 |
| `review/frameReview.ts` | 纯函数归页、统计、页面筛选和下一未解决导航 |
| `review/reviewState.ts` | 页筛选状态、退出演示并打开对应页审阅、切项目时重置筛选 |
| `review/reviewReport.ts`、`exportReviewReport.ts` | HTML 报告构造、转义、SVG 渲染与文件下载 |
| `projects/projectBundle.ts` | 项目包类型、校验、序列化和大小限制 |
| `projects/documentContext.ts` | 当前文档 ID 与保存错误状态 |
| `projects/projectStorage.ts` | IndexedDB 项目读写及最近项目列表 |
| `projects/projectManager.ts` | 保存队列、迁移、切换、导入、下载与错误处理 |
| `projects/ProjectsSidebar.tsx` | Projects 面板、可编辑项目名及 New／Open／Download 入口 |
| `components/AppSidebar.tsx`、`components/AppMainMenu.tsx`、`App.tsx` | 侧栏及主菜单 Projects 入口、生命周期、命令面板、原生导入接管 |
| `packages/excalidraw/types.ts`、`index.tsx`、`actions/actionExport.tsx`、`components/App.tsx` | 可选导入钩子的类型、传递及调用点 |

```mermaid
flowchart TB
    UI["Projects / Presentation / Comments"] --> PM["ProjectManager"]
    UI --> REVIEW["Frame 归页与报告"]
    PM --> CTX["documentId"]
    PM --> META["演示配置与批注状态"]
    PM --> IDB["完整项目 IndexedDB"]
    PM --> BUNDLE["项目包 JSON"]
    PM --> API["Excalidraw API"]
    NATIVE["原生 Open / 替换场景拖放"] --> HOOK["可选 onBeforeSceneLoad"]
    HOOK --> PM
    REVIEW --> META
    REVIEW --> API
    REVIEW --> HTML["HTML 审阅报告"]
```

新增 DOM 与浏览器操作按仓库 `AGENTS.md` 从挂载节点派生 `ownerDocument`／`defaultView`。审阅跳转不增加视口动画；已有演示动效保留其减少动态效果处理。侧栏使用原生按钮、选择框、状态反馈和现有主题变量。

## 3. 项目包与文件边界

### 3.1 完整项目包

`.excalidraw-project.json` 使用独立格式标识，不替换原生 `.excalidraw` 格式：

```ts
type ProjectBundle = {
  type: "excalidraw-project";
  version: 1;
  documentId: string;
  name: string;
  exportedAt: number;
  scene: {
    elements: readonly ExcalidrawElement[];
    appState: ExportedDataState["appState"];
    files: BinaryFiles;
  };
  presentation: PresentationConfig;
  comments: CommentThread[];
};
```

`scene.appState` 经过原生导出状态清理。`scene.files` 保存使用中的图片数据，不能只保存 `fileId`；否则移交设备或原生图片缓存清理后将无法独立还原附件。

当前包上限为 `50 * 1024 * 1024` 字节，界面显示 50 MB；限制针对含图片的 UTF-8 JSON。校验还约束版本、数据形状、ID、元素及附件数量、线程与回复内容等，并返回可显示的错误。未知版本、畸形数据或超限包不会作为正常项目继续导入。

### 3.2 三种交换文件

| 文件 | 包含内容 | 正常入口与用途 |
| --- | --- | --- |
| `.excalidraw-project.json` | 画布、图片、演示配置、批注及项目身份 | Projects 的 Open project／Download project，离线完整移交 |
| `excalidraw-comments` v1 JSON | 批注线程、回复、状态与锚点 | Comments 的 Export JSON／Import JSON；先打开对应画布，再交换线程 |
| HTML 审阅报告 | Frame SVG、全部线程和未归页部分 | Comments 的 Export Report，用于查看与打印 |

批注 JSON 沿用按线程 ID 合并、按更新时间选择线程元数据、按回复 ID 去重的逻辑。它没有完整画布和图片，也不会合并两张独立修改的画布。HTML 报告不是可编辑的项目备份。

### 3.3 原生文件兼容范围

原生 `.excalidraw` 保留图形、appState 和 files，并通过 `appState.canvasId` 识别画布。fork 原有的 `sceneFileData` 扩展允许用户选择将批注写入顶层 `customData`；不向图形元素塞入审阅数据。演示顺序、隐藏页和备注使用完整项目包移交。

应用使用 `documentId` 作为完整项目标识，同时将它写入 `appState.canvasId`。重新打开有标识的原生文件时，恢复对应的本地项目附加数据，并按线程与回复 ID 合并嵌入批注；没有对应本地记录则从空数据开始。旧文件沿用 fork 的文件名与内容派生标识。旧版按画布保存的 v2 存储及更早的全局记录保留迁移读取路径。具体兼容性以已覆盖的回归用例为准。

## 4. 本地持久化与项目切换

### 4.1 数据保存

- 完整项目保存在 `excalidraw-projects-db` 的 `projects` store 中，以 `document:<documentId>` 为 key。一条记录包含场景、附件与附加数据。
- 演示和批注继续使用各自的 IndexedDB store，但 key 带有文档 ID。审阅者昵称作为本地偏好保存。
- 初次迁移读取原有固定 key，并为迁入项目分配新 ID；保留旧数据。异步 hydrate 使用文档 ID 和 generation 检查，避免旧读取覆盖刚切换的项目。
- 保存过程捕获文档 ID，写入队列按顺序执行；演示配置的 debounce 在替换状态时取消。flush 可报告失败，UI 显示保存状态与重试入口。

项目切换前等待当前数据 flush；进入新项目时退出演示、应用目标图形及附件、替换元数据、重置页筛选和原生撤销栈。失败分支尝试恢复先前项目并显示错误。不同项目不共享同一条撤销历史。

### 4.2 最近项目与导入保护

从主菜单 Projects 或右侧边栏 Projects 页进入项目管理。Recent projects 列出当前浏览器保存的项目，项目名在 Project name 中编辑。当前标签页通过 sessionStorage 记住活动项目，localStorage 仅作为最近打开提示，不提供多标签实时合并。本地批注通过文件离线交换，不实时同步到其他参与者。

一个标签页可以切换多个项目；同一 `documentId` 请勿在多个标签页同时编辑。各标签页的活动项目指针独立，但底层项目记录仍按文档 ID 共用，没有冲突合并或并发锁；最后保存的版本会覆盖之前的版本。指针隔离不代表同文档并发编辑安全。

导入文件与本地记录具有相同 `documentId` 时，管理器会先保留一份带有 `(before import)` 名称的旧内容副本，再打开导入版本。附件 ID 与已加载图片内容冲突时拒绝切换。这里没有自动进行画布差异合并，也没有完整版本历史界面。

浏览器配额、存储访问失败和站点数据清理仍会影响本地持久化。需要跨设备或长期保留的内容，应通过 Download project 导出；保存失败时保留错误反馈供用户处理。

## 5. 原生导入接管钩子

SDK 新增可选属性：

```ts
onBeforeSceneLoad?: (data: NativeSceneData) =>
  boolean | void | Promise<boolean | void>;
```

钩子在原生绘图已解析、即将通过 Open 或文件拖放替换场景，以及清空画布前执行，应用可以先保存当前项目。托管应用的清空操作创建新项目，原画布从最近项目恢复；不提供此钩子的 SDK 使用者保持原有撤销行为。

- 不提供钩子，或返回 `true／undefined`：继续默认加载。
- 返回 `false`：取消默认替换，或表示宿主已经应用了目标场景。
- Promise 拒绝：显示错误，保留当前场景。
- 不拦截 Shift 拖放插入、普通图片插入、素材库导入或直接 `updateScene()`。

本应用的 `App.tsx` 在本地项目管理就绪且不处于实时协作时，调用 `manager.openNative(scene)` 并返回 `false`。测试位置为 `packages/excalidraw/tests/beforeSceneLoad.test.tsx`，覆盖默认 Open、等待宿主决定、取消、错误、拖放及无需接管的导入路径。最终执行结果见验证章节。

## 6. 按 Frame 审阅与报告

### 6.1 归页规则

`getThreadFrameAssignment()` 返回页面 ID 或可解释的未归页原因：

1. 绑定对象是 Frame 本身时归该 Frame；包括普通 Frame 和 Magic Frame。
2. 绑定元素有有效 `frameId` 时优先归其所属 Frame，即使批注锚点处于页外或重叠区域。
3. 目标元素已删除／不存在，或指定父 Frame 已失效时归入 Unassigned，不凭旧坐标猜测页面。
4. 无指定父 Frame 的存活元素使用当前锚点坐标；坐标批注直接使用场景坐标。仅当坐标位于唯一存活 Frame 内时归页，边界计入范围；多个 Frame 重叠或位于页外时归入 Unassigned。

页面选择与 All／Open／Resolved／Selected 状态筛选独立组合。Next Open 在当前页面范围按批注编号循环定位未解决问题，并显示 Open 列表。Presentation 页卡的 Review 显示该页未解决数，通过 `reviewFrame()` 退出演示、打开 Comments 并选中页面。`resetReviewState()` 在项目切换时清空页面筛选。

### 6.2 报告导出

Export Report 导出全部页面和线程，不受当前筛选影响。导出开始时复制场景、图片和线程，再异步渲染 SVG，避免用户在渲染期间编辑或切换项目导致内容混用。

报告包含页面标题、SVG 图、未解决／已解决统计、完整回复和时间，以及 Unassigned 段。标题、作者和正文统一 HTML 转义；SVG 以 data URL 图片呈现，不插入为活动 HTML；文档配置限制性 CSP。报告支持窄屏、深浅色显示和打印样式。

## 7. 验证记录

### 本轮验证

验证完成于 2026-12-03（Asia/Taipei），使用 Node.js 22.14.0、pnpm 11.28.12。合并 fork 新增的 18 个提交后运行全量回归，后续两处项目管理器兼容性修复分别补充回归；不重复累计同一测试。

| 项目 | 验证范围／命令 | 结果 |
| --- | --- | --- |
| 应用及核心包全量回归 | `pnpm test:app --run excalidraw-app packages --maxWorkers=4 --minWorkers=1` | 179 文件通过；3220 项通过、47 项跳过、1 项 todo，无失败 |
| 收尾应用回归 | `pnpm test:app --run excalidraw-app --maxWorkers=4 --minWorkers=1` | 23 文件、243 项通过 |
| SVG 原包重导入修复 | `pnpm test:app --run excalidraw-app/projects/projectManager.test.ts` | 33 项通过，覆盖 SDK 补全 viewBox 后重新导入，仍拒绝真正的同 ID 图片冲突 |
| 类型、代码与格式 | 全仓 `tsc --noEmit`，38 个改动 TS/TSX 的 ESLint、46 文件 Prettier | 通过；收尾两个文件另行复查通过 |
| 生产构建 | `pnpm build:app` | Vite 与 PWA 构建通过；最终主产物 `index-lQ4wpljS.js`，业务源码在构建期间无变化 |
| 浏览器回归 | Chromium，桌面与 390×844 手机布局、深浅色、中文／英文、键盘、减少动态效果 | 通过；正常入口执行完整包导入下载、同 ID 导入备份、项目切换与刷新恢复、损坏包拒绝、页审阅与 HTML 下载 |

使用独立浏览器 profile 打开实际下载的项目包，再导出后逐字段比较：`documentId`、名称、全部场景元素与图片、演示配置、批注和回复完全一致，仅导出时间更新。报告的两页 SVG 均能显示，孤立批注与回复完整保留，脚本样式的用户文本被转义显示。桌面及手机流程未出现控制台错误；观察到 localhost analytics、字体预加载及空画布视口提示。测试环境保留上游部分 React act／Firebase 配置提示，构建保留现有字体 URL、Radix 指令、较大分块和 Browserslist 提示；这些均未导致测试或构建失败。

测试覆盖的设计重点包括：项目包往返和非法数据拒绝；文档 ID 隔离、旧 hydrate 失效、保存顺序及失败；Frame 重叠／孤立锚点归属；页筛选与状态筛选组合；演示退出后转审阅；报告转义及完整导出；SDK 默认导入行为。

### 历史记录

前一阶段文档记录了演示、批注定向测试及上游核心包回归，并提供了 [实机操作视频](./demo.mp4)。这些历史记录不代替本轮验证。本轮合并 fork 的双屏演讲、原生文件批注交接、中英文词条及 Windows 复现工作流后重新执行检查。

双屏放映复用同一放映会话，由 React portal 向讲者窗口显示备注、下一页缩略图、计时与页码。英文词条位于 `packages/excalidraw/locales/en.json`，fork 的简体中文词条位于 `packages/excalidraw/locales/fork/zh-CN.json`；保留上游 Crowdin 文件独立同步。

运行环境沿用 Node.js `>=22.13.0`，建议 Node 22.x；pnpm `>=11`，仓库声明 `11.28.12`。前一阶段 Windows／Node 24 的依赖安装排障记录用于解释 Node 22 建议，不作为所有环境均可复现的保证。

## 8. AI 使用与人工责任

前期文档记录使用 Antigravity 和 OpenAI Codex。本轮使用 OpenAI Codex 完成现有源码能力核对、项目包与隔离方案、可选 SDK 钩子、按页审阅、测试和文档维护。

参赛者确定选题、上游项目和本轮功能范围；AI 按模块边界执行实现与自检。团队需依据实际工作补充成员分工、核心编码贡献、人工审阅和最终验收记录。未确认的人工审阅或验收不写成已完成。

## 9. 演示视频建议

2026-12-05 已基于应用提交 `4dabcba4` 重新录制完整项目与按页审阅流程，替换 `docs/demo.mp4`。新视频包含正常入口导入示例、幻灯片讲稿与播放、批注回复与解决、完整项目下载、独立浏览器恢复、项目复制检索和独立 HTML 报告；[示例、字幕与复录说明](./demo/README.md)随仓库提供。录制没有修改产品代码，使用独立浏览器上下文和真实文件下载验证交接；不将 AI 驱动录制写成人工验收。

以下流程用于组织演示，不是比赛规定的视频时长：

1. 展示上游基准与本队改进的范围，说明本地项目和离线审阅定位。
2. 在 Projects 命名项目，创建两页 Frame、加入一张图片、填写备注并添加不同页面的批注。
3. 从 Presentation 的 Review 进入一页审阅，组合 Page／Open 筛选，使用 Next Open 定位并解决问题。
4. Download project，在另一浏览器环境 Open project，核对图片、页序、备注和批注；切换 Recent projects 展示项目隔离。
5. 导出 HTML 报告，展示页面图形、回复与未归页信息，再展示本轮实际验证结果、源码贡献与 AI 使用声明。

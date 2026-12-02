# Excalidraw 开源改进开发文档：Open Presentation & Canvas Review

> 本文档为「协同码力实践挑战 · 赛道二（开源改进项目）」配套开发文档，系统记录本队基于上游 [excalidraw/excalidraw](https://github.com/excalidraw/excalidraw)（基准提交 `30a4c631a5e4ffc1c1f9dab6a54b6dca495bc676`，MIT 协议）进行二次开发的架构设计、数据模型、关键技术实现、测试回归结果与人机协同工程记录。

---

## 1. 问题背景与增量定位

在开源版 Excalidraw 的 Web 应用（`excalidraw-app`）中，右侧边栏 `AppSidebar` 虽然内置了 **演示模式（`presentation`）** 与 **画布批注（`comments`）** 两个官方入口标签页，但实际点击后仅展示商业版 Excalidraw+ 的「14 天免费试用」宣传图与外链按钮，开源本地部署用户无法使用这两项高频工作流。

本队在不引入后端服务、不新增任何第三方 npm 依赖、不破坏 `.excalidraw` 原生文件格式的前提下，将这两项能力以 **Local-First（纯前端本地持久化 + 可导入导出）** 架构完整开源落地：

| 维度 | 上游开源原版（Before） | 本队改进版本（After） |
| --- | --- | --- |
| 侧边栏 `presentation` 标签 | Excalidraw+ 付费推广静态图 | 完整 Frame 幻灯片编排面板（自动发现、缩略图缓存、新建 16:9/4:3、拖拽/按钮排序、跳过控制、演讲者备注、多页讲义导出） |
| 幻灯片演播体验 | 无 | 沉浸式全屏演播 HUD（平滑镜头过渡与视口锁定、键盘翻页、计时器、激光笔联动、演讲者备注浮窗、总览网格、退出无损恢复视口） |
| 侧边栏 `comments` 标签 | Excalidraw+ 付费推广静态图 | 完整本地审阅线程面板（元素锚定 + 画布插针双模式、多轮回复、解决/重开、状态与选中元素筛选、审阅者昵称、JSON 审阅包导入导出） |
| 画布批注交互 | 无 | 独立 60fps rAF 视口跟随图钉层（平移/缩放/元素拖动实时同步、元素删除优雅降级、演播态自动隐藏图钉与取消插针） |
| 命令面板（`Ctrl/Cmd+Shift+P`） | 无演示与批注指令 | 新增 4 条原生命令面板指令（支持中英文关键字检索） |

---

## 2. 系统架构设计

### 2.1 分层与隔离原则

演示与批注分别位于 `excalidraw-app/presentation/` 和 `excalidraw-app/comments/`。编辑器将 `appState.canvasId` 随原生文件、浏览器草稿和撤销历史保存，应用层用这个标识切换对应的演示配置与批注集合。

```mermaid
flowchart TB
    subgraph Upstream["上游核心库 packages/*（仅新增 AppState.canvasId）"]
        API["ExcalidrawImperativeAPI\nsetViewport / updateScene / onChange / onScrollChange"]
        ELEM["@excalidraw/element\nisFrameLikeElement / newFrameElement / hashElementsVersion"]
        EXP["exportScene({ type: 'svg' }) & 坐标转换 API"]
    end

    subgraph App["excalidraw-app 应用层"]
        SIDEBAR["components/AppSidebar.tsx\n替换两个 Excalidraw+ 广告 Tab"]
        APP["App.tsx\nAppFeatureOverlays + CommandPalette 4 条指令"]

        subgraph Pres["excalidraw-app/presentation/"]
            P_UTILS["slideUtils.ts (纯函数 + 34 单测)"]
            P_STATE["presentationState.ts (Jotai) + storage.ts (IDB)"]
            P_UI["PresentationSidebar + PresentationOverlay"]
        end

        subgraph Comm["excalidraw-app/comments/"]
            C_UTILS["commentUtils.ts (纯函数 + 47 单测)"]
            C_STATE["commentsState.ts (Jotai) + storage.ts (IDB)"]
            C_UI["CommentsSidebar + CommentPinsOverlay"]
        end
    end

    SIDEBAR --> P_UI
    SIDEBAR --> C_UI
    APP --> P_UI
    APP --> C_UI
    P_UI --> P_STATE --> P_UTILS
    C_UI --> C_STATE --> C_UTILS
    P_STATE --> API
    P_STATE --> ELEM
    P_STATE --> EXP
    C_STATE --> API
    C_UI --> EXP
```

### 2.2 改动文件清单

| 类别 | 路径 | 职责说明 |
| --- | --- | --- |
| 新增模块（Presentation） | `excalidraw-app/presentation/`（10 个文件） | `types.ts`、`slideUtils.ts`、`slideUtils.test.ts`、`canvasPersistence.test.ts`、`storage.ts`、`presentationState.ts`、`PresentationSidebar.tsx/.scss`、`PresentationOverlay.tsx/.scss` |
| 新增模块（Comments） | `excalidraw-app/comments/`（10 个文件） | `types.ts`、`commentUtils.ts`、`commentUtils.test.ts`、`sceneComments.test.ts`、`storage.ts`、`commentsState.ts`、`CommentsSidebar.tsx/.scss`、`CommentPinsOverlay.tsx/.scss` |
| 上游集成改动 | `excalidraw-app/components/AppSidebar.tsx` & `.scss` | 移除 Excalidraw+ 试用宣传图，接入 `<CommentsSidebar />` 与 `<PresentationSidebar />` |
| 上游集成改动 | `excalidraw-app/App.tsx` | 挂载隔离渲染的 `<AppFeatureOverlays />`，注册 4 条 CommandPalette 快捷指令 |
| 上游集成改动 | `excalidraw-app/data/localStorage.ts`、`app_constants.ts`、`collab/Collab.tsx` | 为升级前的本地草稿分配固定画布标识；协作房间使用 `room-<roomId>` 作为画布标识 |
| 上游核心改动 | `packages/excalidraw/appState.ts`、`types.ts`、`data/blob.ts`、`actions/actionCanvas.tsx` | `AppState` 新增 `canvasId`：随文件、草稿与分享数据保存；打开缺少标识的旧文件时按文件名与内容生成；清空画布时换新标识 |
| 上游核心改动 | `packages/history/src/delta.ts`、`storeSnapshot.ts`、`types.ts` | 让撤销历史记录 `canvasId`，但不把它当作元素级状态变化 |
| 上游快照更新 | `packages/excalidraw/tests/**/__snapshots__/`（5 个文件） | 因 `AppState` 新增字段而更新；差异仅为 `"canvasId": null`（或测试载入文件生成的标识）及随之变化的 SVG 内嵌场景数据 |
| 新增集成测试 | `excalidraw-app/tests/openFeatures.test.tsx` | 验证真实侧边栏替换、创建幻灯片、元素批注与解决、命令面板 Escape 优先级交互 |

---

## 3. 核心数据模型与持久化策略

原生文件默认携带画布标识。用户在保存时勾选批注后，文件也会携带该画布的审阅线程；打开时按线程 ID、更新时间和回复 ID 合并，原版 Excalidraw 会忽略这段扩展数据。批注内容、播放顺序、隐藏页和演讲备注按该标识保存在当前浏览器的 IndexedDB。首次打开缺少标识的旧文件时，用文件名与文件内容计算标识；通过本版本保存后，文件改名仍保留标识。旧版全局数据按匹配的元素和 Frame 迁移，旧坐标图钉归入升级前的本地草稿。

1. **演示配置（`excalidraw-presentation-db` / `presentation-store`）**
   - `PresentationConfig`：维护 `aspectRatio`（`16:9` / `4:3`）、`slideOrder`（自定义播放顺序）及 `slidesById`（每页 `hidden` 与 `notes` 备注）。
   - **撤销恢复保护**：`syncPresentationConfig()` 在 Frame 临时被删除时保留 `slidesById` 中的备注与跳过配置，用户按 `Ctrl+Z` 撤销删除后元数据自动无缝恢复；同时若画布 Frame 集合无变化则返回原对象引用，避免无意义重渲染与磁盘写入。
2. **批注审阅（`excalidraw-comments-db` / `comments-store`）**
   - `CommentThread`：支持 `anchorType: "element" | "canvas"`。元素锚定记录 `elementId` + 相对元素宽高的归一化偏移 `anchorOffset: { rx, ry }` 以及兜底场景坐标 `(sceneX, sceneY)`。
   - **审阅包离线流转**：提供 `excalidraw-comments`（v1）JSON 序列化、严格运行时校验（`parseCommentsBundle`）及按 `id` + `updatedAt` 合并去重算法（`mergeImportedThreads`），确保畸形 JSON 绝不引发运行时异常。

---

## 4. 关键技术难点与工程实现

1. **60fps 零卡顿画布图钉跟随（`CommentPinsOverlay.tsx`）**
   - Excalidraw 平移、缩放与拖动元素时 `onScrollChange` / `onChange` 会高频触发。为避免引发全量 React 树重渲染，覆盖层采用 `useLayoutEffect` + `requestAnimationFrame` 合帧，直接通过 DOM Ref 调用 `sceneCoordsToViewportCoords` 更新每个图钉的 `transform: translate3d(...)`，并结合 `visualViewport` 与编辑器边界实时约束弹窗不溢出视口。
2. **应对 Excalidraw 原地元素变更的响应式订阅（`PresentationOverlay.tsx`）**
   - Excalidraw 编辑 Frame 标题等属性时会原地修改元素对象引用。演播层结合 `useSyncExternalStore` 与上游 `hashElementsVersion()` 对场景版本做快照校验，确保演播过程中实时响应画布变更，并在当前演播页被外部删除时安全退出演播。
3. **无损视口锁定与退出恢复（`presentationState.ts`）**
   - 进入演示前完整捕获 `SavedViewportSnapshot`（`scrollX/Y`、`zoom`、`viewModeEnabled`、`zenModeEnabled`、`openSidebar`、`activeToolType`），演播期间调用 `api.setViewport({ target: frame, fit: "contain", offsets, lock: { scroll: true, zoom: true, overscroll: false } })` 锁定镜头；退出时先调用 `api.setViewport(null)` 解除视口约束，再完整还原先前工作视口。
4. **命令面板与插针模式 `Escape` 键冲突修复（集成阶段实测发现）**
   - 在 Chromium 端到端测试中发现：开启“画布插针模式”后再打开 CommandPalette，首次按 `Escape` 会直接取消插针而命令面板仍停留在屏幕上。通过在 `CommentPinsOverlay.tsx` 键盘处理中增加 `!api?.getAppState().openDialog` 守卫，实现“首次 `Esc` 关命令面板、二次 `Esc` 退插针模式”，并在 `openFeatures.test.tsx` 中沉淀回归测试。
5. **严格遵守上游工程规范（`AGENTS.md`）**
   - 所有组件 DOM/Window 访问均通过容器 Ref 派生 `ownerDocument` / `ownerWindow`，不依赖裸全局 `window`/`document`；尊重用户 `prefers-reduced-motion` 系统动画偏好；所有文件采用 UTF-8 无 BOM 编码。

---

双屏放映复用同一个放映会话。按 `P` 从放映控件所属窗口打开讲者屏幕，React portal 将备注、下一页预览和翻页操作放到该窗口。讲者屏幕与画框列表共用缩略图；放映退出时，新窗口保留结束提示。

演示和批注的英文词条位于 `packages/excalidraw/locales/en.json`。这两个模块的简体中文词条由参赛 fork 在 `packages/excalidraw/locales/fork/zh-CN.json` 维护，选择简体中文时与上游词条一起加载。上游 Crowdin 同步可以独立更新原有翻译。

## 5. 测试、构建与端到端验证报告

在 `Node v22.14.0` + `pnpm 11.28.12` 环境下完成全部自动化与真实浏览器验收：

| 验证维度 | 执行命令 / 方式 | 结果 |
| --- | --- | --- |
| 演示模块单元测试 | `pnpm vitest run excalidraw-app/presentation/slideUtils.test.ts` | **34 / 34 通过** |
| 批注模块单元测试 | `pnpm vitest run excalidraw-app/comments/commentUtils.test.ts` | **47 / 47 通过** |
| 画布标识持久化测试 | `pnpm vitest run excalidraw-app/presentation/canvasPersistence.test.ts excalidraw-app/comments/sceneComments.test.ts` | **6 / 6 通过** |
| 集成测试 + 全部现有 App 测试 | `pnpm vitest run excalidraw-app/tests/` | 覆盖演示双窗联动、批注跨浏览器文件交接及界面文案检查 |
| 上游核心包回归 | `pnpm vitest run packages/` | **155 个测试文件全部通过**（2959 项通过，47 项跳过，1 项 todo；与上游基线一致，无失败） |
| 全仓库 TypeScript 类型检查 | `pnpm test:typecheck` (`tsc`) | **0 错误通过** |
| ESLint 与 Prettier 规范检查 | `eslint --max-warnings=0` + `prettier --check` | **0 警告通过** |
| 生产环境构建 | `pnpm build` | **构建成功** |
| 真实浏览器 E2E 实测 | Playwright Chromium 145（桌面端 + 移动端触摸 + 亮/暗双主题） | **0 Console / Page Error**，完整跑通建页/排序/全屏演播/激光笔/备注/多页讲义导出/插针/元素跟随/删除容错/JSON 导入导出/演播自动隐藏图钉闭环 |

2026-12-02 在桌面 Chrome 158 按 README 第 3 节复验。两种比例的幻灯片可排序、隐藏并分别导出观众与讲者讲义，退出演播后视口恢复。元素批注跟随拖动，画布插针可回复、解决和重开，重复导入同一审阅包新增 0 条。两个流程均未出现控制台错误或未捕获的页面异常。

> **环境排障实录**：Windows 环境下使用 Node v24.13.0 执行 `pnpm 11` 安装依赖时触发原生并发解包崩溃（退出码 `0xC0000409`）；切换至仓库声明兼容的 LTS 版本 **`Node v22.14.0`** + **`pnpm 11.28.12`** 后依赖安装、构建与测试均稳定复现。该说明已同步写入 `README.md` 启动指南。

---

## 6. AI 工具运用与人机协同开发复盘

本项目在核心工程实践中采用 **「人类主导决策 + 多 AI 工具分层协同」** 模式：

- **所用工具**：
  - **Antigravity**：承担赛题规则解析、上游 Excalidraw 大型 Monorepo 源码调研、顶层架构与接口契约设计、工单拆分、逐模块 `git diff` 代码审查、环境排障与文档沉淀。
  - **OpenAI Codex CLI（`v0.173.0`，模型 `gpt-6.2-astra`，推理强度 `ultra`）**：按严格文件白名单接收架构契约工单，并行承担 `presentation/` 与 `comments/` 模块实现、Vitest 单元测试编写、应用集成与 Chromium 浏览器自动化自检。
- **人类主导的关键决策与把控**：
  1. 明确双赛道隔离策略，避开与赛道一“图层系统”撞车，最终选定将 Excalidraw+ 两个商业占位 Tab 开源落地的高辨识度方案。
  2. 确定文件兼容和本地存储的边界，并以实际编辑、切换与导出流程分阶段验收。
  3. 统筹多工具分工调度、审核每个阶段产出与推送节奏，确保所有功能在本地无后端依赖下 100% 可复现。

---

## 7. 演示视频建议结构（2 ～ 4 分钟）

1. **痛点引入与 Before/After 对比（30s）**：展示原版 Excalidraw 侧栏点击演示/批注仅弹出 Excalidraw+ 付费广告，引出本队开源改进。
2. **闭环一：Frame 幻灯片演示模式（75s）**：一键新建 16:9 幻灯片 → 绘制示意图 → 侧栏查看缩略图、拖拽排序、隐藏一页并填写演讲者备注 → 全屏演播（键盘翻页、开启激光笔圈画、展开备注与总览）→ `Esc` 退出恢复视口 → 演示导出多页讲义。
3. **闭环二：本地画布批注审阅（60s）**：选中图形添加元素批注 → 拖动图形展示图钉实时跟随 → 画布插针添加坐标批注 → 回复与标记已解决 → 导出并重新导入 JSON 审阅包 → 展示演播时自动隐藏图钉。
4. **工程规范与质量验证（25s）**：展示 CommandPalette 快捷指令、清晰 Git 中文提交历史、98 项 Vitest 自动化测试与上游测试套件全绿结果与文档结构。

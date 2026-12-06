# Excalidraw 开源改进版：本地项目、演示与审阅

本仓库为“协同码力实践挑战”赛道二参赛项目，基于 [excalidraw/excalidraw](https://github.com/excalidraw/excalidraw) 二次开发。上游许可证为 MIT，基准提交为 `30a4c631a5e4ffc1c1f9dab6a54b6dca495bc676`；原版项目说明保留在本文档下半部分。

[演示视频](docs/demo.mp4) · [开发文档](#4-开发文档) · [成员排名](#成员排名与核心编码分工)

## 1. 项目简介

在所采用的上游基准版本中，Web 应用的 Presentation 与 Comments 侧栏入口展示 Excalidraw+ 试用推广。本项目在应用层实现本地 Frame 演示和画布批注，并进一步加入完整项目包、项目隔离与按页审阅，让“绘图—讲解—离线反馈—继续修改”的材料能够一起保存和移交。

本次新增的本地项目、演示和批注功能不要求部署专用后端。项目保存于当前浏览器，下载的完整项目包可以在另一台设备的本改进版应用中打开。它不提供实时评论协作、多人画布改动合并或通用版本历史；上游已有的联网协作功能与本地项目管理分别处理。

## 2. 增量贡献说明

| 模块 | 上游基准／前一阶段 | 当前实现 | 主要代码 |
| --- | --- | --- | --- |
| Frame 演示 | 上游侧栏为试用推广入口 | 自动发现 Frame、SVG 缩略图、16:9／4:3 新建页、排序、隐藏页、演讲备注、全屏演播、键盘翻页、计时器、激光笔、总览及讲义导出 | `excalidraw-app/presentation/` |
| 本地批注 | 上游侧栏为试用推广入口 | 元素锚定与坐标插针、回复、解决／重开、状态和选中元素筛选、批注 JSON 导入导出 | `excalidraw-app/comments/` |
| 完整项目与隔离 | 前一阶段分别保存画布、演示配置和批注 | 按 `documentId` 保存图形、图片、演示配置与批注；新建、命名、打开、下载及最近项目切换；保存状态与错误反馈 | `excalidraw-app/projects/` |
| 按 Frame 审阅 | 前一阶段批注主要按状态筛选，演示与审阅分开操作 | 独立页面筛选、每页未解决数、下一未解决定位、从演示页转到审阅、含 SVG 和完整线程的 HTML 报告 | `excalidraw-app/review/` |
| 原生文件导入衔接 | 原生 Open／拖放直接替换场景 | 新增可选 `onBeforeSceneLoad` SDK 钩子；本应用接管场景替换，将原生绘图作为独立本地项目打开 | `packages/excalidraw/`、`excalidraw-app/App.tsx` |

演示与批注仍通过右侧边栏及命令面板进入；本轮在原有功能上补齐项目保存和审阅流转。模块职责见[开发文档](#4-开发文档)。

## 3. 使用方式

[观看最新版实机演示（2 分 29 秒，1080p，中文字幕）](./docs/demo.mp4)：2026-12-05 重录，从准备好的课程评审示例出发，展示幻灯片与讲稿、按页批注与回复、完整项目包下载及独立浏览器重开、项目复制检索和 HTML 审阅报告。[可编辑的课程评审示例](docs/demo/course-review.excalidraw-project.json)

在主菜单中选择简体中文，可使用本 fork 的演示、批注、项目和审阅中文界面。新增词条独立维护，不覆盖上游 Crowdin 中文文件。

### 本地项目与离线移交

1. 从主菜单点击 **Projects**，或打开右侧边栏的 Projects 页；点击 **New project** 新建项目，在 **Project name** 中修改名称。
2. 绘制图形、插入图片、编排演示页并添加批注。侧栏显示 **Saving locally…／Saved locally**；保存出错时显示错误和 **Retry save**。
3. 点击 **Download project** 下载 `.excalidraw-project.json`，其中包含画布元素、所用图片数据、演示顺序与备注、批注及回复。
4. 在另一台设备运行本改进版应用，通过 **Projects → Open project** 打开该包。通过 **Recent projects** 切换当前浏览器已保存的项目。
5. 可搜索最近项目、按名称排序并查看最近保存时间。**Duplicate project** 将当前画布、图片、演示配置和批注复制到新的项目，适合在审阅前保留原稿。
6. 审阅者可以下载更新后的完整项目，也可以只导出批注 JSON。作者应先打开对应项目，再导入批注 JSON 以合并线程；此操作不合并双方的画布修改。

完整项目包的大小上限为 **50 MB（50 × 1024 × 1024 字节）**，包含内嵌图片的 UTF-8 JSON。浏览器本地存储不等于文件备份，清除站点数据会影响本地项目；需要保留的成果请下载项目包。处于上游实时协作会话时，先退出协作，再使用本地项目的新建、切换和下载功能。

可以在一个标签页中切换多个本地项目。**同一 `documentId` 的项目请勿在多个标签页同时编辑**：本地存储没有冲突合并，最后保存的版本会覆盖之前的版本。各标签页分别记住当前项目，并不意味着同一文档支持并发编辑。

原生 `.excalidraw` 文件仍通过编辑器原有的 **Open**／文件拖放入口打开和保存。保存时可勾选“在 .excalidraw 文件中包含批注”；再次打开相同画布标识的文件会恢复本地附加数据，并合并文件携带的批注与回复。完整项目包还携带演示顺序、隐藏状态和备注，使用 **Open project** 打开。清空画布在本应用中会保存原项目并切换到新项目，旧画布通过“最近项目”恢复。

### Frame 幻灯片演示

1. 打开 **Presentation**，点击 **New Slide** 创建 `16:9` 或 `4:3` Frame，并在其中绘图。
2. 拖拽或使用按钮调整页序，隐藏不播放的页面，填写 **Speaker Notes**。**Export Handout** 导出多页讲义；可选择是否包含演讲者备注，隐藏页不进入讲义。
3. 点击 **Start Presentation**；支持 `← / → / Space / Home / End` 翻页、`N` 备注、`L` 激光笔、`G` 总览、`F` 浏览器全屏和 `Esc` 退出。退出时恢复进入前的主要视口与编辑模式设置。
4. 双屏演讲时按 `P` 打开演讲者视图，可查看当前备注、下一页预览、计时和页码；两个窗口可同步翻页。
5. 可按幻灯片标题或演讲者备注搜索。清空搜索后可以继续调整整套幻灯片的顺序。
6. 命令面板 `Ctrl/Cmd+Shift+P` 可搜索 `Start presentation`、`New 16:9 slide frame` 等指令。

### 批注与按页审阅

1. 打开 **Comments**，填写本地审阅者昵称。选中图形后用 **Comment Selected** 添加元素批注，或用 **Pin on Canvas** 在任意坐标插针。
2. 使用 **Page** 选择某个 Frame 或 **Unassigned**；原有 **All／Open／Resolved／Selected** 状态筛选仍可组合使用。
3. 可按内容、作者或 `#编号` 搜索，结合页面和状态筛选。通过上一条、下一条按钮在匹配的未解决批注之间定位，回复后使用 **Resolve／Reopen** 更新状态。
4. Presentation 每页的 **Review** 按钮显示未解决数量，并打开该页的 Comments。坐标落在多个重叠 Frame、目标已删除等不能明确归页的批注保留在 **Unassigned**，显示相应原因。
5. **Export JSON／Import JSON** 交换批注线程。HTML 可导出全项目，或只导出当前审阅页、未归页批注。报告按演示顺序生成带跳转链接的目录，可勾选仅包含待解决批注，也可取消页面预览以共享纯文字报告。批注搜索只影响侧栏。图上的 `#编号` 对应下方批注。使用浏览器打印时，标题和第一张图共页，有批注的「未归页」部分会一并打印。

## 4. 开发文档

### 技术栈

- React 19、TypeScript 5.9、Vite 5、SCSS。
- Jotai 应用状态、IndexedDB／idb-keyval 本地保存，复用现有依赖。
- 复用 Excalidraw 的图形、视口、SVG 导出及文件序列化接口。
- Vitest、React Testing Library、ESLint、Prettier 与浏览器回归检查。

### 模块与数据流

| 模块 | 职责 |
| --- | --- |
| [项目包](excalidraw-app/projects/projectBundle.ts)与[项目管理](excalidraw-app/projects/projectManager.ts) | 校验和序列化场景、素材、讲稿与批注，调度 IndexedDB 保存，按文档 ID 隔离不同本地项目。 |
| [演示](excalidraw-app/presentation/presentationState.ts)与[批注](excalidraw-app/comments/commentsState.ts) | 按文档保存演示配置和批注。应用通过 SDK 的 `onBeforeSceneLoad` 回调在替换场景前处理旧画布数据与新文档的切换。 |
| [按页审阅](excalidraw-app/review/frameReview.ts)与[报告导出](excalidraw-app/review/exportReviewReport.ts) | 按画框为批注归页，支持定位下一条待解决批注，生成带画框预览与批注线程的 HTML 报告。 |

## 5. 运行环境与启动步骤

- **Node.js**：`>= 22.13.0`；本地开发建议 Node 22.x LTS，例如 `v22.14.0`。前一阶段在 Windows 的部分 Node 24 环境中遇到 pnpm 解包问题，故保留 Node 22 的运行建议。
- **pnpm**：`>= 11.0.0`，仓库声明 `pnpm@11.28.12`。

```bash
git clone https://github.com/PyCmgMagic/excalidraw.git
cd excalidraw
pnpm install
pnpm start
```

开发服务器默认地址为 `http://localhost:3001`，以终端实际输出为准。本次本地项目和审阅流程不需要专用后端；上游联网服务的配置要求不在此声明范围内。

```bash
# 全仓库类型检查
pnpm test:typecheck

# 本地项目、审阅、演示、批注、应用及原生导入钩子的定向回归
pnpm vitest run excalidraw-app/projects excalidraw-app/review excalidraw-app/comments excalidraw-app/presentation excalidraw-app/tests packages/excalidraw/tests/beforeSceneLoad.test.tsx

# 生产构建
pnpm build
```

## 6. 原始来源、第三方资源与许可证

- 原始项目：[excalidraw/excalidraw](https://github.com/excalidraw/excalidraw)，基准分支 `master`，基准提交 `30a4c631a5e4ffc1c1f9dab6a54b6dca495bc676`。
- 本队仓库：[PyCmgMagic/excalidraw](https://github.com/PyCmgMagic/excalidraw)。
- 保留上游 MIT 许可证及版权声明，完整文本见 [LICENSE](./LICENSE)。
- 当前改进复用仓库已有的 React、Jotai、idb-keyval、nanoid、clsx 等依赖。本轮未增加模型服务或数据集；具体依赖及其许可证以包清单、锁文件和各依赖声明为准。

## 7. AI 工具使用声明

- **工具**：前期记录包含 Antigravity 与 OpenAI Codex；本轮使用 OpenAI Codex 进行源码研究、方案细化、实现、测试与文档更新。
- **使用环节**：核对已有演示与批注能力；设计项目包、文档隔离及 Frame 归页规则；实现应用入口和可选 SDK 导入钩子；编写格式校验、异步存储、侧栏交互和报告转义测试；辅助代码检查与问题修复。
- **人机协作方式**：参赛者确定比赛方向、上游项目和本轮实施范围；AI 在约定模块边界内完成开发与自检。源码与测试供团队继续审阅，成员实际贡献、人工验收和最终提交记录应依据真实执行情况补充，不以 AI 自检代替人工已验收的声明。

- **2026-12-04 后续完善**：OpenAI Codex 辅助实现项目复制与检索、演示页搜索、批注导航和报告导出选项，并编写回归测试。该批提交使用授权 GitHub 账号提交，并通过 `Assisted-by: OpenAI Codex` 记录 AI 参与。参赛成员的核心编码与人工验收以实际参与情况为准。

## 8. 本轮验证

2026-12-04 后续改进通过应用与上游核心包回归测试，覆盖 **179 个测试文件，3228 项通过**（47 项跳过、1 项 todo）。类型检查、改动文件 ESLint／Prettier、生产构建均通过。使用真实 Chromium 验证了项目复制和独立 ID、保存后列表更新、项目搜索与打开、幻灯片备注搜索及单页纯文字报告下载。

2026-12-03 完成验证：应用与上游核心包全量回归 **179 个文件、3220 项通过**（47 项跳过、1 项 todo）；收尾改动后应用回归 **243 项通过**，最后的 SVG 重导入修复通过项目管理器 **33 项回归**。全仓类型检查、改动文件 ESLint／Prettier、生产构建均通过。

真实 Chromium 验证了项目包跨独立浏览器完整往返、最近项目与刷新恢复、损坏文件拒绝、按页定位与解决、含图片及完整线程的报告导出；手机 390×844、中文／英文、深色主题、键盘及减少动态效果验证通过。复现命令见[运行环境与启动步骤](#5-运行环境与启动步骤)。

## 9. 参赛提交材料

### 成员排名与核心编码分工

| 参与排名 | 队内角色 | 核心编码分工 | 代表 Git 提交 |
| --- | --- | --- | --- |
| 第一成员 | 队长 | 实现同步翻页的双屏演讲者窗口，支持原生场景文件携带批注和打开时合并，给审阅报告的画框预览添加批注编号。 | [双屏演讲 `14f0c92b`](https://github.com/PyCmgMagic/excalidraw/commit/14f0c92b9c9a3c60f7d24560fcc1f82b57df4117) · [批注随文件交接 `d4b201a9`](https://github.com/PyCmgMagic/excalidraw/commit/d4b201a9e90fb68614b7e4335a8be3a3749c41d1) · [报告标号 `46e56cae`](https://github.com/PyCmgMagic/excalidraw/commit/46e56cae8da88001f883bdd5c21759ef7b602968) |
| 第二成员 | 队员 1 | 实现带独立标识的项目复制、当前审阅页的批注和回复搜索，以及按当前页或未归页批注导出报告。 | [项目复制 `74ad1f83`](https://github.com/PyCmgMagic/excalidraw/commit/74ad1f830bb09ce9e8b83c3914c1bdb3994f84ce) · [按页搜索 `77557b64`](https://github.com/PyCmgMagic/excalidraw/commit/77557b64a761f8b2aab1e5a35326ed629e084b36) · [单页报告 `e5be2d65`](https://github.com/PyCmgMagic/excalidraw/commit/e5be2d656222519fc2cf4de7e49d44561a27d39a) |
| 第三成员 | 队员 2 | 搭建 Frame 演示和本地画布批注的基础模块，增加完整项目包交接、按页审阅与报告导出。 | [批注模块 `62e30bb7`](https://github.com/PyCmgMagic/excalidraw/commit/62e30bb74eae58cef84dfd0050e78b990e923b98) · [演示模块 `6e5ef430`](https://github.com/PyCmgMagic/excalidraw/commit/6e5ef43006513c0fd6e6d3d8cbd88a9644504fb9) · [项目包与审阅 `672a1cd9`](https://github.com/PyCmgMagic/excalidraw/commit/672a1cd9f57ccbcb21a089362cd5836b794e451c) |
| 第四成员 | 队员 3 | 修复批注保存失败后的重试、切换画布后的演示配置加载，以及大量手绘笔迹导致的项目保存失败。统一审阅报告与幻灯片列表的页序，改进幻灯片总览弹层。 | [批注保存重试 `39309864`](https://github.com/PyCmgMagic/excalidraw/commit/3930986493fe2637447aec83bac233926f02550a) · [演示配置加载 `929bb884`](https://github.com/PyCmgMagic/excalidraw/commit/929bb884a179a03e5efce0ddfccd8148d64ca37a) · [手绘项目保存 `1d82a4cb`](https://github.com/PyCmgMagic/excalidraw/commit/1d82a4cb07d10bce1bfbc9b0518f1c95fac93391) · [报告页序 `4bfda0bc`](https://github.com/PyCmgMagic/excalidraw/commit/4bfda0bc8f4ebbe6d74ed0fea84c7ae12d662a79) · [幻灯片总览 `ec888d5b`](https://github.com/PyCmgMagic/excalidraw/commit/ec888d5b0dd5ab0d88e768ca368512180da8eef8) |

---

<p align="center">
  <a href="https://excalidraw.com" target="_blank" rel="noopener">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.png">
      <img alt="Excalidraw whiteboard: hand-drawn like diagrams, real-time collaboration, end-to-end encrypted, free and open source" src=".github/assets/banner-light.png" width="100%">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://excalidraw.com"><b>Excalidraw Editor</b></a> ·
  <a href="https://plus.excalidraw.com/docs/sdk">Documentation</a> ·
  <a href="https://www.npmjs.com/package/@excalidraw/excalidraw">npm</a> ·
  <a href="https://plus.excalidraw.com/blog">Blog</a> ·
  <a href="https://plus.excalidraw.com">Excalidraw+</a>
</p>

<p align="center">
  <a href="https://github.com/excalidraw/excalidraw/blob/master/LICENSE">
    <img alt="Excalidraw is released under the MIT license." src="https://img.shields.io/badge/license-MIT-blue.svg"  /></a>
  <a href="https://www.npmjs.com/package/@excalidraw/excalidraw">
    <img alt="npm downloads/month" src="https://img.shields.io/npm/dm/@excalidraw/excalidraw"  /></a>
  <a href="https://plus.excalidraw.com/docs/sdk/contributing">
    <img alt="PRs welcome!" src="https://img.shields.io/badge/PRs-welcome-brightgreen.svg?style=flat"  /></a>
  <a href="https://discord.gg/UexuTaE">
    <img alt="Chat on Discord" src="https://img.shields.io/discord/723672430744174682?color=738ad6&label=Chat%20on%20Discord&logo=discord&logoColor=ffffff&widget=false"/></a>
  <a href="https://deepwiki.com/excalidraw/excalidraw">
    <img alt="Ask DeepWiki" src="https://deepwiki.com/badge.svg" /></a>
  <a href="https://twitter.com/excalidraw">
    <img alt="Follow Excalidraw on Twitter" src="https://img.shields.io/twitter/follow/excalidraw.svg?label=follow+@excalidraw&style=social&logo=twitter"/></a>
</p>

An open source virtual whiteboard with a hand-drawn style, collaborative and end-to-end encrypted. Sketch diagrams, wireframes or whatever you like at [excalidraw.com](https://excalidraw.com), or embed the editor in your own app with the [`@excalidraw/excalidraw`](https://www.npmjs.com/package/@excalidraw/excalidraw) React component.

## Features

The Excalidraw editor (npm package) supports:

- 💯 **Free and open source**: MIT licensed.
- 🎨 **Infinite canvas**: zoom and pan without running out of room, with a minimap to find your way around.
- ✍️ **Hand-drawn style**: shapes, arrows and text that look sketched, with a choice of fonts, in light or dark mode.
- ⚒️ **Wide range of tools**: rectangle, diamond, ellipse, arrow, line, free-draw, text, sticky notes, frames, web embeds, laser pointer, eraser and more.
- ➡️ **Arrows that follow your shapes**: arrow binding, labeled arrows and elbow arrows.
- 🔀 **Flowcharts from the keyboard**: Ctrl/Cmd+arrow keys add the next node, Alt+arrow keys move between nodes.
- 🧜 **Mermaid diagrams**: paste a Mermaid definition and get shapes you can keep editing, with [Mermaid to Excalidraw](https://github.com/excalidraw/mermaid-to-excalidraw).
- 📊 **Charts**: paste spreadsheet data and get a bar, line or radar chart.
- 📷 **Images and shape libraries**: drop in images and crop them, and reuse shapes from [public libraries](https://libraries.excalidraw.com) or your own.
- 🔍 **Command palette and search**: run any action, or find text in the scene, from the keyboard.
- 🖼️ **Export to PNG, SVG and clipboard**: or save the drawing as an `.excalidraw` JSON file, an open format.
- 🌐 **Localization (i18n)**: translated by the community.
- 🏗️ **Customizable**: props, an imperative API and UI you can extend when you embed it.

## Excalidraw.com

The app hosted at [excalidraw.com](https://excalidraw.com) is a minimal showcase of what you can build with Excalidraw. Its [source code](https://github.com/excalidraw/excalidraw/tree/master/excalidraw-app) is part of this repository as well, and the app features:

- 📡 **PWA support**: works offline.
- 🤼 **Real-time collaboration**: draw together in the same scene.
- 🔒 **End-to-end encryption**: the server can't read what you draw.
- 💾 **Local-first**: autosaves to the browser.
- 🔗 **Shareable links**: export to a read-only link you can share with others.
- ✨ **Generative AI**: text to diagram and wireframe to code.

We'll be adding these features as drop-in plugins for the npm package in the future.

## Quick start

**Note:** the following instructions are for installing the Excalidraw [npm package](https://www.npmjs.com/package/@excalidraw/excalidraw) when integrating Excalidraw into your own app. To run the repository locally for development, please refer to our [Development Guide](https://plus.excalidraw.com/docs/sdk/development).

Use `npm`, `yarn` or `pnpm` to install the package.

```bash
npm install react react-dom @excalidraw/excalidraw
# or
yarn add react react-dom @excalidraw/excalidraw
# or
pnpm add react react-dom @excalidraw/excalidraw
```

To try unreleased changes, use `@excalidraw/excalidraw@next`.

```tsx
import { Excalidraw } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";

export default function App() {
  return (
    <div style={{ height: "100vh" }}>
      <Excalidraw />
    </div>
  );
}
```

Excalidraw fills its parent, so the parent needs a height. See [installation](https://plus.excalidraw.com/docs/sdk/excalidraw/installation) and [integration](https://plus.excalidraw.com/docs/sdk/excalidraw/integration) for Next.js and other setups.

## Excalidraw+

[Excalidraw+](https://plus.excalidraw.com) is the hosted workspace for teams, built on this editor. Using it also supports the open source project. On top of everything above, you get:

- ☁️ **Unlimited scenes, saved to the cloud**: organized in collections, with a dashboard to find them again.
- 👥 **Team workspaces**: access management, sharing with edit or view rights, read-only links and embeds.
- 💬 **Comments, voice hangouts and screensharing**: discuss a scene where you draw it.
- 🎞️ **Presentations**: turn frames into slides, present them live and export them to PDF or PPTX.
- ✨ **More AI**: 100 requests a day for text to diagram and wireframe to code, or bring your own key.
- 🤖 **MCP server and REST API**: let AI agents and scripts read and edit your scenes. See the [MCP](https://plus.excalidraw.com/docs/mcp) and [API](https://plus.excalidraw.com/docs/api) docs.
- 🔌 **Integrations**: bring your scenes into the tools your team already works in.
- 🏢 **Enterprise ready**: SSO (SAML or OIDC), admin controls for sharing and AI, and audit logs.
- 🔐 **Security**: two-factor authentication that admins can require of every member, encryption at rest and in transit, daily backups and SOC 2 Type 2. See [security and compliance](https://plus.excalidraw.com/security-and-compliance).

**[Try Excalidraw+ free for 14 days](https://plus.excalidraw.com)** · [Pricing](https://plus.excalidraw.com/pricing)

## Excalidraw CLI

The [Excalidraw CLI](https://github.com/excalidraw/cli) brings Excalidraw to your terminal, scripts and AI agents. It renders drawings and converts Mermaid diagrams on your computer, free and without an account:

```bash
npx @excalidraw/cli render drawing.excalidraw --out drawing.png
npx @excalidraw/cli mermaid flow.mmd --out flow.excalidraw
```

Log in to Excalidraw+ and it manages your workspace too: scenes, collections, share links and presentations. `excalidraw mcp` gives AI agents the Excalidraw+ drawing tools through the same login. See the [CLI docs](https://plus.excalidraw.com/docs/cli).

## Documentation

📚 **[plus.excalidraw.com/docs/sdk](https://plus.excalidraw.com/docs/sdk)**

- [Installation](https://plus.excalidraw.com/docs/sdk/excalidraw/installation) and [integration](https://plus.excalidraw.com/docs/sdk/excalidraw/integration)
- [API: props, methods and utilities](https://plus.excalidraw.com/docs/sdk/excalidraw/api)
- [Customizing styles](https://plus.excalidraw.com/docs/sdk/excalidraw/customizing-styles)
- [FAQ](https://plus.excalidraw.com/docs/sdk/excalidraw/faq)
- [Self-hosting the open source editor](https://plus.excalidraw.com/docs/self-hosting/excalidraw-open-source-selfhosting)
- [Development](https://plus.excalidraw.com/docs/sdk/development) and [the codebase](https://plus.excalidraw.com/docs/sdk/codebase/json-schema)

## Contributing

- Missing something or found a bug? [Report here](https://github.com/excalidraw/excalidraw/issues).
- Want to contribute? Check out our [contribution guide](https://plus.excalidraw.com/docs/sdk/contributing) or let us know on [Discord](https://discord.gg/UexuTaE).
- Want to help with translations? See the [translation guide](https://plus.excalidraw.com/docs/sdk/contributing#translating).

## Integrations

- [npm package](https://www.npmjs.com/package/@excalidraw/excalidraw)
- [Excalidraw CLI](https://github.com/excalidraw/cli)
- [Mermaid to Excalidraw](https://github.com/excalidraw/mermaid-to-excalidraw)
- [Excalidraw MCP](https://github.com/excalidraw/excalidraw-mcp)
- [VScode extension](https://marketplace.visualstudio.com/items?itemName=pomdtr.excalidraw-editor)

## Who's integrating Excalidraw

[Google Cloud](https://googlecloudcheatsheet.withgoogle.com/architecture) • [Meta](https://meta.com/) • [CodeSandbox](https://codesandbox.io/) • [Obsidian Excalidraw](https://github.com/zsviczian/obsidian-excalidraw-plugin) • [Replit](https://replit.com/) • [Slite](https://slite.com/) • [Notion](https://notion.so/) • [HackerRank](https://www.hackerrank.com/) • and many others

## Sponsors & support

If you like the project, you can become a sponsor at [Open Collective](https://opencollective.com/excalidraw) or use [Excalidraw+](https://plus.excalidraw.com/).

## Thank you for supporting Excalidraw

[<img src="https://opencollective.com/excalidraw/tiers/sponsors/0/avatar.svg?avatarHeight=120"/>](https://opencollective.com/excalidraw/tiers/sponsors/0/website) [<img src="https://opencollective.com/excalidraw/tiers/sponsors/1/avatar.svg?avatarHeight=120"/>](https://opencollective.com/excalidraw/tiers/sponsors/1/website) [<img src="https://opencollective.com/excalidraw/tiers/sponsors/2/avatar.svg?avatarHeight=120"/>](https://opencollective.com/excalidraw/tiers/sponsors/2/website) [<img src="https://opencollective.com/excalidraw/tiers/sponsors/3/avatar.svg?avatarHeight=120"/>](https://opencollective.com/excalidraw/tiers/sponsors/3/website) [<img src="https://opencollective.com/excalidraw/tiers/sponsors/4/avatar.svg?avatarHeight=120"/>](https://opencollective.com/excalidraw/tiers/sponsors/4/website) [<img src="https://opencollective.com/excalidraw/tiers/sponsors/5/avatar.svg?avatarHeight=120"/>](https://opencollective.com/excalidraw/tiers/sponsors/5/website) [<img src="https://opencollective.com/excalidraw/tiers/sponsors/6/avatar.svg?avatarHeight=120"/>](https://opencollective.com/excalidraw/tiers/sponsors/6/website) [<img src="https://opencollective.com/excalidraw/tiers/sponsors/7/avatar.svg?avatarHeight=120"/>](https://opencollective.com/excalidraw/tiers/sponsors/7/website) [<img src="https://opencollective.com/excalidraw/tiers/sponsors/8/avatar.svg?avatarHeight=120"/>](https://opencollective.com/excalidraw/tiers/sponsors/8/website) [<img src="https://opencollective.com/excalidraw/tiers/sponsors/9/avatar.svg?avatarHeight=120"/>](https://opencollective.com/excalidraw/tiers/sponsors/9/website) [<img src="https://opencollective.com/excalidraw/tiers/sponsors/10/avatar.svg?avatarHeight=120"/>](https://opencollective.com/excalidraw/tiers/sponsors/10/website)

<a href="https://opencollective.com/excalidraw#category-CONTRIBUTE" target="_blank"><img src="https://opencollective.com/excalidraw/tiers/backers.svg?avatarHeight=32"/></a>

Last but not least, we're thankful to these companies for offering their services for free:

[![Vercel](./.github/assets/vercel.svg)](https://vercel.com) [![Sentry](./.github/assets/sentry.svg)](https://sentry.io) [![Crowdin](./.github/assets/crowdin.svg)](https://crowdin.com)

# Excalidraw 开源改进版：Open Presentation & Canvas Review

> **协同码力实践挑战 · 赛道二（开源改进项目）参赛作品**
>
> 本仓库基于开源虚拟白板项目 [excalidraw/excalidraw](https://github.com/excalidraw/excalidraw)（MIT 许可证，基准提交 `30a4c631a5e4ffc1c1f9dab6a54b6dca495bc676`）进行二次开发与功能增强。原版项目说明完整保留在本文档下半部分。

## 1. 项目简介

开源版 Excalidraw 是极受欢迎的手绘风格白板工具，但在其 Web 应用的右侧边栏中，**演示模式（Presentation）** 与 **画布批注（Comments）** 两个官方入口仅展示商业版 Excalidraw+ 的付费试用推广图，无法直接在开源本地环境中使用。

本作品以 **纯前端、零后端依赖、Local-First、不破坏 `.excalidraw` 原生文件兼容性** 为原则，将上述两项商业占位功能完整开源落地，打造开箱即用的 **「Frame 幻灯片演示 + 画布审阅批注」** 工作流闭环。

## 2. 增量贡献说明（Before vs After）

| 功能模块 | 上游开源原版（`30a4c631`） | 本队增量贡献（改进后） | 核心代码位置 |
| --- | --- | --- | --- |
| **Frame 幻灯片演示模式** | 点击侧栏 `presentation` 仅展示 Excalidraw+ 14 天试用广告 | 自动识别画布 Frame 生成缓存 SVG 缩略图列表；一键创建 `16:9` / `4:3` 标准幻灯片；拖拽与按钮排序；跳过指定页；每页演讲者备注（IndexedDB 持久化）；沉浸式全屏演播（平滑镜头缩放锁定、键盘翻页、计时器、激光笔联动、备注浮窗、总览网格、退出无损恢复视口）；多页讲义打印 / 独立 HTML 导出 | `excalidraw-app/presentation/` |
| **本地画布批注审阅系统** | 点击侧栏 `comments` 仅展示 Excalidraw+ 14 天试用广告 | 支持**绑定元素**（随元素拖动实时跟随、元素删除后优雅降级提示）与**画布任意坐标插针**两种锚定方式；基于 `requestAnimationFrame` 的 60fps 视口跟随图钉浮标；多轮回复、解决/重开状态切换、按状态及选中元素筛选；点击批注平滑居中定位；审阅包 JSON 严格校验与导入导出 | `excalidraw-app/comments/` |
| **应用与命令面板融合** | 无演示与批注快捷指令 | 替换 `AppSidebar` 商业占位；挂载隔离渲染覆盖层（演播期间自动隐藏图钉并退出插针，互不干扰）；在 `CommandPalette`（`Ctrl/Cmd+Shift+P`）新增 4 条支持中英文搜索的快捷指令；修复命令面板与插针模式 `Esc` 按键优先级冲突 | `excalidraw-app/components/AppSidebar.tsx`、`excalidraw-app/App.tsx` |
| **画布标识（上游核心改动）** | 编辑器没有稳定的文档标识，应用层无法区分不同画布 | 在 `AppState` 新增可选字段 `canvasId`，随 `.excalidraw` 文件、浏览器草稿保存，并被撤销历史忽略；旧文件缺少该字段时按文件名与内容生成。旧版 Excalidraw 读取新文件时会忽略此字段。相应更新了 5 个上游快照文件，快照差异仅为新增的 `canvasId` | `packages/excalidraw/`（`appState.ts`、`types.ts`、`data/blob.ts`、`actions/actionCanvas.tsx`）、`packages/history/src/` |
| **自动化测试与工程文档** | 无对应测试 | 覆盖新增功能、组件集成、中英文文案与上游 `packages/` 回归，配套架构开发文档 [docs/DEVELOPMENT.md](./docs/DEVELOPMENT.md) | `excalidraw-app/presentation/*.test.ts`、`excalidraw-app/comments/*.test.ts`、`excalidraw-app/tests/openFeatures.test.tsx` |

## 3. 使用方式

[观看实机演示（2 分 34 秒，中文字幕）](./docs/demo.mp4)。视频依次演示画框编排、双屏翻页、讲义导出，以及接收者打开带批注文件后继续审阅。

在主菜单的语言选择器中切换到「简体中文」后，演示、批注和讲义界面会随之切换。命令面板在两种语言下均可用中文或英文搜索，例如“新建幻灯片”或 `new 16:9 slide frame`。

1. **演示模式闭环**：
   - 点击画布右侧边栏顶部的 **Presentation（演示）** 图标（或按 `Ctrl/Cmd+Shift+P` 搜索 `New 16:9 slide frame` / `新建幻灯片`）。
   - 点击 **New Slide** 快速生成 `16:9` 或 `4:3` 标准 Frame，并在其中绘制内容。
   - 拖拽调整播放顺序、隐藏页面或填写演讲者备注。当前画布的页序、隐藏页和备注保存在此浏览器，切换画布或刷新后会恢复。
   - 点击 **Export Handout** 生成观众讲义。需要自己排练或备课时，先勾选 **Include speaker notes in handout** 再导出。打印和下载 HTML 使用同一选项，隐藏页均会跳过。
   - 点击 **Start Presentation** 进入演播模式：支持 `← / → / Space / Home / End` 翻页、`N` 开关备注、`L` 开关激光笔、`G` 打开总览网格、`F` 切换浏览器全屏、`Esc` 退出并恢复原画布视口。
   - 双屏演讲时按 `P` 打开「演讲者视图」，把新窗口移到讲者屏幕。窗口中显示当前备注、下一页缩略图、计时和页码，两边均可翻页；主窗口退出后讲者屏幕会提示结束。
2. **画布批注审阅闭环**：
   - 点击右侧边栏 **Comments（批注）** 图标，可修改本地审阅者昵称。
   - **元素批注**：选中画布上任意图形，点击 **Comment Selected** 撰写并发布，拖动该图形时图钉将实时跟随。
   - **画布插针**：点击 **Pin on Canvas**（或命令面板 `Place comment pin`），在画布任意位置落点添加批注。
   - 在侧栏或画布图钉气泡中回复、切换 **Resolve / Reopen** 或按状态筛选。**Export / Import** 可交换当前画布的 `.json` 批注包。单独发送审阅包时，同时提供对应的画布文件。
   - 要一次交接画布和批注，在主菜单或「保存到磁盘」里勾选「在 .excalidraw 文件中包含批注」，再保存文件。接收者打开后即可继续回复；重复打开会保留较新的批注和各自新增的回复。新画布默认关闭此选项。

## 4. 技术栈

- **前端框架与语言**：React 19、TypeScript 5.9（严格模式）、Vite 5、SCSS
- **状态与本地持久化**：Jotai（复用 `appJotaiStore`）、IndexedDB（复用 `idb-keyval`，不新增任何第三方依赖）
- **核心图形与视口能力**：复用 `@excalidraw/excalidraw`、`@excalidraw/element`、`@excalidraw/common`
- **质量保障**：Vitest 3 + React Testing Library、ESLint、Prettier、Playwright Chromium 端到端验证

## 5. 运行环境与启动步骤

### 环境要求

- **Node.js**：`>= 22.13.0`（Windows 环境下**强烈推荐 Node 22.x LTS，如 `v22.14.0`**，以规避部分 Node 24 版本在 Windows 下执行 pnpm v11 并发解包时的兼容性问题）
- **pnpm**：`>= 11.0.0`（仓库锁定 `pnpm@11.28.12`）

### 本地启动（零后端依赖，开箱即用）

```bash
# 1. 克隆仓库
git clone https://github.com/PyCmgMagic/excalidraw.git
cd excalidraw

# 2. 安装依赖
pnpm install

# 3. 启动本地开发服务器（默认访问 http://localhost:3001）
pnpm start
```

### 验证测试与生产构建

```bash
# TypeScript 全仓库类型检查
pnpm test:typecheck

# 运行本队新增单测、集成测试及全部既有 App 测试
pnpm vitest run excalidraw-app/

# 上游核心包回归测试（覆盖本队对 packages/ 的改动）
pnpm vitest run packages/

# 生产构建
pnpm build
```

更多架构图、数据模型、关键技术难点与测试报告详见开发文档：[docs/DEVELOPMENT.md](./docs/DEVELOPMENT.md)。

## 6. 原始项目来源、第三方资源与许可证声明

- **原始开源项目**：[excalidraw/excalidraw](https://github.com/excalidraw/excalidraw)（基准分支 `master`，基准提交 `30a4c631a5e4ffc1c1f9dab6a54b6dca495bc676`）
- **开源许可证**：本项目延续并严格遵守上游 **MIT License**，完整许可证文本见 [LICENSE](./LICENSE)。
- **第三方依赖**：本队改进功能全部复用上游已声明依赖（React、Jotai、idb-keyval、nanoid、clsx 等），**未引入额外第三方源码、模型或数据集**，不存在知识产权侵权风险。

## 7. AI 工具使用声明（独立声明）

- **所用 AI 工具**：
  - **Antigravity**：用于需求与评分标准拆解、Excalidraw 源码架构调研、模块接口契约设计、代码审查（Code Review）、环境排障与开发文档整理。
  - **OpenAI Codex CLI（`v0.173.0`，模型 `gpt-6.2-astra`）**：用于按架构契约并行编写演示模式与批注审阅模块代码、Vitest 单元测试、应用集成及 Chromium 端到端回归自检。
- **使用环节**：上游代码分析、模块设计与类型契约制定、组件与工具函数编码、单元测试与浏览器自检、Bug 定位（如命令面板与插针模式 `Esc` 冲突修复）及文档编写。
- **人机协作方式**：参赛者主导选题、架构和验收标准，AI 工具参与开发、代码审查和浏览器验收。Codex 协助整理演示与批注的中英文词条，并用 Chrome 复验语言切换、双窗口翻页、原生文件携带批注和上游版本打开同一文件。编辑器负责画布标识的保存与恢复，应用层通过 IndexedDB 管理各画布的演示与批注。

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

# 赛道二成员排名与核心编码分工

本项目参加开源改进赛道，基于 Excalidraw 开发本地项目交接、演示与审阅能力。

排名由团队确认。核心编码分工依据上游基准 30a4c631 之后的 fork 增量提交归纳，核对至 master 的 f95624e1。

| 参与排名 | 队内角色 | 核心编码分工 | 代表 Git 提交 |
| --- | --- | --- | --- |
| 第一成员 | 队长 | 实现同步翻页的双屏演讲者窗口，支持原生场景文件携带批注和打开时合并，给审阅报告的画框预览添加批注编号。 | [双屏演讲 `14f0c92b`](https://github.com/PyCmgMagic/excalidraw/commit/14f0c92b9c9a3c60f7d24560fcc1f82b57df4117) · [批注随文件交接 `d4b201a9`](https://github.com/PyCmgMagic/excalidraw/commit/d4b201a9e90fb68614b7e4335a8be3a3749c41d1) · [报告标号 `46e56cae`](https://github.com/PyCmgMagic/excalidraw/commit/46e56cae8da88001f883bdd5c21759ef7b602968) |
| 第二成员 | 队员 1 | 实现带独立标识的项目复制、当前审阅页的批注和回复搜索，以及按当前页或未归页批注导出报告。 | [项目复制 `74ad1f83`](https://github.com/PyCmgMagic/excalidraw/commit/74ad1f830bb09ce9e8b83c3914c1bdb3994f84ce) · [按页搜索 `77557b64`](https://github.com/PyCmgMagic/excalidraw/commit/77557b64a761f8b2aab1e5a35326ed629e084b36) · [单页报告 `e5be2d65`](https://github.com/PyCmgMagic/excalidraw/commit/e5be2d656222519fc2cf4de7e49d44561a27d39a) |
| 第三成员 | 队员 2 | 搭建 Frame 演示和本地画布批注的基础模块，增加完整项目包交接、按页审阅与报告导出。 | [批注模块 `62e30bb7`](https://github.com/PyCmgMagic/excalidraw/commit/62e30bb74eae58cef84dfd0050e78b990e923b98) · [演示模块 `6e5ef430`](https://github.com/PyCmgMagic/excalidraw/commit/6e5ef43006513c0fd6e6d3d8cbd88a9644504fb9) · [项目包与审阅 `672a1cd9`](https://github.com/PyCmgMagic/excalidraw/commit/672a1cd9f57ccbcb21a089362cd5836b794e451c) |
| 第四成员 | 队员 3 | 修复批注保存失败后的重试、切换画布后的演示配置加载，以及大量手绘笔迹导致的项目保存失败。统一审阅报告与幻灯片列表的页序，改进幻灯片总览弹层。 | [批注保存重试 `39309864`](https://github.com/PyCmgMagic/excalidraw/commit/3930986493fe2637447aec83bac233926f02550a) · [演示配置加载 `929bb884`](https://github.com/PyCmgMagic/excalidraw/commit/929bb884a179a03e5efce0ddfccd8148d64ca37a) · [手绘项目保存 `1d82a4cb`](https://github.com/PyCmgMagic/excalidraw/commit/1d82a4cb07d10bce1bfbc9b0518f1c95fac93391) · [报告页序 `4bfda0bc`](https://github.com/PyCmgMagic/excalidraw/commit/4bfda0bc8f4ebbe6d74ed0fea84c7ae12d662a79) · [幻灯片总览 `ec888d5b`](https://github.com/PyCmgMagic/excalidraw/commit/ec888d5b0dd5ab0d88e768ca368512180da8eef8) |

[开发文档](DEVELOPMENT.md) · [项目演示](demo.mp4)

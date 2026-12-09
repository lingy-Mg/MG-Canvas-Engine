---
name: mg-canvas-diagrams
description: 用图个明白（Map It Out）读取、创建、修改和验收可编辑的 .mgcanvas 画板。适用于流程图、架构与网络拓扑、脑图及其组织层级、排期和矩阵，支持查分支、元素备注、图片与附件，也可操作打开的 Windows 工作台。
license: LicenseRef-MG-Canvas-NonCommercial-1.0
---

# 图个明白 · Map It Out

`read` 只需要 Python 3。磁盘编辑与校验用 `tools` 检查后端能力。Windows PNG 或工作台控制使用配套 CLI。[安装与使用指南](https://github.com/lingy-Mg/MG-Canvas-Engine/blob/main/docs/AI-Quickstart.md)

1. 给了文件或要后台制图时，用 [mgcanvas.py](examples/mgcanvas.py)。`read` 看整板目录或按 `--map`、`--branch` 取 Markdown。查补充说明用 `read --notes`，找图片与附件用 `read --assets`。新建用 `new --markdown` 或 `new --mermaid`。补改先用 `inspect` 取 ID 与修订，再用 `apply` 提交局部操作。导入本地图片用 `addImageFile`，拍局部用 `png --region`。`tools` 公布选定构建的原生或兼容路径。[磁盘、备注与资源](references/project.md)
2. 用户要改当前窗口或内容还在工作台里时，用 Windows 桌面 CLI 或已连接的 MCP。先用 `canvas_read` 核对 `board.id`、修订和编辑状态。按标题或 ID 搜索用 `detail:"context"`，需要原生字段时按 ID 取 `full`。用实时 Schema 和最新修订提交，按需保存或导出已提交快照。[连接、操作范围与重试](references/desktop.md)
3. 按内容关系选原生对象。流程的条件、回路和汇合用绑定端点的节点与连线。架构和拓扑可组合区域框、图片节点与跨区连线。[流程、区域与拓扑](references/flow.md) 可增删主题的树用原生脑图，按职责、日期、因果或行列关系选择结构，必要时给子树单独套用布局。[脑图选型、混排与导入](references/mindmap.md) 页面截图、问题定位和对照证据用可编辑的画板标注。[截图问题标注](references/screenshot-annotation.md)
4. 交付可编辑源文件用 `.mgcanvas`。写入后重读主题层级、表格或连线端点，用 `verify` 检查工程和资源，并核对目标桌面构建能读取交付文件。版本号相同的构建也可能支持不同字段。再用 `png` 看总览及关键区域，检查长标签、日期、交叉和分区留白。按用途补交整板 Markdown、PNG 或 Windows 脑图 SVG、PDF、PowerPoint。[目标版本校验](references/project.md#检查与转换) · [导出与检查](references/desktop.md#交付与复查工作台快照)

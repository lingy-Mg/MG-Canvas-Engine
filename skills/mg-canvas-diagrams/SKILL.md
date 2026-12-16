---
name: mg-canvas-diagrams
description: 用图个明白（Map It Out）读取、创建、修改和验收可编辑的 .mgcanvas 画板或当前 Windows 工作台。适用于流程图、架构与网络拓扑、思维导图、排期与任务勾选、矩阵、网址便签、Markdown 公式文档、图片与附件。
license: LicenseRef-MG-Canvas-NonCommercial-1.0
---

# 图个明白 · Map It Out

先区分磁盘文件和打开的画板。两者的修订号和操作目录分开使用。磁盘跑 `python -X utf8 <技能目录>/examples/mgcanvas.py tools` 确认实际后端，实时窗口查 `tools/list` 或 `mgcanvas.exe tools`。同名软件的不同构建可能支持不同操作。

- **写便签或文档**用 `card`，无底色文字用 `kind:"sticky",fill:"transparent"`，带公式的文档用 `kind:"markdown"`。把 Markdown 变成可增删的主题树才用 `mindmap`。[混合画板操作示例](examples/review-ops.json) · [创建与核对](references/project.md#混合画板)
- **查进度**只读文件时用 `read <文件> --map <图名> --tasks --ids`，只需 Python。要编辑时用 `inspect <文件> --kind topic` 或实时 `detail:"context",kind:"topic"` 取修订与 ID，再用 `setTopicCompletion` 显式完成或重开分支。父主题进度取决于所有后代。[分支与完成状态](references/mindmap.md#大纲完成状态与交付)

1. 给了文件或要后台制图时，用 [mgcanvas.py](examples/mgcanvas.py)。`read` 看整板目录或按 `--map`、`--branch` 取 Markdown。查补充说明用 `read --notes`，找图片与附件用 `read --assets`。新建用 `new --markdown`、`new --mermaid` 或 `new --ops`。补改先用 `inspect` 取 ID 与修订，再用 `apply` 提交局部操作。导入本地图片用 `addImageFile`，拍局部用 `png --region`。[磁盘、备注与资源](references/project.md)
2. 用户要改当前窗口或内容还在工作台里时，用 Windows 桌面 CLI 或已连接的 MCP。先用 `canvas_read` 核对 `board.id`、修订和编辑状态。按标题或 ID 搜索用 `detail:"context"`，需要原生字段时按 ID 取 `full`。用实时 Schema 和最新修订提交，按需保存或导出已提交快照。[连接、操作范围与重试](references/desktop.md)
3. 按内容关系选原生对象。流程的条件、回路和汇合用绑定端点的节点与连线。架构和拓扑可组合区域框、图片节点与跨区连线。[流程、区域与拓扑](references/flow.md) 可增删主题的树用原生脑图，按职责、日期、因果或行列关系选择结构，必要时给子树单独套用布局。[脑图选型、混排与导入](references/mindmap.md) 页面截图、问题定位和对照证据用可编辑的画板标注。[截图问题标注](references/screenshot-annotation.md)
4. 交付可编辑源文件用 `.mgcanvas`。写入后重读主题层级、表格或连线端点，用 `verify` 检查工程和资源，并核对目标桌面构建能读取交付文件。版本号相同的构建也可能支持不同字段。再用 `png` 看总览及关键区域，检查长标签、日期、交叉和分区留白。按用途补交整板 Markdown、PNG 或 Windows 脑图 SVG、PDF、PowerPoint。[目标版本校验](references/project.md#检查与转换) · [导出与检查](references/desktop.md#交付与复查工作台快照)

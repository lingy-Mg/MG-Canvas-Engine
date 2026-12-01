---
name: mg-canvas-diagrams
description: 在图个明白（Map It Out）读取、创建或编辑 .mgcanvas 流程图、架构图、网络拓扑、思维导图、组织图、时间轴、鱼骨图和矩阵。支持整板总览、按分支读取 Markdown、定位图片和附件、后台制作与无头 PNG 检查。
license: LicenseRef-MG-Canvas-NonCommercial-1.0
---

# 图个明白 · Map It Out

1. 磁盘任务默认用 [mgcanvas.py](examples/mgcanvas.py)。`read` 先看整板目录，普通脑图按需取一支 Markdown。图片和附件先列引用，要看内容时取对应资源。准备修改时用 `inspect` 一次取得当前修订和目标 ID。只在需要完整对象时加 `--id`。[读取与编辑示例](references/project.md)
2. 后台新建用 `new --markdown` 或 `new --mermaid`。补改用 `apply` 提交局部操作，软件校验、布局并保存原生工程。交付前用 `verify` 校验，再用 `png` 调用软件自身的渲染器查看结果。已有实时窗口用已确认的桌面 CLI 或 MCP 工具，先核对 `board.id` 和修订。[桌面连接与交付](references/desktop.md)
3. 根据意图选对象和布局。条件、回路、汇合和自由连线参考[流程与架构](references/flow.md)，使用绑定端点并给走线留空。可增删主题的树使用原生 `mindmap`。常规脑图按内容选右向或双向，双向逐支检查左右归属和同侧顺序。组织层级、日期、因果、表格对照等可选对应结构，必要时在同一脑图按分支混排。[脑图选型与编辑](references/mindmap.md)
4. 实时写入前用已确认的工具 Schema。用 `canvas_read` 的 `detail:"context"` 加搜索词定位主题与单元格。只有操作依赖完整对象时才针对该 ID 使用 `full`。检查草稿、锁定、隐藏与分组状态。用当前 `baseRevision` 和独立 `operationId` 提交，版本变化则重读。结果未知时按[重试规则](references/desktop.md#并发与重试)处理。
5. 原生 `.mgcanvas` 是无限画布。按内容扩展分区与走线空间，总览检查各区关系，放大相邻对象检查文字、端点和交叉。重读 ID、锚点、主题树或表格数据。网络拓扑按[链路与冗余检查](references/flow.md#网络拓扑)验收。需查前台视口时，可在已确认的目标窗口使用 `canvas_view` 的 `fit`、`locate` 和 `screenText`。按请求交付工程和导出件，仅在用户指定导出尺寸时按该尺寸验收导出件。

---
name: mg-canvas-diagrams
description: 在图个明白（Map It Out）创建或编辑可保存的流程图、架构图、网络拓扑、思维导图、组织图、时间轴、鱼骨图、矩阵和 .mgcanvas 画板，支持后台制作与无头 PNG 检查。Use Map It Out for flowcharts, network topologies, mind maps, timelines, matrices, mixed layouts, and .mgcanvas or PNG exports.
license: LicenseRef-MG-Canvas-NonCommercial-1.0
---

# 图个明白 · Map It Out

1. 默认后台制作和验证。用[易读工程格式](references/project.md)生成或修改磁盘 `.mgcanvas`，确认目标版本支持计划使用的字段，再用 [`mgcanvas png --file`](references/desktop.md#无头渲染磁盘工程)渲染并检查图像。用户要求实时编辑时，按[桌面连接与交付](references/desktop.md)确认目标窗口、`board.id` 和 `revision`。只有交互验收需要打开窗口时，才与用户约定或在独立 Windows 会话中测试。
2. 根据意图选对象和布局。条件、回路、汇合和自由连线参考[流程与架构](references/flow.md)，使用绑定端点并给走线留空。可增删主题的树使用原生 `mindmap`。常规脑图按内容选右向或双向，双向逐支检查左右归属和同侧顺序。组织层级、日期、因果、表格对照等可选对应结构，必要时在同一脑图按分支混排。[脑图选型与编辑](references/mindmap.md)
3. 实时写入前用已确认的工具 Schema。搜索正文或定位主题与单元格时，用 `canvas_read` 的 `detail:"context"` 查实际 ID，按需用 `full` 读全文和结构。检查草稿、锁定、隐藏与分组状态。用当前 `baseRevision` 和独立 `operationId` 提交，版本变化则重读；结果未知时按[重试规则](references/desktop.md#并发与重试)处理。
4. 原生 `.mgcanvas` 是无限画布。按内容扩展分区与走线空间，总览检查各区关系，放大相邻对象检查文字、端点和交叉。重读 ID、锚点、主题树或表格数据。网络拓扑按[链路与冗余检查](references/flow.md#网络拓扑)验收。需查前台视口时，可在已确认的目标窗口使用 `canvas_view` 的 `fit`、`locate` 和 `screenText`。按请求交付工程和导出件，仅在用户指定导出尺寸时按该尺寸验收导出件。

---
name: mg-canvas-diagrams
description: 在图个明白（Map It Out）读取、创建或编辑 .mgcanvas 流程图、架构图、网络拓扑、思维导图、组织图、时间轴、鱼骨图和矩阵。支持整板总览、按分支读取 Markdown、定位图片和附件、后台制作与无头 PNG 检查。
license: LicenseRef-MG-Canvas-NonCommercial-1.0
---

# 图个明白 · Map It Out

1. 读取已有画板先用随技能提供的 [read-board.py](examples/read-board.py) 看整板目录。普通脑图用 Markdown 表达文字、层级和顺序。总览只读根与一级分支，按问题展开一支，需要定位或修改时再取 ID。图片和附件先查引用，要看内容时才取对应资源。[读取示例与工程格式](references/project.md)
2. 默认后台制作和验证。新制图可用易读 JSON 起稿，面向新版桌面交付时默认保存或转换成单个 ZIP 格式 `.mgcanvas`。指定易读或旧版格式时按请求导出。保留已有工程的资源、ID 和端点，在目标版本用 [`mgcanvas png --file`](references/desktop.md#无头渲染磁盘工程)渲染检查。用户要求实时编辑时，按[桌面连接与交付](references/desktop.md)确认目标窗口、`board.id` 和 `revision`。
3. 根据意图选对象和布局。条件、回路、汇合和自由连线参考[流程与架构](references/flow.md)，使用绑定端点并给走线留空。可增删主题的树使用原生 `mindmap`。常规脑图按内容选右向或双向，双向逐支检查左右归属和同侧顺序。组织层级、日期、因果、表格对照等可选对应结构，必要时在同一脑图按分支混排。[脑图选型与编辑](references/mindmap.md)
4. 实时写入前用已确认的工具 Schema。用 `canvas_read` 的 `detail:"context"` 加搜索词定位主题与单元格。只有操作依赖完整对象时才针对该 ID 使用 `full`。检查草稿、锁定、隐藏与分组状态。用当前 `baseRevision` 和独立 `operationId` 提交，版本变化则重读。结果未知时按[重试规则](references/desktop.md#并发与重试)处理。
5. 原生 `.mgcanvas` 是无限画布。按内容扩展分区与走线空间，总览检查各区关系，放大相邻对象检查文字、端点和交叉。重读 ID、锚点、主题树或表格数据。网络拓扑按[链路与冗余检查](references/flow.md#网络拓扑)验收。需查前台视口时，可在已确认的目标窗口使用 `canvas_view` 的 `fit`、`locate` 和 `screenText`。按请求交付工程和导出件，仅在用户指定导出尺寸时按该尺寸验收导出件。

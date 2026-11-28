---
name: mg-canvas-diagrams
description: 在 Windows MG Canvas 的无限画布上创建、补改、检查和导出可编辑流程图、自由架构图、原生思维导图或 .mgcanvas 工程。Use for MG Canvas flowcharts, architecture diagrams, mind maps, and .mgcanvas or PNG exports.
license: LicenseRef-MG-Canvas-NonCommercial-1.0
---

# MG Canvas 绘图

1. 用真实 Windows 工作台。按[桌面连接与交付](references/desktop.md)找到 `mgcanvas.exe` 和 `mg-canvas-desktop.exe`，运行 `tools` 核对当前能力。激活目标窗口，结合窗口标题、`board.id`、`revision` 和已知对象确认工程。多窗口时，每次调用路由到最近获得焦点的工作台。追加图形时留在原工程的单张无限画布上，新工程才使用空白窗口或指定新文件。
2. 根据意图选对象。条件判断、回路和汇合用原生流程节点及绑定连线，见[分流汇合示例](references/flow.md)。组件架构、跨域依赖和自由示意图用自由摆放的形状与连线，见同页的自由布局说明。思维导图用一棵可增删主题、自动布局的原生 `mindmap`，见[脑图创建与分支编辑示例](references/mindmap.md)。
3. 写入前读取已提交状态并检查 `busy`、`blockingReasons` 和相关图层的 `locked`、`hidden`、`group`。每个新工具写请求用目标当前的 `baseRevision` 和独立的 `operationId`。保留原请求直到核对回执。`BUSY` 时等前台操作结束，草稿由用户处理。`STALE` 时重读工程、目标与修订，再决定下一笔。结果未知时先读回，在同一窗口和工程会话内确有必要才原样重发；详见[重试规则](references/desktop.md#并发与重试)。
4. 布局服务于阅读顺序。在已存在的内容旁留出独立空区和后续扩展空间。主干保持顺向，分支走独立通道，汇合处清楚可追踪，回边尽量绕外侧。端点随节点移动，线和标签避开其他文字。脑图优先用短主题、清楚的父子层级与适合内容的左右分布。结合实际窗口大小、侧栏和主题检查对比度与可读字号，测到标签太小就适配重点区域或定位入口供逐段浏览。
5. 用实际返回的 ID 重读并核对节点、锚点或主题树。`canvas_view` 的 `fit` 用于适配图形，`locate` 保持倍率并居中入口。结合 `screenText`、视口和真实桌面画面检查，必要时局部补改。按请求导出新的 `.mgcanvas`、当前快照 PNG 或磁盘工程 PNG，核对文件路径、版本和实际画面。

---
name: mg-canvas-diagrams
description: 在 Windows MG Canvas 的无限画布上创建、补改、检查和导出可编辑流程图、自由架构图、原生思维导图或 .mgcanvas 工程。Use for MG Canvas flowcharts, architecture diagrams, mind maps, and .mgcanvas or PNG exports.
license: LicenseRef-MG-Canvas-NonCommercial-1.0
---

# MG Canvas 绘图

1. 先确认交付目标。制作新 `.mgcanvas` 或处理独立文件时，直接生成或修改文件，再用 [`mgcanvas png --file`](references/desktop.md#无头渲染磁盘工程)渲染并检查图像。用户要求实时编辑工作台时，按[桌面连接与交付](references/desktop.md)确认目标窗口、`board.id`、`revision` 和已知对象。多窗口时，桌面会话调用路由到最近获得焦点的工作台。打开窗口会影响前台焦点，需要交互验收时先与用户约定，或在独立 Windows 会话中测试。
2. 根据意图选对象。条件判断、回路和汇合用原生流程节点及绑定连线，见[分流汇合示例](references/flow.md)。组件架构、跨域依赖和自由示意图用自由摆放的形状与连线，见同页的自由布局说明。思维导图用一棵可增删主题、自动布局的原生 `mindmap`，见[脑图创建与分支编辑示例](references/mindmap.md)。
3. 写入前读取已提交状态并检查 `busy`、`blockingReasons` 和相关图层的 `locked`、`hidden`、`group`。每个新工具写请求用目标当前的 `baseRevision` 和独立的 `operationId`。保留原请求直到核对回执。`BUSY` 时等前台操作结束，草稿由用户处理。`STALE` 时重读工程、目标与修订，再决定下一笔。结果未知时先读回，在同一窗口和工程会话内确有必要才原样重发；详见[重试规则](references/desktop.md#并发与重试)。
4. 布局服务于阅读顺序。在已存在的内容旁留出独立空区和后续扩展空间。流程主干保持顺向，分支走独立通道，汇合处清楚可追踪，回边尽量绕外侧。端点随节点移动，线和标签避开其他文字。脑图按内容在右向和双向之间选择。顺序明确或分支较少时优先考虑右向，核心主题总览或分支很多时优先考虑双向。双向图逐支决定左右归属与同侧上下次序，按[脑图布局与检查](references/mindmap.md#选择方向与安排阅读顺序)核对前后关系和渲染效果。结合实际窗口大小、侧栏和主题检查对比度与可读字号，测到标签太小就适配重点区域或定位入口供逐段浏览。
5. 用实际 ID 重读并核对节点、锚点或主题树，渲染 PNG 检查版面、标签和分支。密集画板可额外按对象渲染关键区域。若工作台已打开并确认为目标，可结合 `canvas_view` 的 `fit`、`locate` 和 `screenText` 验证当前视口。按请求交付 `.mgcanvas` 与 PNG，核对文件路径、对应版本和实际画面。

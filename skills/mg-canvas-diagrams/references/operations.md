# 从任务找到画板操作

[对话画板](inline-board.md)通过本地 MCP App 的 `show_board` 预览工程。工作台内的「另存为」新建副本。`inline-board.py render` 可导出带同一工作台的离线页面。两者都独立于磁盘批次和桌面实时 MCP，不会修改已打开的桌面窗口。

先查所用构建。磁盘用 `mgcanvas.py tools --op 操作名` 查看 `details.required`、`optional`、`example` 和限制。旧构建可能只列字段。实时用 `tools/list` 查操作名与参数简表，`canvas_read {"detail":"status","ops":["table"]}` 按需查完整 Schema。下表列出当前源码的能力。操作不存在时，改用明确支持它的后端、独立副本或工作台入口。不要在原件上试写。

实时大板先用 `canvas_read` 的 `detail:"status"`。若有 `regionRead:true`，可传 `{"sectionId":"区域ID","detail":"bounds","limit":20}` 获取框内可见对象的 ID 和边界。只按需要取详情，见[实时读取](desktop.md)。

## 选择入口

Windows 实时工具有 `canvas_boards` 时，它列出可用的画板 ID、会话和修订。用 `boardId`、`sessionId` 指向指定窗口，`canvas_wait` 等待该会话的文档变化。见[实时多窗口](desktop.md#多画板后台操作)。

| 任务 | 磁盘文件 | 打开的 Windows 窗口 |
| --- | --- | --- |
| 查目录、分支、原生对象 | `read` 只读、`inspect` 带修订 | `canvas_read` 的 `outline`、`context`、`full`。默认摘要还给出选区、视口、锁定和隐藏状态 |
| 新建和改动 | `new --ops … --check` 或 `apply --rev … --ops …` 接收数组。Python 可用 `tableFile` 读 CSV/TSV | `canvas_edit` 传 `baseRevision`、`operationId`、`operations` 数组或预演返回的 `planId`。一次成功修改可撤销一次 |
| 画布日历 | `read 文件 --ids` 找日历，`read 文件 --calendar 日历ID` 按日读，`inspect 文件 --id 对象ID` 读全文，用 `create` 或 `update` 写日历。日期标注从 v12 起支持，两端都能用 `fields.holidays` 按日期合并，空字符串或 `null` 清空当天标注 | `canvas_read` 先用 `detail:"context",kind:"calendar"` 定位，再用 `detail:"full",ids:["month"]`，再用 `canvas_edit`。只翻月改 `month`，日程按 `YYYY-MM-DD` 合并后写回完整 `entries` |
| 排流程 | `flowchart` 传 `mermaid` 或 `graph`，非空画板指定 `origin` | `canvas_draw_flow`，省略原点时自动选空位。手工建图可用 `node`、`edge` |
| 导入资源 | `addImageFile`、`addAttachmentFile` 读取本地路径 | 只接收 `addImage`、`addAttachment` 的原始 Base64。桌面参数总计最多 1 MiB。大文件用磁盘副本或工作台拖放 |
| 预演与验收 | `audit` 检查排版，`read --tables` 逐表取文字，静态图看局部，`verify` 校验工程 | `canvas_audit` 检查排版，`canvas_plan` 预演并比较问题，`canvas_media` 返回播放或分页状态，`canvas_snapshot` 获取实际画布像素。详见[设计和复查](review.md) |
| 看结果 | `verify` 校验，`png` 拍全板、对象或区域 | `canvas_view` 用 `fit` 适配、`locate` 居中，`measureIds` 测字号，`cells` 定位表格局部。`canvas_history` 仅按明确意图撤销或重做，使用共享历史 |

新 ID 用 1–128 位 ASCII 字母、数字、点、下划线、冒号或短横，首位字母或数字。用不同的 ID 标识对象、资源和组。主题 ID 在一张脑图内唯一。位置和尺寸用整数世界单位，普通对象 `at` 为左上角，脑图 `origin` 为根中心。对象 `rotation` 用弧度，`transformGroup.degrees` 用度。新图先留出分区、标题和连线通道。

## 共用操作

| 目标 | 操作与常见误区 |
| --- | --- |
| 单个对象 | `create` 的 `value` 用完整原生字段。`update` 的 `fields` 只传改动项，嵌套字段整体替换，日历 `holidays` 按日期合并。磁盘 `remove` 须显式删除、解绑或改绑关联线。实时 `remove` 和 `deleteTopic` 遵循工作台的「删除对象时一并删除连线」，默认一并删除失去端点的双端绑定线。要保留线请先改绑或解绑，用 `canvas_plan` 核对 `removedIds`。改组内对象、主题、单元格时传直接父组 `group`。先完成成员编辑再改组，或改组后重读 |
| 逐行计算、预算试算 | `{"op":"card","id":"budget","kind":"calculator","x":0,"y":0,"title":"活动预算","text":"人数 = 30\n合计 = 人数 × 50 + 800\n人均 = 合计 ÷ 人数"}`。标题可选，宽度至少 336。每行算式只引用本卡之前定义的变量。可写 `预算 = 1,200 × 90%` 计算九折价。新版支持 `面积 = pi * (5 cm)^2`、`速度 = 12 km / 30 min\n速度 转 m/s`、`2026-12-25 + 7天`，用 `#` 写注释。只用 `fields.label` 改算式原文，保留换行，结果在画布上自动计算。 |
| 标题、便签、网址、Markdown、公式 | `card` 按内容计算高度。`sticky` 放明文网址，可单击复制、Ctrl 单击打开。`markdown` 用 `$…$` 或独立两行 `$$` 包围公式。改正文用 `fields.label`。独立 `text` 对象用 `fields.text`。查看[示例与公式设置](project.md#混合画板) |
| 流程与连线 | `addDownstream` 自动找空位创建下一节点和线。`layoutFlow` 重排相连节点并保留手动折点。实时 `edge` 接两个形状 ID。连接脑图主题、普通对象或自由点用原生 `connector`。参见[端点和样式](flow.md#端点和样式) |
| 跨图任务绑定 | `taskLink` 按主题 ID、流程节点、甘特行或日程的稳定标识绑定、解除、完成或重开。用 `inspect --kind taskLink` 检查同组的各处。[示例](gantt.md#任务绑定) |
| 画布甘特图 | `create` 放置独立 `gantt`。用 `inspect --kind ganttTask` 或 `canvas_read` 的 `detail:"context",kind:"ganttTask"` 查对象和任务 ID。用 `ganttTask` 局部修改一行，`resolveGanttDependencies` 预览或应用顺延。[排期示例](gantt.md) |
| 脑图、甘特图与时间轴 | `mindmap` 从 Markdown 建树。`addTopic` 创建子项或同级，`moveTopic` 在同一棵树移动，`deleteTopic` 删除非根分支。`topic` 改文字、折叠、外观、日期、甘特图任务信息（`fields.task`）、备注或子树结构。`setMapLayout` 改整图，`setBranchSide` 改一级分支左右侧。`resolveTopicDependencies` 预览或按依赖顺延。`setTopicCompletion` 影响整支，含折叠后代。[结构、日期与进度](mindmap.md) |
| 文件和图片 | `image` 保留原图，普通 `shape.assetId` 把图放到节点里，`attachment` 提供原件下载。`inspect --kind attachment` 核对 `previewFrame`，`verify` 查 `animatedAssetIds`。Markdown 文档用 `content.media` 绑定原件。[原件和文件框](media-groups.md) |
| 局部编组与保护 | `groupObjects` 组合同级对象或子组，`ungroup` 只解散一层，`transformGroup` 移动、等比缩放或旋转。`groups` 会覆盖全部组。`setLocked` 传对象 ID。新版 `setGroupLocked` 传 `groupId` 直接处理整组。两者均须单独成批。用 `context` 的 `kind:"group"` 查 `members`、`objectIds` 和 `lockedIds` |
| 对齐、间距、层级 | `arrange` 的 `command` 可取 `left/center/right/top/middle/bottom`。`distribute-x/distribute-y` 默认固定首尾、至少三个单位。给 `gap:32` 则固定第一个，两个起即可。`front/back/forward/backward` 置顶、置底、上移、下移。`order` 替换整板自底向上的对象 ID 列表。`theme` 只改工程主题标识 |
| 匹配宽高、排成行列 | `arrange` 的 `same-width/same-height/same-size` 以首个框为准，原位匹配宽、高或两者。`stack-x/stack-y` 同时统一宽高，按原有顺序顶对齐成行或左对齐成列。可用 `gap` 指定等距。至少两个未旋转、可独立调整大小的框，保留最小尺寸和图片比例锁。例如 `{"op":"arrange","command":"stack-y","ids":["a","b","c"],"gap":32}`。拖动辅助线仅在界面显示 |
| 原生表格 | 用 `table` 从二维数据创建，首行 `headerStyle`，相对列宽 `columnWeights`，自动测行高。修改后用 `fitTableRows` 仅增高需要的行。[复杂报告](reports.md) · `cell` 的 `row,col` 从零开始，只改文字。样式、增删行列用 `update` 合并完整 `cells`，同步 `rowWeights,columnWeights`。每轴最多 256，合计最多 10000 格。Excel 附件仅预览 |
| 备注 | 流程节点或连线用 `update.fields.note`，脑图用 `topic.fields.note`。非空、最多 4000 个 UTF-16 代码单元。新版用 `null` 清除，`read --notes --query … --full` 核验。普通标签与备注分开搜索 |

## 原生对象起步示例

以下数组可直接用于空板的 `new --ops`，也可用在支持 `create` 的实时批次。易读工程 v3 的字符串单元格、端点简写与默认尺寸仅适用于[整份工程](project.md#用易读-json-编写草稿)。追加到已有画板时先改 ID 和坐标。

```json
[
  {"op":"create","value":{"kind":"section","id":"zone","title":"交付清单","description":"","color":"blue","at":{"x":0,"y":0},"width":520,"height":280,"rotation":0}},
  {"op":"create","value":{"kind":"text","id":"heading","text":"交付前核验","at":{"x":32,"y":64},"width":340,"height":36,"rotation":0,"fontSize":22,"align":"left","color":"#243854"}},
  {"op":"create","value":{"kind":"table","id":"list","at":{"x":32,"y":128},"width":440,"height":100,"rotation":0,"columnWeights":[2,1],"cells":[[{"text":"项目"},{"text":"状态"}],[{"text":"原件"},{"text":"待检查"}]]}},
  {"op":"cell","id":"list","row":1,"col":1,"text":"齐全"},
  {"op":"groupObjects","groupId":"content","members":["heading","list"]}
]
```

另一组可独立运行的示例用原生节点、路径、绑定线和笔迹标出交接位置。磁盘也能以这种方式精确布置节点。纸面位置确定后再连线。形状端口用 `portId`，框内位置用 `relative` 的 0–1 比例，路径和笔迹用相对 `at` 的世界坐标偏移。连接另一条线用 `along` 表示沿线比例，避免循环引用。要保留手动折点须一并保留 `waypoints`。

```json
[
  {"op":"create","value":{"id":"start","kind":"shape","shape":"rect","at":{"x":0,"y":0},"width":160,"height":64,"rotation":0,"cornerRadius":10,"fill":"#E7F1FF","stroke":"#2563EB","label":"交接材料"}},
  {"op":"create","value":{"id":"target","kind":"path","at":{"x":320,"y":0},"vertices":[{"x":0,"y":0},{"x":64,"y":0},{"x":64,"y":64},{"x":0,"y":64}],"closed":true,"stroke":"#15803D","strokeWidth":2}},
  {"op":"create","value":{"id":"delivery","kind":"connector","from":{"kind":"anchor","objectId":"start","portId":"east"},"to":{"kind":"anchor","objectId":"target","relative":{"x":0,"y":32}},"routing":"straight","waypoints":[],"label":"核验","arrow":"end","stroke":"#334155"}},
  {"op":"create","value":{"id":"check","kind":"ink","at":{"x":334,"y":32},"brushVersion":1,"baseWidth":5,"color":"#15803D","samples":[[0,0,0.5],[12,12,0.8],[36,-14,0.6]]}}
]
```

专业模式「组件 → 原型设计」提供图形预设。磁盘和实时工具可用 `create` 放置原生对象。任意多边形用 `kind: "path"`、`closed: true` 和至少三个相对 `at` 的顶点，无需重复写入起点。无卡片内容的 `shape` 和矢量路径 `path` 可设 `linePattern: "dashed"`，省略或设为 `"solid"` 画实线。圆和胶囊用 `shape: "rect"`，令 `cornerRadius` 等于短边的一半，正圆另需宽高相等。自由分隔线用 `connector`，两个端点均为 `free`，设置 `routing: "straight"` 和 `arrow: "none"`。

矢量路径 `path` 用相对 `at` 的 `vertices`、`closed`、`stroke`、`strokeWidth`，闭合路径可填色，曲线保留 `curves` 的手柄向量。笔迹 `ink` 的 `samples` 每点为 `[dx,dy,压力]`，偏移均相对于 `at`。压力取 0–1，中等笔压为 0.5。`brushVersion` 用 1 表示普通笔、4 表示铅笔、5 表示钢笔、6 表示画笔、7 表示马克笔、8 表示斜头荧光笔。相同大小下铅笔较细，压力影响深浅，画笔提按的粗细变化最大。含新笔型的工程需要支持它们的工作台。保留旧版 2 的圆头荧光笔、3 的模拟笔迹，以及已有的亚像素坐标、笔型和宽度。用 `inspect --id` 取真实对象再改，简单平移只改 `at`。激光笔是临时演示工具，不写入工程。

## 工作台功能和交付

[工作台与交付](workbench.md)覆盖 `theme` 的绘图风格、轻量与专业、分组隔离、本机视野、Windows 与 Android 协作、Obsidian、打印和导出。查看已有画板的 `view` 和当前视口时分清文件与会话。

## 联动与任务控件

[交互画板](interactions.md)可用 `control` 新建控件，`configureScript` 编译并保存脚本，`previewScript` 隔离试算，`mapRecords` 批量绑定或生成表格记录，`reviewRecords` 查差异并按选择核对。用 `inspect 文件 --kind interaction` 查入口。

[多控件应用](interactions.md#多控件应用与回放)用 `previewScript` 的 `steps` 顺序派发事件、采样和断言，`watch` 按需返回局部对象。磁盘用 `replay 文件 --ops 操作数组.json`。实时只调试脚本用 `canvas_plan` 并传 `trialsOnly:true`。用 `canvas_read` 的 `detail:"runtime"` 看已经运行的实例。

只需要检查通过与否时，给应用或时间轴的 `previewScript` 指定 `steps` 和 `checksOnly:true`，省略 `watch`。成功只返回 `checkedSteps`、`plannedWrites` 等统计，单批最多 128 步。

通用组件和 JS/TS 程序操作在磁盘批次与实时 MCP 共用。先读 [JS/TS 与作用域](programs.md)。

- `defineComponent` 传 `id,name,generic:true` 保存任何对象或组。`members` 可补充其他选中对象。`renameComponent` 只改库中名称。`insertComponent` 独立放置，返回 `mapping` 和 `groupIds`。
- `setVariables` 改当前值、默认值和字段绑定，`setProgram` 保存程序，`setJSModule` 定义画板模块。`inspectAutomation` 默认只给摘要，按需取值和代码。`previewAutomation` 隔离试算，`runAutomation` 明确执行一次。先用 `tools --script js` 读取当前版本支持的接口。

旧版 `app()` 专用操作继续用于兼容。

- 用 `inspectProgram` 查数据、事件、来源和控制器。只看一段时传 event。`setEvent` 写单个事件正文，保存后这一份独立。`setParameters` 只更新当前参数。
- 用 `defineComponent` 把应用和成员按名称存入画板，`members` 补充额外元素编号，`labels` 为已有参数命名。参见[自定义计价器](../examples/component-studio.json)。用 `inspectComponents` 列定义。`insertComponent` 默认独立放置。显式 `linked:true` 才接收 `updateComponent` 发布的整段脚本。用 `detachComponent` 解除关联，没有关联后可 `removeComponent`。旧版画板可用 `upgradePrograms` 一次转换旧式按钮依赖，保留命名库。

复用现有应用用 `instantiateApp`。最小写法为 `{"op":"instantiateApp","id":"counter","newId":"second","x":472,"y":88}`。位置指副本主按钮左上角。可加 `members` 指定附加对象、`parameters` 覆盖已声明的同类型参数。默认独立，`linked:true` 跟随画板上的组件定义，缺失时自动保存定义。单批复制合计最多 1000 个对象。组内主按钮可以直接复制和隔离预演，实际编辑仍要明确直接父组。回执的 `mapping` 记录对象 ID 对应关系，`groupIds` 只列新增分组。详见[复用指南](interactions.md#复用整套应用或部分逻辑)和[实例](../examples/reusable-app.json)。

磁盘批次和实时工具都能对已有对象操作。先 `inspectInteraction` 查询并校验一个入口，结果含 `slots`、`valid` 和 `issues`。旧主题入口仅供兼容检查，组内成员带 `group`。新建独立组件用 `control`，替换已有组件设置用 `configureInteraction` 和完整无脚本配置，如 `{"op":"configureInteraction","id":"box","config":{"version":1,"kind":"checkbox","target":{"id":"map","topicId":"task"},"field":"completed"}}`。

- `previewInteraction` 计算普通控件影响，不写文档。可传字符串 `input`、日期范围的 `end` 及 `rules:true` 模拟普通自动动作。磁盘上使用临时副本或新输出文件。实时只读预演用 `canvas_plan`，保留完整结果。
- `rebindInteraction` 的 `slot` 使用查询返回的 `primary`、`after`、`alias.名字` 或 `action.编号`。新 `target` 采用工程内稳定引用，表格轴键从已有绑定或 `bindingKeys` 读取。`setInteractionEnabled` 用布尔值 `enabled` 启停入口。
- 需要实际触发普通控件时使用 `triggerInteraction`。磁盘仅写直接动作。实时写入用 `canvas_edit` 及原修订号、新操作编号，遵守当前会话的自动联动和权限。控件脚本用 `previewScript` 试算，实际交互与授权留在工作台。JS / TS 的 `runAutomation` 是显式写入命令。

### 用应用搭建画面

1. `setModule` 创建或更新画板自己的共享模块，`inspectLibrary` 查模块或调用者，`removeModule` 删除无引用的模块。只在确实需要源码时指定名称和 `includeSource:true`。
2. `instantiateApp` 可只传 `id`、`newId`。省略坐标会从原件右侧避让，向下用 `direction:"down"`。指定坐标时默认精确放置，也可加 `avoid:true`。
3. `layoutApps` 按主按钮或普通控件 ID 排整行、整列或网格，保留应用内部相对位置。用 `inspectApp` 配 `limit:0` 看范围和兼容性，按名称、别名或编号传 `query` 找成员。`syncAppParameters` 安全补齐已有关联副本缺失的默认参数。
4. 先在 `canvas_plan` 预演，检查 `appReports` 和 `scriptTrials`。[完整操作数组](../examples/library-app.json)可直接用于空白画板。

检查动画时，`inspectAttachments` 按主按钮 ID 查挂点，可加 `child` 过滤。`editAttachment` 新建、局部修改或解除跟随。预演与提交使用同一条操作。磁盘用 `png --frames`，实时用 `canvas_snapshot` 传 `owner,times` 对比关键帧。见[步骤和示例](review.md#检查运动画面)。

# AI 编写画板程序与验收交互

[CLI 入口](AI-CLI.md) · [画板编程](Programming.md) · [工作台脚本](Scripting.md) · [Windows 实时验收](Desktop-MCP.md#检查运行中的应用)

## 先辨认画板使用的机制

| 需求或已有字段 | 建立和修改 | 验证 |
| --- | --- | --- |
| 只复用外观、单图、脑图或选区 | `defineComponent` 传 `generic:true`，`insertComponent` 放置项目素材 | `read 文件 --components` 查库，副本看 `mapping`。全局素材库由本机管理 |
| 任务完成、改期或跨图跟踪 | [原生任务](AI-Batches.md#画布任务绑定) | 检查 `taskLink`，无需脚本 |
| 复选框、输入值、表单与表格映射 | [控件与规则](#联动与任务控件)，保留轴键和目标槽 | `inspectInteraction`、`previewInteraction`、`reviewRecords` |
| 对象变量、组作用域、板级模块或已有 `automation` | [JS / TS](#通用素材变量和-js--ts) | `previewAutomation` 是隔离试算，`runAutomation` 触发一次并提交 |
| 已有 `interaction.script`、`bind`、`timeline` 或 `app()` | [事件回放](#应用脚本与可重复验收) · [代码库](#独立代码库自动布局和参数检查) · [组件](#自定义组件和局部编辑) · [复制](#复制应用和复用逻辑) | `previewScript`、`replay` 与[多帧截图](#多时刻截图)。查实际运行值用实时 `runtime` |

## 通用素材、变量和 JS / TS

单张图片或完整脑图可直接使用 `{"op":"defineComponent","id":"map","name":"需求脑图","generic":true}`。不需要先分组或添加控件。界面从「组件 → 素材库」拖入素材，行尾可删除。底部横条和左侧面板是同一个组件库的两种布局，布局和展开状态仅保存在本机，随画板传递的项目素材不受影响。CLI 和 MCP 仍通过 `insertComponent` 插入副本。工作台「可编程控件」开关只影响当前应用及其实时工具，离线 CLI 独立运行。

先用 `tools --script js` 或 `tools --op setProgram` 检查支持。项目库的 `defineComponent` 传 `generic:true` 可以保存任意素材，`insertComponent` 放置独立副本。`setVariables`、`setJSModule`、`setProgram` 依次准备数据、共享函数和程序。`inspectAutomation` 默认省略值和源码，`previewAutomation` 试算，`runAutomation` 显式执行一次。省略 `id` 操作画板。全局素材库只在工作台管理。

[最小计价器](../skills/mg-canvas-diagrams/examples/scope-orders.json) · [操作格式与复制规则](../skills/mg-canvas-diagrams/references/programs.md) · [多时刻 PNG 示例](JS-Engine.md) · [工作台操作](Programming.md)。既有 `app()` 组件仍支持下面的参数、关联与事件编辑。

```powershell
$ex = 'skills/mg-canvas-diagrams/examples'
python -X utf8 "$ex/mgcanvas.py" --repo . tools --script js
python -X utf8 "$ex/mgcanvas.py" --repo . new 订单示例.mgcanvas --ops "$ex/scope-orders.json"
python -X utf8 "$ex/mgcanvas.py" read 订单示例.mgcanvas --automation
python -X utf8 "$ex/mgcanvas.py" --repo . verify 订单示例.mgcanvas
```

使用普通 `new` 保留每项结果，检查 `inspectAutomation` 的引用映射和 `previewAutomation` 观察值。需要验另一份时从实际映射取对象 ID。查看源代码、写入程序、隔离试算和运行一次是不同操作。打开文件或读取目录都不授予脚本执行权限。实时 `programmingEnabled:false` 时保留脚本和变量，只进行允许的静态操作。

带控件、任务扩展或基础脚本的工程使用文档版本 9。扩展脚本和表格映射使用版本 10。保留 `outputs` 和 `links` 内的稳定引用。先用当前源码或支持该版本的后端回读。CLI 与实时 MCP 可以编写脚本、试算影响和批量绑定任务表。画布直接输入、甘特图操作、本机模板库、自动脚本授权和 `board.request` 的实际确认由工作台提供。表格绑定中的行列编号由 `bindingKeys` 维护，树型表格引用使用主题、所属根主题和列 ID。修改内容时保留这些字段。磁盘批次不会应用脚本试算结果。显式执行 `runAutomation` 会持久化产生的文档修改。实时编辑要留意当前窗口的普通规则和已授权脚本。复制控件、目标和命名引用时应整体复制，避免引用失效。见[控件与联动](Interaction-Guide.md)。

## 联动与任务控件

这里讨论控件规则及旧式脚本，入口建在独立控件上。脑图主题、流程节点、表格等可作为 `target`。用 `control` 新建，`configureInteraction` 和 `configureScript` 仅编辑已有组件。见[原生控件示例](../skills/mg-canvas-diagrams/examples/components.json)。纯前端调试见[带工程预览](Device-Testing.md#纯前端与画板数据)。

用 `tools --script variants` 查看各类型的样式，或用 `tools --script variants.select` 只读选择类。实时调用 `canvas_read` 时传 `{"detail":"status","script":"variants.select"}`。可在 [体验走查批次](../skills/mg-canvas-diagrams/examples/review-controls.json) 中查看评分、标签页、穿梭框与单元格双向同步。控件的 `config.kind` 表示数据类型，`config.settings.variant` 选择具体功能或样式。相同用途只创建一个对象，改样式时保留原值、选项、绑定和脚本。普通单行输入用 `kind:"text"`，下划线用 `settings:{variant:"line"}`。邮箱保留 `variant:"email"`，用 `fieldStyle:"line"` 叠加下划线。只显示结果用 `display`，只读输入用 `settings.readOnly:true`。新建不再接受 `variable`。旧引擎不认识新增字段时，先换用更新的引擎。

例如 `{"op":"control","id":"rating","label":"体验","x":80,"y":100,"config":{"version":1,"kind":"number","min":0,"max":5,"step":1,"value":"4","settings":{"variant":"rating","feedback":"success","feedbackText":"已记录"}}}`。可省略宽高采用该样式的起始尺寸。给长标题和大字号留出额外空间。`canvas_snapshot` 用矢量表示可见控件，核对原生外观和弹层需看工作台界面。详见[组件指南](Interaction-Guide.md#查找组件与调整状态)。

[双向同步示例](../skills/mg-canvas-diagrams/examples/component-code.json)展示了 `config.version:2` 的对象语法。`config.script` 可直接写 `bind(object("主题01").completed)` 或 `bind(cell("表格01", 2, 1).text)`。先创建被引用对象，名称重复时用编程编号。保存后立即解析为稳定内部引用。仅含 `bind` 时无需脚本授权，调用 `inspectInteraction` 查看 `source`。输入类组件的变化脚本可监听自身，按钮脚本只预演。可用 `tools --script object`、`tools --script bind`、`tools --script cell` 查询语法。

完整写法见[交互画板指南](../skills/mg-canvas-diagrams/references/interactions.md)。在仓库根目录试用[发布验收台](../skills/mg-canvas-diagrams/examples/interactive-ops.json)，输出路径须未占用。

```powershell
$tool = "skills/mg-canvas-diagrams/examples/mgcanvas.py"
python -X utf8 $tool --repo . tools --script table.bind
python -X utf8 $tool --repo . new 发布验收台.mgcanvas --ops skills/mg-canvas-diagrams/examples/interactive-ops.json --check
python -X utf8 $tool --repo . inspect 发布验收台.mgcanvas --kind binding --query owner
```

- `control` 新建控件。已有独立组件用 `configureScript` 写入并编译完整脚本配置。`previewScript` 按当前批次前序操作试算，不应用脚本结果。失败时整个批次不提交。
- 原生动画用版本 2 的独立脚本按钮，查 `tools --script timeline` 和 `tools --script frame`。参考[脚本手册](Scripting.md#让画板动起来)及[工程生成器](../scripts/aurora-demo/native.mjs)。`previewScript` 报告开始、中间、结尾三次采样的对象数、隐藏数与进度值，写入数为零。播放和拖动在工作台操作。实时 `canvas_snapshot` 包含动画帧，可见控件采用画布矢量表示，未提交的输入、弹出菜单和原生控件外观请用工作台实测。
- `mapRecords` 按单元格、列或行集合绑定任务、生成任务或节点。`action:"match"` 可用 `matchBy:"note"` 匹配工单号。`reviewRecords` 只列有差异的映射，传 `choices` 可逐项选择采用任务值或双向格值。在工作台打开工程后普通绑定会持续同步。`inspect --kind interaction` 查入口，`--kind binding` 查映射。
- 源码 CLI 可用 `node scripts/mgcanvas.mjs capabilities --script index` 查看分类，再按命令名查询。实时调用见[桌面 MCP](Desktop-MCP.md#减少实时调用和传输量)。

选择组件的 `optionsFrom` 使用稳定单元格键指向选项起始格。表格不接受点击脚本。工作台按需读取动态选项并执行脚本。CLI 和实时 MCP 可以核对表格差异及保存明确指定的修正。

磁盘批次和实时工具都能对已有对象操作。先 `inspectInteraction` 查询并校验一个入口，结果含 `slots`、`valid` 和 `issues`。旧主题入口仅供兼容检查，组内成员带 `group`。新建独立组件用 `control`，替换已有组件设置用 `configureInteraction` 和完整无脚本配置，如 `{"op":"configureInteraction","id":"box","config":{"version":1,"kind":"checkbox","target":{"id":"map","topicId":"task"},"field":"completed"}}`。

- `previewInteraction` 计算普通控件影响，不写文档。可传字符串 `input`、日期范围的 `end` 及 `rules:true` 模拟普通自动动作。磁盘上使用临时副本或新输出文件。实时只读预演用 `canvas_plan`，保留完整结果。
- `rebindInteraction` 的 `slot` 使用查询返回的 `primary`、`after`、`alias.名字` 或 `action.编号`。新 `target` 采用工程内稳定引用，表格轴键从已有绑定或 `bindingKeys` 读取。`setInteractionEnabled` 用布尔值 `enabled` 启停入口。
- 需要实际触发普通控件时使用 `triggerInteraction`。磁盘仅写直接动作。实时写入用 `canvas_edit` 及原修订号、新操作编号，遵守当前会话的自动联动和权限。脚本只用 `previewScript` 试算。表单提交、实际触发脚本、授权和窗口切换在工作台进行。

## 应用脚本与可重复验收

多控件协作时，用一个独立的版本 2 脚本按钮声明 `app()` 或 `app(时长)`，把普通组件按别名接入。先声明 `state`、`fn`、`action` 和 `on`，再用 `frame.*` 表达当前画面。临时状态随实例结束清空，按钮事件中的 `save` 可以显式提交。详见[创建与回放示例](../skills/mg-canvas-diagrams/references/interactions.md#多控件应用与回放)。

以下命令在仓库根目录运行。已安装的 Windows CLI 由技能封装时可省略 `--repo .`，先查 `tools` 是否返回 `replay:true`。旧版不支持时请使用当前源码。Windows 通过原有的只读预演批次执行，不需要新增原生命令。

```powershell
$examples = "skills/mg-canvas-diagrams/examples"
python -X utf8 "$examples/mgcanvas.py" --repo . tools --script app
python -X utf8 "$examples/mgcanvas.py" --repo . new 验收计数.mgcanvas --ops "$examples/runtime-ops.json" --check
python -X utf8 "$examples/mgcanvas.py" --repo . replay 验收计数.mgcanvas --ops "$examples/runtime-replay.json"
node scripts/mgcanvas.mjs replay --file 验收计数.mgcanvas --ops "$examples/runtime-replay.json"
```

`replay` 接受 UTF-8 数组文件或 `--ops -` 的标准输入，可用 `--rev` 核对磁盘修订。只接受 1 至 8 条 `previewScript`，保留原来的单条和混合批次写法。每条打开独立实例，返回 `scriptTrials`。无时钟应用默认采样 0 秒，有时钟应用与 `timeline` 默认采样起点、中点和终点。不会自动点击主按钮。

- `steps` 在同一实例中依次执行 1 至 32 步，批次最多显式指定 128 步，采样结果总量上限 512 KiB。每步先派发可选事件，再采样和断言。时间以秒为单位，未填沿用上一步，初始为 0。主按钮的 `press` 在时钟启动前执行，复位后归零并暂停。时钟默认 `playing:true`，暂停时显式给 `false`。无时钟只能用 0 秒、非播放状态。
- `event` 仅限 `app`，填 `press`、`reset`、订阅别名或控件 ID。输入控件的 `value` 是字符串。每步只表示显式输入，不模拟真实时间流逝、浏览器焦点或确认弹窗。
- 应用或时间轴批量验收用 `{"op":"previewScript","id":"counter","checksOnly":true,"steps":[{"event":"press","expect":{"state":{"count":1}}}]}`。必须显式给 `steps`，不能同时传 `watch`。每步照常采样和校验，成功仅返回 `checkedSteps`、`plannedWrites` 等统计，不输出帧、状态或对象。断言不符仍报告 `steps[n]`、字段、预期与实际值。整批仍限 128 步。
- 用 `expect.state` 和 `expect.objects` 断言部分状态与对象字段，数值误差小于 0.000001 视作相等。对象键优先匹配真实 ID，无匹配时使用指向完整对象的脚本别名。`watch` 同样支持别名和 ID，返回的键保持原样。主题和单元格别名不能用于观察整图或整表。失败时报告操作及步骤下标。排查偏差时可加 `watch` 返回最多 8 个对象的简要属性。位置和尺寸用世界坐标，旋转用度，进度用数字，展示值用字符串。无需回读完整对象。
- 应用的 `plannedWrites` 给出 `save` 意图数量，按步骤和整条预演返回。用 `expect.plannedWrites` 核对本步。预演校验目标和事务，不提交，也不把假设写入的值传给下一步。真实效果由用户在工作台操作后核对。

源码会话已连接工作台时可用 `node scripts/mgcanvas.mjs runtime --session 会话描述文件 --id 主按钮ID` 查询实际状态。该命令只读，支持 `--rev`、`--limit` 和 `--offset`。桌面 MCP 用 [canvas_read 与 canvas_plan](Desktop-MCP.md#检查运行中的应用)。

## 独立代码库、自动布局和参数检查

[原生计价器操作数组](../skills/mg-canvas-diagrams/examples/library-app.json)从空白画板创建模块、显示和两套应用，自动排列并验算。运行以下命令前请给 `new` 选择新的输出路径。

```powershell
$cli = "skills/mg-canvas-diagrams/examples/mgcanvas.py"
python -X utf8 $cli --repo . tools --op layoutApps
python -X utf8 $cli --repo . tools --script app
python -X utf8 $cli --repo . new "计价器.mgcanvas" --ops skills/mg-canvas-diagrams/examples/library-app.json --check
```

| 操作 | 用法 |
| --- | --- |
| `setModule` | 传 `name,source` 新建或更新工程级代码。示例为 `{"op":"setModule","name":"pricing","source":"fn total(n) = n * 12"}`。调用方在 `app()` 后另起一行写 `use library("pricing")`。语法、依赖和容量见[手册](Scripting.md#把共用计算放进代码库)。 |
| `inspectLibrary` | 缺省列出模块名、源码长度和调用数。按 `name` 查询可用调用者、依赖此模块的库和诊断。仅在传名称时支持 `includeSource:true`。 |
| `removeModule` | 传 `name` 删除无引用模块。在同批中先解除引用。 |
| `inspectApp` | 按主按钮 `id` 查整体边界、成员角色、代码依赖及 `compatibility`。成员默认 12 条，`limit` 取 0–100，0 仅摘要。传 `query` 筛选名称、别名、编号或类型，按 `nextOffset` 继续。 |
| `inspectAttachments` | 传主按钮 `id`，可选子件对象 `child`。按 `offset,limit` 分页，默认 16，最大 100。查 `attachments` 的主体、子件、局部坐标、行号和可编辑性。关联实例按 `sourceId` 找原件。 |
| `editAttachment` | 传主按钮 `id` 和子件 `child`，新建需 `parent,x,y`，可加 `anchorX,anchorY`。均使用实际对象 ID。已有挂点只需传改动坐标，建议加原 `line`。移除只传 `id,child,remove:true` 和可选 `line`。 |
| `syncAppParameters` | 指定 `id` 补齐兼容的默认值。只有确认需要修复指定副本的类型冲突时，显式传 `repairTypes:true`。原值按 `backups` 中的名称另存，并使用原件的同名默认值。不足以存放备份时整批拒绝。 |
| `layoutApps` | `{"op":"layoutApps","ids":["counter","second"],"layout":"row","gap":32}`。按 1–100 个控件或应用主按钮的顺序，横排、竖排或网格，`layout` 可取 `row,column,grid`，默认网格。网格可指定 `columns` 为 1–100，`align` 为 `start,center,end`，`gap` 为 0–2000 的整数，默认 24。可设整体边界左上角 `x,y`。默认避开其他内容，指定 `avoid:false` 可放在背景上。 |

各操作使用同一事务内的最新草稿。建图校验和实时 `brief:true` 的 `appReports` 包含前 8 条布局、成员、库查询或参数同步结果，`reportCount` 是总数。布局看 `x,y,width,height,shifted,moved`，其中 `moved` 是变更对象数。完整回执见 `results`。预演用 `canvas_plan`，纯检查不提交。动画子件按主体局部坐标定位可用 `frame.attach`，原稿位置保留时用 `frame.follow`。

## 多时刻截图

0.2.71 起，磁盘和实时工具共用一套隔离渲染器。下列命令从[极光 08](fixtures/Polaris-08.mgcanvas)原稿重演「手动回收」，输出一张含时间标记的 PNG。输入 JSON 是普通数据，输出使用新路径。Windows 也支持 `mgcanvas.exe png --active --frames 帧.json --out 新图.png`，按当前窗口已提交的文档重算。

```powershell
$frames = '{"owner":"launch","times":[17,30,38,40,49,58],"columns":2,"maxEdge":1800,"world":{"x":394,"y":86,"width":1170,"height":653},"events":[{"event":"scenario","value":"手动回收"},{"event":"release","time":38}]}'
[IO.File]::WriteAllText((Join-Path $PWD '帧.json'), $frames)
python -X utf8 skills/mg-canvas-diagrams/examples/mgcanvas.py --repo . png docs/fixtures/Polaris-08.mgcanvas --frames 帧.json --out 对照.png
```

源码版先运行 `npm run build`，需要本机 Python Playwright 和 Chrome。也可用 `node scripts/mgcanvas.mjs png --file 工程.mgcanvas --frames 帧.json --out 新图.png`。Windows 原生 CLI 通过 WebView2 运行。将文件名换成 `-` 可从标准输入读 JSON。不要与 `--region`、`--id` 或 `--scale` 混用。Python 用 `tools` 核对 `pngFrames`。

实时 `canvas_snapshot` 接受同一参数对象，另可携带 `baseRevision`。使用 `owner` 指定 app、instance 或 timeline 的主按钮 ID。时间以脚本开始为零，`times` 为 1–12 个秒数，结果保留输入顺序。无时钟应用取 `[0]`。`columns` 为 1–4 且不能超过帧数，省略自动排版。`maxEdge` 约束整张拼图，范围 128–2048，默认 1280。所有帧共用世界坐标的 `world`，省略则按全部采样的可见范围取景。

应用最多接收 16 个 `events`，每项有 `event` 和可选的字符串 `value`、绝对秒数 `time`（默认 0）。支持 `press`、`reset`、已订阅的控件 ID 或 `@别名`，按时间排序，同秒按输入顺序处理后拍图。时间轴不能传事件。时钟应用默认按播放状态计算，可传 `playing:false`。不会更改活动实例、视口、撤销栈或文档。检验 `plannedWrites`，实际不会写入。

回执中 `frames` 提供每帧在拼图内的像素矩形，另有 `scale` 和公共 `world`。多帧预演使用画布矢量控件和静态媒体。要检查当前 GIF 或正在翻阅的附件，省略 `owner,times` 用普通快照。隐藏、锁定或含敏感输入的目标应用不可预演。绘制失败时检查秒数、图像预算与取景范围。

调整时将 `{"op":"inspectAttachments","id":"launch","child":"feet"}` 放入 `canvas_plan`，在 `appReports` 中找原行和 `editable`。例如 `{"op":"editAttachment","id":"launch","child":"feet","line":33,"y":33.7}`。行号必须以实际回执为准，偏移允许 ±100000 以内的小数。关联副本查看原件，条件和动态坐标在源码里处理。校验后用 `planId` 提交，原取景复拍。[可运行示例和读图步骤](../skills/mg-canvas-diagrams/references/review.md#检查运动画面)。

## 自定义组件和局部编辑

磁盘批次和实时 MCP 复用以下操作。在仓库用当前源码运行[双订单示例](../skills/mg-canvas-diagrams/examples/component-studio.json)。选用新的输出路径。

```powershell
$cli = "skills/mg-canvas-diagrams/examples/mgcanvas.py"
python -X utf8 $cli --repo . tools --op defineComponent
python -X utf8 $cli --repo . new "双订单.mgcanvas" --ops skills/mg-canvas-diagrams/examples/component-studio.json --check
python -X utf8 $cli --repo . read "双订单.mgcanvas" --components
python -X utf8 $cli --repo . verify "双订单.mgcanvas"
```

`read 文件 --components` 只读定义名、参数显示名和数量，按 `--offset` 与 `--limit` 分页，不返回代码或参数值。默认双后端校验出现 `desktopCompatible:false` 时，`verifiedBy` 指向通过的后端，`validator` 指向拒绝的安装版。

`counter` 每次增加 1 件，单价 12 元。`orderB` 通过组件名插入，步长 3，单价改为 15 元。`scriptTrials` 两次检查各自应得到 12 和 45。`appReports` 提供组件和事件信息，`appCopies` 返回放置位置和成员映射。这里的示例只有两个内部元素。完整画板见[计价器和晨星](Component-Studio.md)。

| `op` | 参数和行为 |
| --- | --- |
| `defineComponent` | `id,name`。主按钮关联新定义。`members` 是附加元素 ID 数组，`labels` 如 `{"step":"每次增加数量","price":"单价"}`，每个显示名最多 64 字符 |
| `inspectComponents` | 省略 `name` 列名称和数量。指定名称查参数、显示名、代码库和最多 100 个可用关联 ID。只有指定名称后可加 `includeSource:true` |
| `insertComponent` | `name,newId`，可选 `parameters`。省略 `x,y` 自动避让，指定时为主按钮左上角。`linked:true` 接收将来的脚本同步，默认独立 |
| `inspectProgram` | `id` 查触发控件的 `owners`，主按钮另返回状态名、参数、事件及行号等。可按 `event` 取正文，需要整段源码才传 `includeSource:true` |
| `setParameters` | `id,parameters`。仅覆盖本份已声明的同类型值，保留关联 |
| `setEvent` | `id,event,body`。在主按钮增改一个事件。`body` 只写正文，空字符串删除。内容改变时该份独立，其他事件保留 |
| `updateComponent` | `name,source`。完整主脚本一次同步到定义和关联成员，不改参数、位置和别名。任何一份不可编辑或不兼容均拒绝 |
| `detachComponent` | `id`。保留本地脚本、参数、显示名与显式导入的模块，解除脚本同步 |
| `removeComponent` | `name`。移除已无关联的定义，保留独立副本 |
| `upgradePrograms` | 无参数。统一展开旧式按钮引用，保留命名代码库。整批预检，可一次撤销 |

先用 `inspectProgram` 找到事件，再提交小范围修改。例如对示例中的第二单执行以下数组，第一单的逻辑保持不变。

```json
[
  {"op":"setEvent","id":"orderB","event":"press","body":"set count = count + 2"},
  {"op":"previewScript","id":"orderB","checksOnly":true,"steps":[{"event":"press","expect":{"state":{"count":2},"objects":{"@out":{"value":"30"}}}}]}
]
```

## 复制应用和复用逻辑

`{"op":"instantiateApp","id":"counter","newId":"second"}` 默认向右找空位。需要向下传 `direction:"down"`，可选 `gap`。明确指定坐标须同时提供 `x,y`，默认不避让，显式加 `avoid:true` 时才会调整位置。自动放置的回执含最终主按钮坐标和 `shifted`。

[三套验收计数器示例](../skills/mg-canvas-diagrams/examples/reusable-app.json)先定义通用规则，再创建一个步长为 1 的主按钮，最后复制出步长为 2、3 的两份面板。每个面板都有独立的显示组件与计数状态。修改通用规则后，第一份和第二份会采用新逻辑，第三份保留复制时的逻辑。

```powershell
$examples = "skills/mg-canvas-diagrams/examples"
python -X utf8 "$examples/mgcanvas.py" --repo . tools --op instantiateApp
python -X utf8 "$examples/mgcanvas.py" --repo . new 多套验收台.mgcanvas --ops "$examples/reusable-app.json" --check
```

`{"op":"instantiateApp","id":"counter","newId":"second","x":472,"y":88,"parameters":{"step":2}}` 以指定主按钮为起点，复制应用的本地对象、完整分组和内部连线。源按钮可位于分组内。新主按钮 ID 必须未占用，`x`、`y` 是它左上角的整数世界坐标。可用 `members` 指定附加对象 ID。整批最多复制 1000 个对象。原有组保留，副本只复制各自所需分组。隐藏、锁定或失效的成员会让整批失败。

- `parameters` 只覆盖已有同类型参数。默认生成独立脚本。显式 `linked:true` 会使用已有定义，缺失时自动创建。推荐先用 `defineComponent` 命名。各自输入和状态都从初始值开始。
- 版本 2 按钮的 `label` 可写 `登记 {param.step} 件`。参数为 2 时按钮显示「登记 2 件」，预演中 `watch` 和 `expect.objects` 的 `text` 取替换后的显示标题。
- `event`、`watch` 与 `expect.objects` 可以写 `@别名` 强制选择当前实例的绑定。若源对象 ID 恰好与副本的别名同名，`watch:["meter","@meter"]` 能分别返回原件和副本。响应保留请求中的键名。
- 编辑结果的 `results` 含源 ID、`newId`、`linked`、对象 ID 对应表 `mapping`、新增的 `groupIds` 和可选的直接父组 `group`。建图校验报告与实时 `brief:true` 通过 `appCopies` 返回前 8 个复制结果，`copyCount` 为总数。单份超过 32 个成员或 32 个分组时，摘要给出 `mappingTruncated:true`、`memberCount`、`groupCount`，只保留主按钮映射和前 32 个组 ID。需要成员明细请用完整编辑回执。
- 副本可直接在同批以 `newId` 预演。`previewScript` 可省略父组，提供时必须匹配，实际编辑组内成员仍要提供父组。
- 用 `layoutApps` 布局。只复用函数与动作时紧跟 `app(...)` 写 `use library("pricing")`。共享动作不能直接或间接调用 `save`。用 `inspectInteraction` 看 `dependencies` 和 `issues`。依赖限制及完整示例见[复用指南](../skills/mg-canvas-diagrams/references/interactions.md#复用整套应用或部分逻辑)。

实际点击后用 `node scripts/mgcanvas.mjs runtime --session 会话描述文件 --id second --fields count --trace false` 只查计数。多个状态键以逗号分隔。去掉 `--trace false` 可看最近事件摘要，改为 `--trace true` 可定位赋值的来源与行号。敏感实例会标记 `redacted:true`，不提供状态值或事件明细。

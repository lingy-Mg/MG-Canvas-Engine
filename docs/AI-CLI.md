# AI 画板 CLI

轻量和专业模式只控制工作台上的操作入口。磁盘 CLI 和实时 MCP 仍按各自的命令与授权规则运行。用轻量模式打开高级工程时，画板内容保留。若需要在界面上新建表格、甘特图或控件，点「设置 → 切换到专业模式」。

## 通用素材、变量和 JS / TS

单张图片或完整脑图可直接使用 `{"op":"defineComponent","id":"map","name":"需求脑图","generic":true}`。不需要先分组或添加控件。界面从「组件 → 素材库」拖入素材，行尾可删除。底部横条和左侧面板是同一个组件库的两种布局，布局和展开状态仅保存在本机，随画板传递的项目素材不受影响。CLI 和 MCP 仍通过 `insertComponent` 插入副本。工作台「可编程控件」开关只影响当前应用及其实时工具，离线 CLI 独立运行。

先用 `tools --script js` 或 `tools --op setProgram` 检查支持。项目库的 `defineComponent` 传 `generic:true` 可以保存任意素材，`insertComponent` 放置独立副本。`setVariables`、`setJSModule`、`setProgram` 依次准备数据、共享函数和程序。`inspectAutomation` 默认省略值和源码，`previewAutomation` 试算，`runAutomation` 显式执行一次。省略 `id` 操作画板。全局素材库只在工作台管理。

[最小计价器](../skills/mg-canvas-diagrams/examples/scope-orders.json) · [操作格式与复制规则](../skills/mg-canvas-diagrams/references/programs.md) · [多时刻 PNG 示例](JS-Engine.md) · [工作台操作](Programming.md)。既有 `app()` 组件仍支持下面的参数、关联与事件编辑。

在 Windows 工作台中，点顶部「文件」，再点左侧「AI」，可查看技能安装、试用提示词和本机 MCP 说明，并复制命令或指南链接。

「对象自动避让」是本机工作台的交互选项，默认关闭。「分开已有重叠」需在界面确认。磁盘批次和实时 MCP 继续使用明确给出的坐标。脑图自动尺寸按 22 个画布单位一格计算，父子层间距按半格取整，均与界面吸附开关无关。生成画板时预留间距，用排版检查核对遮挡。详见[画布操作](Editing.md)。

## 在 Codex App 里画图和另存

独立技能已包含图个明白网页工作台。保留 `assets`、`examples`、`references` 和许可，无需源码、Node.js、Windows 安装版或云端服务。用 Python 3 和 Codex CLI 注册一次本机 MCP App。Windows PowerShell 的默认安装路径如下。

```powershell
codex mcp add mg_canvas -- python -B -X utf8 "$HOME/.agents/skills/mg-canvas-diagrams/examples/inline-board.py" serve
```

1. 新开 Codex 对话，输入「用 $mg-canvas-diagrams 分区画出订单、支付、库存和消息队列的依赖关系」。助手创建工程后调用 `show_board`。没有发现工具时，重启客户端并核对 `codex mcp get mg_canvas`。
2. 支持 [MCP Apps](https://modelcontextprotocol.io/extensions/apps/overview) 时，先看可平移缩放的只读预览，点底部「编辑」展开完整网页工作台。编辑和预览切换时共用同一画布、选区和历史。宿主不提供全屏时会请求增加内嵌高度。
3. 点顶部「另存为」或按 Ctrl+S，输入新名称。工作台把当前工程分段交给本地服务，原文件保持不变。新副本写到同一目录，重名自动编号。以界面显示的实际路径为准。关闭前请另存。
4. 客户端无法显示嵌入界面时，请助手「给我自带完整工作台的离线网页」。用浏览器打开，点「编辑」，再「另存为」下载工程。即便接收者没有安装技能也能使用。重新打开网页从原始数据开始。网页包含工程和附件，注意保存范围。

[技能调用、格式与离线命令](../skills/mg-canvas-diagrams/references/inline-board.md)。这是独立的本机 stdio 服务，操作已经打开的桌面窗口仍使用实时 MCP。维护者用 `node scripts/build-board-app.mjs` 构建并压缩正式网页工作台。用 `node scripts/build-board-app.mjs --check` 比对网页构建与技能包，运行 `python -B -X utf8 scripts/inline_board_browser.py` 验证预览、展开、另存和重开。

## 工具目录

优先用[任务与操作速查](../skills/mg-canvas-diagrams/references/operations.md)选择对象和入口。当前源码的 `mgcanvas.py tools` 返回磁盘后端路径、支持的操作、可读类型 `inspectKinds`、图片与附件导入方式。`tools --op 操作名` 给出必填、可选字段和 `details.example` 示例。旧后端可能缺少这些能力。个人安装的技能可[指定本机源码](../skills/mg-canvas-diagrams/references/project.md#默认工作流)作为磁盘后端。Windows 实时工具以 `mgcanvas.exe tools` 或 MCP 的 `tools/list` 为准。

## 批量建图与校验

普通日历使用文档版本 11，日期标注使用版本 12。点日期编辑和缩放预览在工作台进行。磁盘批次和实时 `canvas_edit` 可用已有的 `create` 和 `update`。磁盘先用 `inspect 文件 --kind calendar` 找到 ID，再用 `inspect 文件 --id 对象ID` 读完整对象。实时用 `canvas_read` 并指定 `detail:"full"` 和 `kind:"calendar"`。更新 `fields.entries` 时合并保留所有月份的其他日期，清空某天时删除该日期键。只翻月就只改 `fields.month`。参见[工程字段](Project-Format.md#对象写法)。

日程清单的勾选和颜色以行首文字保存，如 `✓ 🔵 核对名单`。改期时带着标记移动整行，合并两天的结果后用一次 `update` 写回完整的 `entries`。日期跳转、清单按钮、跨月搜索和编辑草稿仅在工作台使用。

**只改日期标注**　磁盘和实时工具都可提交 `{"op":"update","id":"schedule","fields":{"holidays":{"2026-12-09":"读书节","2027-01-01":"","2026-10-01":null}}}`。`holidays` 按日期合并。这里把 12 月 9 日标为读书节，清空 2027 年 1 月 1 日和 2026 年 10 月 1 日的标注。标注限单行 32 个 UTF-16 代码单元。更新时用空字符串或 `null` 清空标注。无需传 `entries`，所有日程和其他日期的标注保留。

```json
[
  {"op":"create","value":{"id":"schedule","kind":"calendar","at":{"x":0,"y":0},"width":840,"height":620,"rotation":0,"month":"2026-12","weekStart":1,"weekends":true,"lines":2,"accent":"#ff6000","entries":{"2026-12-09":"取样书\n确认场地"}}}
]
```

带控件、任务扩展或基础脚本的工程使用文档版本 9。扩展脚本和表格映射使用版本 10。保留 `outputs` 和 `links` 内的稳定引用。先用当前源码或支持该版本的后端回读。CLI 与实时 MCP 可以编写脚本、试算影响和批量绑定任务表。画布直接输入、甘特图操作、本机模板库、自动脚本授权和 `board.request` 的实际确认由工作台提供。表格绑定中的行列编号由 `bindingKeys` 维护，树型表格引用使用主题、所属根主题和列 ID。修改内容时保留这些字段。磁盘批次仅保存配置和显式数据变更，不应用脚本试算结果。实时编辑要留意当前窗口的普通规则和已授权脚本。复制控件、目标和命名引用时应整体复制，避免引用失效。见[控件与联动](Interaction-Guide.md)。

甘特图共用一套界面，按任务来源选择创建方式。自带项目任务用 `create` 和 `value.kind:"gantt"`，单行编辑用 `ganttTask`，跨图绑定用 `taskLink`。全板任务用 `op:"control"` 和 `config.kind:"gantt"`，编辑时更新对应的原主题或独立任务。省略 `target` 和 `aliases` 时，图表跟随全板可见任务。见[任务和甘特图示例](../skills/mg-canvas-diagrams/examples/components.json)和[编辑排期](Interaction-Guide.md#甘特图)。

用 `python -X utf8 examples/mgcanvas.py tools` 查询当前技能后端。`newCheck:true` 时可在技能目录运行下面的命令，`ops.json` 是 1–1000 项的操作数组。已有 CSV 或 TSV 时可直接使用 [tableFile 示例](../skills/mg-canvas-diagrams/references/reports.md#已有-csv-或-tsv)。

```powershell
python -X utf8 examples/mgcanvas.py new 报告.mgcanvas --ops ops.json --check
```

`--check` 也支持 `--markdown` 和 `--mermaid`。原生 Windows 和 Node CLI 直接用 `new --out 报告.mgcanvas --ops ops.json`，标准输入用 `--ops -`。Windows 批次 UTF-8 上限 1 MiB。原生 CLI 与 MCP 不读取 `tableFile`，它由 Python 在本机展开成 `table`。旧后端用普通 `new`，再 `verify` 和按能力 `audit`。

批次出错不会输出半成品，不覆盖既有文件。发布前重新解析工程，核对对象 ID、顺序、类型、最终表格文字和资源字节。`verified` 是工程校验结果，`checkedCells` 是已核对的单元格总数。`audit` 按倍率 1 扫描，附计数和前五条简要提示。排版提示不阻止生成。按 `nextOffset`、`incomplete` 继续分页或分区复查。与原始资料的一致性和实际可读性仍需单独确认。需要逐项结果时省略 `--check`。

## Python 与原生 CLI

0.2.20 安装目录提供 `ai-tools/mgcanvas.py`。轻量读取在本机用 Python 标准库完成。需要建图、校验或更新工程时调用同目录安装的原生 CLI，PNG 一律由软件渲染器生成。下面的命令在安装目录执行。

```powershell
$tool = '.\ai-tools\mgcanvas.py'
python -X utf8 $tool tools --op addTopic
python -X utf8 $tool new 后端.mgcanvas --markdown 需求.md
python -X utf8 $tool new 审批.mgcanvas --mermaid 审批.mmd
python -X utf8 $tool read 后端.mgcanvas --map '后端程序' --branch '管理员密码'
python -X utf8 $tool inspect 后端.mgcanvas --query '管理员密码'
python -X utf8 $tool verify 后端.mgcanvas
python -X utf8 $tool png 后端.mgcanvas --out 后端.png
```

### 用一批操作生成混合画板

先运行 `tools`。回执的 `backend` 标明实际执行的程序或脚本。若列出了 `card` 和 `setTopicCompletion`，可在 Windows 安装目录运行下面的示例。源码开发时把 `$tool` 改成 `.\skills\mg-canvas-diagrams\examples\mgcanvas.py`，示例 JSON 在同一目录，在子命令前加 `--repo .` 选用当前源码。

```powershell
$tool = '.\ai-tools\mgcanvas.py'
python -X utf8 $tool tools --op card
python -X utf8 $tool new review.mgcanvas --ops .\ai-tools\review-ops.json
if ($LASTEXITCODE -ne 0) { throw '创建失败，请检查所用后端和输出路径' }
python -X utf8 $tool inspect review.mgcanvas --kind topic --query '功能验收'
python -X utf8 $tool read review.mgcanvas --map review --tasks --ids
python -X utf8 $tool inspect review.mgcanvas --id metric
python -X utf8 $tool verify review.mgcanvas
```

`new --ops` 仅在整批成功后生成新文件。已有工程仍用 `apply --rev`。两者的 `--ops` 都接收 JSON 操作数组，传 `-` 从标准输入读取。原生 CLI 和实时 MCP 把数组放入批次的 `operations`。查看[完整示例](../skills/mg-canvas-diagrams/examples/review-ops.json)和[操作说明](../skills/mg-canvas-diagrams/references/project.md#混合画板)。

| 目标 | 操作和核对方法 |
| --- | --- |
| 添加网址便签、无底色文字或公式文档 | `card` 指定 `id, kind, x, y, text`。便签用 `sticky`，需要无底色再加 `fill:"transparent"`。文档用 `markdown`。两者均存为原生矩形，正文在 `label`，回执给出实际宽高。 |
| 设置主题日期与备注 | `topic.fields.date` 用 YYYY-MM-DD，可同时设不早于起点的 `endDate`。用 `endDate:null` 改为里程碑，`date:null` 清除起止日期。`note` 是非空纯文本，`note:null` 清除备注。按 ID 取整图可读到备注全文。 |
| 设置脑图甘特图任务 | `topic.fields.task` 整体替换负责人、部分进度和前置 ID。例 `{"op":"topic","id":"opening","topicId":"shelves","fields":{"task":{"owner":"周然","progress":35,"predecessors":["approve"]}}}`。用 `task:null` 移除这些信息，日期与完成状态保留。[字段约束](Project-Format.md) · [示例工程](fixtures/Gantt-Opening.mgcanvas) |
| 完成或重开分支 | `setTopicCompletion` 指定脑图 `id`、主题 `topicId` 和布尔值 `completed`，范围含折叠后代。根主题会影响整张脑图。用 `inspect --kind topic` 或 `canvas_read` 的 `detail:"context",kind:"topic"` 查看汇总后的完成状态、日期及备注标记。 |

磁盘批次和实时 MCP 可用 `{"op":"theme","theme":"sketch"}` 将当前画板切为手绘，用 `{"op":"theme","theme":"paper"}` 恢复默认。也可选择轻线白板 `fineline`、蓝墨手稿 `manuscript`、黑白印刷 `press`、彩色直角 `block`、柔雾彩色 `mist`、工程蓝图 `blueprint`、钢笔淡彩 `ink` 或荧光手账 `marker`。绘图风格随工程保存，PNG 也会使用它。Windows 0.2.79 起，`mgcanvas.exe png` 仅读取已缓存的手写字体，缺少时使用设备字体。如需一致的手写效果，请先在工作台选择相应风格并等字体下载完成。表格、甘特图和编程控件保持原样。脑图对象的 `theme` 和分支原色独立保存，浅色和深色模式是工作台的本机偏好。

工作台默认显示 LaTeX 源文，在「设置 → 创作与输入 → LaTeX 公式」开启排版并勾选扩展包。实时 MCP 沿用当前窗口的设置。磁盘批次和独立 CLI 的 PNG 渲染沿用基础命令和 `ams`，不会读取工作台偏好。需要其他扩展的排版效果时，在开启相应扩展的工作台导出。

### 画布任务绑定

[冬日书市](fixtures/Task-Links.mgcanvas)演示在一个画板内同步脑图主题、流程节点、画布甘特行和日历日程。任务关系随工程保存，独立于控件规则和脚本授权。磁盘批次与实时 `canvas_edit` 使用相同的 `taskLink` 操作。预览、确认内容与拖放提示在工作台提供。

下列批次将示例中的「嘉宾邀请」与甘特行绑定，再排入日历。工程中已有同一日历的关联时会按新日期改期。执行前先读取当前修订。

```json
[
  {"op":"taskLink","id":"schedule","key":"invite","action":"bind","targetId":"plan","targetKey":"invite","keep":"source"},
  {"op":"taskLink","id":"plan","key":"invite","action":"calendar","targetId":"month","day":"2026-12-10"}
]
```

用 `inspect 文件 --kind taskLink` 或 `canvas_read` 的 `{"detail":"context","kind":"taskLink"}` 读回各处的 `id`、`key`、`host`、`linkId` 与当前任务值。独立的流程任务或日程可没有 `linkId`。脑图和甘特图的键是主题或任务 ID，流程节点用 `node`，日历用读回的日程键。选择未分组、可见且解锁的对象。不要直接改写 `taskLinks`。

- `bind` 需 `targetId`、`targetKey` 和 `keep`，用 `source` 或 `target` 指定保留的一边。先核对已有绑定，避免改动其他关联。不能让分支通过关联的子任务循环汇总进度。遇到循环提示时，改选其他目标或先用 `detach` 解除一处。
- `calendar` 需 `targetId` 与 ISO 日期 `day`，`gantt` 只需目标图 `targetId`，会新增任务行。
- `complete` 需布尔值 `completed`，`false` 为重开。`detach` 解除一处并保留各处数据。更多例子见[技能指引](../skills/mg-canvas-diagrams/references/gantt.md#任务绑定)。

### 修改已有画板

**画布上的独立甘特图** 可通过 `create` 插入，无需先创建脑图。磁盘批次和实时 MCP 共用以下操作。[查看画布工程](fixtures/Canvas-Gantt.mgcanvas) · [任务格式](Project-Format.md#独立甘特图)

```json
[
  {"op":"create","value":{"id":"schedule","kind":"gantt","at":{"x":0,"y":0},"width":1040,"height":228,"rotation":0,"title":"交付计划","tasks":[
    {"id":"work","text":"制作","date":"2026-12-20","endDate":"2026-12-24","owner":"周然","progress":35},
    {"id":"check","text":"验收","date":"2026-12-25","predecessors":["work"]}
  ]}}
]
```

用 `inspect 文件 --kind ganttTask` 或 `canvas_read` 的 `detail:"context",kind:"ganttTask"` 取得 `id`、`taskId`、进度、日期和冲突。用 `{"op":"ganttTask","id":"schedule","taskId":"work","fields":{"endDate":"2026-12-26","progress":55}}` 修改指定行。可选字段可用 `null` 清除。单独提交 `{"op":"resolveGanttDependencies","id":"schedule","preview":true}` 查看顺延，再用相同修订和新操作 ID 将 `preview` 改为 `false` 确认。回执包含总数和最多 100 条变动。增删行先回读完整对象，用 `update` 整体替换 `tasks`，调整图高并清理失效的前置引用。分组成员提供直接父组 `group`。

**脑图甘特图视图** 的磁盘与实时 MCP 使用同一套任务字段，读取 `inspect --kind topic` 或 `canvas_read` 的 `detail:"context",kind:"topic"` 获取 `task`。完成和重开会清除叶子的部分进度。修改日期不会自动移动后续任务。甘特图 SVG 和 CSV 导出为界面操作。

磁盘 `apply` 和实时 `canvas_edit` 都能按依赖顺延。先单独提交 `[{"op":"resolveTopicDependencies","id":"opening","preview":true}]` 看整图预览。确认后在相同修订下换新操作 ID 提交 `preview:false`。布尔字段 `preview` 必填，只控制本项操作，同一批次中先前的编辑会参与计算并照常提交。工期含首尾，未完成且有日期的后项最早从已排期前置全部结束的次日开始。折叠分支参与计算，缺日期的前置不约束起点。回执 `count` 为顺延总数，`changes` 最多列出前 100 个主题的 `topicId`、`before` 和 `after`。若 `truncated` 为真，提交后分页回读完整结果。

修改时用 `inspect` 返回的 `revision` 和 ID 执行 `apply <工程> --rev <修订> --ops <操作数组.json>`。原生等效入口有 `mgcanvas.exe disk-tools`、`new --out`、`read --file`、`apply --file ... --batch ...` 和 `verify --file`，可在工作台关闭时运行。完整批次包含 `baseRevision`、`operationId` 和 `operations`。磁盘读取默认返回整板目录，`--args-file` 或 `--stdin` 可传 `{"detail":"outline","map":"后端程序","branch":"管理员密码","includeIds":true}`。定向查找用 `context`，已知 ID 时用 `{"detail":"full","ids":["对象ID"]}`。磁盘和实时窗口分别使用自身的修订。磁盘的 `apply` 在原子替换文件前再次核对修订，已有文件保持原始编码。

制图技能随附的 `examples/mgcanvas.py` 支持 `read <工程> --notes --query <关键词>` 搜索流程节点、连线和脑图主题的备注。默认输出摘要，加 `--full` 可读取多行正文。读取只需 Python 标准库，ZIP 工程按清单读取。需要编辑备注时，用支持该字段的磁盘后端按 ID 提交，并重新读取核对。[备注操作示例](../skills/mg-canvas-diagrams/references/project.md#元素备注)

当前窗口用 `canvas_read` 的 `outline` 直接读取未保存的已提交内容。原生脑图可在 `canvas_edit` 内传 `{"op":"mindmap","id":"backend","x":0,"y":0,"markdown":"# 后端程序\n\n- 审批"}` 新建。分支增删、移动、布局和侧别复用磁盘 CLI 的同名操作。源码 CLI 同样提供 `outline --file` 或 `outline --session`。[磁盘操作示例](../skills/mg-canvas-diagrams/references/project.md)

## Windows 桌面工作台

Windows 安装包从 0.2.0 起包含控制台程序 `mgcanvas.exe`。从安装目录运行，或用安装目录下该文件的完整路径。打开平时使用的 图个明白工作台后，同一 Windows 用户和登录会话中的 CLI 会自动连接该窗口。桌面控制通过本机命名管道，无需启动开发服务。0.1.0 工作台没有此控制入口。

### 构建、兼容性与本地图片

`mgcanvas.exe --version` 返回版本号和 `buildId`。`buildId` 是当前 CLI 可执行文件的 SHA-256，带 `sha256.` 前缀。比较构建时使用这个字段。`disk-tools` 的 `project` 列出该构建可读取的工程格式、文档版本和已公布的功能标识，同时列出磁盘编辑操作及 PNG 选项能力。

`verify --file PATH` 成功时返回工程的 `requirements`。其中 `schemaVersion` 是文档版本，`features` 包含工程用到的功能。例如元素备注项返回 `elementNotes`、总数和最多 100 个备注路径。遇到文档校验错误时，`path` 指向第一条问题，`issues` 包含最多 100 条对象字段路径和原因，`issueCount` 是问题总数。错误 `objects.issue-01.note` 指向该对象的备注，`objects.issue-01.notePreview` 指向该对象上的不受支持字段。交付时可结合需求和目标构建能力排查，再用目标构建验证实际文件。

Markdown 文档卡可在 `content.media` 中引用多份工程资源，`label` 保存原 Markdown。修改既有卡片时保留路径与 assetId 映射。解析拖入文件、从同目录或 Obsidian 库收集附件属于界面导入能力，磁盘命令和实时 MCP 不会主动读取正文中的本地路径。

磁盘 `apply` 支持 `addImageFile`。图片路径用绝对路径或相对于 CLI 运行目录的路径，`value` 使用普通原生 `image` 或图片节点 `shape` 的完整字段，`assetId` 在操作和对象中一致。把下面的操作和读取到的 `baseRevision`、新的 `operationId` 放进同一个批次。需要还原遮挡顺序时，可在同批最后添加 `order` 操作。

```json
{"op":"addImageFile","path":"素材/登录页.png","assetId":"login-photo","value":{"id":"login-image","kind":"image","assetId":"login-photo","at":{"x":40,"y":80},"width":320,"height":568,"rotation":0}}
```

批次 JSON 只传路径和对象数据，图片字节由 CLI 本地读取。每张图片最多 8 MiB，工程资源总额最多 48 MiB，批次参数仍受 1 MiB 限制。CLI 按图片内容识别格式并内嵌原始字节。所有操作校验完成后才保存。图片缺失、内容无效或修订冲突时，工程保留原有数据。

PDF、PSD、AI 和办公文件使用 `attachment` 保留原件。`addImageFile` 只导入画布支持的图片。工作台按附件名和尺寸生成[文件框预览](Editing.md#文件框预览)，滚动位置不写入工程。在工作台滚动后，可通过实时 `canvas_media` 查当前页，`canvas_snapshot` 看实际画面。CLI 静态 PNG 显示附件标识，读取原件可用 `mgcanvas.py read 画板.mgcanvas --asset 资源ID --out 新路径`。

### 动图和文件框

用 `addAttachmentFile` 嵌入 `.mgcanvas` 工程时保留扩展名。工作台把它当作只读预览，支持逐层浏览子画板。外层只记录一个附件对象和原文件字节，`canvas_read` 不展开内部对象，`canvas_media` 报告外层文件框的 `previewFormat:"mgcanvas"` 和加载状态。需要查看子工程结构时可用 `read --asset` 提取原件后单独读取。

`addImageFile` 直接读 GIF、动态 WebP 或动态 AVIF 的原始文件。`verify` 的 `animatedAssetIds` 根据资源内容返回多帧资源 ID，单帧 GIF 不在列表中。实时 `canvas_read` 的 `detail:"context"` 可通过带图对象的 `animated` 查询。播放、暂停、从头播放属于工作台会话，PNG 仅显示首帧。

磁盘 `addAttachmentFile` 直接读文件，`value` 写对象 ID、`kind:"attachment"`、同一个 `assetId` 和位置。缺省 `name` 使用路径的文件名。默认按原扩展名与内容是否为空选尺寸，自定义时可显式给出 `width,height,rotation`。图片与附件共享 48 MiB 限额。实时 `canvas_edit` 和授权网页不接收本地路径，可用 `addImage` 或 `addAttachment`，用不带前缀的 `base64` 替换 `path`，附件须给出 `value.name`。Windows 参数上限 1 MiB 包含编码后的数据和其余参数。

```json
[{"op":"addAttachmentFile","path":"素材/交付说明.pdf","assetId":"pdf-original","value":{"kind":"attachment","id":"instructions","assetId":"pdf-original","at":{"x":420,"y":80}}}]
```

`inspect 文件 --kind attachment` 返回文件名、尺寸和预览条件。`previewFormat` 根据扩展名选择阅读器，`previewFrame:true` 表示支持该格式且文件框达到 228 × 174。实际正文还需工作台解码。旧紧凑框可用 `update` 加大尺寸。[素材与分组示例](../skills/mg-canvas-diagrams/examples/media-ops.json)使用运行目录下的 `demo.gif` 和 `清单.csv`，可把路径换成实际原件。[建图、回读、锁定和验收](../skills/mg-canvas-diagrams/references/media-groups.md)

### 实时工作台

```powershell
$mg = '.\mgcanvas.exe'
& $mg --help
& $mg tools
& $mg open 'C:\Boards\会议室.mgcanvas'
$state = & $mg read | ConvertFrom-Json
$state.objects | Format-Table id,kind,label
```

Explorer 双击已关联的 `.mgcanvas` 文件会打开桌面工作台。已打开多个窗口时，桌面 CLI 和 Explorer 打开请求使用最近获得焦点的工作台窗口。`mgcanvas open` 同样沿用打开项目的流程，包括对活动编辑和未保存内容的检查。`NO_WINDOW` 表示需要先打开工作台。

`tools` 返回实时工具目录、输入 Schema 和注解。`read` 等同于 `call canvas_read`。每次 `call` 接受一个 JSON 参数对象，省略时使用 `{}`。中文参数可通过 UTF-8 文件 `--args-file PATH` 传入，支持 BOM。自动化也可用 `--stdin` 或 `--args-file -` 写入 UTF-8 标准输入，再关闭输入流。单次命令在标准输出返回一行 JSON，中文和其他非 ASCII 字符用 JSON 转义保留。

```powershell
$argsPath = Join-Path $env:TEMP ('mgcanvas-args-' + [guid]::NewGuid() + '.json')
@{
  baseRevision = $state.revision
  operationId = [guid]::NewGuid().ToString()
  mermaid = "flowchart TD`nA[提交申请] --> B[审批通过]"
} | ConvertTo-Json | Set-Content -Encoding utf8 -LiteralPath $argsPath
$drawing = & $mg call canvas_draw_flow --args-file $argsPath | ConvertFrom-Json
@{ action = 'fit'; ids = $drawing.nodeIds } |
  ConvertTo-Json | Set-Content -Encoding utf8 -LiteralPath $argsPath
& $mg call canvas_view --args-file $argsPath
@{
  action = 'undo'
  baseRevision = $drawing.revision
  operationId = [guid]::NewGuid().ToString()
} | ConvertTo-Json | Set-Content -Encoding utf8 -LiteralPath $argsPath
& $mg call canvas_history --args-file $argsPath
```

现有 `canvas_edit`、`canvas_draw_flow` 和 `canvas_history` 使用 `baseRevision` 和 `operationId`，与窗口里的撤销历史共用一次提交。结果未知时先读取当前项目。若需要重试同一次编辑，在同一工作台会话中原样重发原参数。收到 `STALE` 时重新读取修订和目标，收到 `BUSY` 时检查 `blockingReasons`。MCP 客户端可用 `mgcanvas mcp` 连接同一工作台。[配置桌面 MCP](Desktop-MCP.md)

```powershell
& $mg export --out 'C:\Boards\会议室副本.mgcanvas'
& $mg png --active --out 'C:\Boards\会议室全图.png'
& $mg png --file 'C:\Boards\会议室副本.mgcanvas' --id flow-submit --scale 2 --out 'C:\Boards\提交节点.png'
& $mg png --file 'C:\Boards\会议室副本.mgcanvas' --region '812,148,765,674' --scale 2 --out 'C:\Boards\修改密码区.png'
```

`export` 导出工作台当前已提交的工程和原始图片。`png --active` 读取同一快照及其 `revision`。`png --file` 直接读取磁盘工程，可以在未启动工作台时运行。桌面 PNG 使用隐藏且不激活的系统 WebView2 渲染器。`--id` 渲染一个对象，`--region X,Y,WIDTH,HEIGHT` 按世界坐标裁切，保留区域内所有可见对象的叠放顺序，区域截图不加外边距。省略两者时渲染全图。缩放默认为 `auto`，也可以指定 `0.05` 至 `8`。成功的输出包含绝对 `path`、`bytes`、`sha256`，PNG 还包含像素宽高、实际倍率、世界坐标范围和偏移。工程和 PNG 的输出都要求目标路径尚不存在。打开工程的 UTF-8 文件上限为 72 MiB，工具参数上限为 1 MiB。

`self-test [--out PATH]` 使用同一个后台渲染器检查内置样例的编辑、撤销重做、工程重开和 PNG 像素。成功时 JSON 的 `checks` 字段列出通过的检查，指定 `--out` 时还会保存样例图。[安装版后台自检](Device-Testing.md#安装版后台自检)

| 退出码 | 含义 |
| --- | --- |
| 0 | 操作成功 |
| 2 | 命令、参数、项目数据或对象无效 |
| 3 | 修订、操作 ID、输出文件或活动编辑冲突，或用户取消 |
| 4 | 工作台未打开或未就绪，或遇到访问、I/O、渲染错误 |
| 5 | 工作台可能已执行请求，结果待核对 |

开发时可用 `python -B scripts/check-desktop-cli.py --cli <mgcanvas.exe> --gui <mg-canvas-desktop.exe>` 验证这两个已构建的桌面程序。检查使用独立实例名称 `MGCANVAS_INSTANCE` 和独立的 WebView2 数据目录。

### 外部保存与实时协作

Windows 的「设置 → 工程与启动 → 监听外部文件变化」默认开启。工作台收到原工程变化通知后，空闲且没有未保存修改的画板会重新载入。关闭监听会停止所有窗口的后台检查，保存时仍会检查冲突。工作台会先校验工程和内嵌图片，保留同一画板的缩放、视角和仍存在的所选对象，并从这次载入开始记录撤销历史。文件暂时缺失、正在写入或校验失败时，窗口会保留当前画板并继续检查。脚本可先在同目录写完整工程，再用原子替换更新原文件。

当前窗口有未保存修改时，两份内容会分别保留。此时保存原路径会检测到磁盘版本变化，使用「文件 → 另存为」可把窗口里的修改保存到新文件。需要人和 AI 在同一窗口持续编辑时，优先使用上文的 CLI 或 MCP 工具。AI 读取当前修订后提交批次，修改会立即显示在画布上，并进入同一份撤销历史。Windows 工作台中已有保存路径的画板会在停止编辑 5 秒后自动写回，也可以按 Ctrl+S 立即保存。

## 仓库中的 Node CLI

从项目根目录使用 Node.js 24.3 或更新版本。命令把一个 JSON 对象写入标准输出。非 ASCII 字符使用标准 JSON 转义，在不同代码页下均可用 PowerShell 的 `ConvertFrom-Json` 还原中文。用 Node 直接调用可省去 npm 日志。

```powershell
npm ci
npm run build
node scripts/mgcanvas.mjs capabilities
$board = 'docs/fixtures/Meeting-Room-Mobile-QA.mgcanvas'
node scripts/mgcanvas.mjs inspect --file $board --kind connector
node scripts/mgcanvas.mjs inspect --file $board --map mind-booking
node scripts/mgcanvas.mjs inspect --file $board --id flow-submit
```

## 在打开的 HTML 中编辑

在第一个 PowerShell 窗口创建新目录并启动桥接。保留该窗口，打开标准输出 JSON 的完整 `url`。它只授权一个编辑页。目录已存在时可换一个名字。

```powershell
$demo = Join-Path $env:TEMP 'mgcanvas-first-session'
New-Item -ItemType Directory -Path $demo -ErrorAction Stop
Copy-Item -LiteralPath $board -Destination (Join-Path $demo 'board.mgcanvas')
node scripts/mgcanvas.mjs serve --file "$demo\board.mgcanvas" --session "$demo\session.json"
```

在第二个窗口运行以下命令。批次同时修改流程节点和脑图根主题。页面会立即显示两处修改，按一次撤销即可还原两处。

脑图主题的 `text` 可以包含多行。直接编写 JSON 时用 `"text":"预约评审\n确认时间"`。在代码中构造参数时，先写入真实换行，再交给 JSON 编码器。未设置 `appearance.width` 时，主题宽度最多为 300 个画布单位（整图缩放前）。自动换行只影响排版，读取 `text` 时保留原有换行。

```powershell
$demo = Join-Path $env:TEMP 'mgcanvas-first-session'
$session = Join-Path $demo 'session.json'
$state = node scripts/mgcanvas.mjs status --session $session | ConvertFrom-Json
$batch = @{
  baseRevision = $state.revision
  operationId = [guid]::NewGuid().ToString()
  operations = @(
    @{ op='update'; id='flow-submit'; fields=@{label='审批完成'} }
    @{ op='topic'; id='mind-booking'; topicId='topic-root'; fields=@{text="预约评审`n确认时间"} }
  )
}
$batch | ConvertTo-Json -Depth 12 | Set-Content -Encoding utf8 "$demo\batch.json"
node scripts/mgcanvas.mjs apply --session $session --batch "$demo\batch.json"
node scripts/mgcanvas.mjs inspect --session $session --id flow-submit
```

在页面选中流程节点，点对象浮栏的「节点文字」。普通输入会即时写入画布，中文输入法选字后写入。按 Enter 结束本次属性编辑，再移开焦点。再次运行最后一条命令可以读到人手提交的文字。CLI 的查询、导出和预览读取已提交到当前编辑历史的内容。未确认的输入、拖动或属性草稿会阻止远程编辑。

[打印预览](Editing.md#打印画板)是工作台界面操作。可用 `preview` 生成带工程的离线编辑器。没有对象选中时按 Ctrl+P 选范围和纸张，已选中对象时按 Ctrl+P 直接进入选区的系统打印对话框。磁盘批次和实时 MCP 均不发起系统打印。

```powershell
$state = node scripts/mgcanvas.mjs status --session $session | ConvertFrom-Json
node scripts/mgcanvas.mjs save --session $session --rev $state.revision
node scripts/mgcanvas.mjs export --session $session --out "$demo\edited.mgcanvas"
node scripts/mgcanvas.mjs preview --session $session --out "$demo\preview.html"
node scripts/mgcanvas.mjs pack --session $session --out "$demo\offline.zip"
node scripts/mgcanvas.mjs verify --file "$demo\offline.zip"
```

关掉桥接后，双击独立预览即可查看内嵌工程。也可以直接打开构建的 HTML，通过「打开项目」选择导出的 `.mgcanvas`。ZIP 包含原图随工程嵌入的 `board.mgcanvas`、可离线编辑的 `index.html` 和列出 SHA-256 及字节数的 `manifest.json`。打包和 ZIP 校验使用 PATH 中的 Python 3。新建、导出、预览和打包只接受尚不存在的输出路径。

## 通过 MCP stdio 连接授权页

普通开发预览和授权页都提供页面内的 `window.mgCanvasTools`。带 WebMCP 功能且在该页面公开 `modelContext.registerTool` 的浏览器，可以让其 WebMCP 客户端发现页面工具。普通预览还可直接从开发者控制台运行 `await mgCanvasTools.callTool('canvas_read')`。终端 CLI 的 `--session` 和外部 MCP 客户端的 stdio 需要下面的 `serve` 授权页。

按上面的步骤构建、启动桥接并打开完整授权地址。把以下配置加入支持 `mcpServers` 的客户端配置，将最后一个参数换成这次启动生成的 `session.json` 绝对路径。客户端会自行启动 stdio 子进程。

```json
{
  "mcpServers": {
    "mgcanvas": {
      "command": "node",
      "args": [
        "C:/path/to/MG-Canvas-Engine/scripts/mgcanvas-mcp.mjs",
        "--session",
        "C:/path/to/session.json"
      ]
    }
  }
}
```

一个 stdio 进程启动时固定到一个会话凭证。可把 `--session` 固定为一个绝对路径，每次先结束旧桥接，再用同一路径启动新桥接、打开它新打印的授权地址，并重启客户端里的 Map It Out MCP 连接。这样复用同一份客户端配置。若异常退出留下旧描述符，确认旧桥接已停止后清理该文件，再用同一路径启动。需要同时连接多张画板时，为每张画板配置不同的描述符路径和 MCP 连接。stdio 通过本机桥接工作，浏览器无需 WebMCP。

本地联调需要 Python 的官方 `mcp` SDK、`playwright` 和已安装的 Chrome。构建后运行 `python scripts/check-mcp-browser.py`，它会复制示例工程，在无头 Chrome 中验证工具目录、批量编辑、旧修订拒绝、撤销和授权页隔离。

内部桥接沿用 `POST /cli` 与页面轮询。命令 `tools/list` 的页面返回值为 `{tools}`，`tools/call` 的参数为 `{name, arguments}`，页面返回 MCP 工具结果。传输错误保留会话错误码，结果未知时先按页面工具说明核对修订与原操作 ID。适配器按顺序转发请求，已发给页面的命令由原会话收尾。会话描述符和授权地址均含凭证，应保存在本机。

## 页面画布工具

WebMCP 和本地 MCP 共用页面工具目录、当前工程和撤销历史。页面初始化和浏览器工作区恢复完成后注册工具。在支持的浏览器中，可以通过 `document.modelContext.getTools()` 发现工具，再用 `executeTool` 调用。[Chrome WebMCP 接口](https://developer.chrome.com/docs/ai/webmcp/imperative-api) · [完整输入 Schema](../platform/canvas-tools.ts)

| 工具 | 用法 |
| --- | --- |
| `canvas_read` | `detail:"status"` 只取状态和可选的 `ops` 参数定义。用 `ids` 精确读取，用 `query` 搜索 ID 或标签，用 `scope:"selection"` 或 `"viewport"` 限定范围。返回选择、视口、修订和一页对象，按 `nextOffset` 翻页。摘要默认 20 个，原生对象详情每页最多 10 个。 |
| `canvas_edit` | 可用 [planId 提交已预演的操作](Desktop-MCP.md#减少实时调用和传输量)。`operations` 按顺序处理节点、连线、卡片、表格和脑图。节点和卡片使用左上角整数世界坐标。边用 `from`、`to` 指定节点 ID，可显式指定端口。更新只提交改动字段。分组成员使用读取结果中的 `group`。 |
| `canvas_draw_flow` | 传入 `mermaid` 源码，或含 `nodes`、`edges` 和可选 `direction`、`groups` 的 `graph`。可用 `origin:{x,y}` 指定位置。省略时结合当前视口和已有空位选择摆放位置，并返回实际 `origin`。Mermaid 名字在每张图内有效，通过 `nodeIdMap`、`edgeIdMap` 取得文档 ID。单层 `subgraph` 成为原生流程组，返回的 `groups` 含实际组 ID、标题 ID 和成员节点 ID。 |
| `canvas_history` | 用 `action:"undo"` 或 `"redo"` 操作页面的共享历史。一个批次或一张新图对应一次撤销。 |
| `canvas_view` | `action:"fit"` 适配全图或指定 `ids`；`action:"locate"` 保持倍率并居中指定对象。用 `measureIds` 可以适配整张图并只测量关键标签。 |
| `canvas_snapshot` | 默认采集可见画布，包括当前动图帧和已绘出的附件页面，`region` 用 CSS 像素。另传 `owner,times` 可隔离渲染[多时刻截图](#多时刻截图)，裁剪用画板坐标 `world`。 |
| `canvas_media` | 按对象 `ids` 查播放状态和页码。无操作副作用。 |
| `canvas_audit` | 按 `zoom`、`minGap` 和 `minFontPx` 复查可见对象。可附 `includeGroups`、`includeMedia`。 |
| `canvas_plan` | 带 `baseRevision`，传 `operations` 预演或传 `repairIds` 取建议。确认结果后另行提交。 |

[查看图片响应、参数范围和完整复查步骤](Desktop-MCP.md#看当前画面并检查排版) · [Python 实测脚本](../skills/mg-canvas-diagrams/examples/review-live.py)

一次查询即可同时获得对象和文字尺寸。例如 `canvas_read({query:"撤销",limit:8})` 的 `objects` 与 `screenText` 通过同一组 ID 对应。`minFontPx` 和 `maxFontPx` 是对象文字按当前倍率换算的 CSS 字号，多种字号时报告两端。显式 ID、文字搜索、选区和视口读取只计量当前结果页。`viewport.width/height` 表示画布，`windowWidth/windowHeight` 表示浏览器窗口，`usableWidth` 是扣除侧栏后的适配宽度，`zoom` 给出最终倍率。`occlusions` 列出当前工具栏相对画布左上角占用的 CSS 像素矩形。工具的 `fit` 和键盘 `0` 都会避开这些浮栏。可以用 `canvas_edit` 调整节点的整数位置、宽高或节点与连线的 `labelFontSize`，再用 `canvas_view({action:"fit",measureIds:[...]})` 复核整图效果。只需看一个区域时，将区域内的对象 ID 传给 `fit` 的 `ids`。

下面的控制台示例读取修订，在当前工程新增一张图，再给其中一个节点改名。每个写操作都需要最近一次读取或编辑返回的 `baseRevision`，以及本次请求独有的 `operationId`。

```js
const call = async (name, args) => {
  const { structuredContent } = await window.mgCanvasTools.callTool(name, args);
  if (!structuredContent.ok) throw new Error(JSON.stringify(structuredContent));
  return structuredContent;
};
const page = await call("canvas_read", { limit: 1 });
const drawing = await call("canvas_draw_flow", {
  baseRevision: page.revision, operationId: crypto.randomUUID(),
  mermaid: "flowchart TD\nA[提交申请] --> B{审核通过}"
});
await call("canvas_edit", {
  baseRevision: drawing.revision, operationId: crypto.randomUUID(),
  operations: [{ op: "update", id: drawing.nodeIdMap.A, fields: { label: "提交申请表" } }]
});
await call("canvas_view", { action: "fit", ids: drawing.nodeIds, measureIds: [drawing.nodeIdMap.A] });
```

重试时原样重发上一次完整请求，包括当时的修订和请求 ID。回执的 `appliedRevision` 是首次提交时的版本，`revision` 是当前版本。收到 `STALE` 时先重新读取相关对象，收到 `BUSY` 时可读取 `blockingReasons`。失败的编辑批次保留批次前的文档，`operationIndex` 从零开始，Mermaid 语法错误带行列。普通编辑页将成功的内容变更交给浏览器自动保存。授权页沿用「保存到工程文件」或 CLI 的 `save` 来写磁盘。

构建后运行 `python scripts/check-canvas-tools-browser.py`。该脚本在独立 Chrome 配置中分别通过原生 WebMCP 和页面入口执行同一组操作，核对实际 Canvas 绘制的字号、两张图复用 Mermaid 名称、两个中文分组、请求重放和刷新恢复。加上 `--replay 验收目录` 可重放追加布局的原始调用，目录中包含 `seed.mgcanvas` 和 `calls.json`。

## 磁盘、会话和重试

| 入口 | 读取及写入的位置 | 并发规则 |
| --- | --- | --- |
| `--file` | 指定文件。`apply` 执行成功即保存 | 从 `inspect/status` 取磁盘修订填入 `baseRevision`。保存时持有同路径的排他锁，检查文件身份、修改时间与内容哈希，在同目录原子替换 |
| `--session` | 已授权页面的当前文档、原图和撤销历史 | `apply` 需要会话修订，一批一次撤销。`save` 或「保存到工程文件」再检查载入时或上次保存后的磁盘修订，成功才标记相应快照已保存 |
| 页面「导出」 | 浏览器下载的独立工程副本 | 保留当前页面草稿和绑定的磁盘文件。发生磁盘冲突时可用它或 CLI 的 `export --session` 另存 |
| 普通离线 HTML | 文件导入、浏览器本地副本或下载 | `preview` 生成的编辑器与 Windows 共用工作台布局。直接打开 HTML 即可编辑。「保存」写入浏览器，「文件 → 另存为」下载工程副本 |

离线批处理可用 `new --out blank.mgcanvas` 建立空白项目。对磁盘文件运行 `status --file` 后，用它的修订构造同样格式的批次，再运行 `apply --file ... --batch ...`。长期撤销历史保存在打开的编辑会话；重开工程重新开始一段历史。`undo`、`redo` 和 `save` 接受 `--session`、`--rev`。

会话 `apply` 收不到响应时，先用 `receipt --session ... --id ...` 查询。`appliedRevision` 是该批次生效时的修订，`revision` 是当前修订。在原会话内，相同 ID 和相同批次可以取回旧结果。更改已用 ID 的内容返回 `ID_CONFLICT`，新 ID 提交旧修订返回 `STALE`。页重载、会话重启、找不到凭证或磁盘命令断连时，先读取当前文件或编辑页并核对内容，再决定是否创建新批次。每个会话最多保留 4096 个成功批次的回执，容量用尽时可保存再开始新会话。

回环地址是 `127.0.0.1`，默认由系统分配端口。页面与 CLI 分用各自的随机凭证。服务校验端口对应的 Host 与 Origin，只接受已声明的命令，保存目标固定在启动时指定的工程。关闭启动命令即可停止服务。开发 CLI 会回收能确认由本机已退出进程留下、且属于同一项目的锁和暂存内容。活跃锁、旧式锁和无法确认归属的锁会报告 `BUSY`。桌面工作台和开发 CLI 使用同一路径的保存锁。直接写文件的程序可照常操作，工作台和 CLI 会在替换前复核磁盘版本。

| 退出码 | 含义 |
| --- | --- |
| 0 | 成功，含无变化批次 |
| 2 | 命令、数据或文档校验错误 |
| 3 | 修订、操作 ID、目标已存在、活动编辑或文件锁冲突 |
| 4 | I/O、授权、会话离线或 PNG 运行时依赖及渲染错误 |
| 5 | 请求结果未知，先查询状态与回执 |

## 按连接关系整理流程、移动脑图子树

这两种操作均可放入同一个 `apply` 批次，并可与已有编辑混用。操作按数组顺序执行，布局和树移动会读取此前各操作产生的已校验文档。若同批还要创建节点和引用，请先使连接和树关系完整，再执行依赖它们的操作。任一步失败都会保留原项目。无变化的批次沿用原修订。

| 操作 | 参数 | 页面规则 |
| --- | --- | --- |
| `layoutFlow` | 必填 `ids`，值为不重复的对象 ID 数组。可选 `group` 为进入组内编辑时的组 ID | 普通选择会展开完整流程组。提供 `group` 时，所有传入成员均须属于该组。展开后至少有两个节点，且至少有一条可见的双端绑定线连接其中不同节点。内部连线自动读入，也可显式列出。排布沿用箭头方向、回环、图层顺序、间距和碰撞检查。锁定、隐藏、不合法的混选或目标位置占用都会使操作失败。只移动节点，保留端口绑定、线型和手动世界坐标拐点 |
| `moveTopic` | 必填 `id`（脑图 ID）、`topicId`（待移动分支）、`targetId`（落点主题）、`place`。可选 `side` 为 `left` 或 `right` | `child` 放到目标的末个子项并展开目标。`before` 和 `after` 放到目标同级的前方或后方。整棵子树的 ID、后代顺序和外观随分支保留。`side` 只参与根级分支的落点，均衡布局显示分支侧别。根节点不能移动或有同级；自身和后代不能作为落点。与画布拖放一样，源和目标均属于 `id` 指定的同一张图 |

下面的 PowerShell 示例直接使用随项目提供的含图工程。`a`、`b` 属于同一流程组，调用方只需给出对象 ID。

```powershell
$file = Join-Path $env:TEMP ("layout-" + [guid]::NewGuid() + ".mgcanvas")
Copy-Item 'docs/fixtures/M5AG-Layer-Locks.mgcanvas' $file
$target = @('--file', $file)
$state = node scripts/mgcanvas.mjs status @target | ConvertFrom-Json
$batch = @{
  operationId = [guid]::NewGuid().ToString()
  baseRevision = $state.revision
  operations = @(
    @{op='layoutFlow'; ids=@('a','b')}
    @{op='moveTopic'; id='mind-booking'; topicId='topic-booking'; targetId='topic-display'; place='child'}
  )
}
$batchPath = "$file.batch.json"
$batch | ConvertTo-Json -Depth 10 | Set-Content -Encoding utf8 $batchPath
node scripts/mgcanvas.mjs apply @target --batch $batchPath
node scripts/mgcanvas.mjs inspect @target --map mind-booking
```

在 HTML 会话中演练时，先将同一示例工程另复制一份，用前面的 `serve` 命令启动并打开授权页。将 `$target` 设为 `@('--session', $session)`，重新执行从 `$state` 开始的命令即可。一次撤销恢复两项，保存后重开可查看新层级。打开 `capabilities` 的 `operationDetails` 可读取相同约束。

## 按 ID 编辑主题与添加下游节点

磁盘与会话使用相同的五个操作。下表中的 `id` 指脑图或源流程节点。新 ID 可使用 1–128 位字母、数字、下划线、点、冒号或连字符，首位为字母或数字，并排除原型保留名。新主题 ID 需在该脑图内可用，下游节点和线 ID 需在画板的对象、资源、流程组中可用且彼此不同。省略新 ID 时可从成功响应读取分配值。

| 操作 | 参数 | 页面行为和实际返回值 |
| --- | --- | --- |
| `addTopic` | `id, topicId, relation`，可选 `newId, text` | `child` 加为末个子主题，`sibling` 紧随参照主题，两种操作都会展开父主题。根不能添加同级。根级子主题沿用 UI 侧别规则。空文字采用“新主题”，输入按页面规则处理换行和 800 个 UTF-16 单元的字素边界。返回新 `topicId`、`parentId`、从零开始的 `position`、实际文字和显示侧别 |
| `deleteTopic` | `id, topicId` | 按根至叶的树序返回 `removedIds` 及保留的 `parentId`，折叠的后代也会删除。根主题、未知主题、锁定或隐藏的脑图会拒绝。删除范围可在提交前用 `inspect --map` 核对，`baseRevision` 保护核对后的版本。与页面“删除此分支”相同，指定分支后直接执行 |
| `setMapLayout` | `id, layout` | `left` 向左、`right` 向右、`balanced` 双向、`tree` 树形图、`logic` 逻辑图、`org` 组织结构图、`bracket` 括号图、`tree-table` 树型表格、`grid` 网格、`fishbone` 鱼骨图、`timeline` [时间轴](Editing.md#时间轴与排期管理)、`matrix` 矩阵图。保留各分支已有的侧别偏好。返回 `layout, changed` |
| `setBranchSide` | `id, topicId, side` | 根的直接子主题可设置 `left` 或 `right`。在向左、向右布局中改变侧别时转入双向布局，保持其他根分支的侧别及顺序。在结构布局中保存供双向布局使用的偏好。指定当前侧别返回 `changed:false`。返回实际布局和侧别 |
| `addDownstream` | `id`，可选 `nodeId, connectorId, group` | 与流程节点 Tab 一致，从源节点东端口出发，避开可见的非连线对象，创建流程矩形并连到面向源节点的端口。有限范围内没有空位时整批拒绝。组内源节点须给当前 `group`，新节点位于组外。返回两个 ID、节点左上角 `at` 和两端绑定 `from, to`。可在同批用稳定 ID 设置新节点文字 |

成功响应的 `results` 按执行顺序列出上述操作的结果。`index` 是它在原始 `operations` 中从零开始的位置。结果记录操作生效当时的事实，例如同批稍后删除的主题仍有创建记录。会话的 `receipt` 和相同内容、相同 ID 的重试返回当时的结果，包括自动分配的 ID。`appliedRevision` 是当时的修订，`revision` 是查询时的修订。磁盘模式用文件修订保护保存，跨进程重开没有会话回执和撤销栈。

下面的 PowerShell 可从带图片的样例做一次完整编辑。对打开的编辑页执行时，将 `$target` 改为 `@('--session',$session)`，从读取 `$state` 起重跑。先启动绑定同一份初始样例的桥接，使用它给出的网页和会话描述文件。

```powershell
$work = Join-Path $env:TEMP ('canvas-structure-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $work | Out-Null
$file = Join-Path $work 'input.mgcanvas'
Copy-Item 'docs/fixtures/Meeting-Room-Mobile-QA.mgcanvas' $file
$target = @('--file',$file)
$state = node scripts/mgcanvas.mjs status @target | ConvertFrom-Json
$batch = @{
  operationId = [guid]::NewGuid().ToString()
  baseRevision = $state.revision
  operations = @(
    @{op='setMapLayout';id='mind-booking';layout='left'}
    @{op='addTopic';id='mind-booking';topicId='topic-root';relation='child';newId='review';text='评审'}
    @{op='addTopic';id='mind-booking';topicId='review';relation='sibling';newId='release';text='交付'}
    @{op='addTopic';id='mind-booking';topicId='review';relation='child';newId='draft';text='旧草稿'}
    @{op='deleteTopic';id='mind-booking';topicId='draft'}
    @{op='setBranchSide';id='mind-booking';topicId='release';side='right'}
    @{op='addDownstream';id='flow-review';nodeId='publish';connectorId='to-publish'}
    @{op='update';id='publish';fields=@{label='交付上线'}}
  )
}
$path = Join-Path $work 'batch.json'
$batch | ConvertTo-Json -Depth 10 | Set-Content -Encoding utf8 $path
$response = node scripts/mgcanvas.mjs apply @target --batch $path | ConvertFrom-Json
$response.results | Format-Table index,op,topicId,nodeId,connectorId
if ($target[0] -eq '--session') { node scripts/mgcanvas.mjs save @target --rev $response.revision }
node scripts/mgcanvas.mjs inspect @target --map mind-booking
node scripts/mgcanvas.mjs preview @target --out (Join-Path $work 'view.html')
node scripts/mgcanvas.mjs export @target --out (Join-Path $work 'result.mgcanvas')
node scripts/mgcanvas.mjs pack @target --out (Join-Path $work 'board.zip')
node scripts/mgcanvas.mjs verify --file (Join-Path $work 'board.zip')
```

## 按对象 ID 对齐、分布和移层

在 `apply` 批次中使用 `arrange`。它与页面「排列」菜单共用所选对象的几何边界、整数取整、分组和图层顺序规则。`--file` 使用磁盘工程，`--session` 使用已授权页面的已提交文档及页面当前的锁定和可见性。按 ID 排列会保留页面原有选区。

| `command` | 对象与效果 |
| --- | --- |
| `left`、`center`、`right` | 至少两个可移动单元。左边、水平中心或右边对齐到选区边界或中心 |
| `top`、`middle`、`bottom` | 至少两个可移动单元。顶边、垂直中心或底边对齐，另一轴坐标保持原值 |
| `same-width`、`same-height`、`same-size` | 以 `ids` 中首个可调整大小的框为基准，依次表示等宽、等高、等宽高。保持左上角位置。至少两个未旋转的独立框。整组、无法调整尺寸的对象、违反最小尺寸或图片比例锁定的操作会被拒绝 |
| `stack-x`、`stack-y` | 按 `same-size` 统一尺寸，再按空间顺序顶对齐成行或左对齐成列。可用非负整数 `gap` 指定间距，省略时按可用空间均分取整，放不下正间距时用 24。例如 `{"op":"arrange","command":"stack-y","ids":["start","review","finish"],"gap":32}` |
| `distribute-x`、`distribute-y` | 指定非负整数 `gap` 时至少两个单元，固定第一个，按世界单位留出指定间距。省略 `gap` 时至少三个可移动单元。固定轴上的首尾对象，将中间对象按边到边的间隔分布，再按整数坐标取整。可以保留重叠。若等距会颠倒原空间次序，则保持原状 |
| `front`、`back`、`forward`、`backward` | 一个或多个对象。前两项置顶、置底，后两项将每段连续选层相对邻层上移、下移一步。所选对象内部顺序保留。跨越锁定或隐藏图层会被拒绝 |

`ids` 是非空且无重复的画板对象 ID 数组。普通选择某个组成员时，同组可见成员及组内连线按页面规则一起选入，整个组作为一个几何单元。可选字段 `group` 指定组内编辑范围，所有输入 ID 都须属于同一指定组。直接给出隐藏层 ID、选中锁定层、或需移动锁定连线的手动拐点时，整批返回 `CONFLICT`。工程中保存的锁定同时约束磁盘和会话编辑。图层临时锁定和隐藏只影响打开的页面。

只有两端都自由的连线可作为独立几何单元。绑定端点随节点投影。两端节点同向等量移动时，可见连线的手动拐点同移一次。图层顺序操作也可以显式选连线。旋转形状、路径、笔迹和组沿用引擎的可见几何边界。独立 Node 进程沿用引擎的文字估宽。长主题文字的实际字形会影响脑图边界，需要按页面字形对齐时可在会话内排列并用 PNG 复核。

`capabilities.operationDetails.arrange.inputSchema` 返回所需字段、命令枚举、ID 数组约束及可选组参数。成功时 `results` 中每项包含批次下标 `index`、`command`、展开后的 `selectedIds`、`changed` 和 `changedIds`。移层的 `changedIds` 只列出栈位置实际改变的所选层。合法的原位操作返回 `changed: false`。一批排列与其他修改共享一次撤销，批内后续操作会看到前面操作的结果。

以下示例复制自带工程，按拍图时的版本提交一个批次，再生成结果图。若要操作已打开的页面，将 `$target` 设为 `@('--session', $session)`，使用该页面中实际存在的对象 ID。

```powershell
$runDir = Join-Path $env:TEMP ('mg-arrange-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $runDir | Out-Null
$board = Join-Path $runDir 'work.mgcanvas'
Copy-Item 'docs/fixtures/M5AG-Layer-Locks.mgcanvas' $board
$target = @('--file', $board)
$frame = node scripts/mgcanvas.mjs png @target --out "$runDir\before.png" | ConvertFrom-Json
if (-not $frame.ok) { throw 'PNG capture failed' }
$ids = @('standalone','qa-picture','sample-ink')
$batch = @{
  baseRevision = $frame.revision
  operationId = [guid]::NewGuid().ToString()
  operations = @(
    @{ op='arrange'; command='top'; ids=$ids }
    @{ op='arrange'; command='distribute-x'; ids=$ids }
    @{ op='arrange'; command='front'; ids=@('qa-picture') }
  )
}
$batch | ConvertTo-Json -Depth 8 | Set-Content -Encoding utf8 "$runDir\batch.json"
$result = node scripts/mgcanvas.mjs apply @target --batch "$runDir\batch.json" | ConvertFrom-Json
if (-not $result.ok) { throw ($result | ConvertTo-Json -Compress) }
$result.results
node scripts/mgcanvas.mjs png @target --out "$runDir\after.png"
```

## 让 AI 读取画布 PNG

`png` 生成可直接交给视觉模型的静态图。`--file` 取已保存工程，`--session` 取页面当时已提交的文档和嵌入资源；返回值标明 `source` 与快照 `revision`。两种模式均绘制文档内的图层，包括仅在当前页面隐藏的图层。草稿、选框、把手和编辑器面板仅出现在交互页面。

```powershell
npm run build
$board = 'docs/fixtures/Meeting-Room-Mobile-QA.mgcanvas'
$out = Join-Path $env:TEMP ('canvas-png-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $out | Out-Null
node scripts/mgcanvas.mjs png --file $board --out "$out\board.png"
node scripts/mgcanvas.mjs png --file $board --id flow-submit --scale 2 --out "$out\node.png"
```

已有授权页面时可运行 `node scripts/mgcanvas.mjs png --session $session --out "$out\session.png"`。全图采用文档图层顺序。`--id` 单独绘制一个对象，连线照常解析两端锚点，脑图遵守保存的折叠状态。PNG 使用与 UI 相同的 Canvas2D 绘制、中文字体、嵌入图片解码和浅色点阵背景（`#F5F5F6`），像素比固定为 1。默认 `--scale auto` 保留 24 像素边距，以至多每世界单位 1 像素缩放到 1600 × 1200 以内。固定缩放可用 `0.05` 至 `8`。单边上限 4096 像素，总面积上限 8,388,608 像素，范围内解码后的图片共用 3000 万像素预算。超过限制时可用自动缩放或单对象模式。空文档生成 256 × 192 的背景图。

成功 JSON 包含 PNG 路径、字节数、SHA-256、`width/height`、实际 `scale`、世界坐标 `bounds`、像素偏移 `offset` 和渲染对象数。像素位置按 `world × scale + offset` 换算。输出路径必须为新文件。字体来自本机，跨系统的字形和抗锯齿可能不同。

渲染需要 Node.js 24.3+、当前构建、Python 3、该 Python 环境中的 `playwright`，以及本机已安装的 Chrome、Edge 或 Chromium。可用 `$env:MGCANVAS_BROWSER = 'C:\Program Files\Google\Chrome\Application\chrome.exe'` 指定本机可执行文件。驱动以临时配置启动离线 Chromium，用本地文件和浏览器管道完成渲染。CLI 不会下载安装依赖。现有 `preview` 仍可独立生成可交互的 HTML。

| PNG 错误码 | 退出码 | 处理 |
| --- | --- | --- |
| `RENDER_DEPENDENCY` / `BROWSER_UNAVAILABLE` | 4 | 根据消息核对构建产物、Python 与 Playwright，或指定已安装的本机浏览器 |
| `NOT_FOUND` / `INVALID` / `TOO_LARGE` | 2 | 核对源、对象 ID、缩放与输出上限 |
| `RENDER_FAILED` | 4 | 核对浏览器或图片解码错误，已有输出不会被替换 |
| `EXISTS` | 3 | 改用新输出文件名 |

### 看到标记后按版本编辑

1. 用 `png` 捕获全图或单对象，保留响应的 `revision`、实际 `scale` 和 `offset`。独立解码 PNG，取得目标内部像素 `(px, py)`。
2. 用 `x = (px - offset.x) / scale` 和 `y = (py - offset.y) / scale` 换回世界坐标。用同一修订的 `inspect` 读取对象边界，结合形状和颜色确认唯一目标 ID。碰到重叠歧义时，可为候选 ID 另拍单对象 PNG，再作判断。
3. 在会话内用 `edit-state` 检查草稿和目标保护状态。给批次新的 `operationId`，用捕获时的 `revision` 作为 `baseRevision`。成功后重新拍图并保存或导出。返回 `STALE` 时，基于新快照重新识别和判断。响应丢失时先查原操作 ID 的 `receipt`。
4. 实时协作前，由用户启动回环桥接、打开授权页面。遇到未提交草稿，由页面用户提交或取消。已有磁盘工程的识图、编辑、复核、导出和打包均可独立运行。

## 多表报告

用 `mgcanvas.py tools --op table` 查看字段和操作示例。新建用 `table`，Python 的 `new/apply --ops` 还可用 `tableFile` 导入 CSV 或 TSV。修改用 `cell`。批量改字后追加 `fitTableRows`，按当前列宽和换行只增高不足的行。表格可直接用二维字符串或带 `text,style` 的单元格。表头填在首行，`headerStyle` 覆盖表级样式，格内样式优先。`columnWeights` 是列宽比例，`rowHeights` 是各行最低高度，与统一的 `minRowHeight` 二选一。回执的 `height` 为实际总高度。底层保存原生表格，无新工程格式。详见[可直接运行的示例](../skills/mg-canvas-diagrams/references/reports.md)。

```powershell
python -X utf8 $tool --repo . read 报告.mgcanvas --tables
python -X utf8 $tool --repo . audit 报告.mgcanvas --zoom 1 --gap 0
node scripts/mgcanvas.mjs audit --file 报告.mgcanvas --id issues --gap 12 --min-font-px 12
```

`read --tables` 只读工程，按表分页给出完整文字矩阵，不含资源、颜色或修订。`audit` 与实时 `canvas_audit` 复用同一检查逻辑。检查的是已保存对象，默认倍率 1，Node 无工作台字体时使用估算。`--id` 可重复（直接 Node 命令用逗号分隔），`--limit` 默认 40、最多 100，按 `nextOffset` 给 `--offset`，带 `--rev` 固定磁盘版本。改动后重新检查，不能跨修订拼接报告。桌面 CLI 用 `read --file 路径 --stdin`，输入 `{"detail":"audit","zoom":1,"minGap":12,"minFontPx":12}`。查 `disk-tools.audit` 或技能 `tools` 的 `audit` 确认支持。实时窗口见[按单元格放大](Desktop-MCP.md#长表和局部复查)。

## 分组与工程锁定

[分组隔离](Editing.md#分组与锁定)是工作台本地编辑状态。磁盘批次不读取双击偏好、淡化强度或当前隔离路径。实时编辑提交到正在隔离的工作台时，涉及修改组外对象的批次可能被拒绝。需要跨组操作时先在工作台点「画布」退出隔离，再读取最新修订。操作中的 `group` 仍按下文填写。

`mgcanvas.py read 文件 --layers` 用 Python 查看显式分组与自底向上的图层。操作前用 `inspect 文件 --kind group` 或 `canvas_read {"detail":"context","kind":"group"}` 取修订。`members` 包含直接对象和子组，`objectIds` 递归展开对象和组内绑定线，`lockedIds` 列出已保存锁定的成员。查询单个组可传组 ID 给实时 `ids`。继续分页要保持修订。

优先按需组合以下局部操作。`groupObjects` 组合至少两个同级对象或子组，保留其他组。`transformGroup` 按当前包围框中心等比缩放、顺时针旋转指定度数，再按整数世界单位平移。`ungroup` 解散指定一层，保留子组。变换已写进成员，重开后保留脑图 `boardTransform`、表格及文件框 `rotation`、绑定和手动拐点。以下每行可独立用作 `operations`。

```jsonl
[{"op":"groupObjects","groupId":"steps","members":["a","b"]}]
[{"op":"transformGroup","groupId":"steps","scale":1.25,"degrees":15,"dx":40,"dy":0}]
[{"op":"ungroup","groupId":"steps"}]
```

磁盘和授权页面的 `apply` 以及新版实时 `canvas_edit` 支持这些分组与锁定操作。需要替换完整分组表时才使用 `groups`。下例每行是一个独立批次的 `operations` 数组，每次成功后使用新的修订。示例假设画板已有 `a`、`b` 和 `picture`。

```jsonl
[{"op":"groups","members":{"steps":["a","b"],"overview":["steps","picture"]}}]
[{"op":"setLocked","ids":["picture"],"locked":true}]
[{"op":"setLocked","ids":["picture"],"locked":false}]
```

`groups` 替换完整成员表，保留需要继续使用的其他组。每组至少含两个对象或子组。每个成员只能有一个直接父组。区域框与有绑定端点的线不能列作成员，组内连线由端点推导。修改成员时传直接父组的 `group`，表格单元格和脑图主题操作也遵守此规则。

`setGroupLocked` 和 `setLocked` 都须独占一个批次。整组传 `{"op":"setGroupLocked","groupId":"materials","locked":true}`，递归覆盖当前子组和内部绑定线。明确解锁时设 `locked:false`。只改指定对象用 `setLocked`，`ids` 是非空、无重复的对象 ID 数组。旧版锁定整组需展开子组并列出组内连线。保存的锁定见 `document.layerLocks.ids`，易读工程对应 `lockedIds`。受保护的对象及其主题、单元格在 `context` 中会标注 `savedLock:true`。使用新版实时 `canvas_edit` 也会进入共享撤销历史。

## 查询编辑阻塞与显式控制图层

对打开的授权页面运行 `edit-state --session` 可读取所选对象 ID、选中的主题范围、聚焦主题、组内范围、`busy`、`activeDraft` 及 `blockingReasons`。可选的 `--id` 将 `layers` 限定为一个对象。每一层分别报告 `locked`、工程锁定标记（仅已保存锁定时含 `savedLock:true`）、`directlyHidden`、实际 `hidden`、导致连线隐藏的端点 `hiddenBy` 和原因码。状态响应只含标识和状态；正在输入的文字与表单数值始终留在页面。

```powershell
$state = node scripts/mgcanvas.mjs edit-state --session $session --id flow-submit | ConvertFrom-Json
$state | Select-Object selectedIds,activeDraft,blockingReasons,stateRevision
$state.layers | Format-Table id,locked,hidden,directlyHidden
```

`INSPECTOR_DRAFT` 表示属性有未提交的值；只有焦点时是 `INSPECTOR_FOCUS`，同样阻塞写入。`TEXT_EDITOR`、`MIND_TOPIC_DRAFT`、`PATH_DRAFT`、`PROPERTY_PREVIEW`、`FLOW_EDIT`、`INK_STROKE` 指向相应的输入或预览；`POINTER_GESTURE`、`PATH_TOOL`、`SAVING`、`IMPORTING`、`REOPENING` 指出交互或文件操作占用。层级原因 `LOCKED`、`HIDDEN`、`HIDDEN_ENDPOINT` 可与这些页面原因共存。涉及组、顺序或关联对象的文档编辑还需通过现有事务校验。

要主动修改某一图层，可执行以下示例。每条命令给一个目标 ID、一个明确布尔值以及 `edit-state` 返回的 `stateRevision`。该版本绑定本次页面、文档、锁定和可见性。编辑文档仍使用 `revision`。无效或陈旧请求保留页面状态，活动草稿返回 `BUSY`。响应丢失时先重新读取状态。

```powershell
$state = node scripts/mgcanvas.mjs edit-state --session $session --id flow-submit | ConvertFrom-Json
$locked = node scripts/mgcanvas.mjs set-layer --session $session --id flow-submit --rev $state.stateRevision --locked true | ConvertFrom-Json
node scripts/mgcanvas.mjs set-layer --session $session --id flow-submit --rev $locked.stateRevision --locked false
```

`--visible false|true` 使用页面的隐藏/显示规则。隐藏节点会同时隐藏其绑定连线；显示受隐藏端点影响的连线也会显示相应端点。响应的 `affectedIds` 列出实际变化的层，锁定状态独立保留。`set-layer` 仅改变本次打开期间的临时状态，不写入工程，也不增加文档修订或撤销步骤。对工程锁定执行 `--locked false` 会返回 `CONFLICT`，须用 `setLocked` 显式解锁。

## 操作覆盖

直接调用 `node scripts/mgcanvas.mjs inspect --file 文件` 默认返回完整文档，包括模型版本、图层顺序、全部对象、资源元数据、分组和已保存的锁定。`--kind connector` 可查看端点绑定和世界坐标拐点。`--map` 返回有序主题行，包含父 ID、深度及折叠主题的后代。导出工程包含原始图片字节。`capabilities` 列出每个操作接受的字段。

磁盘批次和实时 `canvas_edit` 都可用 `update` 修改连线的 `fields.from` 或 `fields.to`。例如 `{"kind":"anchor","objectId":"photo","relative":{"x":0.3,"y":0}}` 绑定到图片上边缘宽度的 30% 处。沿另一条连线绑定用 `along`。路径和笔迹用相对 `at` 的偏移量，详见[工程端点格式](Project-Format.md)。鼠标和触屏的边缘吸附由界面处理，脚本直接指定落点。

| 分类 | 页面上可完成的工作 | CLI 的实际覆盖 |
| --- | --- | --- |
| 直接 CLI | 创建、读写、预览、保存和导出工程；编辑图层、图片、文字、自由形状、采样笔迹、矢量路径、流程节点和连接线 | `new/inspect/apply/save/export/preview/png/pack/verify`；`create/update/remove/addImage/addAttachment/order/groupObjects/ungroup/transformGroup/groups/setLocked/setGroupLocked/theme` 接受模型字段。端点、线型、拐点、顶点、笔压和曲柄均可读写。会话有 `undo/redo` |
| 直接 CLI | 增删、移动、折叠或完成脑图主题，调整文字、外观、整图方向与分支侧别，添加下游流程节点和整理流程 | `addTopic/deleteTopic/moveTopic/topic/setTopicCompletion/setMapLayout/setBranchSide`、`addDownstream/layoutFlow`。节点、连接和主题产生于同一文档事务 |
| 直接 CLI | 六向对齐、匹配宽高、排成行列、横纵等距分布、置顶置底和升降一层 | `arrange` 按 ID 复用页面几何和选层规则。可在一个批次中排列多组对象 |
| 组合 CLI | 复制粘贴后的文档结果、跨画板复制、连同图片复制对象或分支、移动多选、删除节点时保留相连线 | 用 `inspect` 或 `export` 读取对象、树及原资源，分配新 ID 并重映射引用，按需组合创建、图片导入、分组、重绑或脱离端点和整数几何更新 |
| 直接 CLI | 查看选择和阻塞原因，显式锁定、解锁、隐藏或显示指定层；按文档或对象输出静态图 | `edit-state/set-layer` 和 `png`。状态只含已提交数据或会话元信息，PNG 提供世界到像素的映射 |
| 页面工具 | 读取当前选区、按 ID 定位或者适配视口并取得 CSS 字号 | `canvas_read`、`canvas_view` 配合 `canvas_snapshot`、`canvas_media`、`canvas_audit`、`canvas_plan` 进行页面验收和预演 |
| 仅 UI | 设置当前选区、框选判定、按 Tab 创建流程节点的方向，提交或取消页面正在输入的草稿，拖动吸附、网格对齐、局部存储副本恢复 | 活动草稿由页面用户处理。脚本指定的坐标不受画布背景或吸附设置影响 |
| 明确不适用 | 实体笔压采集、系统输入法合成、系统剪贴板授权、文件选择器及指针轨迹；跨独立进程恢复磁盘编辑的撤销栈 | 这些依赖设备、浏览器或内存会话。对已有采样、文本、剪贴结果的文档编辑可用以上直接或组合命令完成。页面的原生分支拖放限于同一张脑图；跨图转移可用两棵树的原子更新表达 |

## 复测

```powershell
npm run check:syntax
npm test
npm run build
npm run check:bundle
npm run check:ui-smoke
npm run check:storage-smoke
npm run check:clipboard-smoke
python scripts/check-ai-browser.py
python scripts/check-ai-browser.py --runtime
python scripts/check-ai-browser.py --png
python -B scripts/check-ai-browser.py --png --arrange --out (Join-Path $env:TEMP ('mg-arrange-proof-' + [guid]::NewGuid()))
```

`--png` 额外使用 Pillow 作为独立 PNG 解码器。它比较实际中文字形、嵌入图片四个象限和旋转三角形的内外像素，在实际页面检查草稿保密、阻塞写入、直接及间接隐藏、陈旧状态和显式解锁，并测试浏览器缺失、像素超限及输出防覆盖。加 `--out 新目录` 可保留 PNG 与可重开的测试工程。

`--arrange` 用 Pillow 在磁盘和真实页面的两种缩放下独立定位负坐标色标，按同版 `inspect` 确认 ID，再用捕获版本改文字、顶边对齐、横向等距和置顶。它核对屏上几何、一次撤销与重做、保护图层引发的整批回滚及两端导出的工程字节。页面更新后旧 PNG 请求得到 `STALE`。关桥后还会在断网 HTML 中重开排列结果并核对原图资源。`arrange/` 内保留编辑前后 PNG、初始与结果工程及记录坐标、版本和返回 ID 的 `verification.json`。

浏览器验收使用本机 Python Playwright 和 Chrome 或 Edge 的独立无界面配置。可用 `--browser EXE` 指定浏览器，用 `--out 新目录` 保留工程、HTML、ZIP、实际离线页面截图和验证记录。测试从真实页面的几何输入框和主题树读取布局坐标及后代层级，并核对一次撤销、重做和离线重开。测试还会在页面批次生效后切断调用方连接，随后真实编辑页面并核验回执。两个写入者交换保存顺序，另有两个独立 CLI 进程争用同一修订的回归。结构编辑验收分别从磁盘和浏览器会话加载含图工程，检查根分支误删整批回滚、新建和删除 ID、一次页面撤销与重做，以及回执重读。关闭桥接后，两份 HTML 均在断网 Chromium 中展示，再导入两份导出工程并重新导出，比对全部结构和原图字节。保留结果时，根目录存会话样例，`disk/` 存独立磁盘样例。

`--runtime` 单独创建临时计数器工程。检查脚本预演没有激活应用，再在浏览器点击验收、输入数字和复位。通过 CLI 会话核对实际状态及事件次序，确认工作台与原工程都没有待保存的编辑。

### 联动与任务控件

只在独立组件上触发动作。脑图主题、流程节点、表格等可作为 `target`。用 `control` 新建，`configureInteraction` 和 `configureScript` 仅编辑已有组件。见[原生控件示例](../skills/mg-canvas-diagrams/examples/components.json)。纯前端调试见[带工程预览](Device-Testing.md#纯前端与画板数据)。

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

### 应用脚本与可重复验收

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

### 独立代码库、自动布局和参数检查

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

### 自定义组件和局部编辑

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

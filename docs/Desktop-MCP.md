# 连接桌面工作台的 MCP 客户端

要编辑已打开的工作台，Windows 使用 `mgcanvas.exe mcp`，Mac 使用[应用包内的可执行文件](#mac-工作台)。对话中展示工程走 [`show_board`](AI-CLI.md#在-codex-app-里画图和另存)，修改授权浏览器页面走 [Node 桥接](AI-Sessions.md)，后台改文件走[磁盘批次](AI-CLI.md#python-与原生-cli)。

1. [配置连接](#配置连接)后，先调用 `canvas_read {"detail":"status"}`。Windows 多窗口优先[按画板 ID 定位](#多画板后台操作)，每个窗口单独保存修订和会话。
2. [查找对象](#查找和编辑画板内容)，按需[预演并提交](#减少实时调用和传输量)。原生排期用 `ganttTask` 与 `taskLink`，[按日历区分日记与任务](AI-Batches.md#编辑日历)。编程操作先检查[本机开关](#画板程序与通用素材)。
3. [检查画面与排版](#看当前画面并检查排版)，需要交付文件再用 [Windows CLI 导出](#实时工作台)。`canvas_edit` 成功表示已提交到窗口，保存状态仍需核实。

## 多画板后台操作

Windows 工作台在 `tools/list` 公布 `canvas_boards` 和 `canvas_wait` 时，调用 `canvas_boards {}` 列出可用的已打开画板。每项含 `boardId`、`sessionId`、`title`、`revision`。同名画板可按 ID 区分，同 ID 的副本用打开会话区分。加密画板、仅供固定小窗的隐藏工作台不参与。打开或保存期间忙碌的窗口可能暂时缺席。

在 `canvas_read`、`canvas_plan`、`canvas_edit`、`canvas_history` 等实时工具的参数顶层传 `boardId` 和可选的 `sessionId`。它们随每次调用发送，工具直接进入目标窗口队列，不激活或还原窗口。首次定位后建议固定两者，所有分页、预演、提交、回读、监听都使用相同目标。省略目标仍使用最近活动窗口。不要用切窗或按标题猜测来代替定向调用。

```powershell
$open = (mgcanvas.exe boards | ConvertFrom-Json).boards
$open | Format-Table title,boardId,sessionId,revision
# $id 和 $session 取自核实过的同一项
$target = @('--board',$id,'--session',$session)
$state = '{"detail":"status"}' | mgcanvas.exe read @target --stdin | ConvertFrom-Json
@{baseRevision=$state.revision;timeoutMs=5000} | ConvertTo-Json -Compress |
  mgcanvas.exe call canvas_wait @target --stdin
```

`canvas_wait` 等待指定会话的文档修订变化。传 `baseRevision`，超时 `timeoutMs` 为 1–10000 毫秒，默认 5000。返回 `event:"changed"` 或 `"timeout"` 和当前修订。若已变更立即返回。等待期间不占编辑队列，Windows 宿主最多同时接收四个等待请求，额外请求遇到 `BUSY` 退避重试。同一 MCP 连接可并发发送带目标的请求，按 JSON-RPC ID 匹配乱序回执。

写入文档的单选、按钮和撤销会触发变化。多次变更可以合并，收到变化后按 ID 回读所关心的控件，确认仍为本题，区分试选和提交。纯悬停、鼠标位置及只存在于运行时的动作不产生文档修订。等待超时可续等。会话关闭、重开、加密或换板时暂停，`NOT_FOUND` / `STALE` 后重新核对。只有 ID 且命中多个窗口返回 `CONFLICT`。目标错误不会改投前台。写入仍须核对 `baseRevision` 和权限，截图仍有可见性要求。

## 配置连接

第一次用 Codex 或 Claude Code 配置时，按[连接当前工作台](AI-Quickstart.md#连接当前工作台)执行客户端命令。本页提供通用 stdio 配置和工具参数。

### Mac 工作台

先打开目标画板，在专业模式的「文件 → AI 使用指南」可复制示例路径。在支持 stdio 的客户端中使用以下配置。应用放在其他位置时，替换为正在运行的那份应用的实际路径。客户端的命令字段只填可执行文件路径，参数单独填写。

~~~json
{
  "mcpServers": {
    "mgcanvas": {
      "command": "/Applications/图个明白 · Map It Out.app/Contents/MacOS/mg-canvas-desktop",
      "args": ["mcp", "--stdio"]
    }
  }
}
~~~

MCP 本身无需 Node 或 Python。客户端通过同一 macOS 用户的本机 Unix 套接字访问最近激活的工作台。启动不同副本时，每个应用路径独立。切换窗口后先读取标题和修订，核对无误再编辑。没有可用窗口时返回 `NO_WINDOW`。截图要求画布可见。等待解锁和解锁后的加密工程均返回 `ENCRYPTED`。

### Windows 工作台

安装图个明白后，打开工作台并载入要编辑的画板。在支持本地 MCP stdio 的客户端中加入以下配置，将 `command` 换成实际安装目录中 `mgcanvas.exe` 的绝对路径。示例使用全新安装的默认目录，从 MG Canvas 升级的用户可继续使用原来的 CLI 路径。

```json
{
  "mcpServers": {
    "mgcanvas": {
      "command": "C:/Users/your-name/AppData/Local/图个明白 · Map It Out/mgcanvas.exe",
      "args": ["mcp"]
    }
  }
}
```

客户端启动 `mgcanvas.exe mcp`，由它通过本机 IPC 连接当前 Windows 用户已打开的工作台。切换工程后，工具会访问切换后的画板。客户端只需允许运行此本地命令，即可通过 stdio 使用画布工具。服务的工具目录限于工作台提供的九个工具，旧版本请以实际的 `tools/list` 为准。

| 工具 | 用法 |
| --- | --- |
| `canvas_read` | 读取画板、选区和视口。用 `detail:"context"` 读取可搜索的结构化内容，返回当前 `revision`。 |
| `canvas_edit` | 编辑对象、连线、脑图主题或表格单元格，整理分组与层级，锁定、解锁或导入小型资源。批次对应一次撤销。 |
| `canvas_draw_flow` | 用 Mermaid 或结构化图定义创建可编辑的流程图。 |
| `canvas_history` | 在当前工作台的历史中执行撤销或重做。 |
| `canvas_view` | 定位对象或适配视口，返回当前显示位置与字号。 |
| `canvas_snapshot` | 获取当前工作台画布的 PNG，可指定局部。 |
| `canvas_media` | 读取动画播放、当前帧、附件解码和可见页。 |
| `canvas_audit` | 检查遮挡、间距、文字溢出、字号及附件框，可附分组和媒体摘要。 |
| `canvas_plan` | 在隔离副本上预演编辑，或为指定 ID 提出排版修正。 |

可先让客户端执行 `canvas_read` 查找目标对象，再用返回的 `revision` 作为 `baseRevision`，给本次编辑分配唯一的 `operationId`。在工作台按撤销，或者用最新修订调用 `canvas_history`，都操作同一份历史。请求超时且结果未知时，先重新读取当前画板。需要重试同一次编辑时，原样发送它的参数，包括原有的 `baseRevision` 和 `operationId`。

收到 `NO_WINDOW` 时，打开工作台后重试。遇到 `BUSY` 时，在界面完成当前输入或文件操作。遇到 `STALE` 时，先读取最新对象和修订，再决定下一次编辑。工具调用返回结构化结果及同内容的 JSON 文本，客户端可据此显示或处理错误。

[画布工具参数与示例](AI-Sessions.md#页面画布工具)

## 减少实时调用和传输量

动作入口只用 `control` 独立组件。其他对象可作 `target`。画板在工作台中打开即可操作，普通联动随编辑生效，自动脚本按会话授权。独立浏览器的 `mgCanvasTools` 只操作网页内的副本，不能据此判断桌面 MCP 已连接。

制作[交互画板](../skills/mg-canvas-diagrams/references/interactions.md)时，一次 `canvas_read` 传 `{"detail":"status","script":"task","ops":["control","configureScript","mapRecords","previewScript"]}`。`script` 也可用 `index` 或具体命令名。另用 `detail:"context"` 配合 `kind:"interaction"` 或 `kind:"binding"` 分页读取已有入口或映射。核对差异用 `canvas_plan` 传 `reviewRecords`，不带 `choices` 时只读。把 `previewScript` 放在 `canvas_plan` 的批次末尾，`brief:true` 返回 `scriptTrials` 摘要，完整模式看 `results`。`canvas_edit` 提交配置和显式编辑，不应用试算结果，也不能授予脚本权限。

同一工作台复用连接和 `tools/list`。目录中 `canvas_edit` 列出操作名与签名，`?` 是可选字段。宿主逐项校验完整 Schema。初次核对画板时，可顺便查 1–5 个操作的完整字段。只查状态可以省略 `ops`，不能与对象过滤或分页参数混用。旧版缺少 `status` 时用 `{"limit":1}`。

```json
{"name":"canvas_read","arguments":{"detail":"status","ops":["table","cell"]}}
```

状态含画板 ID、对象总数、修订、阻塞、倍率、选区总数和前十个选中 ID。修改前按需定位目标。下例按顺序预演与提交，替换示例 ID 和修订。需先审查返回的问题和目标范围。

```json
{"name":"canvas_plan","arguments":{"baseRevision":"实际修订","operations":[{"op":"cell","id":"report","row":1,"col":0,"text":"已复核"}],"retain":true,"brief":true,"zoom":1}}
```

```json
{"name":"canvas_edit","arguments":{"baseRevision":"实际修订","operationId":"review-001","planId":"预演返回的编号","brief":true}}
```

- `retain:true` 在有改动时暂存操作参数，返回 `planId`。每个工作台会话只保留最近四批，每批最多 1 MiB，五分钟内可提交。提交仍校验修订、锁和事务，不会直接替换文档。切换画板、变更内容、锁或可见性后重新读取并预演。过期返回 `STALE`。重试原请求须保持所有参数一致。
- `canvas_edit` 在 `operations` 和 `planId` 中二选一。旧版没有 `retain` 时传原数组。`brief:true` 只回传收据和变更数量，省略逐项结果。需要自动 ID、表格实际高度时用完整回执，引用对象时优先指定稳定 ID。
- `canvas_audit` 和 `canvas_plan` 的 `brief:true` 省去问题边界和重复提示，保留问题类型、对象、单元格和分页信息。核对 `incomplete`、`truncated` 和新旧问题集合，不能只看总数。`canvas_snapshot` 会等待对象移动和缩放过渡结束，仍然捕获 GIF 当前帧。画面未就绪时返回 `BUSY`。

## 只读一个区域

已知一组对象的命名规则时，用 `{"idPrefix":"progress.session1.","detail":"bounds"}` 按区分大小写的 ID 前缀筛选，不搜索标签。也可与 `sectionId` 取交集。指定这两个过滤条件之一或使用 `bounds` 时，响应省去全局选区和屏幕文字测量。

`canvas_read {"detail":"status"}` 返回 `regionRead:true` 时，传原生区域 ID 即可按当前坐标读取，视口外也可用。例如 `{"sectionId":"frame","detail":"bounds","limit":20}`。每个对象只返回 `id` 和世界坐标 `bounds`。换成 `summary` 查看摘要，换成 `full` 读取详情。可加 `kind`、`query`，续页沿用 `baseRevision` 和 `nextOffset`。也可以去掉 `sectionId`，改用 `ids` 精读已知对象。

只包含完全落在内容区的可见对象，排除标题栏、框自身、跨边和隐藏对象。它按位置筛选，无法判定任务归属。不要与 `ids`、选区或视口范围混用。区域不存在或不可见时返回 `NOT_FOUND`。仅需避让时可单独用 `detail:"bounds"`，状态中的 `hasHidden` 表示工作台有隐藏对象。当前版本 `canvas_plan.ids` 也能指定本批 `create` 或 `control` 新建的对象，预演后仍检查与周边对象的碰撞。

## 画板程序与通用素材

`canvas_read` 的 `detail:"status"` 返回本机工作台开关 `programmingEnabled`。为 `false` 时，素材的项目库管理、静态插入和普通画布编辑继续可用。实时程序编辑、执行、联动和动画采样会返回 `UNSUPPORTED`。请尊重该设置，不要自动开启或切换到磁盘执行。旧后端可能缺少此字段。

使用支持 [JS / TS 与通用组件](Programming.md) 的工作台。`canvas_read` 用 `{"detail":"status","script":"js","ops":["defineComponent","setVariables","setJSModule","setProgram","previewAutomation"]}` 确认已连接版本。`canvas_plan` 可将 `inspectAutomation`、`previewAutomation` 放在编辑批次末尾，按需指定 `watch`，完整返回查看 `results`。`canvas_edit` 提交 `runAutomation` 时只写入一次事件的结果。库操作限定项目库。运行用户提供的代码前应先检查意图和源码。

`canvas_snapshot` 使用 `{"owner":"launch","times":[12,17,41,60],"columns":2,"maxEdge":2048}` 逐帧投影「晨星 10」，不重放点击，不改变实时进度。见[操作字段与限制](../skills/mg-canvas-diagrams/references/programs.md)和[帧检查](JS-Engine.md)。

## 检查运行中的应用

先用 `canvas_read` 传 `{"detail":"status","script":"app","ops":["previewScript"]}` 查支持的脚本、字段和修订号。在 `tools/list` 里确认有 `canvas_plan.trialsOnly` 和 `canvas_read` 的 `runtime`。旧版仅支持普通预演时请更新工作台。

**预演事件。** 已有程序可用 `canvas_plan` 的 `trialsOnly:true` 跳过前后两次排版检查，直接取 `scriptTrials`。只接受 1 至 8 条 `previewScript`，不能保留计划或夹带编辑。下例配合[原生验收计数器](../skills/mg-canvas-diagrams/examples/runtime-ops.json)使用。

```json
{
  "baseRevision":"替换为刚读取的 revision",
  "trialsOnly":true,
  "operations":[{"op":"previewScript","id":"counter","checksOnly":true,"steps":[
    {"event":"press","expect":{"state":{"count":1}}},
    {"event":"qty","value":"5","expect":{"objects":{"meter":{"value":100}}}},
    {"event":"publish","expect":{"plannedWrites":1}},
    {"event":"reset","expect":{"state":{"count":0}}}
  ]}]
}
```

每条从初始状态开始。上例中 `checksOnly:true` 要求显式提供 `steps`，成功返回 `checkedSteps:4` 和 `plannedWrites:1` 等统计，省略全部帧。失败仍定位到具体步骤、字段和差异。需要画面细节时去掉 `checksOnly` 再加 `watch`。可用 `time` 和 `playing` 指定采样点。

预演没有实际保存，不访问已运行实例，也不创建工作台会话。先改脚本再试算时改用普通 `canvas_plan`，同一批按顺序放 `configureScript`、`previewScript`，通过后再提交。详细字段见[命令手册](AI-Programs.md#应用脚本与可重复验收)。

**看工作台实际状态。** 用户操作后，用 `canvas_read` 传 `{"detail":"runtime","ids":["counter"]}`。按主按钮 ID 查询，不传 ID 时列出当前可见的活动实例。每页最多 8 个，返回 `instances`、`offset` 和 `nextOffset`。每个实例含 `id`、`time`、`duration`、`playing`、`state`，以及 `trace` 中最近 8 个事件的名称、时间和改变的状态名。未启动的程序不返回实例。查询不会启动、暂停或重置程序。文档修订能防止读错版本，但临时状态和时钟可以在同一修订内变化。配合 `canvas_snapshot` 核对当前画面。

只需状态时可传 `{"detail":"runtime","ids":["second"],"fields":["count"],"trace":false}`。过滤的键不存在时会省略。定位错误再传 `trace:true`，可查看赋值源按钮和行号 `changes`、保存目标位置 `saved`、错误摘要 `failure`。每个事件最多列出 8 个赋值和 8 个保存位置，不传旧值、新值或保存内容。标记 `redacted:true` 的敏感实例只返回基本运行信息。

### 从空板搭建可复用应用

用 `canvas_read` 的 `{"detail":"status","script":"app","ops":["setModule","inspectLibrary","inspectApp","instantiateApp","layoutApps"]}` 核对连接。用普通 `canvas_plan` 传[计价器数组](../skills/mg-canvas-diagrams/examples/library-app.json)和当前 `baseRevision`，设置 `retain:true,brief:true`。检查 `appReports` 的模块调用数、布局边界、参数兼容性，`scriptTrials` 的验算步数与排版审查。用同一修订和 `planId` 提交 `canvas_edit`，附新的 `operationId`。只查成员或模块时用普通 `canvas_plan`，无需提交。详见[操作字段](AI-Programs.md#独立代码库自动布局和参数检查)。

模块编辑后，受影响的运行实例需重启。读取 `detail:"runtime",trace:true` 时变更位置可能包含 `library` 和模块中的行号。检查真实画面时先用 `canvas_view` 取景，再用 `canvas_snapshot` 对照，快照中的矢量控件与工作台控件可能有差异。完整的浏览器 WebMCP 建图流程见[逐星 07](../scripts/aurora-demo/README.md#从空白画板实时生成逐星-07)。

### 从组件库放置和修改

先用 `canvas_read` 查询 `{"detail":"status","ops":["defineComponent","insertComponent","inspectProgram","setParameters","setEvent"]}`。旧桌面服务缺少操作时，请切换到包含新工具的工作台。浏览器里的实时工具不代表桌面服务已升级。

将[双订单示例](../skills/mg-canvas-diagrams/examples/component-studio.json)作为 `operations` 交给 `canvas_plan`，核对 `appReports`、`appCopies` 和两次 `scriptTrials`。使用原 `baseRevision`、返回的 `planId` 和新的 `operationId` 调用 `canvas_edit`。修改参数用 `setParameters`，修改单个事件用 `setEvent`，发布前用 `inspectComponents` 核对影响范围。详见[字段与同步规则](AI-Programs.md#自定义组件和局部编辑)。

### 从已有应用创建副本

用 `canvas_read` 一次查 `{"detail":"status","script":"app","ops":["instantiateApp","previewScript"]}`。以[可复用计数器](../skills/mg-canvas-diagrams/examples/reusable-app.json)为例，以下请求从原按钮再创建一个步长为 4 的副本。传给普通 `canvas_plan`，不能用仅接受预演的 `trialsOnly`。

```json
{
  "baseRevision":"替换为当前 revision",
  "brief":true,
  "retain":true,
  "operations":[
    {"op":"instantiateApp","id":"counter","newId":"fourth","x":944,"y":88,"parameters":{"step":4}},
    {"op":"previewScript","id":"fourth","checksOnly":true,"steps":[
      {"event":"press","expect":{"state":{"count":4},"objects":{"fourth":{"text":"登记 4 件"},"@output":{"value":"4"}}}}
    ]}
  ]
}
```

查看 `scriptTrials`、`appCopies` 和排版结果。通过后用原 `baseRevision`、返回的 `planId` 以及新 `operationId` 调用 `canvas_edit`，整批可以一次撤销。预演与提交使用相同的映射。副本按本地别名和参数运行，默认独立运行。要同步脚本才用 `linked:true`。在 `event`、`watch` 和 `expect.objects` 中写 `@output` 这样的别名，可避免与原件 ID 冲突。详见[复制约束和回执字段](AI-Programs.md#复制应用和复用逻辑)。

## 看当前画面并检查排版

先确认画板 ID 和修订。下面是独立的 `tools/call` 参数示例，需替换修订和对象 ID。要查看全图可先调用 `canvas_view` 适配，适配会改变窗口视口。

```json
{"name":"canvas_snapshot","arguments":{"baseRevision":"当前修订","maxEdge":1600}}
```

`canvas_snapshot` 等待工作台绘制后取画布像素。`maxEdge` 默认 1280，可设 128–2048，不放大。可传 `region:{"x":0,"y":0,"width":480,"height":320}`，使用相对画布左上角的 CSS 像素，须在视口内。MCP 客户端从 `content` 的 `image` 块读取 PNG，尺寸和区域在 `structuredContent`，页面直调和 CLI 的结果包含 `base64`。不采集桌面、其他程序、菜单和 DOM 浮层。窗口不可见、忙碌或未完成绘制时，先恢复工作台。`png --active` 则重新渲染已提交工程，适合静态导出。

`canvas_media` 可传 `ids`、`baseRevision`、`offset` 和 `limit`，按 `nextOffset` 续页。`entries` 里的 `frameIndex` 从 0 开始，`page` 从 1 开始。需要实际播放证据时分时采样，读到 `loading`、`inactive` 时先检查视口和解码进度。工具不会操作播放按钮或滚动附件。

```json
{"name":"canvas_audit","arguments":{"baseRevision":"当前修订","zoom":1,"minGap":12,"minFontPx":12,"includeGroups":true,"includeMedia":true,"limit":100}}
```

`ids` 限定检查对象，仍检查与邻居的冲突。默认按当前视口倍率算字号，最小间距为 12 世界单位，最小字号为 12 CSS 像素。`limit` 默认 40，最大 100。`truncated` 表示未列全，`incomplete` 表示达到扫描预算。此时需分区检查。包围框相交可能来自有意叠放，文字测量也有误差，需看图确认。

```json
{"name":"canvas_plan","arguments":{"baseRevision":"当前修订","repairIds":["plan"],"zoom":1,"minGap":12}}
```

`canvas_plan` 必填 `baseRevision`，二选一传 `repairIds` 或 `operations`。前者不可与 `ids` 混用，返回 `operations` 和 `skipped`。后者沿用 `canvas_edit` 的操作格式。两者均返回 `before` 和 `after`，保留原件、历史和修订。建议只处理独立对象的位置或尺寸。用候选操作再对整板预演，检查有无新冲突。在授权范围内用原修订和新 `operationId` 将同一批操作交给 `canvas_edit`，再用新修订复查。详见[可运行的自动复查示例](../skills/mg-canvas-diagrams/references/review.md#可运行的复查示例)。

## 长表和局部复查

`canvas_plan` 和 `canvas_edit` 都支持 [table 和 fitTableRows](AI-Batches.md#多表报告)。大图适配全板时可能省略小字。`canvas_audit` 先列文字溢出和相交，带同一 `baseRevision` 和 `offset:上次的nextOffset` 续读，保持范围、倍率和阈值一致。`TEXT_OVERFLOW` 的 `cell` 给出零基行列。下例查看第 1 至 3 行、第 2 至 3 列，然后调用 `canvas_snapshot`。

```json
{"name":"canvas_view","arguments":{"action":"fit","ids":["issues"],"cells":{"row":0,"col":1,"endRow":2,"endCol":2}}}
```

`cells` 只配一个表格 ID，不与 `measureIds` 同传。首尾都包含在内，省略终点对应的行或列时沿用起点。`fit` 适配范围，`locate` 保持倍率并居中。响应的 `cellBounds` 是世界坐标包围框，`screenText` 只度量范围内非空格的字号。视口改变不改选区和文档历史。

## 分组、锁定和资源

在当前窗口的 `tools/list` 中核对操作。新版 `canvas_read` 用 `{"detail":"context","kind":"group"}` 查看直接成员 `members`、含内部绑定线的 `objectIds` 和已有工程锁 `lockedIds`。局部编组、解散、变换用 `groupObjects`、`ungroup`、`transformGroup`。锁定整组时单独提交 `{"op":"setGroupLocked","groupId":"materials","locked":true}`。旧版读取目标的 `objectIds` 填到 `setLocked.ids`。已锁定的成员不可随整组移动。[分组批次示例](AI-Batches.md#分组与工程锁定)

小型资源可通过 `canvas_edit` 的 `addImage`、`addAttachment` 提交原始 Base64。调用前核对桌面参数上限。实时工具不读本机路径。查询 `kind:"image"` 看 `animated`，查询 `kind:"attachment"` 看 `previewFormat` 和 `previewFrame`。文件正文需要工作台实际解码。[动图和文件框](AI-Batches.md#动图和文件框)

## 查找和编辑画板内容

`canvas_read` 的 `detail:"context"` 从已提交的画板生成 `mgcanvas-context/1`。用 `query` 搜索 ID 或文字正文，用 `ids` 限定对象，用 `kind` 限定返回条目的类型。例如下面的 `tools/call` 参数可定位名称含「门口屏幕」的脑图主题，包括折叠分支中的主题。

```json
{"name":"canvas_read","arguments":{"detail":"context","kind":"topic","query":"门口屏幕"}}
```

`entries` 包含对象 ID 和与其类型相关的信息。连线的 `from`、`to` 保留锚定对象及端口，分组成员带 `group`。主题的 `id` 是脑图 ID，`topicId` 是主题 ID，同时返回 `parentId`、`depth`、从零开始的兄弟顺序 `position` 和折叠状态。单元格的 `id` 是表格 ID，`row`、`col` 从零开始。Markdown 和便签可按正文搜索，图片返回元数据。

长文字的 `text` 提供命中附近的片段，并标记 `textTruncated:true`。需要完整文本、样式或几何时，按 `ids` 读取 `detail:"full"`。结构化读取默认每页 20 条，最多 100 条。继续读取时保持查询条件，将 `nextOffset` 传给 `offset`，并用上一页的 `revision` 设置 `baseRevision`。跨页查找宜使用默认画板范围或明确的 `ids`。若工程在读取期间更新，重新从第一页查找。

找到目标后可将下列操作放入 `canvas_edit` 的 `operations`，用查询返回的 `revision` 设置 `baseRevision`，并提供新的 `operationId`。填写实际查询返回的 ID 与行列。

```json
[
  {"op":"topic","id":"mind-booking","topicId":"topic-display","fields":{"text":"入口看板"}},
  {"op":"cell","id":"table-booking","row":1,"col":0,"text":"入口看板"}
]
```

组内对象、主题、单元格及脑图结构修改都要带查询返回的直接父组 `group`。主题可设置 `fields.date`、`fields.note`、`fields.appearance` 或 `fields.collapsed`。新版可传 `date:null`、`note:null` 清除相应字段。单元格操作保留原有样式。桌面 CLI 的 `read --args-file` 支持同样的查询参数。在源码仓库可以直接从磁盘或已授权的浏览器会话读取相同的结构化结果，并将上述操作交给 `apply`。

```powershell
node scripts/mgcanvas.mjs context --file docs/fixtures/Meeting-Room-Mobile-QA.mgcanvas --kind topic --query 门口屏幕
node scripts/mgcanvas.mjs context --session $session --id mind-booking --kind topic --limit 10
```

## Windows CLI 直接连接

Windows 安装包从 0.2.0 起包含控制台程序 `mgcanvas.exe`。从安装目录运行，或用安装目录下该文件的完整路径。打开平时使用的图个明白工作台后，同一 Windows 用户和登录会话中的 CLI 会自动连接该窗口。桌面控制通过本机命名管道，无需启动开发服务。0.1.0 工作台没有此控制入口。

### 实时工作台

```powershell
$mg = '.\mgcanvas.exe'
& $mg --help
& $mg tools
& $mg open 'C:\Boards\会议室.mgcanvas'
$state = & $mg read | ConvertFrom-Json
$state.objects | Format-Table id,kind,label
```

在资源管理器中双击已关联的 `.mgcanvas` 文件会打开桌面工作台。`mgcanvas open` 同样沿用打开项目的流程，包括对活动编辑和未保存内容的检查。需要后台操作时用 `boards` 和带 `--board` 的 `read`、`call`。`open`、`export` 和 `png --active` 沿用原窗口语义。`NO_WINDOW` 表示需要先打开工作台。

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

`export` 导出工作台当前已提交的工程和原始图片。`png --active` 读取同一快照及其 `revision`。`png --file` 直接读取磁盘工程，可以在未启动工作台时运行。桌面 PNG 使用隐藏且不激活的系统 WebView2 渲染器。`--id` 渲染一个对象，`--region X,Y,WIDTH,HEIGHT` 按世界坐标裁切，保留区域内所有可见对象的叠放顺序，区域截图不加外边距。省略两者时渲染全图。缩放默认为 `auto`，也可以指定 `0.05` 至 `8`。成功的输出包含绝对 `path`、`bytes`、`sha256`，PNG 还包含像素宽高、实际倍率、世界坐标范围和偏移。工程和 PNG 的输出都要求目标路径尚不存在。打开工程的 UTF-8 文件上限为 288 MiB，工具参数上限为 1 MiB。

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

当前窗口有未保存修改时，两份内容会分别保留。此时保存原路径会检测到磁盘版本变化，使用「文件 → 另存为」可把窗口里的修改保存到新文件。需要人和 AI 在同一窗口持续编辑时，优先使用上文的 CLI 或 MCP 工具。AI 读取当前修订后提交批次，修改会立即显示在画布上，并进入同一份撤销历史。Windows 工作台已有路径且满足自动写回条件时，停止编辑约 5 秒后可自动写回，也可以按 Ctrl+S 立即保存。

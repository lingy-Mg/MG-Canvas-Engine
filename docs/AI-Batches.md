# 画板编辑批次与渲染验收

[选择 CLI 和目标](AI-CLI.md) · [画布操作速查](../skills/mg-canvas-diagrams/references/operations.md) · [授权网页](AI-Sessions.md) · [实时工具](Desktop-MCP.md)

下列源码命令在仓库根目录执行。Python 的 `--ops` 传操作数组。Node 与 Windows 的 `apply --batch` 用 `{baseRevision,operationId,operations}`。`canvas_edit` 可复用数组或预演计划，磁盘文件路径和 `flowchart` 需要改用对应实时入口。表内 `id` 是工程中的真实编号。默认关闭的本机「对象自动避让」不修改显式批次坐标，预留空间后用 `audit` 和实际渲染检查。

| 内容 | 本页示例 | 特殊约束 |
| --- | --- | --- |
| 文字、便签、表格、手写、脑图与流程 | [混合画板](#用一批操作生成混合画板) · [多表报告](#多表报告) | `tableFile` 只由 Python 解析。已有稳定行列键的表格保留 `bindingKeys` |
| 脑图、日历、甘特图、跨图同步 | [日历字段](#编辑日历) · [绑定](#画布任务绑定) · [两种排期](#独立甘特图与脑图排期) | 日期标注按键合并，普通日程整体替换，任务关联用 `taskLink` |
| 资源和兼容性 | [图片与文件](#构建兼容性与本地图片) · [动图与嵌套画板](#动图和文件框) | Markdown 图片由 `content.media` 绑定。CLI 不扫描正文里的路径 |
| 结构、位置和保护 | [整理和移动](#按连接关系整理流程移动脑图子树) · [主题与下游](#按-id-编辑主题与添加下游节点) · [排列](#按对象-id-对齐分布和移层) · [分组](#分组与工程锁定) | 锁定单独成批，组内编辑需直接父组 |
| 渲染和识图 | [全图、单对象与坐标换算](#让-ai-读取画布-png) · [多帧](AI-Programs.md#多时刻截图) | CLI 快照和工作台当前视口覆盖的图层不同 |

## 用一批操作生成混合画板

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

## 多表报告

用 `mgcanvas.py tools --op table` 查看字段和操作示例。新建用 `table`，Python 的 `new/apply --ops` 还可用 `tableFile` 导入 CSV 或 TSV。修改用 `cell`。批量改字后追加 `fitTableRows`，按当前列宽和换行只增高不足的行。表格可直接用二维字符串或带 `text,style` 的单元格。表头填在首行，`headerStyle` 覆盖表级样式，格内样式优先。`columnWeights` 是列宽比例，`rowHeights` 是各行最低高度，与统一的 `minRowHeight` 二选一。回执的 `height` 为实际总高度。底层保存原生表格，无新工程格式。详见[可直接运行的示例](../skills/mg-canvas-diagrams/references/reports.md)。

```powershell
$tool = "skills/mg-canvas-diagrams/examples/mgcanvas.py"
python -X utf8 $tool --repo . read 报告.mgcanvas --tables
python -X utf8 $tool --repo . audit 报告.mgcanvas --zoom 1 --gap 0
node scripts/mgcanvas.mjs audit --file 报告.mgcanvas --id issues --gap 12 --min-font-px 12
```

`read --tables` 只读工程，按表分页给出完整文字矩阵，不含资源、颜色或修订。`audit` 与实时 `canvas_audit` 复用同一检查逻辑。检查的是已保存对象，默认倍率 1，Node 无工作台字体时使用估算。`--id` 可重复（直接 Node 命令用逗号分隔），`--limit` 默认 40、最多 100，按 `nextOffset` 给 `--offset`，带 `--rev` 固定磁盘版本。改动后重新检查，不能跨修订拼接报告。桌面 CLI 用 `read --file 路径 --stdin`，输入 `{"detail":"audit","zoom":1,"minGap":12,"minFontPx":12}`。查 `disk-tools.audit` 或技能 `tools` 的 `audit` 确认支持。实时窗口见[按单元格放大](Desktop-MCP.md#长表和局部复查)。

## 编辑日历

只含普通日历时引擎选文档版本 11，新增日期标注会升至 12。点日期编辑和缩放预览在工作台进行。磁盘批次和实时 `canvas_edit` 可用已有的 `create` 和 `update`。磁盘先用 `inspect 文件 --kind calendar` 找到 ID，再用 `inspect 文件 --id 对象ID` 读完整对象。实时用 `canvas_read` 的 `detail:"context",kind:"calendar"` 定位，再按 `detail:"full",ids:["schedule"]` 读取。更新 `fields.entries` 时合并保留所有月份的其他日期，清空某天时删除该日期键。只翻月就只改 `fields.month`。参见[工程字段](Project-Format.md#对象写法)。

日程清单的勾选和颜色以行首文字保存，如 `✓ 🔵 核对名单`。改期时带着标记移动整行，合并两天的结果后用一次 `update` 写回完整的 `entries`。日期跳转、清单按钮、跨月搜索和编辑草稿仅在工作台使用。

**只改日期标注**　磁盘和实时工具都可提交 `{"op":"update","id":"schedule","fields":{"holidays":{"2026-12-09":"读书节","2027-01-01":"","2026-10-01":null}}}`。`holidays` 按日期合并。这里把 12 月 9 日标为读书节，清空 2027 年 1 月 1 日和 2026 年 10 月 1 日的标注。标注限单行 32 个 UTF-16 代码单元。更新时用空字符串或 `null` 清空标注。无需传 `entries`，所有日程和其他日期的标注保留。

```json
[
  {"op":"create","value":{"id":"schedule","kind":"calendar","at":{"x":0,"y":0},"width":840,"height":620,"rotation":0,"month":"2026-12","weekStart":1,"weekends":true,"lines":2,"accent":"#ff6000","entries":{"2026-12-09":"取样书\n确认场地"}}}
]
```

用 `read 文件 --calendar 日历ID [--month YYYY-MM]` 可分日查看三类内容。`days[].entries` 是当日普通文字，`holiday` 是当天标注，`tasks` 用独立日程键。仅按任务开始日筛选，按日期分页。写之前另用 `inspect 文件 --id 日历ID` 读取最新原件及修订。含原生任务关系的文档使用 v13。

## 画布任务绑定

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

## 独立甘特图与脑图排期

甘特图共用一套界面，按任务来源选择创建方式。自带项目任务用 `create` 和 `value.kind:"gantt"`，单行编辑用 `ganttTask`，跨图绑定用 `taskLink`。全板任务用 `op:"control"` 和 `config.kind:"gantt"`，编辑时更新对应的原主题或独立任务。省略 `target` 和 `aliases` 时，图表跟随全板可见任务。见[任务和甘特图示例](../skills/mg-canvas-diagrams/examples/components.json)和[编辑排期](Interaction-Guide.md#甘特图)。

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

## 构建、兼容性与本地图片

`mgcanvas.exe --version` 返回版本号和 `buildId`。`buildId` 是当前 CLI 可执行文件的 SHA-256，带 `sha256.` 前缀。比较构建时使用这个字段。`disk-tools` 的 `project` 列出该构建可读取的工程格式、文档版本和已公布的功能标识，同时列出磁盘编辑操作及 PNG 选项能力。

`verify --file PATH` 成功时返回工程的 `requirements`。其中 `schemaVersion` 是文档版本，`features` 包含工程用到的功能。例如元素备注项返回 `elementNotes`、总数和最多 100 个备注路径。遇到文档校验错误时，`path` 指向第一条问题，`issues` 包含最多 100 条对象字段路径和原因，`issueCount` 是问题总数。错误 `objects.issue-01.note` 指向该对象的备注，`objects.issue-01.notePreview` 指向该对象上的不受支持字段。交付时可结合需求和目标构建能力排查，再用目标构建验证实际文件。

[Markdown 文档卡示例](../skills/mg-canvas-diagrams/examples/field-note.mgcanvas)可在 `content.media` 中引用多份工程资源，`label` 保存原 Markdown。修改既有卡片时保留路径与 assetId 映射。解析拖入文件、从同目录或 Obsidian 库收集附件属于界面导入能力，磁盘命令和实时 MCP 不会主动读取正文中的本地路径。

磁盘 `apply` 支持 `addImageFile`。图片路径用绝对路径或相对于 CLI 运行目录的路径，`value` 使用普通原生 `image` 或图片节点 `shape` 的完整字段，`assetId` 在操作和对象中一致。把下面的操作和读取到的 `baseRevision`、新的 `operationId` 放进同一个批次。需要还原遮挡顺序时，可在同批最后添加 `order` 操作。

```json
{"op":"addImageFile","path":"素材/登录页.png","assetId":"login-photo","value":{"id":"login-image","kind":"image","assetId":"login-photo","at":{"x":40,"y":80},"width":320,"height":568,"rotation":0}}
```

批次 JSON 只传路径和对象数据，图片字节由 CLI 本地读取。每张图片最多 8 MiB，工程资源总额最多 48 MiB，批次参数仍受 1 MiB 限制。CLI 按图片内容识别格式并内嵌原始字节。所有操作校验完成后才保存。图片缺失、内容无效或修订冲突时，工程保留原有数据。

PDF、PSD、AI 和办公文件使用 `attachment` 保留原件。`addImageFile` 只导入画布支持的图片。工作台按附件名和尺寸生成[文件框预览](Editing.md#文件框预览)，滚动位置不写入工程。在工作台滚动后，可通过实时 `canvas_media` 查当前页，`canvas_snapshot` 看实际画面。CLI 静态 PNG 显示附件标识，读取原件可用 `mgcanvas.py read 画板.mgcanvas --asset 资源ID --out 新路径`。

## 动图和文件框

用 `addAttachmentFile` 嵌入 `.mgcanvas` 工程时保留扩展名。工作台把它当作只读预览，支持逐层浏览子画板。外层只记录一个附件对象和原文件字节，`canvas_read` 不展开内部对象，`canvas_media` 报告外层文件框的 `previewFormat:"mgcanvas"` 和加载状态。需要查看子工程结构时可用 `read --asset` 提取原件后单独读取。

`addImageFile` 直接读 GIF、动态 WebP 或动态 AVIF 的原始文件。`verify` 的 `animatedAssetIds` 根据资源内容返回多帧资源 ID，单帧 GIF 不在列表中。实时 `canvas_read` 的 `detail:"context"` 可通过带图对象的 `animated` 查询。播放、暂停、从头播放属于工作台会话，PNG 仅显示首帧。

磁盘 `addAttachmentFile` 直接读文件，`value` 写对象 ID、`kind:"attachment"`、同一个 `assetId` 和位置。缺省 `name` 使用路径的文件名。默认按原扩展名与内容是否为空选尺寸，自定义时可显式给出 `width,height,rotation`。图片与附件共享 48 MiB 限额。实时 `canvas_edit` 和授权网页不接收本地路径，可用 `addImage` 或 `addAttachment`，用不带前缀的 `base64` 替换 `path`，附件须给出 `value.name`。Windows 参数上限 1 MiB 包含编码后的数据和其余参数。

```json
[{"op":"addAttachmentFile","path":"素材/交付说明.pdf","assetId":"pdf-original","value":{"kind":"attachment","id":"instructions","assetId":"pdf-original","at":{"x":420,"y":80}}}]
```

`inspect 文件 --kind attachment` 返回文件名、尺寸和预览条件。`previewFormat` 根据扩展名选择阅读器，`previewFrame:true` 表示支持该格式且文件框达到 228 × 174。多页正文需等工作台解码，再用标题栏箭头翻页。Excel 表格可通过底部标签切换工作表。旧紧凑框可用 `update` 加大尺寸。[素材与分组示例](../skills/mg-canvas-diagrams/examples/media-ops.json)使用运行目录下的 `demo.gif` 和 `清单.csv`，可把路径换成实际原件。[建图、回读、锁定和验收](../skills/mg-canvas-diagrams/references/media-groups.md)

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

在 HTML 会话中演练时，先将同一示例工程另复制一份，用[授权页的 `serve` 命令](AI-Sessions.md#在打开的-html-中编辑)启动并打开授权页。将 `$target` 设为 `@('--session', $session)`，重新执行从 `$state` 开始的命令即可。一次撤销恢复两项，保存后重开可查看新层级。打开 `capabilities` 的 `operationDetails` 可读取相同约束。

## 按 ID 编辑主题与添加下游节点

磁盘与会话使用相同的五个操作。下表中的 `id` 指脑图或源流程节点。新 ID 可使用 1–128 位字母、数字、下划线、点、冒号或连字符，首位为字母或数字，并排除原型保留名。新主题 ID 需在该脑图内可用，下游节点和线 ID 需在画板的对象、资源、流程组中可用且彼此不同。省略新 ID 时可从成功响应读取分配值。

| 操作 | 参数 | 页面行为和实际返回值 |
| --- | --- | --- |
| `addTopic` | `id, topicId, relation`，可选 `newId, text` | `child` 加为末个子主题，`sibling` 紧随参照主题，两种操作都会展开父主题。根不能添加同级。根级子主题沿用 UI 侧别规则。空文字采用“新主题”，输入按页面规则处理换行和 800 个 UTF-16 单元的字素边界。返回新 `topicId`、`parentId`、从零开始的 `position`、实际文字和显示侧别 |
| `deleteTopic` | `id, topicId` | 按根至叶的树序返回 `removedIds` 及保留的 `parentId`，折叠的后代也会删除。根主题、未知主题、锁定或隐藏的脑图会拒绝。删除范围可在提交前用 `inspect --map` 核对，`baseRevision` 保护核对后的版本。与页面“删除此分支”相同，指定分支后直接执行 |
| `setMapLayout` | `id, layout` | `left` 向左、`right` 向右、`balanced` 双向、`tree` 树形图、`logic` 逻辑图、`org` 组织结构图、`bracket` 括号图、`tree-table` 树型表格、`grid` 网格、`fishbone` 鱼骨图、`timeline` [时间轴](Editing.md#时间轴与排期管理)。行列对照请用独立 `table`。前三种可选传 `density`（`compact`、`default`、`loose`），省略保留档位。保留各分支已有的侧别偏好。返回 `layout, changed` 及指定的 `density` |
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

已有授权页面时可运行 `node scripts/mgcanvas.mjs png --session $session --out "$out\session.png"`。全图采用文档图层顺序。`--id` 单独绘制一个对象，连线照常解析两端锚点，脑图遵守保存的折叠状态。命令行 PNG 复用工作台的 Canvas2D 绘制、中文字体和图片解码，默认使用浅色点阵背景（`#F5F5F6`），像素比固定为 1。需要改背景、精确指定宽高或分块生成超大图时使用[工作台导出](Editing.md#导出画板为-png)。默认 `--scale auto` 保留 24 像素边距，以至多每世界单位 1 像素缩放到 1600 × 1200 以内。固定缩放可用 `0.05` 至 `8`。单边上限 4096 像素，总面积上限 8,388,608 像素，范围内解码后的图片共用 3000 万像素预算。超过限制时可用自动缩放或单对象模式。空文档生成 256 × 192 的背景图。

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

## 操作覆盖

直接调用 `node scripts/mgcanvas.mjs inspect --file 文件` 默认返回完整文档，包括模型版本、图层顺序、全部对象、资源元数据、分组和已保存的锁定。`--kind connector` 可查看端点绑定和世界坐标拐点。`--map` 返回有序主题行，包含父 ID、深度及折叠主题的后代。导出工程包含原始图片字节。`capabilities` 列出每个操作接受的字段。

磁盘批次和实时 `canvas_edit` 都可用 `update` 修改连线的 `fields.from` 或 `fields.to`。例如 `{"kind":"anchor","objectId":"photo","relative":{"x":0.3,"y":0}}` 绑定到图片上边缘宽度的 30% 处。沿另一条连线绑定用 `along`。路径和笔迹用相对 `at` 的偏移量，详见[工程端点格式](Project-Format.md)。鼠标和触屏的边缘吸附由界面处理，脚本直接指定落点。

| 分类 | 页面上可完成的工作 | CLI 的实际覆盖 |
| --- | --- | --- |
| 直接 CLI | 创建、读写、预览、保存和导出工程；编辑图层、图片、文字、自由形状、采样笔迹、矢量路径、流程节点和连接线 | `new/inspect/apply/save/export/preview/png/pack/verify`；`create/update/remove/addImage/addAttachment/order/groupObjects/ungroup/transformGroup/groups/setLocked/setGroupLocked/theme` 接受模型字段。端点、线型、拐点、顶点、笔压和曲柄均可读写。会话有 `undo/redo` |
| 直接 CLI | 增删、移动、折叠或完成脑图主题，调整文字、外观、整图方向与分支侧别，添加下游流程节点和整理流程 | `addTopic/deleteTopic/moveTopic/topic/setTopicCompletion/setMapLayout/setBranchSide`、`addDownstream/layoutFlow`。节点、连接和主题产生于同一文档事务 |
| 直接 CLI | 日历、独立甘特图、跨图排期 | `create/update` 建图和改字段，`ganttTask` 改行，`taskLink` 绑定、完成或解绑。见[排期方法](../skills/mg-canvas-diagrams/references/gantt.md) |
| 直接 CLI | 图文文档、表格、素材、变量与脚本 | `card`、`table/cell/fitTableRows`、`defineComponent/insertComponent`。控件脚本用 `previewScript`，JS / TS 用 `previewAutomation`。详见[程序与验收](AI-Programs.md) |
| 直接 CLI | 六向对齐、匹配宽高、排成行列、横纵等距分布、置顶置底和升降一层 | `arrange` 按 ID 复用页面几何和选层规则。可在一个批次中排列多组对象 |
| 组合 CLI | 复制粘贴后的文档结果、跨画板复制、连同图片复制对象或分支、移动多选、删除节点时保留相连线 | 用 `inspect` 或 `export` 读取对象、树及原资源，分配新 ID 并重映射引用，按需组合创建、图片导入、分组、重绑或脱离端点和整数几何更新 |
| 直接 CLI | 查看选择和阻塞原因，显式锁定、解锁、隐藏或显示指定层；按文档或对象输出静态图 | `edit-state/set-layer` 和 `png`。状态只含已提交数据或会话元信息，PNG 提供世界到像素的映射 |
| 页面工具 | 读取当前选区、按 ID 定位或者适配视口并取得 CSS 字号 | `canvas_read`、`canvas_view` 配合 `canvas_snapshot`、`canvas_media`、`canvas_audit`、`canvas_plan` 进行页面验收和预演 |
| 仅 UI | 设置当前选区、框选判定、按 Tab 创建流程节点的方向，提交或取消页面正在输入的草稿，拖动吸附、网格对齐、局部存储副本恢复 | 活动草稿由页面用户处理。脚本指定的坐标不受画布背景或吸附设置影响 |
| 明确不适用 | 实体笔压采集、系统输入法合成、系统剪贴板授权、文件选择器及指针轨迹；跨独立进程恢复磁盘编辑的撤销栈 | 这些依赖设备、浏览器或内存会话。对已有采样、文本、剪贴结果的文档编辑可用以上直接或组合命令完成。页面的原生分支拖放限于同一张脑图；跨图转移可用两棵树的原子更新表达 |

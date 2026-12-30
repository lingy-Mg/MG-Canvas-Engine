# Windows 工作台连接与交付

## 找到并确认目标

图个明白（Map It Out）的 Windows 安装包从 0.2.0 起附带桌面 CLI。先查 PATH，再从当前用户的安装记录查实际目录。0.2.17 起使用双语产品名，旧版使用 MG Canvas。也可从开始菜单快捷方式定位同目录的 CLI。[Windows 发行页](https://github.com/lingy-Mg/MG-Canvas-Engine/releases)

```powershell
$found = Get-Command mgcanvas.exe -CommandType Application -ErrorAction SilentlyContinue
$mg = if ($found) { $found.Source } else {
  foreach ($name in '图个明白 · Map It Out', 'MG Canvas') {
    $entry = Get-ItemProperty "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\$name" -ErrorAction SilentlyContinue
    if ($entry.InstallLocation) { Join-Path $entry.InstallLocation.Trim('"') 'mgcanvas.exe'; break }
  }
}
if (!$mg -or !(Test-Path -LiteralPath $mg -PathType Leaf)) { throw 'Locate the installed mgcanvas.exe first.' }
& $mg --version
& $mg --help
```

仅当用户要求实时工作台编辑时查询 `& $mg tools`。CLI 与工作台需在同一 Windows 用户和登录会话。`NO_WINDOW` 时按需打开工作台，`NOT_READY` 时稍等并重试读取。核对 `& $mg read | ConvertFrom-Json` 返回的 `board.id/title/objectCount`、`revision`、`selection` 和已知对象。未指定目标时实时工具使用最近活动的工作台，多个窗口优先按画板 ID 定位。切换窗口或打开文件后重新核对。对无版本参数的视口和导出操作，在操作前后检查是否仍是目标。

用户要求打开明确指定的工程时，可在工作台已运行的情况下使用 `& $mg open $projectPath`，或从资源管理器打开关联文件。新版会聚焦已打开的同一工程，不同工程默认开新窗口，也可按用户设置复用当前窗口。打开会影响焦点。已有画板的草稿和保存由工作台管理。需要独立副本时使用 `export`，后台新建使用[磁盘工具](project.md)的 `new`。

## 多画板后台操作

Windows 工具目录有 `canvas_boards` 时，先用 `& $mg boards` 或 `canvas_boards {}`。每条记录含 `boardId`、`sessionId`、`title`、`revision`。按已知画板 ID 和打开会话锁定目标。两个窗口的文件名、标题甚至画板 ID 都可能相同。多份副本必须区分会话。

- CLI 用 `& $mg read --board $id --session $session`，编辑或等待用 `& $mg call canvas_TOOL --board $id --session $session --stdin`。每个请求都沿用同一对值。
- MCP 在工具参数顶层加 `boardId` 和 `sessionId`。指向目标的 `canvas_wait` 还需要 `baseRevision`，`timeoutMs` 为 1–10000，默认 5000。收到 `changed` 后重读必要的控件，`timeout` 可续等。只观察写入文档的交互，不能把修订变化当确认。
- 不抢焦点、不还原窗口。窗口关闭、文件换板、ID 冲突或会话失效时重新核实。未指定目标的命令、`export` 与 `png --active` 仍面向活动窗口。旧版缺少这些工具时不要尝试切换用户窗口。

## CLI 与 MCP

| 入口 | 调用 |
| --- | --- |
| 桌面 CLI | `tools` 列出实时输入 Schema；`read` 等价于 `call canvas_read`；`call canvas_TOOL --args-file PATH` 接收一个 UTF-8 JSON 对象，省略参数即 `{}`；`--stdin` 或 `--args-file -` 可接收 UTF-8 字节，写完即关闭输入流。 |
| 桌面项目与图片 | `open PATH`、`export --out PATH`、`png (--active 或 --file PATH) --out PATH [--id ID] [--scale auto 或数值]`。CLI 在标准输出返回一行 JSON，通过 `ok` 与退出码检查。 |
| 桌面 MCP stdio | 客户端配置 `mcpServers.mgcanvas.command` 为安装的 CLI 绝对路径，`args` 为 `["mcp"]`。客户端完成 MCP 初始化并用 `tools/list`、`tools/call`，后者的参数为 `{"name":"canvas_read","arguments":{"limit":1}}`。读工具结果 `structuredContent`，需要时可解析 `content` 的 JSON 文本。工具失败可见 `isError` 或 JSON-RPC `error`（桥接失败含 `error.data.code`）。 |

同一工作台尽量复用 stdio 连接和工具目录。用 `canvas_read {"detail":"status","ops":["table","cell"]}` 一次获取画板 ID、修订、阻塞、选区计数及前十个 ID 和所需操作的完整字段。`ops` 可省略，最多五项。状态读取不含对象，已有对象按 ID、`context` 或 `outline` 定位。目录里操作签名带 `?` 的字段可省略。旧版没有 `status` 时从 `{"limit":1}` 开始。

共享成员窗口返回 `readOnly:true` 时，只读取和定位。发起人恢复编辑权限后，重读画板和修订再操作。发起窗口的编辑权限不受影响。

实时检查用 `canvas_snapshot`、`canvas_media`、`canvas_audit` 和 `canvas_plan`。[设计和复查](review.md)说明如何取当前帧、检测和预演。

桌面 MCP 也提供 `canvas_read`、`canvas_edit`、`canvas_draw_flow`、`canvas_history`、`canvas_view`。先确认实际工具 Schema。支持结构编辑的版本可在 `canvas_edit` 新建脑图、增删移动主题、设置整图布局和主分支侧别，也可改节点、连线及普通表格单元格。新版 `canvas_edit` 可用 `create`、`arrange`、`layoutFlow`、`addDownstream` 以及分组、变换和锁定操作。小型资源用 `addImage`、`addAttachment` 的原始 Base64。路径导入只用于本地磁盘工具。详见[资源与分组](media-groups.md)。需要操作 `canvas_edit` 未公布的字段时，按请求使用工作台界面或在已确认的磁盘副本上处理。[磁盘工作流](project.md)

同一工程正在窗口里编辑时优先走实时工具，修改会进入工作台的撤销历史。Windows 工作台已有保存路径且符合自动写回条件时，停止编辑约 5 秒后可保存。交付前检查实际保存状态。立即保存可用 Ctrl+S，交付独立快照可用 `export`。后台 `apply` 成功即保存，在「设置 → 工程与启动」开启「监听外部文件变化」时，空闲且无未保存修改的工作台会重新载入原文件。关闭监听时需要另行核对或重开。托盘预热并不保证有可操作的窗口。有未保存修改时，工作台保留当前画板并在保存原路径时检查磁盘冲突。打开文件或切换窗口后重新核对目标，用当前入口的修订继续。

PowerShell 传递含中文的参数可先写临时 UTF-8 文件，BOM 也受支持。下面的辅助函数可直接用于命令示例。它把 CLI 输出作为普通 JSON 读取。

```powershell
function Invoke-MgTool([string]$Name, [hashtable]$Arguments) {
    $tempPath = Join-Path $env:TEMP ('mg-args-' + [guid]::NewGuid() + '.json')
    try {
        $Arguments | ConvertTo-Json -Depth 100 | Set-Content -LiteralPath $tempPath -Encoding UTF8
        $response = & $mg call $Name --args-file $tempPath
        $status = $LASTEXITCODE
        $result = $response | ConvertFrom-Json
        if ($status -ne 0 -or !$result.ok) { throw ($result | ConvertTo-Json -Depth 100 -Compress) }
        $result
    } finally { Remove-Item -LiteralPath $tempPath -ErrorAction SilentlyContinue }
}
```

## 精确读取和局部编辑

实时工作台支持 `regionRead` 时可用 `idPrefix` 过滤 ID（区分大小写，不搜索标签），也能与 `sectionId` 一起用。这两种筛选和 `bounds` 不返回全局选区或屏幕文字测量。

大板优先按已知 ID 取详情。状态有 `regionRead:true` 时，实时 `canvas_read {"sectionId":"frame","detail":"bounds","limit":20}` 按框内可见对象分页，只列 ID 与边界。按需换成 `summary` 或 `full`。不包含框自身、标题区、跨边及隐藏对象，不与 `ids`、选区或视口合用。避让可单独用 `detail:"bounds"`。同一修订续页，用 `nextOffset` 作下次的 `offset`。实时 `canvas_plan.ids` 可包括本批 `create` 或 `control` 将建的对象。

要总览当前窗口，使用 `canvas_read {"detail":"outline"}`。点名某支时加 `map` 和 `branch`，准备编辑时加 `includeIds:true`。确认返回的画板和修订后再写入。旧工作台的 Schema 若缺少 `outline`，可导出已确认修订的临时快照并用[磁盘工具](project.md)读分支。实时编辑以目标窗口当前修订为准。

支持 `detail:"context"` 的版本返回 `mgcanvas-context/1`，可通过 `ids`、`kind`、`query` 搜索正文、主题（含折叠分支）和普通表格单元格。主题条目 `id` 是脑图 ID，`topicId` 是主题 ID，并带 `parentId`、`depth` 和从零开始的 `position`；单元格 `row`、`col` 也从零开始。带 `textTruncated` 的条目是摘录，完整对象用 `detail:"full"` 加 `ids` 读取，数据在 `objects[].object` 中，每页最多 10 个。继续翻页时保留原查询，传入 `nextOffset` 与上一页 `revision` 作为 `baseRevision`。

```powershell
$page = Invoke-MgTool canvas_read @{ detail='context'; kind='topic'; query='门口屏幕' }
$hits = @($page.entries | Where-Object { $_.text -eq '门口屏幕' })
if ($hits.Count -ne 1 -or $null -ne $page.nextOffset) { throw 'Refine the query to a unique topic.' }
$hit = $hits[0]
$edit = @{ op='topic'; id=$hit.id; topicId=$hit.topicId; fields=@{ text='门厅看板' } }
if ($hit.group) { $edit.group = $hit.group }
Invoke-MgTool canvas_edit @{
  baseRevision = $page.revision
  operationId = [guid]::NewGuid().ToString()
  operations = @($edit)
}
```

新版 `topic.fields` 接受 `text`、`collapsed`、`date`（YYYY-MM-DD）和 `note`（非空，最多 4000 个 UTF-16 代码单元）。当 Schema 允许 `null` 时可清除日期或备注，`appearance` 和 `branchStructure` 需先合并原值，再按整个字段写回。用 `setTopicCompletion` 完成或重开一支。普通表格单元格用 `{"op":"cell","id":"table-id","row":1,"col":0,"text":"确认"}`，保留原样式。`canvas_view` 的 `fit` 可传 `ids` 适配目标，`locate` 传 `ids` 后保持倍率并居中，`measureIds` 只测重点对象的 CSS 字号。

实时工具公布 `card` 时，可将[示例中的卡片操作](../examples/review-ops.json)放进 `canvas_edit.operations`。同批的 `edge` 可以直接引用新卡片的 ID。先确认空位和 ID 未占用。工作台的「复制为 SVG」「导出选区」是界面操作，CLI 的 `png --region` 会画出矩形范围内的其他可见内容，不能代替只导出选中对象。

## 并发与重试

- `canvas_edit`、`canvas_draw_flow` 和 `canvas_history` 是有版本检查的原子写入，共用桌面撤销历史。一次成功的批次至多产生一个撤销步骤。对已有图层的补改使用确切 ID，组内操作附上读取返回的 `group`。锁定、隐藏或未完成的交互有阻塞时先保留现场。
- `BUSY` 后用 `canvas_read` 查 `blockingReasons`，让前台用户提交或取消手中的草稿，或等待项目操作结束；不要用按键替用户清理草稿。`STALE` 说明观察基线已变，从目标窗口重读并复核意图。若仍需提交，用新读取版本和新 ID 组一个新请求。`ID_CONFLICT` 表示原 ID 已用于不同内容，先调查原请求。`operationIndex` 从零开始。
- 超时或退出码 5（`UNKNOWN_OUTCOME`）时先重读目标和版本，确认结果和窗口。需要取回同一次结果时，仅向原窗口和同一打开会话重发同名工具及完整原参数，包括旧的 `baseRevision` 和 `operationId`。`appliedRevision` 是首次应用版本，重放的 `revision` 是当时的当前版本，`replayed` 表明回执来自重放。会话切换、重开或目标不明时停止重发并核对当前状态。对 UI 粘贴，先在版面、选区和重读中查找实际新对象再决定是否重做。

## 无头渲染磁盘工程

已创建或保存的 `.mgcanvas` 可以直接渲染。`png --file` 在 CLI 进程中使用隐藏且不激活的 WebView2 渲染器，无需启动桌面工作台。用完整 PNG 检查布局，用 `--id` 和 `--scale` 补拍关键对象。PowerShell 中直接调用 CLI。由 GUI 或 Python 启动而没有现成控制台时，可用 Windows 的 `CREATE_NO_WINDOW` 运行 CLI，避免弹出控制台窗口。

```powershell
$project = 'C:\Boards\会议室预约.mgcanvas'
$out = Join-Path $env:TEMP ('mg-render-' + [guid]::NewGuid() + '.png')
$result = & $mg png --file $project --out $out | ConvertFrom-Json
if (!$result.ok) { throw ($result | ConvertTo-Json -Compress) }
$result
```

仅在需要测试窗口交互时使用桌面工作台。独立 `MGCANVAS_INSTANCE` 可隔离工程会话，同一 Windows 桌面中的可见窗口仍可能获得焦点。

## 交付与复查工作台快照

用一个已经存在的输出目录，每次选尚不存在的文件名。以下三条命令可分别按需执行。

```powershell
$outDir = Join-Path $env:TEMP ('mg-export-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $outDir | Out-Null
$project = Join-Path $outDir 'board.mgcanvas'
$export = & $mg export --out $project | ConvertFrom-Json
$activePng = & $mg png --active --out (Join-Path $outDir 'active.png') | ConvertFrom-Json
$filePng = & $mg png --file $project --out (Join-Path $outDir 'file.png') | ConvertFrom-Json
$export, $activePng, $filePng
```

`export` 和 `png --active` 取已提交快照并返回 `revision`，应分别核对是否对应准备交付的版本。`png --file` 从指定磁盘文件渲染，可在桌面关闭后运行，依赖 Windows WebView2。省略 `--id` 就渲染全图，指定一个实际对象 ID 可拍单个对象（整棵脑图也是一个对象）。PNG 默认自动缩放，可选固定倍率 `0.05` 至 `8`。检查 `ok`、实际文件、`path`、`bytes`、`sha256` 和 PNG 的宽高。全图 PNG 的自动缩放可能使标签很小，可另用桌面局部适配检查入口与分支。需试重开时在明确的独立窗口打开副本并读回关键对象。

| 用途 | 交付方式 |
| --- | --- |
| 继续修改或交接素材 | `.mgcanvas` 保留对象、图层、备注、日期、样式、绑定端点和内嵌资源。先 `verify`，再按任务重读关键字段。 |
| 离线阅读 | 工作台「文件 → 导出」可生成能平移缩放的只读 HTML。动图只保留静态画面，附件显示标识。原件仍需工程。 |
| 看全图与局部 | Windows「文件 → 导出 → 导出画板为 PNG」可选 100%–400%，或用 CLI 后台导出。大图可用多份局部图补充总览。Windows 工作台的整板导出使用可见图层。 |
| 让人或 AI 阅读内容 | 空白处右键「复制整张画布为 Markdown」，或 Windows「文件 → 导出 → 导出为 Markdown」。包含折叠主题、流程组、表格和隐藏图层内容。文件导出会嵌入图片和绘制预览。只需一支时，优先从大纲复制所选分支或用磁盘 `read --map … --branch …`。 |
| 在报告或演示中放一张脑图 | 在 Windows 选定目标脑图，进「文件 → 导出 → 导出脑图」。SVG 保留矢量图形和文字，PDF 与 PowerPoint 分别把图放在单页和单张幻灯片，遵循当前折叠状态。 |

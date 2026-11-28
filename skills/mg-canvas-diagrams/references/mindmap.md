# 创建与补改原生脑图

桌面 `canvas_edit` 可更新已存在的 `mindmap` 原生对象及其 `topics`，创建脑图走桌面 UI 或原生工程。`node` 产生流程形状。`addTopic`、`deleteTopic`、`moveTopic` 属于源码 Node CLI 的批次操作。

## 创建并选择正确的画板

**在当前画板创建空根。** 确认当前项目和空白区后，在画布点工具栏「脑图」或按 M，再点空白处放置根。结束本次前台编辑后执行 `canvas_read`（`kind:'mindmap'` 或 `scope:'selection'`），从结果取得实际 ID，再用 `ids` 和 `detail:'full'` 重读。可以在界面选主题后用 Tab 新增子主题、Enter 新增同级、F2 改名。也可以从 CLI 用一次 `update` 写入完整主题树。

**在现有画板一次贴入整棵树。** [示例工程](../examples/native-map.mgcanvas)只含一张原生脑图，也可作为可修改的剪贴板片段。若环境有系统剪贴板和真实桌面操作能力，确认前台空闲并允许使用剪贴板后执行以下命令（会替换系统剪贴板）。在目标窗口把画布置于选择模式，聚焦画布空白区域，将鼠标指向预留空位，实际按 Ctrl+V。粘贴以最近的画布指针位置为中心，缺失时使用视口中心。也可以在独立窗口打开示例副本，从图层列表选整张脑图并 Ctrl+C，再回目标画板粘贴。

```powershell
$skill = 'C:\path\to\mg-canvas-diagrams'
$seed = Join-Path $skill 'examples\native-map.mgcanvas'
$json = Get-Content -LiteralPath $seed -Raw -Encoding UTF8
Set-Clipboard -Value ("MG-CANVAS-CLIPBOARD/1`n" + $json)
```

粘贴会为对象和所有主题分配新 ID。核对目标 `board.id` 和新版本，用 `scope:'selection'`、`kind:'mindmap'`、`detail:'full'` 找到粘贴结果，检查根文字与分支；有歧义就用对象边界和前后 ID 差集确认。需要精调位置可用 `update` 的 `fields.origin:{x,y}`。

**用完整种子开始新工程。** 适合只有 CLI 的代理。先按[连接说明](desktop.md#找到并确认目标)定位明确可用的独立工作台窗口，从这里打开种子副本。副本含真实根、三个分支和原生布局；`rootId` 对应根，每个 `childIds` 管辖该主题的子主题。可先编辑副本 JSON 来定义新工程，编码用 UTF-8。若选错窗口，`open` 仍会要求处理其未保存内容。在需要保留当前画布时优先走 UI 或剪贴板路径。

```powershell
$skill = 'C:\path\to\mg-canvas-diagrams'
$seed = Join-Path $skill 'examples\native-map.mgcanvas'
$copy = Join-Path $env:TEMP ('mg-map-' + [guid]::NewGuid() + '.mgcanvas')
Copy-Item -LiteralPath $seed -Destination $copy
$opened = & $mg open $copy | ConvertFrom-Json
if (!$opened.ok) { throw ($opened | ConvertTo-Json -Compress) }
```

## 无法操作界面时，在独立副本追加

已有工程缺原生脑图，且代理只能使用 CLI 时，可在导出的快照副本追加示例树。先按[连接说明](desktop.md#找到并确认目标)使用 `canvas_read` 核对目标、`busy` 和对象边界，选择空区。`--x`、`--y` 对应根的世界坐标，左右分支需要额外的空间。辅助脚本需要 Python 3 标准库。

```powershell
$expected = & $mg read | ConvertFrom-Json
if (!$expected.ok -or $expected.busy) { throw ($expected | ConvertTo-Json -Compress) }
$expected.board
$expected.revision
```

确认窗口后执行，按空区修改 `--x` 和 `--y`。

```powershell
$skill = 'C:\path\to\mg-canvas-diagrams'
$outDir = Join-Path $env:TEMP ('mg-map-copy-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $outDir | Out-Null
$snapshot = Join-Path $outDir 'snapshot.mgcanvas'
$copy = Join-Path $outDir 'with-map.mgcanvas'
$export = & $mg export --out $snapshot | ConvertFrom-Json
if (!$export.ok -or $export.revision -cne $expected.revision) { throw 'Export did not capture the confirmed revision.' }
$appended = python -X utf8 "$skill\examples\append-map-copy.py" --source $snapshot --out $copy --id 'mind-delivery-new' --x 900 --y 160 | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or !$appended.mapId) { throw 'Could not append the native map.' }
$png = & $mg png --file $copy --out (Join-Path $outDir 'with-map.png') | ConvertFrom-Json
if (!$png.ok) { throw ($png | ConvertTo-Json -Compress) }
$appended, $png
```

脚本只在新文件的 `document.objects` 和 `document.order` 中追加一个脑图，保留原对象、主题、分组、图片和包级元数据。可用 `--id` 指定空闲 ID，省略时随机分配。源快照仍可交付或核对，输出若已存在就停止。这个独立 `.mgcanvas` 与打开窗口各有自己的历史。需要继续用界面或 CLI 编辑副本时，先激活明确的独立工作台窗口，再打开副本并重新核对修订与对象；副本沿用源 `board.id`，可同时核对新脑图 ID 和窗口标题。大图可用 `png --file ... --id $appended.mapId` 补拍脑图。

## 运行分支编辑示例

载入示例树后运行。对种子副本，`$mapId` 是 `mind-delivery`；对粘贴结果，用重读得到的 ID；对已打开的追加副本，用 `$appended.mapId`，并在当前窗口重读核对。脚本会校验根、分支、保护状态和版本，输出导出的工程及两份 PNG。

```powershell
$state = & $mg read | ConvertFrom-Json
if (!$state.ok -or $state.busy) { throw ($state | ConvertTo-Json -Compress) }
$state.board
$state.revision
```

确认窗口后执行。省略 `-OutputDir` 时输出在一个新临时目录。

```powershell
# 用粘贴结果运行时，把下一行的 ID 换为现场读取到的实际 ID。
$mapId = 'mind-delivery'
& "$skill\examples\edit-native-map.ps1" -Cli $mg -BoardId $state.board.id -ExpectedRevision $state.revision -MapId $mapId
```

脚本从 `detail:'full'` 读取整张树，保留原 `rootId`、原有主题 ID、样式和非目标分支。在真实父节点下新增「准备演示稿」，将「安排评审」改为「准备交付评审」，删除「旧版清单」叶子并解除其父引用。`fields.topics` 是浅替换字段，必须提交整张主题表。主题键与其 `id` 一致；除根外每个主题有且只有一个父级，所有主题都应从根可达，不能成环。移动分支时同时更新旧父、新父的 `childIds`；删除分支时去掉父引用和该子树所有后代；同级顺序由 `childIds` 决定。重读检查根 ID、父子关系、删除结果与实际布局。`fit` 或 `locate` 可用整图 ID；要定位具体主题，可以从桌面图层面板的主题树搜索。

布局用 `left`、`right` 或 `balanced`，一级分支可用 `side` 换侧。交付前检查折叠状态、分支的语义分组和标签对比，必要时调整根的位置或整图间距。用导出的工程重开，选主题继续增删，可验证交付保留原生编辑能力。

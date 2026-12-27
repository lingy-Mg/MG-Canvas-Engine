# 创建与补改原生脑图

主题上的 `image` 引用工程内的图片。修改或复制时保留原件、尺寸和显示设置。`only:true` 仅隐藏标题和外框，原文仍在。工作台中可单选主题后粘贴图片，拖图片的角等比缩放，双击查看原图。流程节点在 `assetId` 和 `imageSettings` 中保存图片与设置。

阅读已有脑图时，先按[磁盘读取示例](project.md#先读目录再展开分支)取目标图的一层大纲或所问分支。纯文字需求可直接用这份 Markdown 回答。要判断左右分支、日期、表格内容或节点外观，再读取相关字段或局部渲染图。

新脑图默认用[磁盘工具](project.md)从 Markdown 创建原生主题树。现有窗口支持 `mindmap` 操作时，可在 `canvas_edit` 提供新 `id`、空区的整数 `x`、`y` 与 `markdown`。局部修改用 `topic`、`addTopic`、`deleteTopic` 或 `moveTopic`，布局和侧别用 `setMapLayout`、`setBranchSide`。公开范围以当前磁盘操作目录或实时工具 Schema 为准。[种子示例](#创建并选择正确的画板)可用于不支持结构操作的旧版本。

## 按阅读任务排版

想想读者会拿这张图回答什么问题。哪些信息应该先看到，哪些需要同时对照，哪些留作查阅？据此安排主次和阅读顺序，尊重用户指定的形式与风格。只调整版式时保留原文和原有关系。

- **让重点容易发现。** 浏览全貌时，主线和主题之间的关系值得突出。逐项核对时，编号、原文和限定条件可能更重要。把会改变判断的条件放在所解释的内容附近。允许梳理文字时可提炼标题，保留细节及其归属。
- **让相关内容容易一起读。** 从属关系适合用分支表示。需要来回比对的内容可并排或对齐，需要追踪的步骤可形成连续的阅读路径。不同部分可以有不同的深度和密度。可选细节适合按需展开，频繁查阅或要求直接可见的内容可在画布上分组铺开。
- **让视觉差异传达含义。** 用位置、留白、字号、颜色或连线表现亲疏和主次。长文需要舒适的行宽，短标签可以更紧凑。看到拥挤或大片空白时，先看分组和阅读顺序能否改善。只要关系清楚，布局可以不对称。

读者还需要追踪跨模块的调用、状态或异常时，按[复合图的组织方法](flow.md#在无限画布上组织复合图)把相关分支接到流程或依赖图。保留用户要求的主题树，让父子关系和业务先后各自清楚。

## 选择方向与安排阅读顺序

在支持 `density` 的磁盘批次和实时工具中，`mindmap` 与 `setMapLayout` 可为 `left`、`right`、`balanced` 选择 `compact`（紧凑）、`default`（默认）或 `loose`（宽松）。例如 `{"op":"setMapLayout","id":"map","layout":"balanced","density":"compact"}`。只改密度时沿用读到的 `layout`。只切换方向时省略 `density`，原档位和各档间距会保留。

- **右向 `layout: "right"`。** 适合分支较少、按阶段推进或有明显前后依赖的主题。一级分支集中在根节点右侧，按时间、依赖或用户大纲从上到下排列。若整张画板需要把几棵图依次阅读，也按同一阅读顺序安排各图的位置。
- **双向 `layout: "balanced"`。** 适合围绕核心主题的总览。可用一级分支的 `side: "left"` 或 `"right"` 让相关内容在同侧连续阅读。用户已指定方向或阅读顺序时按其要求布置。
- **写入前排顺序。** 根的 `childIds` 经过左右分组后，分别决定每侧的从上到下顺序，子主题的 `childIds` 同样决定同级的上下次序。双向布局在没有 `side` 时会按索引交替分配，交付时应使用有明确语义的侧别。评估左右空间时看展开后的子树高度、标签换行和宽度，分支数量只作参考。
- **长标题排版。** 同一父主题右侧的子节点按左边缘对齐，左侧的按右边缘对齐。自动尺寸按 22 个画布单位一格向上取整，整图缩放前最多宽 14 格（308 个单位），超过后会自动换行。父子层间距按半格取整，同级主题可排得更紧。保留原文，只在需要指定断行位置时写入换行符。
- **试着用图回答问题。** 用 `mgcanvas png --file` 看全图，用 `--id` 单看脑图，涉及周边对象时参照[大图与混排复查](review.md#大图与混排复查)。从读者的起点找到一条具体信息，看看哪里会读错、丢失上下文或反复平移。若使用折叠，可在临时副本中展开较密的分支，检查文字和周边对象。调整后重看，用 `read 文件 --map 图名 --depth all` 核对完整大纲和内容归属。

## 选用结构布局

内容有更明确的组织方式时，按其信息关系选择结构。先确定根和分支的含义，再用列表原顺序或日期校对实际阅读方向。整图可用标准 `left`、`right`、`balanced` 或下表的 `layout`。下表设置写在 `structureOptions` 中，省略时由引擎采用默认值。

| `layout` | 适用内容与检查 | 可用设置 |
| --- | --- | --- |
| `tree` 树形图 | 分类大纲和目录。检查缩进层级和自上而下的同级顺序。 | `treeDirection` 为 `left` 或 `right` |
| `logic` 逻辑图 | 问题分解和有层级的论证。同深度对齐，检查父子分组。 | `logicDirection` 为 `left` 或 `right` |
| `org` 组织结构图 | 汇报、职责或上下级。检查纵向层级和横向同级顺序。 | `orgDirection` 为 `down` 或 `up` |
| `bracket` 括号图 | 用括号呈现归纳、包含关系和并列例项。 | `bracketDirection` 为 `left` 或 `right` |
| `tree-table` 树型表格 | 分层任务清单和多属性记录。根主题 `structureData.columns` 写 `[{id,title}]`，行主题 `structureData.cells` 按列 ID 写文字。 | 检查列标题、行层级和文本对应 |
| `grid` 网格 | 大量并列小类或条目。检查网格顺序和列宽留白。 | `gridColumns` 为 1–12，省略为自动；`gridAlignment` 为 `left`、`center` 或 `right` |
| `fishbone` 鱼骨图 | 一个结果及多类原因。主轴两侧的枝条表达原因类别。 | `fishboneDirection` 为 `left` 或 `right` |
| `timeline` 时间轴 | 里程碑用 `date`，跨天任务再加 `endDate`。同日保留原顺序，未排期事项检查跟随关系。 | `timelineFlow` 为 `off-axis`（横向交替）、`horizontal`（横向单侧）或 `vertical`。`timelineScale` 选 `calendar`（真实间隔）或 `equal`（日期等距）。日历刻度 `timelineTicks` 选 `auto/day/week/month/quarter/year` |
| `matrix` 矩阵图 | 用相同维度横向比较多个对象。一级主题作列；根的 `structureData.rows` 写 `[{id,title}]`，单元格主题 `structureData.rowId` 与行 ID 对应。 | `matrixBorders` 为 `all` 或 `headers` |

同一图的子树需要不同结构时，在分支起点主题写 `branchStructure:{"layout":"timeline","options":{"timelineFlow":"vertical"}}`。未覆写的子树继承上层，原来的主题 ID、父子层级和顺序继续有效。确认每个分支的结构都有实际用途，再核对混排后相邻子树、同侧顺序、轴与日期、数据行列及跨对象连线。[混排工程样例](../examples/mixed-layout.mgcanvas)

**甘特图排期。** 任意脑图都能在工作台打开「甘特图」。先查 `tools --op topic` 或实时 Schema，确认支持 `task`。磁盘和实时 MCP 都可以提交 `{"op":"topic","id":"plan","topicId":"launch","fields":{"date":"2027-03-02","endDate":"2027-03-08","task":{"owner":"陈夏","progress":40,"predecessors":["review"]}}}`。负责人最长 64 个 UTF-16 代码单元。部分进度为 1 至 99 的整数，0 省略，完成或重开用 `setTopicCompletion`。分支按叶子任务汇总。

前置任务使用同图已有主题 ID，最多 100 个，不能重复或成环。后项最早在前置全部结束的次日开始。改期不会自动顺延。先单独提交 `{"op":"resolveTopicDependencies","id":"plan","preview":true}` 查看整图顺延结果，确认需要顺延后在同一修订用新的操作 ID 提交 `preview:false`。预览只约束这一项操作，同批其他编辑仍会生效。回执 `count` 是总数，`changes` 最多列出前 100 项，`truncated` 提醒是否截断。先读回 `task` 合并再写，字段整体替换。用 `task:null` 清除负责人、部分进度和依赖。用 `read --map 图名 --tasks --ids` 核对。甘特图 SVG、CSV 导出在界面操作，CLI 的 PNG 仍按脑图布局绘制。

用磁盘 `topic.fields` 可改 `date`、`completed`、`appearance`、`branchStructure` 和 `structureData`。嵌套字段会整体替换，先用 `inspect --id` 读取原值，再合并相关列或样式。时间轴按日历日期排布，未标日期的子项跟随最近的已排期父主题，其他未排期事项在轴末端，大纲顺序沿用原主题树。矩阵单元格与树型表格行列使用 `structureData`，普通画布表格的 `cell` 操作适用于独立的 `table` 对象。界面上可从「整图属性」调整布局与配色，从「分支操作」选「子分支结构」或改日期、外观和完成状态。

后台新增里程碑可在同一批次先用 `addTopic` 指定 `newId`，再用 `topic` 对该 ID 设置 `date:"YYYY-MM-DD"`。时间段可用 `{"op":"topic","id":"plan","topicId":"launch","fields":{"date":"2027-03-02","endDate":"2027-03-08"}}`，含首尾共 7 天。先查目标工具是否支持 `endDate`。磁盘和实时工具都可用 `endDate:null` 恢复为里程碑，`date:null` 清除起止日期。编辑编组脑图时带直接父组 `group`。用 `read --tasks` 回读日期。工作台的「排期管理」支持批量平移和粘贴新增，脚本需要对各主题逐项计算日期，并放在同一批次中。

普通主题文本默认居中。整组主题按展开方向对齐，长标题达到宽度上限会换行增高。要改文字对齐，在工作台「排列 → 节点文字对齐」选择，或先读取当前主题 `appearance` 并合并 `align:"left"`、`"center"` 或 `"right"`。布局后复核一级分支留白、日期标签和跨图线位置。

## 大纲、完成状态与交付

**概要。** 当前工作台可多选同图同侧的分支主题，点「添加概要」。同父连续主题共用括号，跨分支或跳选用分段引线。磁盘批次和实时工具没有专门的概要编辑命令。检查原生对象的 `summaries` 时保留来源 `topicIds`，不要复制来源或改写原有父子关系来模拟概要。含概要的工程需要支持文档版本 15 的工作台。

- 需要控制展开状态时，可查[折叠字段示例](../examples/layered-mindmap.mgcanvas)。易读 v3 的 `collapsed` 写在父主题上。`addTopic` 会展开父级，需要收起时在新增子主题后再设 `topic.fields.collapsed`。静态交付时确认读者无需操作就能看到所需信息。
- 用 `inspect <文件> --kind topic --query <标题或主题ID>` 找到 `id` 和 `topicId`。去掉 `--query` 可分页查看全部主题。实时用 `canvas_read` 的 `detail:"context",kind:"topic"`，可用 `ids` 限定脑图。读取结果的 `completed` 包含折叠后代，日期保存在 `date`，有备注时带 `hasNote:true`。旧后端没有返回状态时，读取整图计算，不能把缺失当成未完成。
- 对[检查画板](../examples/review-ops.json)执行 `{"op":"setTopicCompletion","id":"review","topicId":"qa","completed":false}` 可重开「功能验收」整个分支。设为 `true` 表示完成。只改一项时用叶主题 ID，根 ID 会影响整张图。优先用显式状态，重复调用不会反转。工作台默认快捷键 Ctrl+Enter 是切换操作。
- 旧磁盘后端若只支持 `topic.fields.completed`，先读取子树，再在同一批次逐个设置目标叶子。不要只给父主题写 `completed`。重读并检查未选中的兄弟分支保持原状。

- 工作台「导入脑图文件」支持 Markdown、OPML 和 Word `.docx`，「粘贴导入」支持缩进大纲。源内容已在 XMind 中时，可复制主题后在图个明白的空白画布粘贴成独立脑图，或选中目标主题粘贴到其下。粘贴保留主题文字、父子层级及同级顺序，可一步撤销。手头只有文件时，可用来源软件导出的 OPML 或 Markdown 走导入入口。无头 `new --markdown` 接收 UTF-8 Markdown。[实时窗口检查](desktop.md#找到并确认目标)
- 「大纲」和画布共用同一棵树，适合重排、批改与勾选完成。可以把脑图或所选分支复制为 Markdown，也可与 Markdown 文档卡互转。要补充主题正文之外的作业说明，用[元素备注](project.md#元素备注)。保留布局、日期、备注、样式和端点时交付 `.mgcanvas`。
- 叶主题可保存 `completed:true`，分支对勾按后代完成状态计算，折叠的后代也计入。文档 JSON 要用真正的换行字符交给编码器，或在手写 JSON 字符串中用 `\n`。
- 交付可编辑主题树用 `.mgcanvas`，审阅图用无头 PNG。需要 PDF、SVG 或 PowerPoint 时使用支持这些格式的 Windows 工作台「导出脑图」菜单。SVG 保留矢量，PDF 和 PowerPoint 使用单页或单张的图片。导出前确认目标脑图和折叠状态。

## 创建并选择正确的画板

**用完整种子在后台开始新工程。** [兼容版右向样例](../examples/native-map.mgcanvas)含一个根和三个按顺序排列的一级分支。用新版时可直接改[易读版混排样例](../examples/mixed-layout.mgcanvas)。复制所需样例后编辑 UTF-8 JSON，再直接渲染检查。

```powershell
$skill = 'C:\path\to\mg-canvas-diagrams'
$seed = Join-Path $skill 'examples\native-map.mgcanvas'
$copy = Join-Path $env:TEMP ('mg-map-' + [guid]::NewGuid() + '.mgcanvas')
Copy-Item -LiteralPath $seed -Destination $copy
$png = & $mg png --file $copy --out ([IO.Path]::ChangeExtension($copy, '.png')) | ConvertFrom-Json
if (!$png.ok) { throw ($png | ConvertTo-Json -Compress) }
```

以下两种方式适用于已确认目标窗口的实时编辑。

**在当前画板创建空根。** 确认当前项目和空白区后，在画布点工具栏「脑图」或按 M，再点空白处放置根。结束本次前台编辑后执行 `canvas_read`（`kind:'mindmap'` 或 `scope:'selection'`），从结果取得实际 ID，再用 `ids` 和 `detail:'full'` 重读。可以在界面选主题后用 Tab 新增子主题、Enter 新增同级、F2 改名。也可以从 CLI 用一次 `update` 写入完整主题树。

**在现有画板一次贴入整棵树。** [示例工程](../examples/native-map.mgcanvas)只含一张原生脑图，也可作为可修改的剪贴板片段。若环境有系统剪贴板和真实桌面操作能力，确认前台空闲并允许使用剪贴板后执行以下命令（会替换系统剪贴板）。在目标窗口把画布置于选择模式，聚焦画布空白区域，将鼠标指向预留空位，实际按 Ctrl+V。粘贴以最近的画布指针位置为中心，缺失时使用视口中心。也可以在独立窗口打开示例副本，从图层列表选整张脑图并 Ctrl+C，再回目标画板粘贴。

```powershell
$skill = 'C:\path\to\mg-canvas-diagrams'
$seed = Join-Path $skill 'examples\native-map.mgcanvas'
$json = Get-Content -LiteralPath $seed -Raw -Encoding UTF8
Set-Clipboard -Value ("MG-CANVAS-CLIPBOARD/1`n" + $json)
```

粘贴会为对象和所有主题分配新 ID。核对目标 `board.id` 和新版本，用 `scope:'selection'`、`kind:'mindmap'`、`detail:'full'` 找到粘贴结果，检查根文字与分支；有歧义就用对象边界和前后 ID 差集确认。需要精调位置可用 `update` 的 `fields.origin:{x,y}`。

## 无法操作界面时，在独立副本追加

已有磁盘工程可直接作为 `append-map-copy.py --source`，将脑图追加到新副本。`--x`、`--y` 对应根的世界坐标，按分支方向给展开后的子树留足空间。辅助脚本需要 Python 3 标准库。只有需要已打开工作台的当前快照时，才按[连接说明](desktop.md#找到并确认目标)核对目标、`busy` 和对象边界，再用下方的读取和导出命令。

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

脚本支持原生 ZIP、兼容 JSON v1 和易读 JSON v3，在新文件中按原格式追加脑图。原对象、主题、分组、端点和包级元数据随副本保留，ZIP 中的图片与附件逐项按原始字节复制。可用 `--id` 指定空闲 ID，省略时随机分配。输出若已存在就停止。这个独立 `.mgcanvas` 与打开窗口各有自己的历史。继续实时编辑副本时，打开后核对窗口标题、新脑图 ID 和修订。大图可用 `png --file ... --id $appended.mapId` 补拍脑图。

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

交付前检查折叠状态、分支归属和标签对比，必要时调整根的位置或整图间距。按[布局检查](#选择方向与安排阅读顺序)重渲染核对实际排列。

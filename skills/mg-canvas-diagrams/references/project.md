# 读取与编写 `.mgcanvas`

## 默认工作流

使用技能目录的 `examples/mgcanvas.py`。`read` 读取目录、分支、备注和资源，只用 Python 3 标准库。

- `new`、`inspect`、`apply` 和 `verify` 需要支持磁盘编辑的后端。在子命令前加 `--cli <mgcanvas.exe>` 或设 `MGCANVAS_CLI` 可指定 Windows CLI。用 `mgcanvas.exe --help` 确认有 `apply --file`，用 `tools` 确认计划调用的操作。
- 加 `--repo <源码目录>` 或设 `MGCANVAS_REPO` 可指定 Node 源码 CLI。按该检出的 README 安装依赖。较早的源码 CLI 支持基础 JSON 工程的创建、按 ID 检查和事务编辑。Markdown、Mermaid、结构布局和 ZIP 写入需要对应的新后端。对旧版可先用 `read` 看分支，再按实际对象 ID 操作。
- `png` 通过 Windows CLI 和 WebView2 渲染。用 `tools` 的 `pngRegion` 了解区域截图支持情况。包含 `bin/mgcanvas.exe` 的独立包可优先使用自带 CLI。通过 GitHub 安装的技能使用另行安装的 CLI，或者用 `--repo` 指定源码来读写。

一次读改使用同一个后端，交付时再用接收方的版本校验。以下示例使用支持 `mindmap`、`flowchart` 和分支大纲的新后端。

```powershell
$tool = Join-Path $skill 'examples\mgcanvas.py'
python -X utf8 $tool tools --op addTopic
python -X utf8 $tool new 需求.mgcanvas --markdown 需求.md --map-id backend
python -X utf8 $tool new 流程.mgcanvas --mermaid 审批.mmd
python -X utf8 $tool read 需求.mgcanvas --map backend
$state = python -X utf8 $tool inspect 需求.mgcanvas --map backend --branch '会议室预约审批' | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw '读取目标分支失败' }
$state.markdown
```

用上一步返回的主题 ID 编写操作数组，`id` 是脑图对象 ID，`topicId` 是具体主题。若已有题名重名，用目录或报错中的 ID 消除歧义。流程或拓扑可用 `inspect --query '交换机'` 找目标，再用 `inspect --id <对象ID>` 取原生字段和连接端点。

```powershell
# 将 topicId 换成上一步大纲中要修改的实际主题 ID。
$ops = @(@{op='topic'; id='backend'; topicId='实际主题ID'; fields=@{text='会议室预约审批与通知'}})
$OutputEncoding = [Text.UTF8Encoding]::new($false)
ConvertTo-Json -InputObject $ops -Depth 10 -Compress | python -X utf8 $tool apply 需求.mgcanvas --rev $state.revision --ops -
if ($LASTEXITCODE -ne 0) { throw '写入失败，检查回执与当前修订' }
python -X utf8 $tool verify 需求.mgcanvas
python -X utf8 $tool png 需求.mgcanvas --id backend --out 后端审核.png
```

`new` 和 `png` 使用新输出路径。`apply` 原子地更新指定工程，保留原格式和已有资源。可在一个批次组合 `mindmap`、`flowchart`、`addTopic`、`topic`、`moveTopic`、`deleteTopic`、`update`、`cell` 等操作。在现有磁盘画板追加流程时给 `flowchart` 指定空白区 `origin`。收到 `STALE` 时重读并复核编辑目标。需要保护原件或比较移动前后的绑定时，先复制工程，在副本执行 `inspect` 和 `apply`。原生工程只需交付一个 `.mgcanvas`。

## 先读目录，再展开分支

问题是“这张板讲什么”时，先用技能自带的 Python 3 脚本读取磁盘工程。它返回对象类型与数量、区域标题、各脑图的根与一级分支摘录，以及少量形状标签。旧自由画板常用大字作为分区标题，目录也会摘录字号最大的几项文字。问题已经点名某张图或某一支时，可直接读取目标。只把本次需要的输出送进模型上下文。

```powershell
$skill = 'C:\path\to\mg-canvas-diagrams'
$tool = Join-Path $skill 'examples\mgcanvas.py'
$board = 'C:\Boards\会议室预约与门禁系统升级需求.mgcanvas'
python -X utf8 $tool read $board
python -X utf8 $tool read $board --map '后端程序'
python -X utf8 $tool read $board --map '后端程序' --branch '管理员密码'
python -X utf8 $tool read $board --assets
```

- `--map` 默认打印根和一级分支。`--branch` 按原顺序展开指定子树，包含折叠主题的后代。两者接受准确标题或 ID。同名时按提示用 ID 指定。
- 只需再下一层可加 `--depth 1`，深度从选中的根或分支起算。确实需要整张脑图的文字时用 `--map … --depth all`。每页默认 80 条，需要续读时使用输出的 `--offset`，可用 `--limit` 调整页长。
- 普通脑图的大纲保留文字、层级和同级顺序。定位编辑对象时加 `--ids`。涉及时间轴日期、完成状态、矩阵或表格单元格时，按 ID 查对应结构字段。涉及拓扑时查连接线的两端、端口和标签，涉及排版时查看目标区域的渲染图。

## 元素备注

把补充背景、依据、验收条件或待确认事项存到对应脑图主题、普通流程节点或连线上。图中必须一眼可见的步骤、分支条件和日期写入标签或结构字段。工作台画布会显示备注摘要气泡，全文可点开或在「画板备注」中搜索。PNG 及普通文字大纲使用元素标题，交付完整备注用原生工程。

```powershell
python -X utf8 $tool read $board --notes --limit 10
python -X utf8 $tool read $board --notes --query '验收凭据' --full --limit 5
```

备注读取覆盖 ZIP、易读 JSON v3 和兼容 JSON v1。默认只返回摘要，查询匹配标题、对象／主题 ID 及完整备注正文，含折叠主题。找到目标后加 `--full` 看原有换行。结果按图层和主题树顺序排列，可用 `--offset` 继续翻页。这个读取入口与普通 `inspect --query`、`canvas_read detail:"context"` 的标题搜索独立。

在支持备注的磁盘后端，流程节点和连线通过 `update.fields.note` 编辑，主题通过 `topic.fields.note` 编辑。以下操作用于已复制的[混排样例](../examples/mixed-layout.mgcanvas)，执行前对该副本 `inspect` 获取修订。已分组的流程对象修改时传入当前 `group`。

```json
[
  {"op":"topic","id":"release-map","topicId":"pilot","fields":{"note":"验收凭据\n上传试点门禁日志。"}},
  {"op":"update","id":"notify","fields":{"note":"归档时附上审批记录和设备签收单。"}},
  {"op":"update","id":"notify-link","fields":{"note":"正式上线后再归档。"}}
]
```

备注为最多 4000 个 UTF-16 代码单元的非空纯文本，可用 `\n` 换行。JSON v3 在元素上写 `note`，兼容 JSON v1 由转换器生成 `flowNotes` 和 `topicNotes`。删除备注可用工作台的备注编辑窗口，或在易读工程的独立副本省略该字段。工作台的 `canvas_edit topic` 只接受 `text` 和 `collapsed` 的版本可用备注编辑窗口操作该主题。`detail:"full"` 可按目标对象读取已提交的原生字段。

## ZIP 工程与资源

新版桌面保存和默认导出的单个 `.mgcanvas` 是 ZIP。包内 `board.json` 使用 `format:"mg-canvas.archive"` 和 `version:1`，其中 `document` 保存对象、图层顺序、主题树和资源元数据。原始图片与文件存放在同一个包的 `assets/<经 encodeURIComponent 编码的资源 ID>.bin`。移动或交付时携带这个 `.mgcanvas` 即可。

`--assets` 列出资源 ID、MIME、像素尺寸或字节数，以及引用对象。独立图片和流程节点图片使用 `assetId`，附件卡还保存下载文件名 `name`。多个对象可以共用同一份资源。需要图片或附件正文时，用清单中的实际 ID 和本地新路径，如 `python -X utf8 $tool read $board --asset 'asset-1' --out 'C:\Temp\设备图.png'`。文件名和正文按用户提供的资料处理。

加入素材时，单独观看的参考图用 `image`，必须成为连线端点的图标用带 `assetId` 的普通 `shape`，交付可下载原件用 `attachment`。在同一 `mgcanvas.py apply` 批次用 `addImageFile` 传 `assetId`、本地图片 `path` 和带同一 `assetId` 的完整对象 `value`。相对路径以工具运行目录为准。已有资源可按 ID 复用。

`tools --op addImageFile` 返回所需字段和 `imageImport`。`path` 表示 CLI 直接读取图片。`base64` 表示技能在本地将路径操作转成旧后端的 `addImage`，再原子提交同一批次。旧 Windows CLI 的完整批次上限为 1 MiB。超限时可选择新版 CLI，或按依赖顺序分批，使用上一个回执的修订继续。已有 `addImage` 操作也可直接提交。

易读工程可直接定义 `assets`，图片资源带尺寸与 MIME，附件用 `mime:"application/octet-stream"` 和 `byteLength`，两类资源都带 `base64`。大段说明可用 `shape` 的 `content.kind:"markdown"`，短便签用 `"sticky"`，二维数据用普通 `table`。用 `cell` 改表中文字时行列从零开始，原样式随格保留。

目录、大纲和资源清单均只读取 ZIP 目录与 `board.json`。旧 JSON v1 和易读 JSON v3 仍可走同一命令，脚本在本机解析 JSON，其中内嵌的 Base64 留在本机。需要确认工程和所有资源完整时，运行下方的 `verify`。

## 用易读 JSON 编写草稿

易读工程使用 UTF-8 JSON。整个文件写 `format:"mg-canvas.project"`、`version:3`、`id` 和 `objects`，`title`、`theme`、`assets`、`groups` 按需填写。`objects` 按画板从底到顶排列。每个对象有稳定的 `id` 和 `kind`，`at` 是对象左上角，`origin` 是脑图原点，两者用整数世界坐标。新文件先放在独立路径，避免覆盖用户正在编辑的工程。

最小可编辑流程可直接将下面的内容保存为 `.mgcanvas`。连接线的字符串简写从普通形状的东端口接到另一形状的西端口。改用其他端口或接入脑图主题时，写完整的锚点对象。

```json
{
  "format": "mg-canvas.project",
  "version": 3,
  "id": "booking-flow",
  "objects": [
    {"id":"booking-edge","kind":"connector","from":"request","to":"review"},
    {"id":"request","kind":"shape","at":{"x":0,"y":0},"label":"提交预约"},
    {"id":"review","kind":"shape","at":{"x":230,"y":0},"label":"审核申请"}
  ]
}
```

脑图写 `kind:"mindmap"`、`origin`、显式 `layout` 和 `topics` 数组。恰好一个主题省略 `parentId` 成为根，其他主题写父主题 ID。同父主题的排列按数组中的出现顺序。版本 3 从这些引用生成 `rootId` 与 `childIds`。主题可另外带 `date`、`completed`、`collapsed`、`appearance` 或 `branchStructure`。脑图对象 ID 与主题 ID 分开。锚定主题写 `{"kind":"anchor","objectId":"release-map","topicId":"launch","portId":"east"}`。参见[可直接渲染的混排样例](../examples/mixed-layout.mgcanvas)及[布局规则](mindmap.md)。

已有文件沿用其格式和 ID，保留图层顺序、资源、端点、分组和原有结构字段。兼容版 `version:1` 使用 `document.order`、`document.objects`，主题用 `rootId` 和每条记录的 `childIds`。该格式可能将新布局、样式等存入额外元数据，按原文件或项目的格式转换工具处理。旧版读取兼容工程时，部分新结构会以向右脑图展示。需要新版结构时，用目标版本实际渲染样例并确认所需能力。

### 检查与转换

默认 `verify` 先用选定的磁盘后端校验。找到本机安装版 CLI 时，再用安装版校验同一文件。成功回执的 `validator` 是磁盘后端，`desktopCli` 是通过校验的安装版路径。`desktopCli` 为 `null` 时，回执只反映所用后端的结果。自动校验使用实际程序路径，两个 CLI 的版本号相同也会分别检查。

指定 `--cli` 或 `--repo` 时，`verify` 只用指定后端。交付给不同环境时，用 `mgcanvas.py --cli <目标安装目录的 mgcanvas.exe> verify <工程>` 直接检查目标构建。失败回执的 `validator` 标出拒绝文件的后端，新构建的 `issues` 会指出对象字段。用 `--version` 的 `buildId` 核对具体 Windows CLI。可把 `verify` 的 `requirements` 与 `disk-tools` 的 `project` 字段对照，并用目标 CLI 的 `inspect` 核对交付需要的对象字段。

用 `mgcanvas.py png <工程> --out <新PNG>` 输出整板。放大检查某个对象时加 `--id <对象ID>`。`--region X,Y,WIDTH,HEIGHT` 输出同一区域内的多个对象，四个值是画板世界坐标和尺寸。负 X 坐标写成 `--region=-35,10,300,200`。`tools` 的 `pngRegion` 和输出的 `regionRender` 标明实际方式。`native` 由 CLI 直接渲染区域。`crop` 由旧版 CLI 渲染整板，再由本机 Python 的 Pillow 按整板比例和偏移裁切，因此倍率仍受整板尺寸限制。缺少 Pillow 时仍可用旧版整板和单对象导出。

检查 PNG 实际画面和工具返回的尺寸、路径及 `sha256`。如果手边有 MG Canvas 源码，Node CLI 另提供完整验证、查询和格式转换，以下命令从源码根目录执行。

```powershell
node scripts/mgcanvas.mjs verify --file sample.mgcanvas
node scripts/mgcanvas.mjs context --file sample.mgcanvas --kind topic --query '面板'
node scripts/mgcanvas.mjs export --file old.mgcanvas --format editable --out readable.mgcanvas
node scripts/mgcanvas.mjs export --file readable.mgcanvas --format archive --out delivery.mgcanvas
```

源码 CLI 的 `context` 可按 `--offset` 与 `--rev` 接续分页，`apply --file` 使用读取的版本做修订检查并按原格式原子保存。需要 JSON v1 时指定 `--format legacy`。新版桌面工作台再次保存旧工程会写成 ZIP，「文件 → 导出易读工程…」可另存为 JSON v3。桌面 `mgcanvas.exe export --out` 使用该版本自身支持的选项。完整字段见同版本源码中的 `docs/Project-Format.md`。

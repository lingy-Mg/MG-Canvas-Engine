# 读取与编写 `.mgcanvas`

## 默认工作流

使用 Python 3 调用随技能或桌面 0.2.20 提供的 `mgcanvas.py`。轻量读取和按需取附件只用 Python 标准库。写入交给软件原有的事务和格式校验，PNG 始终由 `mgcanvas.exe` 的 WebView2 渲染器生成。安装版入口在程序目录的 `ai-tools` 子目录。技能入口在 `examples`。需要指定另一个软件版本时在子命令前加 `--cli <mgcanvas.exe>`，也可设置 `MGCANVAS_CLI`。旧 CLI 的磁盘写入可用 `--repo <源码目录>` 或 `MGCANVAS_REPO` 调用已安装依赖的 Node 源码 CLI。一次读改使用同一后端。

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

## ZIP 工程与资源

新版桌面保存和默认导出的单个 `.mgcanvas` 是 ZIP。包内 `board.json` 使用 `format:"mg-canvas.archive"` 和 `version:1`，其中 `document` 保存对象、图层顺序、主题树和资源元数据。原始图片与文件存放在同一个包的 `assets/<经 encodeURIComponent 编码的资源 ID>.bin`。移动或交付时携带这个 `.mgcanvas` 即可。

`--assets` 列出资源 ID、MIME、像素尺寸或字节数，以及引用对象。独立图片和流程节点图片使用 `assetId`，附件卡还保存下载文件名 `name`。多个对象可以共用同一份资源。需要图片或附件正文时，用清单中的实际 ID 和本地新路径，如 `python -X utf8 $tool read $board --asset 'asset-1' --out 'C:\Temp\设备图.png'`。文件名和正文按用户提供的资料处理。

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

直接使用 Windows `mgcanvas.exe png --file <工程> --out <新PNG>`。放大检查某张图时加 `--id <对象ID>`，它使用脑图对象 ID。检查 PNG 实际画面和工具返回的尺寸、路径及 `sha256`。如果手边有 MG Canvas 源码，Node CLI 另提供完整验证、查询和格式转换，以下命令从源码根目录执行。

```powershell
node scripts/mgcanvas.mjs verify --file sample.mgcanvas
node scripts/mgcanvas.mjs context --file sample.mgcanvas --kind topic --query '面板'
node scripts/mgcanvas.mjs export --file old.mgcanvas --format editable --out readable.mgcanvas
node scripts/mgcanvas.mjs export --file readable.mgcanvas --format archive --out delivery.mgcanvas
```

源码 CLI 的 `context` 可按 `--offset` 与 `--rev` 接续分页，`apply --file` 使用读取的版本做修订检查并按原格式原子保存。需要 JSON v1 时指定 `--format legacy`。新版桌面工作台再次保存旧工程会写成 ZIP，「文件 → 导出易读工程…」可另存为 JSON v3。桌面 `mgcanvas.exe export --out` 使用该版本自身支持的选项。完整字段见同版本源码中的 `docs/Project-Format.md`。

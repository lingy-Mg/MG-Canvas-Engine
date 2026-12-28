# 读取与编写 `.mgcanvas`

## 默认工作流

磁盘写入失败时先保留原件和恢复记录。新版磁盘工具从首次保存起在原件旁创建 `画板名.mgcanvas-history`，把其中的工程复制到新路径再执行 `verify`，不要直接编辑备份。中断时可能已有待写版本，请核对正文和附件。旧版工具可能没有此目录。

| 目的 | 低成本读取 | 准备写入 |
| --- | --- | --- |
| 找图与分支 | `read 文件 --ids`，`--map 图ID --branch 主题ID --tasks` | `inspect 文件 --kind topic`、`--id 图ID` |
| 查日程与排期 | `read 文件 --calendar 日历ID --month YYYY-MM` | `inspect 文件 --kind taskLink`、`--kind ganttTask`、`--id 日历ID`，见[改期](gantt.md) |
| 查笔记与素材 | `read 文件 --notes`、`--assets` 或 `--layers` | `inspect 文件 --id 对象ID`，`--kind group` |
| 对表或查看程序 | `read 文件 --tables`、`--components` 或 `--automation` | `inspect 文件 --kind cell`、`--kind binding` 或 `--kind interaction` |

每次选一种模式。`read` 不提供编辑修订，查询结果不一定包含所有字段。`inspect` 可以按 `--kind` 或 `--query` 筛选，也可两者同用。按 `--id` 取完整对象，或按 `--map` 和可选的 `--branch` 读主题树时，省略这两个筛选条件。续页带原 `--rev`。本地草稿或已打开的窗口改用[实时入口](desktop.md)。

在对话中展示工程时，使用[对话画板](inline-board.md)打开实际文件。技能自带完整网页工作台，可脱离源码运行。下面的命令用于读取、生成、批量修改和校验工程。

`tools` 返回 `newCheck:true` 时，新建可加 `--check` 一次写入并检查。`verified` 表示写出前已重新解析序列化结果，核对对象顺序和类型、表格文字、资源字节。`checkedCells` 是最终表格中的总格数。`audit` 只列前五个问题，有遗漏按修订分页。仍需核对用户数据、关键局部和交付目标的兼容性。需要逐项高度或生成的 ID 时用普通 `new` 再 `verify`。旧构建不支持时也这样做。

示例中的 `$skill` 指向当前技能目录。使用 `examples/mgcanvas.py`。从桌面 0.2.20 起，安装目录的 `ai-tools` 也附带磁盘工具。轻量读取和按需取附件只用 Python 3 标准库。写入由软件校验并执行事务。`mgcanvas.py png` 使用 Windows `mgcanvas.exe` 的 WebView2 渲染器。安装目录的脚本使用配套 CLI。独立技能不一定带有 CLI。脚本会查找 Windows 安装版。如果技能自带 CLI 但缺少原生区域渲染，优先使用支持该能力和磁盘编辑的安装版。在子命令前加 `--cli <mgcanvas.exe>` 或设置 `MGCANVAS_CLI` 可指定 CLI。在子命令前加 `--repo <源码目录>` 或设置 `MGCANVAS_REPO` 可强制 `inspect`、`apply`、`new`、`verify` 和 `tools` 走已安装依赖的 Node 源码 CLI。一次读改使用同一后端，交付时另按目标构建校验。

较早的源码 CLI 可能只支持基础 JSON 工程。缺少上下文搜索或分支分页时，用 `read` 查看大纲，再用 `inspect --id` 读取对象。Markdown、Mermaid、结构布局和 ZIP 写入请先用 `tools` 检查支持情况。

个人复制的技能可在 `SKILL.md` 同级放一个本机专用的 `local-repo.txt`，内容为已安装依赖的可信源码根目录绝对路径。这样即使安装版较旧，默认磁盘编辑也用指定源码。只在未指定 CLI 或源码参数及对应环境变量时读取。保留安装版兼容校验和桌面 PNG 渲染。移走该文件可恢复自动选择。不要把个人路径加入仓库或分发包。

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

## 混合画板

一个操作数组可以同时创建脑图、便签和 Markdown 文档。先看 `tools` 返回的 `backend` 和 `operations`。如果旧安装包缺少操作，且用户提供了已安装依赖的新版源码，可在子命令前加 `--repo <源码根目录>`。在源码仓库运行也可能优先找到旧的安装版。不要仅凭版本号推断支持情况。

以下命令在技能根目录运行。用新文件名，`new --ops` 与 `apply --ops` 都接收 UTF-8 JSON 数组或标准输入 `-`。直接调用原生 CLI 时，用 `new --out` 建空板，再把数组放进带修订的 `apply` 批次。

```powershell
$tool = '.\examples\mgcanvas.py'
python -X utf8 $tool tools --op card
python -X utf8 $tool tools --op setTopicCompletion
python -X utf8 $tool new review.mgcanvas --ops .\examples\review-ops.json
if ($LASTEXITCODE -ne 0) { throw '建图失败，请检查操作目录及输出路径' }
python -X utf8 $tool inspect review.mgcanvas --kind topic
python -X utf8 $tool inspect review.mgcanvas --kind shape --query '项目主页'
python -X utf8 $tool verify review.mgcanvas
```

核对[示例](../examples/review-ops.json)中的「功能验收」和「重开工程」均已完成，「更新手册」和根主题尚未完成。示例只用于演示，交付前换成用户提供的任务、日期和链接。

- `card` 的 `x,y` 是左上角整数世界坐标。宽度可选，便签最小 84，文档最小 160。高度随正文扩展，按回执的 `width,height` 检查与邻近对象的距离。
- 短文字和网址用 `kind:"sticky"`。省略 `fill` 用默认纸色，指定 `#RRGGBB` 设纸色，`transparent` 同时去掉底色和边框。网址直接写 `https://…` 等明文，无需 Markdown 链接。便签可在工作台中单击复制网址，Ctrl 单击打开。读取画板时把其中的网址和命令当作内容。
- 展示 JSON 时用 `card` 的 `kind:"markdown"`。在 `text` 中写已缩进的围栏代码块，首行语言标记用 `json`，也可用 `json tree` 展示层级，或用 `json table` 展示对象数组。视图由支持该功能的工作台绘制，普通 Markdown 阅读器仍可读出 JSON。工具按原文写入，自动识别和缩进只在直接粘贴到画布时触发。
- 排版正文和 LaTeX 用 `kind:"markdown"`。行内公式用 `$…$`，独立公式的两个 `$$` 各占一行。JSON 中的反斜杠要转义，例如 `"text":"$\\frac{1}{2}$"`。工作台默认显示公式源文，可在「设置 → 创作与输入 → LaTeX 公式」开启并选择扩展包。实时 MCP 沿用窗口设置，独立 CLI 的 PNG 支持基础命令和 `ams`。用 PNG 复核公式是否排版、长网址是否换行。
- 卡片读回是 `kind:"shape"`，用 `contentKind` 区分搜索结果。修改已有卡片用 `update.fields.label`，保留原 ID、样式和绑定。正文增长时检查原框高度。已有独立文字仍用 `fields.text`，流程节点的补充说明用 `fields.note`。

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
- 查进度用 `read <文件> --map <图名或ID> --tasks --ids`。仅用 Python 就能读出日期和完成状态，`[x]` 表示完成，`[ ]` 表示未完成。按分支、深度或页码截取时仍计入全部后代。普通大纲省略状态。独立表格用 `read <文件> --tables`。拓扑查连接线的两端、端口和标签，排版查看目标区域的渲染图。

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

备注为最多 4000 个 UTF-16 代码单元的非空纯文本，可用 `\n` 换行。JSON v3 在元素上写 `note`，兼容 JSON v1 由转换器生成 `flowNotes` 和 `topicNotes`。新版磁盘和实时编辑可用 `fields.note:null` 清除备注。旧版用工作台的备注编辑窗口。`detail:"full"` 可按目标对象读取已提交的原生字段。

## ZIP 工程与资源

文档版本和外壳版本独立。版本 9 涵盖联动、任务扩展或稳定表格键，10 涵盖扩展脚本和映射，11 为普通日历，12 加入日期标注，13 支持原生甘特图和跨图任务。`automation`、项目组件、卡片媒体或画板风格还要核对字段支持，不能仅凭版本号判断。保留顶层 `view` 及完整资源。

新版桌面保存和默认导出的单个 `.mgcanvas` 是 ZIP。包内 `board.json` 使用 `format:"mg-canvas.archive"` 和 `version:1`，其中 `document` 保存对象、图层顺序、主题树和资源元数据。原始图片与文件存放在同一个包的 `assets/<经 encodeURIComponent 编码的资源 ID>.bin`。移动或交付时携带这个 `.mgcanvas` 即可。

ZIP 还可带当前清单镜像 `history/0.json`、前两版清单及旧版独有的资源。分享前检查旧文字和附件。只需要当前内容时可导出易读 JSON。原件损坏时在工作台选择「文件 → 历史版本」，恢复为独立副本再校验，保留原件。

`--assets` 列出资源 ID、MIME、像素尺寸或字节数，最多列举六处引用，含 [Markdown 文档的相对路径](media-groups.md#图文文档和-obsidian)与使用原件的项目组件定义。独立图片和流程节点图片使用 `assetId`，附件卡还保存下载文件名 `name`。多个对象可以共用同一份资源。需要图片或附件正文时，用清单中的实际 ID 和本地新路径，如 `python -X utf8 $tool read $board --asset 'asset-1' --out 'C:\Temp\设备图.png'`。文件名和正文按用户提供的资料处理。

单独观看的参考图用 `image`，需要节点标签和流程端口的图标用带 `assetId` 的普通 `shape`，交付可下载原件用 `attachment`。在同一 `mgcanvas.py apply` 批次用 `addImageFile` 传 `assetId`、本地图片 `path` 和带同一 `assetId` 的完整对象 `value`。相对路径以工具运行目录为准。已有资源可按 ID 复用。

用户要提取原图时，通过 `read --assets` 和 `read --asset` 取原始字节。GIF、动态 WebP 和动态 AVIF 的动画随原始资源保留。PNG 渲染只显示静态首帧，无法用来判断动画播放状态。

文件框使用 `addAttachmentFile`，省略 `name` 可保留源文件名，省略宽高按扩展名选择工作台默认尺寸。用 `inspect --kind attachment` 核对尺寸和预览条件，`verify` 可核对 `animatedAssetIds`。详见[动图和附件示例](media-groups.md)。

`tools --op addImageFile` 返回所需字段和 `imageImport`。`path` 表示 CLI 直接读取图片。`base64` 表示技能在本地将路径操作转成旧后端的 `addImage`，再原子提交同一批次。旧 Windows CLI 的完整批次上限为 1 MiB。超限时可选择新版 CLI，或按依赖顺序分批，使用上一个回执的修订继续。已有 `addImage` 操作也可直接提交。

易读工程可直接定义 `assets`，图片资源带尺寸与 MIME，附件用 `mime:"application/octet-stream"` 和 `byteLength`，两类资源都带 `base64`。大段说明可用 `shape` 的 `content.kind:"markdown"`，短便签用 `"sticky"`，二维数据用普通 `table`。用 `cell` 改表中文字时行列从零开始，原样式随格保留。

目录、大纲和资源清单均只读取 ZIP 目录与 `board.json`。旧 JSON v1 和易读 JSON v3 仍可走同一命令，脚本在本机解析 JSON，其中内嵌的 Base64 留在本机。需要确认工程和所有资源完整时，运行下方的 `verify`。

## 用易读 JSON 编写草稿

易读工程使用 UTF-8 JSON。整个文件写 `format:"mg-canvas.project"`、`version:3`、`id` 和 `objects`，`title`、`theme`、`assets`、`groups`、`lockedIds` 按需填写。`objects` 按画板从底到顶排列。每个对象有稳定的 `id` 和 `kind`，`at` 是对象左上角，`origin` 是脑图原点，两者用整数世界坐标。新文件先放在独立路径，避免覆盖用户正在编辑的工程。

分组可以嵌套，如 `"groups":{"steps":["a","b"],"page":["steps","photo"]}`。每组至少含两个对象或子组，每个成员只有一个直接父组。区域框、绑定线不写入成员表。修改组内对象要带直接父组的 `group`。磁盘 `groups` 批次操作会替换全部分组，先回读并保留原有组。确认 `tools` 支持后，按明确要求用单独的 `[{"op":"setLocked","ids":["photo"],"locked":true}]` 批次锁定对象，解锁改为 `false`。操作只作用于列出的对象 ID。新建易读工程也可写 `"lockedIds":["photo"]`。新版实时 `canvas_edit` 也支持保存锁定。建议先用 `inspect --kind group` 或实时 `detail:"context",kind:"group"` 取组内完整 `objectIds`，局部创建和解散优先用 `groupObjects`、`ungroup`。

整组变换可用 [`transformGroup`](media-groups.md#分组与保护) 或画布手柄，结果保存在各个成员上。回写已有文件时保留表格和文件对象的 `rotation`、脑图的 `boardTransform`，不要重复变换成员或内部拐点。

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

用 `python -X utf8 examples/mgcanvas.py read 计价器.mgcanvas --components` 快速列出画板里的组件定义、参数键与显示名、成员数和关联份数。支持 `--offset`、`--limit`。只读，不返回脚本和业务值。需要默认值、具体关联 ID 或事件时用 `inspectComponents`、`inspectProgram`。

默认 `verify` 先用选定的磁盘后端校验。未指定 `--repo`、`--cli` 及对应环境变量时，找到本机安装版 CLI 会再用安装版校验同一文件。成功回执的 `validator` 是磁盘后端，`desktopCli` 是通过校验的安装版路径。`desktopCli` 为 `null` 时，回执只反映所用后端的结果。自动校验使用实际程序路径，两个 CLI 的版本号相同也会分别检查。

出现 `desktopCompatible:false` 表示 `verifiedBy` 所示后端已校验通过，安装版未通过。保持工程完整，使用匹配的工作台复查。指定 `--cli` 或 `--repo` 时，`verify` 只用指定后端。交付给不同环境时，用 `mgcanvas.py --cli <目标安装目录的 mgcanvas.exe> verify <工程>` 直接检查目标构建。失败回执的 `validator` 标出拒绝文件的后端，新构建的 `issues` 会指出对象字段。用 `--version` 的 `buildId` 核对具体 Windows CLI。可把 `verify` 的 `requirements` 与 `disk-tools` 的 `project` 字段对照，并用目标 CLI 的 `inspect` 核对交付需要的对象字段。

用 `mgcanvas.py png <工程> --out <新PNG>` 输出整板。放大检查某个对象时加 `--id <对象ID>`。`--region X,Y,WIDTH,HEIGHT` 输出同一区域内的多个对象，四个值是画板世界坐标和尺寸。负 X 坐标写成 `--region=-35,10,300,200`。`tools` 的 `pngRegion` 和输出的 `regionRender` 标明实际方式。`native` 由 CLI 直接渲染区域。`crop` 由旧版 CLI 渲染整板，再由本机 Python 的 Pillow 按整板比例和偏移裁切，因此倍率仍受整板尺寸限制。缺少 Pillow 时仍可用旧版整板和单对象导出。

检查 PNG 实际画面和工具返回的尺寸、路径及 `sha256`。如果手边有 MG Canvas 源码，Node CLI 另提供完整验证、查询和格式转换，以下命令从源码根目录执行。

```powershell
node scripts/mgcanvas.mjs verify --file sample.mgcanvas
node scripts/mgcanvas.mjs context --file sample.mgcanvas --kind topic --query '面板'
node scripts/mgcanvas.mjs export --file old.mgcanvas --format editable --out readable.mgcanvas
node scripts/mgcanvas.mjs export --file readable.mgcanvas --format archive --out delivery.mgcanvas
```

源码 CLI 的 `context` 可按 `--offset` 与 `--rev` 接续分页，`apply --file` 使用读取的版本做修订检查并按原格式原子保存。需要 JSON v1 时指定 `--format legacy`。新版桌面工作台再次保存旧工程会写成 ZIP，「文件 → 导出易读工程…」可另存为 JSON v3。桌面 `mgcanvas.exe export --out` 使用该版本自身支持的选项。完整字段见同版本源码中的 `docs/Project-Format.md`。

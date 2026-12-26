# 流程图与自由布局

步骤明确的单一流程可用 `mgcanvas.py new 工程.mgcanvas --mermaid 流程.mmd`。在已有工程追加流程可用 `apply` 的 `flowchart` 操作，提供 `mermaid` 或结构化 `graph` 和预留区的 `origin`。软件完成布局并绑定端口，回执中的 `nodeIdMap` 和 `edgeIdMap` 可用于后续修改。自由拓扑按已确认的端点补改并渲染复核。[磁盘工具](project.md) 下方示例用于实时工作台。

## 在无限画布上组织复合图

读者想了解系统如何协作时，先从材料中找出一件能走通的事。按目录列齐模块只能校对范围，还要画出它们之间的关系。可打开[工具借还与检修](../examples/tool-loan.mgcanvas)看一次正常归还和一次损坏送修。示例为虚构业务，方向、配色、区域数量和组件组合都可随任务变化。

1. **串起全局。** 找出谁从哪里发起、什么条件使状态改变、结果交给谁。给主线留一条连续的阅读路径，用更醒目的字号、对比或线宽突出它。没有时间先后的架构可沿真实调用或数据流组织，独立能力并列放置，避免虚构因果。
2. **从发生处分支。** 把判断放在分歧处，把触发条件写在线旁。异常、重试或人工审核要能追到汇合点或独立结果。后台和外部服务连到具体调用处，标明传递的动作或数据。待定规则可用虚线配短注，和已生效路径区分开。别把“能发起申请”画成“自动执行”。
3. **按关系混排。** 用原生 `section` 划分能单独读懂的业务区，区内用 `shape` 表达动作或状态，用菱形表达有不同出口的判断。需要分类时放[局部脑图](mindmap.md#按阅读任务排版)，需要比对规则或保留原文时放[原生表格](reports.md)，需要解释一个例外时就近加短注。图标和色块帮助定位，同类含义保持一致，装饰不抢主线。只用能传达信息或方便编辑的组件。
4. **给空间和连线留位置。** 先排主线，把需同时对照的内容放到两侧或空闲方向。按实际换行后的边界拉开组间距离，预留线标和跨区通道。拥挤时向外扩展画布，调换分区顺序或走线落点。用[绑定端点](#端点和样式)连到业务对象，转折绕开文字。标题、图标和底板需要一起移动时再编组。频繁对照的内容默认在同一画布展开。
5. **让细节可回查。** 主图留短标题和改变判断的条件，长文放在对应分区旁。缩小时仍能看见明细的名称和定位编号，放大即可对照。要求保留全部功能时，逐项核对编号、原文和归属，不能只核数量。改图时保留已有绑定、原件和仍有效的业务关系。

交付前按[大图与混排复查](review.md#大图与混排复查)走一遍主线和关键分支。用户明确要单一脑图、指定模板或固定版面时，沿用其形式和约束。

## 运行分流汇合示例

在 Windows PowerShell 中执行。先按[连接说明](desktop.md#找到并确认目标)找到 `$mg`，定位要追加内容的测试或目标窗口。在示例中把 `$skill` 设为复制后的整个技能目录。代码每次新建一张图，选择新输出目录，并依次导出工程、当前 PNG 和磁盘 PNG。

```powershell
$skill = 'C:\path\to\mg-canvas-diagrams'
$state = & $mg read | ConvertFrom-Json
if (!$state.ok -or $state.busy) { throw ($state | ConvertTo-Json -Compress) }
$state.board
$state.revision
```

确认工程与前台窗口后执行。`-OutputDir` 可指定不存在的目录，省略时使用新的临时目录。

```powershell
& "$skill\examples\branch-flow.ps1" -Cli $mg -BoardId $state.board.id -ExpectedRevision $state.revision
```

[流程源码](../examples/branch-flow.mmd)生成「提交预约 → 需要审批？」。「是」流向人工审批，「否」流向核对时段，两条线汇入确认预约。脚本通过 `canvas_draw_flow` 创建节点和原生端点，省略 `origin` 以使用自动空位摆放，再根据回执的 `nodeIdMap` 更新入口标签与字号。它重读并核对两条分支、两条汇合线、标签和菱形，适配该图后定位入口，输出实际 ID、版本、`fit.screenText`、`entryView` 和文件信息。若画布内容较多，全图 PNG 可能缩小样例。可在桌面查看局部，或用 `--id` 补拍个别对象。

将 `mermaid` 换成同样可编辑的 `graph` 时，提供 `direction`（如 `TD` 或 `LR`）、`nodes:[{id,label,shape}]` 和 `edges:[{id,from,to,label}]`。结构化图 ID 必须在当前工程未被占用。Mermaid ID 局部有效，实际 ID 取 `nodeIdMap` 和 `edgeIdMap`。判断用菱形，短标签写在分支线；跨区图可用单层 `subgraph` 或 `graph.groups`，实读组和标题 ID 再改。桌面只实现 Mermaid flowchart 的子集，同行样式、嵌套分区等按实时错误和工具提示调整。`origin:{x,y}` 可指定已有画布的空区，世界坐标为整数。

## 自由架构图与补改

自由布局使用一笔有版本的 `canvas_edit`。先读对象边界和视口，选空区，再按组件关系安排列、区域和阅读顺序。以下是可放在 `operations` 中的三个完整操作，示例位置与尺寸按目标画板调整，ID 换成当前工程未占用的值。写请求的 `baseRevision` 和 `operationId` 按[桌面连接说明](desktop.md#并发与重试)取得。

```json
[
  {"op":"node","id":"arch-ui","x":0,"y":0,"width":180,"height":64,"label":"桌面工作台","labelFontSize":20},
  {"op":"node","id":"arch-project","x":320,"y":0,"width":180,"height":64,"label":"工程存储","labelFontSize":20},
  {"op":"edge","id":"arch-save","from":"arch-ui","to":"arch-project","fromPort":"east","toPort":"west","routing":"orthogonal","arrow":"end","label":"保存"}
]
```

## 端点和样式

普通对象可用箭头或连接工具直接拖入吸附，靠近边框时优先贴边。流程图和脑图还保留端口。写入时用 `linePattern` 设置 `solid/dashed/dotted/dashDot`，`arrowhead` 选 `triangle/open/stealth/diamond`，`arrow` 选 `none/start/end/both`。流程节点文字用 `nodeStyle.align` 的 `left/center/right` 和 `verticalAlign` 的 `top/middle/bottom`，先合并已有样式。自定义样式预设由工作台保存。仅调整对象间距可用 `{"op":"arrange","ids":["a","b"],"command":"distribute-x","gap":32}`。

补改位置使用 `update` 的 `fields.at:{x,y}`。改文字用 `label`，线的 `labelFontSize` 也可单独调整。调整连线终点可用 `fields.to:{kind:'anchor',objectId,portId}`，起点同理。绑脑图主题时 `objectId` 填脑图 ID，加 `topicId`，端口用 `east` 或 `west`。桌面 `edge` 简写的两端使用形状 ID。创建主题端点可在易读工程写完整锚点，或对已存在的线提交 `update`。保留已有绑定和手动 `waypoints`，移动或折叠主题后重新检查连接位置。用 `detail:'full'` 核对走线和端口，用无头 PNG 检查绕行、汇合、标签和箭头方向。工作台已确认时可用 `fit`、`measureIds` 或 `locate` 检查关键区域。

若目标构建支持相对位置绑定，磁盘批次和实时工作台均可用 `update` 指定 `fields.to:{kind:'anchor',objectId:'photo',relative:{x:1,y:0.25}}`，把箭尖固定在图片右边缘距顶部四分之一处。便签、文字和表格等也按未旋转的局部框填写比例。路径和笔迹的 `relative` 表示相对 `at` 的世界坐标偏移量。连接到另一条线时用 `along:0.5` 替换 `relative` 表示走线中点，避免循环引用。

## 区域、流程组与布局调整

- 跨角色、系统或网络区规划可使用 `section`。易读工程写 `at`、`width`、`height`、`title`，可加 `description` 及 `color`（`slate`、`blue`、`teal`、`amber` 或 `violet`）。区域按几何位置涵盖对象。工作台拖动区域时，完整落在区内的可见对象和整组移动，跨区线的锚点继续绑定。磁盘 `update` 改区域坐标只会改框本身。若要求平移整区，可用工作台移动，或在同一批次平移已确认的框、框内对象和应随之移动的手动折点，再检查跨区线。
- 语义上需要作为一组选择和移动的相连步骤用原生流程组。Mermaid 单层 `subgraph` 或 `graph.groups` 可在建图时生成组。修改现有成员前从读取结果确认 `group`；分区标题和组标题保持各自原有用途。
- 对已有流程，磁盘或新版实时 `layoutFlow` 接收互相连接的节点 ID，由引擎按流向整理，保留原绑定和手动折点。只想横平竖直或等距时用 `arrange` 的 `left`、`middle`、`distribute-x` 等命令，调整遮挡顺序可用 `front`、`back`、`forward`、`backward`。需沿一个起点展开时，工作台「排列后续节点…」提供预览。新增一个接在现有节点后的步骤可用 `addDownstream`，从回执取新节点和线 ID。先检查当前后端能力，再重读关键端点并检查实际走线。
- 用连线标签表达决策条件、协议或链路容量。流程节点和连线的补充说明可写入[元素备注](project.md#元素备注)。普通流程节点支持多行标签、`labelDirection:"vertical"` 和节点内图片，按实际文字调整宽高。菱形和线上的标签保持简短。

## 网络拓扑

- 节点改名会保留原来的宽高。文字变长时检查实际 PNG，若出现省略号或压到图标，在同一个 `update.fields` 中调整 `label` 和必要的 `width`、`height`，再复查两端绑定和邻线。
- 设备节点需要图标或照片时，使用普通 `shape` 的 `assetId`，文字仍写在 `label`，连线继续绑定这个节点的端口。设备名称、型号、用途可按原意分行。检查时核对标签换行、图片和端口，单独下载的资料用附件卡。[工程资源](project.md#zip-工程与资源)
- 先从资料里列出每条关键链路的两端和用途。沿图从入口走到终端，再单独追踪备用路径、心跳和管理链路。主备设备可并排或上下对齐，给业务线和心跳线各留通道。资料未确认的上联标作待核实。
- 双归或双上联要能沿线找到两个对端。多台设备接法相同时，可展开一台代表设备的两条上联，注明适用范围。汇合处让各支线绑定同一接点。两条独立线路相交时，先试调换端口或落点次序，必要时把折点移到区外。
- 描述单条线的“心跳”“2×10G”等写在连接线的 `label` 上。整组设备的说明可放在分区内。放大一段包含两端、邻线和标题的区域，逐线查看交叉是否会被读作汇合、文字是否被压住。可从高倍率整板 PNG 裁出局部，保留相邻对象作为参照。
- 在工程副本中移动一个有代表性的节点，复查两端仍绑定原对象、标签随线移动，以及手动折点与邻线的间距。上会讨论的待决项可放在对应分区旁，设备明细沿画布展开。

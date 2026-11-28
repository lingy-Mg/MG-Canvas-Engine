# 流程图与自由布局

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

补改位置使用 `update` 的 `fields.at:{x,y}`；改文字用 `label`，线的 `labelFontSize` 也可单独调整。调整连线终点可用 `fields.to:{kind:'anchor',objectId,portId}`，起点同理。用 `detail:'full'` 检查 `routing`、端口和 `waypoints`，必要时按原生字段调整手工拐点。检查长中文、主干和分支的空白、线是否穿过其他节点、回边和箭头方向。用 `fit` 传该图实际节点及边 ID，同时用 `measureIds` 看关键字号，结合常用窗口与浅色／深色主题的真实画面检查。图太大时，保持局部阅读的字号，定位到入口或分区。交付前在应用中重读相关对象及连接。

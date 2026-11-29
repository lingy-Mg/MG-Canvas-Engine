# 后台编写 `.mgcanvas`

有新版 MG Canvas 时，用 UTF-8 JSON 易读格式。整个文件写 `format:"mg-canvas.project"`、`version:3`、`id` 和 `objects`，`title`、`theme`、`assets`、`groups` 按需填写。`objects` 按画板从底到顶排列。每个对象有稳定的 `id` 和 `kind`，`at` 是对象左上角，`origin` 是脑图原点，两者用整数世界坐标。新文件先放在独立路径，避免覆盖用户正在编辑的工程。工程可在不启动工作台的情况下生成并渲染。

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
```

源码 CLI 的 `context` 可按 `--offset` 与 `--rev` 接续分页，`apply --file` 使用读取的版本做修订检查后原子保存。需要显式转换到版本 1 时，另输出新文件并指定 `--format legacy`。Windows 桌面工作台的「文件 → 导出易读工程…」也可创建版本 3；桌面 `mgcanvas.exe export --out` 沿用自身支持的选项，转格式用工作台菜单或 Node CLI。完整字段见同版本源码中的 `docs/Project-Format.md`。

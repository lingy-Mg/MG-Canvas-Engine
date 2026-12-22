# 动图、附件和分组

## 先按用途决定对象

| 需要保留的效果 | 怎么建 | 怎么查 |
| --- | --- | --- |
| 原图与动画 | `addImageFile` 加入原始文件，`value.kind:"image"`。PNG、JPEG、WebP、AVIF、GIF、BMP、SVG 均可。动态 PNG 不支持 | `read --assets` 查资源 ID 和原图像素，`verify` 看 `animatedAssetIds`。单帧 GIF 不在动图列表中 |
| 图片流程节点 | `addImageFile` 的 `value` 用带相同 `assetId` 的完整普通 `shape`。图片和 `label` 共处一节点，连线绑该节点端口 | `inspect --kind shape` 查 `assetId`，`--id` 看完整节点，检查端点和文字 |
| 可下载原件 | `addAttachmentFile` 创建 `attachment`。默认保留原文件名，改名时写含原扩展名的 `value.name`，不带目录 | `inspect --kind attachment` 看文件名、字节数、`previewFormat` 和 `previewFrame`。用 `read --asset 资源ID --out 新路径` 提取后与原件比较 |
| 可编辑的表格、脑图或文档 | 从数据另建 `table`、`mindmap` 或 `card`。需要交接来源时另保留附件。DOCX 也可在工作台导入为脑图 | 回读单元格、正文、主题层级并核对来源。不要把文件名或预览标识当作原件正文 |

图片每张最多 8 MiB、2400 万像素，图片和附件合计最多 48 MiB。路径只在磁盘批次读取，按调用进程的运行目录解析。一个资源只导入一次，复用时用 `create` 加完整对象并指向已有 `assetId`。资源 ID 和画板对象 ID 分开。`addImage`、`addAttachment` 用无前缀 Base64，实时工具只用这两个入口接收新资源。不要把大段 Base64 贴进对话。旧 CLI 没有附件操作时，优先用更新的源码后端或在工作台拖入原件。

## 一次创建动图和附件

[素材示例](../examples/media-ops.json)在左侧放说明和 GIF，右侧放 CSV，创建内外两组。使用者提供其他原件时把示例复制到工作目录再改 `path`。示例宽高比为 5:4，按实际图片改尺寸，避免拉伸。换成 PDF 等文件时保留实际扩展名，省略文件框尺寸可取工作台默认值。要把现有工程加上素材，先检查空位、现有 ID 和修订，再把同一数组用于 `apply`。

以下 PowerShell 片段在项目源码根目录运行。准备实际的 `demo.gif`、`清单.csv` 和尚不存在的输出路径。安装版使用配套 `ai-tools` 目录，去掉 `--repo .`，先确认 `tools` 包含示例操作。

```powershell
$examples = '.\skills\mg-canvas-diagrams\examples'
$tool = Join-Path $examples 'mgcanvas.py'
$board = '素材核验.mgcanvas'
python -X utf8 $tool --repo . tools --op addAttachmentFile
python -X utf8 $tool --repo . new $board --ops (Join-Path $examples 'media-ops.json')
if ($LASTEXITCODE) { throw '建图失败，停止后续操作' }
python -X utf8 $tool read $board --assets
python -X utf8 $tool --repo . inspect $board --kind attachment
python -X utf8 $tool --repo . verify $board
```

## 动图与文件框验收

`animatedAssetIds` 来自资源内容。旧版若缺少该字段，不能推断素材为静态。实时 `canvas_read` 用 `detail:"context"` 查 `image` 或带图 `shape` 的 `animated`。播放仍需前台、可见、支持逐帧解码的工作台。图片太小时放大后再看左下角的暂停或播放按钮。Windows 图片属性还可从头播放。移出视野、失焦或最小化会暂停，每个副本单独控制，暂停状态和播放位置不写入工程。

`previewFormat` 由扩展名选择阅读器，未知格式返回 `null`。`previewFrame:true` 只表示格式匹配且宽至少 228、高至少 174。旧紧凑附件可能仅 272 × 54，可在原 ID 上 `update.fields` 增大宽高。预览还取决于原件有效、容量和解码结果。

| 扩展名 | 新导入非空文件的默认宽 × 高 | 工作台预览 |
| --- | --- | --- |
| .mgcanvas | 528 × 374 | 只读预览，可逐层进入子画板。只嵌入导入时的副本，不运行控件和脚本 |
| PDF、DOCX | 404 × 514 | PDF 逐页显示，DOCX 正文重新分页 |
| PSD、AI | 432 × 404 | PSD 合成图最多 2400 万像素，AI 需保存为 PDF 兼容文件 |
| XLSX、CSV、TSV | 520 × 410 | 分页表格，宽表按列分段。Excel 读存储值或公式文字 |
| PPTX | 492 × 342 | 按页查看文字和首张内嵌 PNG 或 JPEG |
| TXT | 404 × 440 | 分页正文 |
| 其他格式、空文件 | 272 × 54 | 紧凑文件框，保留原件 |

在选择模式下，将文件框移入视野并等平移停稳。正文区滚轮、滚动条或单指滑动翻页，标题栏拖动整框，下载箭头或选中后 Enter 保存原件。Office 排版简化，预览不计算公式或执行宏。损坏、加密或超出预览限制时仍可保留原件。共享窗口可同步翻页，重新从磁盘打开回到首页。

PNG 只验布局与首帧。静态 PNG、SVG 和只读 HTML 的附件位置显示文件标识。用户要求看到正文时，可另取已授权的原件页面作为静态配图，同时交付原附件。只有核对过工作台实际播放或正文翻页才报告交互验收通过。

用 `canvas_media` 实测播放、当前帧和页码，`canvas_snapshot` 复查实际显示内容。[媒体验收](review.md#实测媒体)

## 分组与保护

1. `read 文件 --layers` 只用 Python 看显式成员和图层顺序。改动前用 `inspect 文件 --kind group` 或实时 `canvas_read {"detail":"context","kind":"group"}`。按 `nextOffset` 分页时固定修订。`members` 只含直接成员，`group` 是上一级，`objectIds` 是递归展开的画板对象，包含自动归组的内部绑定线。`lockedIds` 为其中已有工程锁的对象。
2. `{"op":"groupObjects","groupId":"pair","members":["a","b"]}` 在同一层新建一组，至少两个对象或子组，最多嵌套 32 层。整张脑图和整张表格可编组。单个主题、单元格、区域框和有绑定端点的线不列作成员。两端自由的线可加入。绑定线归入两端共有的最内层组。`{"op":"ungroup","groupId":"pair"}` 只解散该组，保留子组。旧操作 `groups` 替换整板成员表，只有读全原表后才可合并使用。
3. 编辑组内单个成员用对象 ID 和直接父组 `group`。改组后先重读。`{"op":"transformGroup","groupId":"materials","scale":1.2,"degrees":15,"dx":40,"dy":0}` 围绕当前世界坐标包围框中心等比放大，顺时针旋转，再平移。字段可省略，增量不能重复执行。内部拐点、字号和样式由引擎处理。重读时保留 `boardTransform`、`rotation` 和手动拐点，避免二次变换。
4. 新版用 `setGroupLocked` 传 `groupId` 锁定当前全部后代和内部连线。旧版先展开组，将 `objectIds` 传到 `setLocked.ids`。`setLocked` 只接受对象 ID，两种命令都单独提交，`locked:true` 锁定，`false` 解锁。按明确要求改变锁定，临时锁与隐藏由会话管理。切勿为方便编辑解锁整板。解散、变换或修改受保护对象失败时应保留现场。

下面继续上例，**仅在要求锁定整组时执行**。按准确 ID 匹配，使用刚查到的组 ID 和修订。

```powershell
$page = python -X utf8 $tool --repo . inspect $board --kind group --query materials | ConvertFrom-Json
if ($LASTEXITCODE -or $null -ne $page.nextOffset) { throw '先核对完整查询结果' }
$hit = @($page.entries | Where-Object { $_.id -ceq 'materials' })
if ($hit.Count -ne 1) { throw '未唯一匹配分组' }
$ops = @(@{op='setGroupLocked'; groupId=$hit[0].id; locked=$true})
ConvertTo-Json -InputObject $ops -Depth 10 -Compress | python -X utf8 $tool --repo . apply $board --rev $page.revision --ops -
if ($LASTEXITCODE) { throw '锁定失败，重新读取修订与分组' }
python -X utf8 $tool --repo . inspect $board --kind group
python -X utf8 $tool --repo . verify $board
```

界面默认 Ctrl+G 编组、Ctrl+Shift+G 解散、双击或 Enter 逐层进入、Esc 逐层退出、Ctrl+Shift+L 切换锁定。拖角柄等比缩放并固定对角，圆柄旋转时按 Shift 按 15° 吸附。框选会跳过已保存锁定的对象和含锁定成员的组。单击仍可选中它们，进入组内可编辑未锁定的成员。

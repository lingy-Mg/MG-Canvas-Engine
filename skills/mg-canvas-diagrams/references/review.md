# 设计和复查

## 先定阅读顺序

- 让读者容易找到起点，沿着业务关系、时间顺序或自己关心的问题读下去。并列内容靠对齐方便比较，有方向的关系用箭头说清。保留原始资料和用户已有的视觉风格。
- 让相近的内容看起来属于一组。重复的模块可以沿用相同的阅读顺序，大小和疏密随内容变化。留白能分开不同主题，空框却容易让人以为内容没加载。只有能帮助理解或定位时才补充说明。
- 脑图 `origin` 是布局参考点，分支、日期会向上下伸展。按排版后的实际边界安排周边对象。动图按原始比例，附件给正文留出可读宽度。需要一起移动的内容可编组。

## 大图与混排复查

- **全图看关系。** 在实际交付入口适配全图，找入口、主线、结果和目标分区。若只看见成排清单，回到[业务关系](flow.md#在无限画布上组织复合图)检查哪些模块之间缺了关键动作。并列分类无需硬连。
- **局部走分支。** 顺着一次正常路径和有代表性的异常路径走，核对方向、条件、汇合点、跨区端点和人工介入。检查交叉是否像汇合、箭头是否穿字、线标是否靠错对象。拥挤时移动整区，给折线和文字留出通道，改后复看相邻区。
- **放大查细节。** 从全图连续放大到能阅读正文，中间倍率也要看得出标题和归属。小窗口下区域框可能把标题放大到内容中央，表格文字也可能暂时隐去。可扩大区域框的覆盖范围，把明细标题和编号放在表旁。用目标窗口复拍，别只看尺寸检查或整板 PNG。
- **检查对应关系。** 当自动排版的节点旁有独立文字时，字体和换行可能让它们逐行错开。编组能让对象一起移动，独立文字仍可能在脑图重排后留在原位。用 `png --region` 或工作台截图同时看两者，尤其留意长段落和首尾几行。若交付多个版本，在各自的阅读环境中核对同一区域。可用共同编号、原生表格或同一主题保持对应。
- **从结论查回依据。** 有原文或编号的图，抽一条关键判断从摘要查回原文。多处信息合成的结论要能找到影响判断的各项依据，区分已确认和待定的内容。大批条目可按编号比对原文，检查遗漏、重复和错配。

## 在当前窗口闭环

1. `tools/list` 查能力，`canvas_read` 确认 `board.id`、`revision`、目标、选区和阻塞原因。画板切换或 `STALE` 时从头确认。预演和写入使用同一修订。旧版缺工具时退回[静态验收](desktop.md#交付与复查工作台快照)，标明未验证的状态。
2. 若任务允许改变视口，先 `canvas_view {"action":"fit"}` 查全图，再用 `ids` 适配重点区域。`canvas_snapshot` 默认取当前画布。看真实图片，按阅读顺序核对层级、裁字、指向、间距、框内页码和整体平衡。浮栏遮挡另看 `occlusions`。不能从 JSON 尺寸推断画面已经通过。
3. `canvas_audit` 的 `minGap` 用世界单位，`minFontPx` 用目标倍率下的 CSS 像素。省略 `zoom` 检查当前视图。大图另在目标阅读倍率检查，避免为消除全图缩小导致的 `SMALL_TEXT` 放大所有正文。`OVERLAP`、`TIGHT_GAP` 是包围框提示，允许有意叠放。`TEXT_OVERFLOW` 查换行和高度，`COMPACT_PREVIEW` 查附件是否需要展开。装饰底板、连线穿字、色彩对比和内容逻辑仍需看图判断。
4. 只选可移动的冲突一方。将 ID 交给 `canvas_plan` 的 `repairIds`，检查 `skipped` 与 `operations`。表格裁字可预演 `fitTableRows` 并[定位单元格](reports.md#修改和逐格验收)。它可平移、增高或放大预览框，跳过隐藏、锁定、编组、已绑定等目标。无合适位置时重排整个区域，保留内容、连接和字号。不要自动解锁、删字或移出分区。
5. 把候选 `operations` 原样交给 `canvas_plan` 再预演一次，省略 `ids` 复查整板。核对 `before` 和 `after` 中的问题类型、对象和单元格。`canvas_audit` 优先返回裁字与相交。按 `nextOffset` 和原修订续页，`truncated` 或 `incomplete` 时分区复核，不能据此自动提交。确认改善、没有新问题且符合任务后，`canvas_edit` 用新 `operationId` 一次提交。重新读取、检查和看图。若没有改善，保留现场并说明原因，不循环移动或自动回滚别人的修改。

## 检查运动画面

1. 用 `tools` 查 `pngFrames` 或核对实时 `canvas_snapshot` 是否含 `times`。用 [操作数组](../examples/attachment-ops.json) 新建示例，磁盘执行 `mgcanvas.py png 示例.mgcanvas --frames attachment-frames.json --out 拼图.png`，参数在[这里](../examples/attachment-frames.json)。实时将同一 JSON 和当前 `baseRevision` 传给 `canvas_snapshot`。
2. 先用 `previewScript` 的 `checksOnly:true` 批量核对状态。取关键动作开始前、进行中和结束后的秒数，例 `{"owner":"run","times":[0,2,4],"columns":3,"maxEdge":1200}`。一次 1–12 帧，默认同一取景。局部加 `world:{"x":80,"y":60,"width":350,"height":235}`，不要混用 CSS 像素的 `region`。只看可疑区域，避免在文本中传回 base64。
3. 从原稿初态复现分支时传 `events:[{"event":"@mode","value":"手动"},{"event":"@release","time":2}]`，至多 16 项。同秒按数组顺序先执行事件，再采样。时间轴没有按钮事件。只预演可能的保存，`plannedWrites` 是计划写入数。当前工作台状态、动图与附件当前页用普通快照另查。真实控件与弹窗用工作台验收。
4. 先看拼图。若子件错位，将 `{"op":"inspectAttachments","id":"run","child":"flag"}` 交给 `canvas_plan`，从 `appReports` 看 `editable`、`line`、`x,y` 和 `anchorX,anchorY`。用 `{"op":"editAttachment","id":"run","child":"flag","line":3,"anchorX":4}` 只改一个值，行号以回执为准。新建还需 `parent,x,y`。移除只带 `id,child,remove:true` 和可选行号。对象均用实际 ID。保留锁定和程序分支。
5. 预演确认后按原修订提交，原参数复拍。已知标记颜色独一时可用 `python sheet-probe.py 拼图.png 回执.json FF8032` 计算各帧色块的世界坐标（需 Pillow）。[脚本](../examples/sheet-probe.py)仅读取原 PNG 和一次截图的 JSON 元数据。空结果可能是遮挡、隐藏、裁剪或颜色变化。不能据此擅自删除图形，也不能将颜色检测当成通用视觉验收。

### 批量预演和复用

整板预演可加 `retain:true,brief:true`，有改动时取 `planId`。确认内容和影响后传 `{"baseRevision":"原修订","operationId":"edit-01","planId":"实际返回值"}` 给 `canvas_edit`。不要再传 `operations`。仅临时保存原始操作，最多四批，每批至多 1 MiB，五分钟内有效。换板、内容修订或图层锁定和可见性改变后要重新确认。需要比较自动分配的 ID、尺寸、逐项结果时用完整回执，最终以提交结果为准。

`canvas_audit`、`canvas_plan` 的 `brief:true` 省去每条重复提示和边界，保留问题 ID、格坐标、计数和完整性标记。`canvas_edit` 的 `brief:true` 只返回收据和变更数量。截图会等待布局与缩放过渡结束，不等待动画播放完毕或文件解码。

## 实测媒体

`canvas_media` 用画板对象 ID。将素材移入视口后等待读取完成，短暂间隔再次查询。动画看 `animated`、`state`、从 0 开始的 `frameIndex`，两次同帧可能是循环。附件看 `state:"ready"`、从 1 开始的 `page` 和 `pageCount`。截图核对实际内容。`inactive` 或 `loading` 时先定位再有限重试，`compact` 时检查框大小，`unsupported` 或 `failed` 时保留原件、报告限制。暂停、滚动仍在工作台操作。工程重开后重新确认，不承诺保存播放进度或滚动位置。

## 可运行的复查示例

用 Python 3 运行 [review-live.py](../examples/review-live.py)。把路径、画板 ID 和目标替换成实际值。先确认工具与工作台匹配，画板在前台。`--out` 必须是新目录，保存当前画面及报告，注意其中可能有私有资料。

```powershell
$cli = 'C:\工具\mgcanvas.exe'
$review = '.\examples\review-live.py'
$boardId = '替换为刚读到的画板ID'
python -X utf8 $review --cli $cli --board-id $boardId --out .\检查 --repair-id plan --zoom 1 --brief
```

脚本在一次连接中完成复查，`--brief` 仅精简终端回显，`--out` 仍保存完整证据。默认只读。检查 `before.png` 和 `review.json`，确认目标和修改范围。只有允许修改时，才可在同一窗口运行下列命令。可重复 `--repair-id`。脚本会重新读取和预演，仅当整板问题集合严格缩小、没有新问题、检测完整且仅更新指定对象的位置或尺寸时提交。

```powershell
python -X utf8 $review --cli $cli --board-id $boardId --out .\修正 --repair-id plan --zoom 1 --apply
```

实际写入前保存 `request.json`，写入后保存 `after.png`。检查 `applied` 和 `verifiedImprovement`，再比较前后图片。退出码 3 表示没有验证到改善，先回读判断是否已提交。超时或连接断开时按[重试说明](desktop.md)核查，保留原请求。

# 多表报告与截图证据

## 先分清数据和版面

- 将范围、条件、问题、建议、证据编号放进一份结构化数据。默认环境与放大字号等压力场景分列或分表。汇总时按问题 ID 去重，标明分母。仅渲染、实际交互、未验证分开写。避免把“出现过”写成“通过”。
- 先看 `tools` 的 `backend`、`operations`、`audit`。实时看 `tools/list` 中 `canvas_edit` 和 `canvas_view` 的字段。磁盘和当前窗口可能是不同版本。后端没有 `table` 时用[原生 create 示例](operations.md)配完整对象。不要猜字段或直接拼写 ZIP。
- 先做一张含最长标题、中文换行和长文件名的样表，核对实际高度再批量布局。主表保留判断所需列。几千条明细按章节拆表或附原始 CSV。Excel 文件框供预览和下载，编辑数据用原生表格。

## 已有 CSV 或 TSV

在技能目录中把下面数组保存为 `ops.json`，`检查.csv` 放在运行目录。用 `python -X utf8 examples/mgcanvas.py new 报告.mgcanvas --ops ops.json --check`。相同数组也适用于 Python 的 `apply --ops`。仅在 `tools` 列出 `tableFile` 时使用。

```json
[{"op":"tableFile","path":"检查.csv","id":"issues","x":32,"y":32,"width":760,"headerStyle":{"background":"#17324D","color":"#FFFFFF","fontWeight":700}}]
```

`tableFile` 在本机将 `path` 转为 `table.cells`，不能同时写 `cells`。支持带或不带 BOM 的 UTF-8，按扩展名选逗号或制表符。保留表头、前导零、引号内换行及公式原文。每行列数须一致，文件至多 8 MiB，展开后还受表格与后端批次限制。路径相对进程工作目录。原生 CLI 和实时 MCP 只接受展开的 `table`。预览原文件用 `addAttachmentFile`。

## 可直接创建的操作数组

```json
[
  {
    "op":"table","id":"issues","x":32,"y":32,"width":760,
    "columnWeights":[1,3,4],"rowHeights":[42,56,48],
    "style":{"fontSize":16,"align":"left","color":"#18354C","background":"#FFFFFF"},
    "headerStyle":{"fontWeight":700,"background":"#145C61","color":"#FFFFFF","align":"center"},
    "cells":[
      ["编号","复现条件","处理建议"],
      [{"text":"M01","style":{"fontWeight":700,"color":"#943B16"}},"窄屏\n默认字号","允许标题换行"],
      ["T01","遥控器返回","恢复原焦点"]
    ]
  }
]
```

- 保存为 `ops.json` 后执行 `python -X utf8 examples/mgcanvas.py new 报告.mgcanvas --ops ops.json`。实时制图将数组传给 `canvas_plan.operations`，复查后用 `canvas_edit` 提交。`results` 返回实际 `width,height,rows,cols`。下一块的起点要加上实际高度与留白。几列并排时按最高的一列排下一行。
- `cells` 包含表头本身。`headerStyle` 仅作用于第一行，单元格的 `style` 覆盖它。文字用字符串，数字需转成要显示的文本。保留真正的换行。JSON 中 `\n` 表示换行，`\\n` 会显示反斜杠和 n。每轴最多 256，总共最多 10000 格，每格最多 12000 个 UTF-16 代码单元。
- `columnWeights` 为各列比例。手头已有像素列宽时，`width` 取列宽之和，`columnWeights` 直接填这些数。行高用统一的 `minRowHeight`（默认 32）或逐行的 `rowHeights`，两者选一，实际行高随换行增大。后者只用于 `op:"table"`。底层对象保存的是 `height` 和 `rowWeights`。`create` 和 `update` 不接受 `columnWidths` 或 `rowHeights`。
- 示例的 `style.background` 是底色，`style.color` 是文字色，`fontWeight` 支持 400、500、600、700。不要把样式平铺到单元格或另拼一排表头形状。图形标签文字用 `nodeStyle.textColor`，要保留设计底色可设 `nodeStyle.keepFill:true`，同时检查深浅主题对比度。

## 修改和逐格验收

1. 用 `read 文件 --tables` 输出 JSON。`tables` 按表格 ID 给出完整文字矩阵，不截断单元格。`--offset`、`--limit` 按表分页，默认 80 张。需要内容对照时，在本机将结果和源矩阵逐表逐行比较，只把差异行号和关联编号交给模型。需样式或精确尺寸用 `inspect 文件 --id 表格ID`。轻量读取不能代替 `verify` 或写入前的修订检查。
2. 单格改字用 `{"op":"cell","id":"issues","row":1,"col":1,"text":"窄屏，打开详情后返回"}`。一批改完再追加 `{"op":"fitTableRows","id":"issues"}`，只增高不足的行。组内两步均带直接父组 `group`。确认增高后没有盖住下一个区块。已有空白、列宽和样式保留。该操作不会持续监听未来的输入。
3. `audit 文件 --zoom 1 --gap 0` 先查相交和文字问题，再以设计间距查全板。`--id` 可重复。`nextOffset` 非空时固定 `--rev`、阈值与范围续页。`incomplete` 时分区。实时用 `canvas_audit`。按 `issues[].cell` 的零基行列定位。仅在确认是错误后移动，不能把密集的标题和截图一律拉开。
4. 大画板缩小时，工作台可能省略小字。看到空表先用 `canvas_read` 的 `detail:"context",kind:"cell"` 验证数据。对单张表使用 `canvas_view {"action":"fit","ids":["issues"],"cells":{"row":0,"col":1,"endRow":2,"endCol":2}}`，再 `canvas_snapshot`。首尾均包含在内，省略终点即单格。未支持局部查看的版本先适配整张表。磁盘可用 `png --id` 或世界坐标 `--region` 检查局部。Node 环境的字体测量可能与工作台存在差异。

## 配图和分组

图片用 `addImageFile` 或实时 `addImage`。先放背板和原图，再用独立的空标签透明矩形标记，最后把标题、原图、背板、标记编成一组。需要时可按分区嵌套。先按图片实际缩放和居中偏移换算标注坐标。截图和报告问题共用稳定编号。重开抽查标记位置，并核对原图字节。详见[截图标注](screenshot-annotation.md)和[实时复查](review.md)。

# 画板脚本使用手册

新建素材、设置对象变量或编写 JavaScript / TypeScript，请先看[通用组件库与画板编程](Programming.md)。以下保留既有交互功能与脚本的操作说明。

选中组件，在右侧展开「脚本」。点「对象编号」查看对象或改编程名称，点「语法」查命令。先备份再用新版保存，有编程编号表的工程需要支持该字段的版本打开。

## 把共用计算放进代码库

从底部「组件 → 可编程控件 → … → 共享代码库」新建模块，名称填「计价」，源码写 `fn price(n) = concat(n * 12, " 元")`，点「保存模块」。回到应用按钮，在「脚本 → 共享函数」里搜 `price` 即可插入引用。假设画板有一段编程名为「金额」的文字，按钮可写成这样。

```
app()
use library("计价")
state count = 0
on press { set count = count + 1 }
frame.text(object("金额"), price(count))
```

库属于当前画板。一份函数可给多套应用用，不占画布。编辑前可以查看调用者。保存会检查依赖、参数、编译和首帧，失败会保留旧版。修改后重新启动受影响的应用，其他应用可继续运行。事件详情里的行号可直接跳到模块。要删除模块先移除引用，包括保存在「我的组件」中的引用。跨工程可复制源码，或用「跨画板复制」带走整套独立组件。

模块正文只写 `fn` 和 `action`，可先用 `use library("换算")` 引用另一个模块。使用方提供状态、参数和对象，写入放在自己的事件中。每板最多 64 个模块，名字以字母或汉字开头，最长 48 字，可含数字、下划线、点和短横线，区分大小写。单个模块和展开后的脚本各自受 16 KiB 与 2048 个词法单元限制。

## 复用一整套组件

选中已有 `app(...)` 的主按钮，按 F2 并进入「开发工作台 → 组件与参数」。展开「成员预览」按名称、编号或别名查找。点「画布定位」看成员所在位置，预览不执行脚本。

- 新建参数时用「管理参数」添加数字、文字或开关。脚本写 `param.step`，标题写「推进 {param.step} 秒」。在「保存为自定义组件」时填入中文显示名。额外的背景和标题也可通过多选封装。详见[自定义组件](Component-Studio.md)。
- 从「我的组件」放置时可直接填值，默认独立。勾选「跟随组件脚本更新」才接收主脚本同步。每份都有独立的参数、控件、状态和位置。增删参数前先解除关联。
- 只想再做一份时用「创建副本」。带到另一个画板用「跨画板复制」，再在目标画板粘贴。
- 旧版引用的来源仍可检查。缺少参数可补齐，冲突的旧值另存到 `stepLocal` 等未占用参数。超过 32 个参数会停止。批量升级在「组件 → 可编程控件 → … → 应用模板」进行，完成后验证事件与时间轴。

## 两个不同应用共用函数

新建时优先把共用函数放入[画板代码库](Component-Studio.md#怎么决定哪些内容共享)。以下为旧式按钮间引用的维护示例。给第一个按钮设置编程名称「计价」，给两段文字设置编程名称「甲店」和「乙店」。在第一个按钮保存以下脚本。

```
app()
fn price(n) = concat(n * 12, " 元")
state count = 0
on press { set count = count + 1 }
frame.text(object("甲店"), price(count))
```

在第二个按钮的脚本里写好 `app()`，点「共享函数」搜索 `price`，选中来源即可插入引用。补齐后如下。

```
app()
use object("计价")
state count = 0
on press { set count = count + 2 }
frame.text(object("乙店"), price(count))
```

两边各点一次，甲店显示 12 元，乙店显示 24 元。修改计价函数就能统一换价。`use` 仅导入顶层 `fn`、`action`，使用调用方的变量、参数和对象别名。建议优先传入函数参数。共享动作不能直接或间接调用 `save`，由应用自己的事件决定何时落笔。避免重名、循环或重复引用。每个应用最多引用 16 个来源，最多 8 层，展开后仍受脚本总长度与词法单元限制。

## 排查一次操作

在运行的主按钮按 F2，打开「开发工作台 → 调试」。按控件或变量筛选，切换「仅失败」或「有保存」，查看输入前后值、变化的变量、写入字段及错误。点击行号可跳到实际来源。每个应用只保留有限的近期记录，最多 20 条，共 64 KiB，不随工程保存。

有时间轴时，在秒数框输入时间并按回车，用「上一帧」「下一帧」看临界点。定位按当前状态重新取样，不会重放点击、撤销变量变化或再次提交。要从头检查同一串操作，在 CLI 或 MCP 中使用 `previewScript` 的 `steps`。

## 把几个组件做成一个应用

在画板放两个按钮、一段普通文字和一张表格。把文字的编程名称改为「件数」，第二个按钮叫「提交」，表格叫「清单」，至少留两行两列。在第一个按钮按 F2，展开「脚本」，粘贴并保存以下内容。每点一次第一个按钮，件数增加。点「提交」才写入清单第二行第二列，按一次撤销可恢复原值。

```
app()
state count = 0
fn label(n) = concat(n, " 件")
action add(n) { set count = count + n }
on press { add(1) }
on object("提交") {
  require(count > 0, "请先增加件数")
  save(cell("清单", 2, 2).text, count)
}
frame.text(object("件数"), label(count))
frame.disabled(object("提交"), count == 0)
```

「插入引用」可搜索名称或编号，点结果插入光标处，插入单元格后改行列序号。这里行、列从 1 开始。Ctrl + 空格补全，Ctrl + Enter 保存，F1 查手册。选中主按钮按 F2，打开「开发工作台 → 调试」查看变量和最近事件，点击行号定位赋值。调试时可复位或结束这个实例。

### 状态和输入

- 入口用独立按钮。每个主按钮有自己的状态和事件，点击主按钮或关联控件时才开始运行。复制整套对象后内部引用随副本重映射。把要独立使用的输入、显示对象和目标表格都包含在选区。
- `app()` 没有时钟。需要播放时改用 `app(48, seek=object("进度"), reset=object("复位"))`，可按需添加与时间轴相同的倍速和循环参数。计时应用首次播放、播放结束后重新启动会执行 `on press`。暂停、继续、跳转和循环回绕不会重放过去的事件。跳转后如需重演操作，请复位再按顺序触发。
- 用 `state` 声明可以改变的值，用 `fn` 计算，用 `action` 复用一组动作。先声明再调用。事件中用 `set` 更新状态。事件之外的 `let`、`if`、`frame.*` 根据状态和时间生成画面，不能写回工程。
- 例如 `state note = ""` 后写 `on object("输入框01") { set note = event.value }`。把示例名称换成实际名称。输入提交时可读 `event.value` 新值、`event.old` 旧值和 `event.source` 事件标识。组件值用字符串，开关与 `"true"` 比较，数字用 `number(event.value)`。按钮只能触发动作。可接入单行、多行、数字、滑块、开关、复选、单选、多选、下拉和单个日期等独立输入，不支持起止日期双输入。事件源不能同时带其他绑定或动作。
- `frame.value` 可驱动进度条或展示值。`frame.disabled` 只临时停用本应用接入的事件控件。初次打开画板不自动运行脚本，首次操作时才计算禁用条件。重置恢复初值和输入，再执行可选的 `on reset`。结束释放本次运行状态。只有按钮事件能用 `save` 显式写回已引用的可写字段。同一事件写入合为一次编辑。锁定目标、校验失败或显示计算报错会阻止本次操作。撤销作用于画板数据，当前试算值可用复位清空。
- 同时最多运行 32 个实例。每个应用最多 32 个状态、32 个函数和动作合计、每个函数或动作 16 个参数，嵌套调用最多 16 层。单个脚本仍受 16 KiB 与 2048 个词法单元限制。一次事件最多保存 64 个字段。状态中的单个字符串最多 12000 字符，合计最多 32000。状态支持文字、有限数值、布尔值和空值。运行时没有任意 JavaScript、网络或文件访问。

试试[双店订货](fixtures/Order-Workbench.mgcanvas)的「+ 1」按钮和[发射控制台](fixtures/Launch-Console.mgcanvas)的「启动发射」按钮。前者没有时钟，后者结合了手动事件和播放。AI 可用 `previewScript` 演练事件序列，见 [CLI 手册](AI-CLI.md)。

## 让画板动起来

放一个按钮和一段文字。选中按钮按 F2，在右侧「脚本」里输入下面三行。把「文字01」换成实际编号。点按钮播放，再点暂停，Esc 复位。点击播放只改变显示，撤销、保存和导出工程保留原稿。

```
timeline(5)
let t = event.time
frame.move(object("文字01"), 300 * ease(0, 5, t), 0)
```

可以只加需要的播放控件。例如将第一行换成 `timeline(5, loop=object("循环"), seek=object("进度"))`。这些名称要对应未绑定动作的独立控件。时间轴时长 0.1 至 3600 秒。只用独立按钮，不能同时绑定字段、写入工程或自动执行。多条时间轴可以同时播放。需要独立控制时，请为每组分配不同的组件和显示对象，两个实例同时驱动同一对象会提示冲突。Esc 结束最近操作的实例。

- `seek` 用滑块，整个范围对应整段时间。拖动后暂停。如果多个播放按钮共用一个滑块，先点要播放的按钮。复位用 `reset` 按钮，循环用 `loop` 开关或复选框，倍速用 `rate` 数字、单选或下拉，取值 0.1 至 8。
- `event.time` 为当前秒数，`event.duration` 为总秒数，`event.playing` 表示正在播放。每帧从原稿计算，位置用画板坐标，旋转用度数。支持形状、文字、矢量路径和图片。隐藏或锁定的图层不可驱动。
- `frame.move(对象, dx, dy)` 平移。用 `frame.pose(对象, dx, dy, 缩放, 角度)` 同时调整位置、缩放和旋转。换成 `frame.group` 变换所在组。轴心是所引用成员的原点，矩形采用未旋转前左上角，路径采用 at。缩放范围 0 至 10，0 隐藏。每个对象每帧只做一次几何变换。
- `frame.follow(子件, 主体, dx, dy, 缩放, 角度)` 跟随已变换的主体，保留原稿中两者的相对位置。后四项可以从末尾省略。若子件已分组，整组跟随。`frame.visible(成员, 条件)` 控制其所在组或单个对象的显隐。
- `frame.attach(子件, 主体, x, y, 缩放, 角度, anchorX, anchorY)` 把子件的指定点对准主体挂点。先变换主体，再挂子件。后四项可省略，默认缩放 1、角度 0、子件锚点 (0,0)。锚点两项要一起传。坐标是画板单位，原点取原稿的 `at`，向右、向下为正。两点重合后，子件跟随主体旋转和缩放。
- 例如 `frame.attach(chute, pod, 0, -90, span, 0, 0, 9)` 把伞绳末端 (0,9) 连到舱头 (0,-90)，伞面按 `span` 展开。旧版短写 `frame.attach(mark, panel, 0, 24)` 保留原有语义，主体坐标相对整组变换时指定的轴心。显式填写锚点后，主体坐标相对本句指定的主体成员。子件分组整体随动。选中主按钮按 F2，在「运行状态」中[拖动调整](Interaction-Guide.md#在原图上编辑挂点)。
- `frame.text(对象, 内容)` 更新文字或普通形状的标签，最多 512 个字符。`frame.fill(对象, "#FF7639")` 改变文字颜色、形状或路径填充。`frame.size(形状, 宽, 高)` 临时调整尺寸。`frame.value(进度条, 数值)` 显示 0 到 100 的百分比。
- `keys(t, 0,0, 2,80, 5,100)` 按递增的时间做线性插值，超出范围保持端点值。`ease(开始, 结束, t)` 返回 0 至 1 的平滑进度。`mix(a,b,u)` 插值，`sin`、`cos` 用弧度，`pick(条件,值甲,值乙)` 选择数值或文字，`clock(t)` 带正负号，`fixed(n,位数)` 保留 0 至 6 位小数。

示例工程见[凌霄一号](fixtures/Native-Launch.mgcanvas)。点「启动发射」，拖到第 23 秒看分离，第 36 秒看开伞。选择「遥测中断」再看第 22 秒。演示数值均为虚构。单个脚本最多 64 条画面命令，每帧几何变换和显隐合计最多 256 个成员，路径变换最多 8192 个顶点。

## 用名称或编号操作对象

每类对象在画板内分别编号。便签和文档默认取第一行，流程图与脑图取内容，表格取左上角文字。可给对象起一个独立的编程名称。重名时请写编号。脚本保存时固定内部引用，改标题不会改变目标。

在开关里写下面一行。主题和开关共用同一个字段，不需要另写反向动作。

```text
bind(object("主题01").completed)
```

在输入框里用 `bind(object("预约").text)` 同步主题文字。用 `bind(cell("表格01", 2, 1).text)` 同步指定单元格。行列从 1 开始，插入行列后仍跟随原格。`bind` 必须放在第一行。它可单独使用，也可在下面接变化脚本。

在按钮里写下面两行，点击时先预演，然后一起提交。

```text
cell.set(cell("表格01", 2, 2), object("版本草稿").value)
task.complete(object("移动端验收"))
```

- `object("流程图01")` 返回对象。可读取 `.x`、`.y`、`.width`、`.height` 等该类型具有的字段。`element.move(object("流程图01"), 80, 90)` 移动对象。`element.resize(object("流程图01"), 180, 90)` 修改尺寸。脑图主题跟随布局，连线通过端点调整，表格使用行列命令。
- `group.create(object("便签01"), object("文档01"))` 建组。用 `group.move` 移动整个组，`group.release` 解组。`element.lock(object("文档01"))` 须单独运行。已锁定元素先在画布中解锁。
- 输入、选择、开关和独立任务在值变化时运行。`event.old` 与 `event.value` 表示原值和新值。输入默认在确认输入后同步，可选择停顿约 320 毫秒后同步。表单提交时用提交次数触发，读取同组输入值即可取数据。按钮、动态文本和进度条可响应点击。旧甘特图已有的打开脚本仍可在开启编程后预演。
- 点击脚本按计划预演。变化脚本在「保存并启用」后仅本次有效。打开他人画板不会自动获授权。表格按需访问单元格、行、列或范围，脚本不扫描每个格子来建立编号。选择连续区域优先使用 `range` 系列命令。

## 旧工程与模板

「组件 → 可编程控件 → … → 组件列表 → 配置」保留已有模板、参数和旧脚本的编辑器。旧别名是工程已保存的对象引用，以下示例沿用旧格式。新建组件直接使用上述写法。

[从签收按钮开始](#从签收按钮开始) · [引用和字段](#引用和字段) · [写法](#写法) · [命令](#命令) · [自动脚本](#自动脚本) · [出错时](#出错时)

## 编写和检查脚本

- 在脚本框输入 `table.`、`task.` 或已绑定的引用名加点，最多显示八条建议。用 ↑ ↓ 选取，Tab 或回车插入，Esc 收起。Ctrl + 空格主动补全。输入法组合期间不接管这些按键。F1 查完整签名、返回类型和确认要求。示例里的引用名需要对应画板上的实际目标。
- 「暂存草稿」在当前画板窗口保留脚本和参数，最多八份，按入口分别保存，新建入口共用一份。「恢复草稿」可再次切回刚才的文本。暂存不写入工程，也不复制绑定和授权。修改命名引用可在「管理联动」中重命名。
- 「试算草稿」只显示计划。脚本出错时定位到对应行，有列号时选中出错字符。范围和字段重复写入同一格时请核对行号和最终值。点击预演中的「定位」会关闭本次预演并选中原来的元素或单元格，需要重新运行才能应用。

## 从签收按钮开始

先打开[门禁交付示例](fixtures/Interaction-Tasks.mgcanvas)。点击「签收并填写验收记录」，先看预演，再点「确认应用」。现场验收会完成，表格第 1 行第 2 列会显示「已签收」。按一次 Ctrl+Z 一起撤销。示例的普通自动动作也会更新结果徽标。

### 示例一　验收并写表

自己搭建时选「按钮」，在「点击时」选「运行脚本…」。把主目标指定为「现场验收」末级主题，脚本里用 `target` 访问。在「旧模板中的对象别名」里输入 `cell("表格01", 1, 2)`，命名为 `cell`，点「添加引用」。填入以下内容。

```text
require(target.status != "blocked", "请先解除阻塞")
task.complete(target)
cell.set(cell, "已签收")
```

`cell.set` 是命令，括号里的 `cell` 是自己选的格子。可以把它命名为 `record`，相应改为 `cell.set(record, "已签收")`。点「试算草稿」只看直接写入。保存后，点击按钮的预演会同时列出本次启用的自动修改。把验收状态改成「阻塞」再试，两处都不会改。

### 示例二　计算一次，写到三处

仍选「现场验收」为 `target`，增加两个命名引用。`record` 指向上面的单元格，`badge` 指向「等待验收」图形。在「参数 JSON」填 `{"step":10}`，数值不要加引号。用新打开的示例测试，初始进度为 60%。

```text
let next = clamp(target.progress + param.step, 0, 100)
task.progress(target, next)
cell.set(record, concat("进度 ", next, "%"))
if next == 100 {
  style.set(badge, "fill", "#D8EFE9")
} else {
  style.set(badge, "fill", "#FFF0D5")
}
```

首次确认后进度变为 70%，表格显示「进度 70%」。达到 100% 时任务完成，图形变绿。脚本读取这一轮开始时的快照。调用 `task.progress` 后再读 `target.progress` 仍是旧值，所以用 `next` 传递计算结果。不要连续两次向同一字段追加不同内容，先用 `concat` 拼好，再写一次。

### 示例三　整体顺延一天

选有开始日的任务为 `target`。下例还把新日期写到 `record`。同一任务有结束日时会一起移动。没有结束日的里程碑仍保留一个日期。依赖任务另在甘特图检查顺延建议。

```text
require(target.date != "", "请先排期")
task.shift(target, 1)
cell.set(record, concat("新开始日 ", addDays(target.date, 1)))
```

## 引用和字段

点「插入字段…」查看当前目标可提供的字段。每个命名引用指向一个明确的元素、主题或单元格。名称以英文字母开头，其余可用英文字母、数字、下划线，最多 48 位。避开语言关键字，`target`、`param`、`event` 已保留。`gate` 用于控件可用条件。可在「管理联动」中重命名普通引用。

| 读取内容 | 字段和实际类型 |
| --- | --- |
| 任务与主题 | `completed` 为布尔值，`progress` 为整数 0–100，`status` 是 `todo`、`active`、`blocked`、`done` 之一。`owner`、`priority`、`tags` 是文字 |
| 分支汇总 | `count` 是如 `"2/3"` 的文字，`doneCount`、`leafCount` 是数字。三者只读，包含折叠后代。分支的进度和状态也只读，完成与重开作用于全部末级任务 |
| 日历 | `date`、`endDate` 为 `YYYY-MM-DD` 或空串。`duration` 是含起止日的天数，缺任一日期时为 `null` |
| 内容 | `text` 表示标题、正文、连线标签、区域标题或单元格文字。`note` 是支持备注的目标的备注，`description` 是区域说明 |
| 控件 | `value` 是未另绑目标的控件值，按文字读取。即使内容像数字或 `"false"` 也仍为文字。`disabled` 为布尔值 |
| 外观 | 依目标可有 `fill`、`color`、`stroke`、`strokeWidth`、`strike`。前三项为颜色文字，线宽为数字或 `null`，删除线为布尔值 |
| 普通表格 | 单元格有 `text`、`color`、`fill`、`strike`。局部样式优先，没有局部设置时读取整表默认值。旧脚本如果用空串判断颜色，应检查整表是否设置了颜色。表格中的 `"60"` 仍是文字 |
| 脑图树型表格 | 选行主题，再指定「树型表格列」。该格只有 `text`，上限 400 个字符。还要改任务时，另加一个引用指向同一行的主题本身 |

普通表格在界面从第 1 行、第 1 列开始选。引用跟随所选行列，排序、移动或插入后仍指向原格。删除原行、列或对象后，重新建一个同名对象或在相同位置插入都不会自动接管。请撤销删除或用「管理联动」改绑。当前限制及对应操作见[表格联动检查](Table-Interactions.md)。

## 写法

- 一行一条语句。`//` 后是注释。字符串用双引号，换行写 `\n`，双引号写 `\"`。支持整数、小数、布尔值 `true`、`false` 和空值 `null`。
- `let n = 10` 声明局部值。分支使用 `if 条件 { … } else if 条件 { … } else { … }`。条件须为布尔值。变量没有重新赋值语法，分支里的名字只在该分支内可用。
- 从高到低依次是括号、`!` 与负号、`* / %`、`+ -`、`< <= > >=`、`== !=`、`&&`、`||`。逻辑运算短路。比较相等时区分类型，`"1"` 和 `1` 不相等。大小比较限于两个数字或两段文字。
- 数学运算只接收有限数字，除数不能为零。拼接用 `concat`。读到单元格文字时先按文字判断。用 `number(record.text)` 把十进制文字转成数字，空串或带单位的内容会报错。
- 字段与命令名称必须写明。`field.set(target, "owner", "林工")` 可用。不能拼出对象 ID、动态取字段或调用任意 JavaScript。

| 函数 | 结果 |
| --- | --- |
| `concat(a, b, …)`、`trim(s)` | 拼接多个值，`null` 按空串处理。去除文字两端空白 |
| `contains(s, part)`、`length(s)` | 判断是否包含一段文字。长度按 UTF-16 代码单元计，部分表情占多个单位 |
| `coalesce(a, b, …)` | 第一个非 `null` 且非空串的值，保留 `0` 和 `false`。如果全空，返回 `null` |
| `min(…)`、`max(…)`、`abs(n)`、`round(n)` | 最小、最大、绝对值、四舍五入到整数，半数向正无穷方向取整 |
| `clamp(n, low, high)` | 把数字限制在下限与上限之间 |
| `addDays(day, n)`、`daysBetween(a, b)` | 加减整数天。后者计算 `b` 减 `a`，同日为 0。日期限公历 0001 至 9999 年 |

## 命令

下表的 `t`、`x` 和 `c` 都代表已选引用。每条命令只产生写入请求。最终值要满足目标本身的限制，任一项失败会取消本次整组修改。

| 命令 | 用途及限制 |
| --- | --- |
| `require(条件, "说明")` | 条件不成立时停止，显示说明。可在写入前检查状态 |
| `task.complete(t)`、`task.reopen(t)`、`task.toggle(t)` | 完成、重开或切换。半选分支切换后全部完成，重开会清除末级完成标记 |
| `task.progress(t, n)`、`task.status(t, s)` | 改末级或独立任务。进度 100 表示完成，`todo` 对应进度 0。避免同时写互相矛盾的状态、进度和完成标记 |
| `task.owner(t, s)`、`field.set(t, "priority", s)`、`field.set(t, "tags", s)` | 写负责人、优先级、标签，各最多 160 个字符 |
| `task.start(t, day)`、`task.end(t, day)` | 设置起止日。清空开始日会一起清除结束日。清空结束日可保留里程碑 |
| `task.duration(t, n)`、`task.shift(t, n)` | 设正整数工期或整体平移整数天。需要开始日。设置工期时避免同时指定结束日 |
| `content.set(x, s)`、`content.append(x, s)`、`note.set(x, s)` | 替换正文、追加文字、设置备注。正文和备注是两个独立字段 |
| `cell.set(c, s)`、`value.set(x, v)` | 写单元格文字或控件自身值。下拉框使用实际存储值，须符合最终可选项 |
| `style.set(x, "fill", "#D8EFE9")` | 支持 `fill`、`color`、`stroke`、`strokeWidth` 和 `strike` 中目标具有的字段。颜色写 `#RRGGBB`。不支持用空串恢复继承色 |
| `field.set(x, "字段名", v)` | 写其他可写字段，例如 `field.set(x, "disabled", true)`。写出的 `null` 会变成空串，只有允许清空的字段可接受 |

## 自动脚本

### 示例四　培训完成后改提示

打开[展览排班示例](fixtures/Interaction-Launch.mgcanvas)。查看「培训完成」复选框，它的主目标是「展厅培训」，监听「完成状态」。命名引用 `memo` 指向提示图形，参数为 `{"ready":"已培训，可以上岗"}`。

```text
if event.value {
  content.set(memo, param.ready)
} else {
  content.set(memo, "等待培训")
}
```

勾选「字段变化时运行脚本」后保存。打开「组件 → 可编程控件 → … → 审核自动脚本」，审核并勾选对应脚本，点「授权本次自动脚本」。勾选和取消任务，提示随之切换。只开启普通动作不会让自定义脚本自动运行。

- `event.old`、`event.value` 是这次变更前后的值，`event.field` 是字段名。试算布尔值时模拟一次切换，其他字段用当前值。`param.名称` 读取参数，支持文字、数字、布尔值。
- 只有指定的主目标字段变化才会触发。引用别的字段或参数只为读取。两个控件编辑同一任务时，直接绑定同一任务字段，避免写两条反向规则。
- 自动计算随触发它的编辑一起提交。失败时原编辑也会取消。撤销授权、关闭或切换画板会结束本次授权。撤销、重做、打开工程和接收协作结果都不会重新运行脚本。

## 出错时

| 现象 | 检查方法 |
| --- | --- |
| 未知输入、目标不支持字段 | 检查别名大小写，用「插入字段…」确认。即使条件不会成立，所有分支中的引用也要有效 |
| 试算成功但不能确认 | 核对实际值、权限和锁定状态。预演后画板变化，需按最新状态重新预演 |
| 同一字段存在冲突写入、自动联动存在回路 | 合并重复写入。检查直接动作、脚本和间接规则是否写到同一处。暂停自动联动可单独排查 |
| 超限或超时 | 减少引用和长文字，合并重复计算。遇到超限整次不会部分应用 |

单段源码最多 16 KiB（UTF-8），2,048 个词法单元，最多 32 个命名引用和 32 个参数，每次执行最多输出 64 项写入。一次联动另受 256 个字段的预算限制。自动脚本每次最多授权 128 项。手动预演及自动编译的工作线程超时为 1 秒。没有循环、定时器和直接读写文件、网络或操作系统的接口。导入、导出等工作台操作需要单独确认。工程会保存脚本文本和参数，请勿填入密钥。

[控件与联动操作手册](Interaction-Guide.md) · [运行时与性能说明](Interaction-Engine.md) · [示例回归](../tests/interaction-script.test.ts)

## 扩展脚本

### 示例五　创建复核节点

把 `source` 绑定到流程图形，`record` 绑定到验收记录那一格，`placeholder` 绑定到可以移除的占位元素。首次试用请在副本上运行，或去掉删除那一行。选择「试算草稿」先查看影响。确认时会再检查当前画板、锁定和授权。

```text
let review = shape.create("复核", source.x + source.width + 80, source.y)
style.set(review, "fill", "#99BBFF")
link.create(source, review, "送审")
content.set(source, "已送审")
cell.set(record, "复核中")
element.remove(placeholder)
view.locate(review)
```

`let` 可以保存引用，也能保存普通数值。引用只能来自面板选择的目标或命令结果。字段读取用执行开始或得到引用时的值。普通字段写入统一在末尾校验，不能靠再读同一个字段取到新值。表格结构和区块命令按书写顺序作用于草稿。已有引用在排序、插入和移动时跟随原单元格。

创建结果默认每次新建。选择「复用命名结果」后，以 `let` 的名字认领创建的元素、主题或追加的行列。再次点击返回相同引用，不重写创建参数，后面的修改照常执行。想复用连线也要命名，例如 `let edge = link.create(source, review)`。分组和插入命令不保存结果。改写脚本或改绑输入时重新登记。选「已有结果时停止」可防止再次执行。删除引用目标后先改绑。扩展命令每次最多 64 项结构操作，累计检查 10,000 格，批量修改计入 256 个字段限制。

### 示例六　求和后标出结果

给 `grid` 选择「整张表格」，`record` 选结果格。下例对第二行到第四行的第二列求和，空格跳过。行列从 1 开始。文字中有单位时会指出位置。

```text
let first = table.cell(grid, 2, 2)
let last = table.cell(grid, 4, 2)
let block = range.between(first, last)
let total = range.sum(block)
range.format(block, "fill", "#D8EFE9")
cell.set(record, total)
```

| 操作 | 写法和范围 |
| --- | --- |
| 位置 | 元素按类型提供 `kind`、`x`、`y`、`width`、`height`、`rotation`，表格另有 `rows`、`columns`。坐标为画板世界坐标，旋转用度 |
| 创建 | `shape.create("说明", x, y, "diamond")` 的形状可省略，支持 rect、diamond、triangle。文字、便签、区域分别用 `text.create("正文", x, y)`、`card.create("正文", x, y)`、`section.create("名称", x, y, 宽, 高)` |
| 修改 | `element.move(x, 100, 80)` 移到指定位置，`element.resize(x, 200, 60)`、`element.rotate(x, 30)` 调整尺寸和角度，`element.shift(x, 40, 60, y)` 平移 1 至 8 个对象，两端都移动的连线拐点随行。`element.duplicate(x, 40, 60)` 按偏移复制，`element.order(x, "front")` 置顶，back 置底。用 `element.remove(x)` 删除 |
| 流程与组合 | `link.reconnect(edge, a, b)`、`link.route(edge, "orthogonal")` 支持 straight、orthogonal、curve。用 `group.create(a, b)` 组合，`group.move(team, dx, dy)` 平移，`group.release(team)` 解组，`layout.arrange(a, b, "left")` 左对齐 |
| 脑图 | `map.create("交付", x, y)` 返回根主题。`topic.create(root, "验收")` 添加子主题，`topic.move(child, parent)` 换父级，加第三个参数 `"before"` 或 `"after"` 可移到目标的同级前后。`topic.side(child, "left")` 切换顶层分支左右，`topic.fold(child, true)` 折叠，`topic.remove(child)` 移除整个分支，`map.layout(root, "right")` 切换布局 |
| 建表与定位 | `table.create(4, 3, x, y)`、`table.row(grid, 2)`、`table.column(grid, 1)`、`row.cell(row, column)`。用 `table.find(column, "单号")` 按唯一内容找行，重复和缺失都会中止 |
| 行列 | `table.append(grid)`、`table.insert(grid, 2)`、`column.append(grid)`、`column.insert(grid, 2)` 返回新增行或列。`row.move(row, -1)`、`column.move(col, 1)` 前移或后移，`row.remove(row)`、`column.remove(col)` 删除。用 `table.sort(column, "asc", true)` 升序，desc 降序，默认保留表头。用 `table.fit(grid)` 适应内容 |
| 区块 | 范围可取整表、一行、一列、一格或两格间的矩形。`range.fill(block, "待办")`、`range.clear(block)` 修改内容，`range.copy(block, start)` 复制到指定表格的粘贴起点，`range.format(block, "color", "#112233")` 修改格式，`style.reset(block)` 恢复继承 |
| 统计 | `range.sum(block)`、`range.min(block)`、`range.max(block)` 统计数值。`range.count(block)` 统计非空，第二个参数可指定匹配值。`range.unique(block, "、")` 去重后拼接 |
| 视图 | `view.locate(x)`、`view.select(x, y)`（选中 1 至 8 个对象）、`view.outline(topic, "关键词")`（省略关键词只打开大纲）、`view.gantt(task)` 在确认完成后执行，视图本身不写入文档历史 |

### 表格映射与记录

先在「旧模板中的对象别名」中指定起始格和父主题。按标题创建子任务后，第二列可沿用第一列建立的引用。下例从第二行开始，跳过表头，最后一行可用额外的数字参数限制。

```text
let title = table.cell(grid, 2, 1)
let status = table.cell(grid, 2, 2)
table.tasks(title, parent)
table.map(status, 1, "status", true)
```

- `table.bind(cell, task, "progress", true)` 建双向绑定，传 false 只从任务更新单元格。`table.unbind(cell, true)` 解除并还原原文，省略 true 保留当前文本。用 `tree.bind(treeCell, "owner", true)` 把树型表格这一列绑定到末级任务的负责人。
- `table.match(status, parent, 1, "status", true)` 按第一列标题匹配直接子任务，重名或缺失时报错。`table.records(title, parent)` 追加缺少的记录。`table.nodes(title, 800, 100)` 生成缺少的流程节点。更多选项见[表格绑定](Interaction-Guide.md#表格绑定)。
- 自动脚本可使用查询和命名创建结果。选择「复用命名结果」，本次单独授权后才会执行。例如 `let badge = shape.create("状态", 40, 20)` 后接 `content.set(badge, event.value)`。首次触发建图，以后只更新内容。一次自动联动最多 8 项结构操作，移除和改绑需要手动预演。

### 按钮和表格筛选

在独立按钮上配置点击脚本，将「整张表格」命名为 `grid`。下面的脚本切换第 3 行第 2 列所绑定的任务。表格本身保留选择和编辑手势。

```text
let cell = table.cell(grid, 3, 2)
let job = table.linked(cell)
task.toggle(job)
```

`table.selection(grid)` 在手动预演时使用当前选区。`range.between(a, b)` 取两格之间的矩形，插入中间行时一起扩展。`range.fixed(block)` 在本次脚本里记住此时的成员，后续插入不会扩大范围。用 `range.filter(block, column, "待办")` 固定匹配行，再做格式、填充、统计或复制。无匹配会终止。复制筛选结果时只粘贴匹配行。用 `row.duplicate(row)`、`column.duplicate(col)` 把一行或一列的内容和格式复制到相邻新行列，新格不会继承绑定。

生成任务、绘制节点、沿用标题映射、匹配和连线时，可以用单列范围代替起始格。范围已经确定成员时请省略末行参数。下面只生成状态为「待办」的行，再将这些行顺次连接。

```text
let titles = table.column(grid, 1)
let states = table.column(grid, 3)
let pending = range.filter(titles, states, "待办")
table.nodes(pending, 800, 40)
table.connect(pending)
```

已绑定任务的标题格请另选空闲列存放流程节点。删行必须先用 `table.row` 等取得行引用，删列同理。区块与字段写入同一格时，预演提示最后采用的字段值。撤销绑定修改后可直接继续交互。

### 控件、任务与图形

- `control.bind(check, job, "completed")` 为没有脚本和附加动作的基础控件更换绑定目标。
- `control.create("checkbox", "已验收", 40, 120, job, "completed")` 创建绑定的复选框。`control.create("select", "状态", 40, 200, job, "status", "todo|active|blocked|done")` 创建下拉框。`control.options(list, block)` 从区域提取非空、不重复的选项，替换旧选项、显示名和匹配条件。现有值不在新列表中时取消。
- 用 `task.create("复核", 100, 100)` 创建独立任务。`task.after(job, prior, 2)` 设置前置任务和间隔天数，`task.unlink(job)` 清除前置。用 `gantt.schedule(parent, "2027-05-01", 0, true)` 按分支顺序安排末级任务，最后两项为间隔天数和开始日是否避开周末。用 `gantt.resolve(parent)` 根据分支内的依赖顺延。
- 「表格 → 甘特图」可放置[自带任务的排期表](Editing.md#甘特图)。要插入全板任务视图，轻量脚本沿用 `let chart = control.create("gantt", "项目排期", 100, 100)` 创建图表，默认跟随全板可见任务。用 `control.bind(chart, task, "date")` 限定范围，`content.set(chart, "交付排期")` 修改标题。
- `table.generate(title, sample, 800, 100, 12)` 套用样板图形的外观，按行创建节点。不会复制样板的脚本和控件配置。`layout.flow(a, b, c)` 对 2 到 8 个节点应用流程布局。
- `table.connect(title, 12)` 从标题起始格到第 12 行，顺次连接已生成的图形，跳过已存在的同向连线。用 `link.arrow(edge, "both")` 改箭头，可选 start、end、both、none。
- 对不含表头的两列 X 和 Y 坐标，使用 `path.create(block, true)` 画闭合路径，省略 true 画开放路径。`ink.create(block, 3, "#1144AA")` 建笔迹，第三列可以提供 0 到 1 的压力。
- 单独执行 `element.lock(x)` 锁定对象。解锁需要用户在画板中操作。`view.hide(x)` 仅在当前窗口隐藏，`view.focus(x)` 进入输入控件。
- 在「已登记的创建结果」可查看每个输出，选择「保存时清除登记」后，下次执行将重新生成，原有对象仍保留。

### 工作台请求

这类命令必须手动单独运行。预演只展示请求，确认后交给当前工作台处理。`selection.edit` 可编辑选中的单元格，继续双向同步。文件选择、平台权限和共享范围仍由用户控制。示例 `board.request("export.png")` 打开 PNG 导出窗口，取消不产生文件。脚本无法读取文件内容、路径或剪贴板返回值。

| 用途 | 可选操作 |
| --- | --- |
| 导出与导入 | `export.png`、`export.html`、`export.project`、`export.editable`、`export.markdown`、`import.project`、`import.mindmap`、`import.markdown`、`import.image`。另存附件直接使用 `attachment.save(file)` |
| 剪贴板与共享 | `clipboard.copy`、`clipboard.paste`、`clipboard.markdown`。桌面版的 `share.panel` 仅打开共享面板 |
| 历史与视图 | `history.undo`、`history.redo`、`view.fit`、`view.reset`、`view.in`、`view.out` |
| 切换工具 | `tool.select`、`tool.pan`、`tool.link`、`tool.path`、`tool.ink`、`tool.map`、`tool.table`、`tool.section`、`tool.sticky`、`tool.document` |

### 表格校验、选项与尺寸

- `table.pull(block)` 按任务当前值刷新范围内的绑定格。`table.push(block)` 把差异写回任务，只接受双向绑定。两者使用实际成员，可以传单格、行、列、选区或筛选结果。遇到失效目标、受保护的目标或状态与进度矛盾，整笔操作会停止。字段写入在脚本结束时生效。要先改表再推送，请使用 `range.fill`。
- 重复生成时，已有标题绑定只在目标类型和父任务匹配时复用。预演会列出复用数、值不同的数量和跳过的空行。不同的旧标题不会被自动覆盖，可以在「表格绑定」核对差异。失效项须另行清理。

- `table.matchBy(status, root, 1, "note", "status", true)` 用第一列工单号匹配直接子主题的整条备注。也可用 `id`、`text`、`tags`。保留前导零，空键或重复键会中止。只有在界面中明确勾选时才会允许多行匹配同一任务。
- 将同一列的多个单元格保存为命名引用，`range.pick(first, third)` 可反复取同一组固定成员，支持 1 至 8 格。动态矩形用 `range.between`，本次草稿内固定任意一块选区用 `range.fixed`。
- `range.check(block, "unique")` 检查非空且唯一。还可用 required、integer、number、progress、date、status、boolean。枚举写成 `range.check(block, "enum", "待办|验收")`。检查发生在调用处，失败显示行列并中止整笔操作。
- `row.fit(block)`、`column.fit(block)` 单独适应行高或列宽，`row.even(block)`、`column.even(block)` 均分连续行列，也可用 `row.height(block, 40)`、`column.width(block, 160)`。用 `range.down(block)` 按首行向下填充文字，用 `range.right(block)` 按首列向右填充文字。
- `control.source(list, first)` 从指定单元格至列末持续提供选项，打开或校验时读取。预设的显示名和上级条件会清除。选择控件的 `optionsFrom` 引用保留给该来源。用 `control.options(list, block)` 可切回固定列表。
- 用独立组件控制任务，表格只负责显示、编辑和同步数据。

### 示例七　排列、连线与分组

无需事先绑定元素。把三个流程节点水平等距排列，添加带指定端口的连线，再组合三个节点。确认后只需一次撤销。组合与排列在草稿提交时按调用顺序处理，请把它们放在元素编辑之后。

```text
let a = shape.create("登记", 0, 0)
let b = shape.create("核查", 200, 0)
let c = shape.create("完成", 600, 0)
let area = section.wrap("交接", a, b, c)
let edge = link.create(a, b, "送审", "east", "west")
link.waypoint(edge, 1, 200, 96)
link.pattern(edge, "dashed")
link.head(edge, "open")
link.route(edge, "auto")
layout.arrange(a, b, "distribute-x", c)
group.create(a, b, c)
```

- `group.create`、`layout.arrange` 支持 2 至 8 个元素，`distribute-x`、`distribute-y` 至少需要三个。用 `element.order(a, "forward")` 上移一层，`backward` 下移。用 `element.duplicate(check, 0, 60, true)` 保留简单控件绑定。省略末项只复制外观。脚本、组合动作和复杂映射不能这样复制。
- `layout.arrange(a, b, "stack-y", c)` 以 a 的宽高为准，把三个独立流程框左对齐、等距排成一列。改用 `stack-x` 可顶对齐排成一行。只调整尺寸时选 `same-width`、`same-height` 或 `same-size`。
- `line.create(0, 0, 120, 60, "end")` 创建自由箭头。用 `link.bind(edge, "from", a, "south")`、`link.free(edge, "to", 240, 80)` 或 `link.detach(edge, "from")` 连接、定位或原地分离端点。流程节点使用 north、east、south、west，脑图主题使用 east、west。切换线路保留拐点，`link.unpin(edge, 1)` 去掉第一个，省略编号清空。线型有 solid、dashed、dotted、dashDot，箭头外形有 triangle、open、stealth、diamond。
- `topic.create(a, "验收", "after")` 添加后一个同级主题，前一个用 before。用 `topic.parent(a)`、`topic.sibling(a, 1)`（下一个同级，上一项用 -1）、`topic.child(root, 1)`、`topic.find(root, "工单号", "note")` 取引用。查找默认精确匹配分支内的标题，找不到或不唯一会停止。用 `branch.layout(a, "right")` 改分支布局，inherit 恢复继承。用 `topic.align(a, "center")` 对齐，`map.theme(root, "mint")`、`map.skin(root, "capsule")`、`map.spacing(root, 24, 1)` 设置整图。
- `node.image(a, pic)` 使用现有图片，省略图片移除配图。用 `image.restore(pic, 0.5)` 恢复原图一半尺寸、`image.ratio(pic, true)` 锁定比例、`image.shadow(pic, false)` 隐藏阴影。
- `path.vertex(p, 1, 12, 0)` 平移首点，`path.curve(p, 1, true)` 弯曲首段，`path.insert(p, 1, 0.5)` 拆分首段，`path.close(p, true)` 闭合。用 `ink.style(ink, 3, "#1144AA")` 修改笔迹。

### 示例八　从文档生成脑图

这段脚本不需要绑定元素。先把第一行设为标题，再把文档复制为脑图，在根主题下添加分支。两份文档和脑图互相独立。保留原件可避免转换丢失任务、连线或交互配置。

```text
let doc = document.create("交付计划\n- 设计\n- 开发", 40, 20)
document.format(doc, "h1", 1, 4)
let root = map.fromDocument(doc, 500, 80)
topic.import(root, "验收\n  核对记录")
let report = document.fromBranch(root, 920, 20)
```

- `document.format(doc, "bold", 3, 6)` 切换原文第 3 至 6 个 UTF-16 单元的粗体，首尾都计入，不能切开表情符号的代理对。每次按最新 Markdown 源文定位，省略范围表示全文。可用 bold、italic、strike、paragraph、quote、bullet、number 和 h1 至 h6。用 `document.link(doc, "https://example.org", 3, 6)` 设置链接。脚本不会打开链接。
- `text.style(label, "fontSize", 18)`、`text.style(label, "fontDelta", -2)`（字号减 2）、`text.style(label, "fontWeight", 700)` 可用于文字、卡片与流程标签。文字和卡片还支持 fontFamily、italic、align，卡片支持 underline、strike。用 `card.fromText(label, 0, 180)` 复制文字为便签，`card.paper(card, "transparent")` 去掉便签底色。
- 单篇文本上限 12,000 字，文档操作累计处理上限 48,000 字，导入的每个新主题都占用结构操作额度。原文超限时先选择较小的分支。
- `view.range(block)` 在确认后选中连续的单元格、行或列，按本次批次编辑后的坐标定位。筛选结果不连续时拒绝选中，避免误选中间行。
- 单独运行 `board.request("file.save")` 保存当前画板。桌面版可用 desktop.open、desktop.saveAs、export.svg、export.pdf、export.pptx，后三项导出脑图。clipboard.cut 剪切选区，clipboard.branch 复制为 Markdown。view.showAll 显示全部图层，view.section 选择当前区域内对象，layout.downstream 打开后续节点排列预览，timeline.add 打开时间点编辑，notes.panel 打开画板备注，notes.selection 打开所选元素的备注，tool.text 切换到无底色便签。手写工具可请求 ink.pen、ink.thin、ink.thick 或工具栏预设颜色，例如 `board.request("ink.e34935")` 选朱红。选区相关操作使用工作台的当前选择。
- 用 `board.request("selection.duplicate")` 复制所选对象，`selection.edit` 打开单元格、文字、节点或标签的编辑入口。`selection.convertText` 将独立文字转为便签或切换便签底色。`selection.convertMarkdown` 原位转换脑图和 Markdown 文档。需要保留原件时用上面的副本命令。
- 选区请求会在预演中列出目标。对象、主题或表格选区发生变化时，先重新预演。删除使用明确的元素、主题或范围命令。

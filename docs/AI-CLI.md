# AI 画板 CLI

Windows 的[钉到桌面](Editing.md#windows-钉到桌面)由本机界面管理。固定窗口与原画板共用内容，位置、模式和登录启动设置不写入工程，磁盘 CLI 和实时 MCP 不提供创建或控制固定窗口的命令。要用实时工具编辑，请先回到可见的原画板。

工作台可在单个流程节点或脑图主题中粘贴图片。读取、复制和导出时保留形状的 `assetId`、`imageSettings`、`imageFrame` 和主题的 `image` 引用。图片设置中的 `only:true` 会隐藏标题，文字内容仍保留。工具可用的写入操作以当前后端的操作目录为准。

轻量和专业模式只控制工作台上的操作入口。磁盘 CLI 和实时 MCP 仍按各自的命令与授权规则运行。用轻量模式打开高级工程时，画板内容保留。若需要在界面上新建表格、甘特图或控件，点「设置 → 专业模式」。

[内置绘图技能](../skills/mg-canvas-diagrams/SKILL.md) · [按任务查操作](../skills/mg-canvas-diagrams/references/operations.md) · [开发项目](AI-Development.md)

## 先选操作对象

当前源码 CLI 与配套原生 CLI 从首次写入工程起在同目录保留完整快照。备份失败时请改用新路径另存。把 `画板名.mgcanvas-history` 中的工程复制到新位置，再执行 `verify`。源码附带的 `node scripts/board-backup.mjs` 可备份普通工程到独立设备、批量校验并恢复到新路径。详见[找回画板与保护原件](Board-Recovery.md)。

源码 CLI 修改 ZIP 工程时保留当前版镜像和最多两个旧版，可能含已删除的内容。主清单损坏后能读到后备版本时，`verify` 仍报告原件损坏，禁止直接写回原件。请在工作台「文件 → 历史版本」选择副本或用 CLI 导出到新路径，校验后再编辑。

密码保护的画板只能在支持加密的 Windows 或 Mac 工作台中打开。磁盘 CLI 拒绝读取和改写加密工程，实时工具在画板解锁后也无法访问内容。不要向 CLI、脚本或聊天发送画板密码。

| 用户要做什么 | 从这里开始 | 保存位置 |
| --- | --- | --- |
| 在对话里看图、展开编辑 | [`mg_canvas` 的 `show_board`](#在-codex-app-里画图和另存) | 打开指定工程，另存后在原件旁产生副本。离线网页通过浏览器下载 |
| 阅读文件、批量建图或改已有工程 | [Python 与原生 CLI](#python-与原生-cli) | `new` 使用新路径，`apply` 按磁盘修订原子保存 |
| 接着编辑用户打开的 Windows 窗口 | [`mgcanvas.exe mcp` 或 `call`](Desktop-MCP.md) | 与窗口共享撤销历史，未提交的草稿会阻塞写入 |
| 调试网页、对照同版源码与工具 | [Node CLI 和授权页面](AI-Sessions.md) | `--file` 用磁盘修订，`--session` 写授权页面，`save` 再保存 |
| 直接生成可编辑的纯 JSON | [易读 v3](Project-Format.md#易读-json-工程) · [图文卡样例](../skills/mg-canvas-diagrams/examples/field-note.mgcanvas) | 新文件交工作台打开。已有工程优先使用受校验批次 |

首次安装、聊天提示词和完整流程见[安装和使用 AI 绘图](AI-Quickstart.md)。本页提供磁盘工具、实时工作台和源码 CLI 的命令参考。

连接共享画板的成员窗口时，用 `canvas_read {"detail":"status"}` 检查权限。返回 `readOnly:true` 表示发起人已开启[只读共享](Collaboration.md#只读共享)。可继续读取和定位，编辑及撤销重做会被拒绝。恢复读写后先重读当前画板和修订。

Windows 多画板用 `mgcanvas.exe boards` 列出会话，`mgcanvas.exe read --board ID --session SESSION` 和 `mgcanvas.exe call canvas_TOOL --board ID --session SESSION` 直接操作后台窗口。MCP 用 `canvas_boards`、参数 `boardId` 和 `sessionId`，`canvas_wait` 分别等待各画板修订变化。详见[多画板后台操作](Desktop-MCP.md#多画板后台操作)。这里的会话与 Node 授权网页会话分开。

大画板按 ID 取详情。实时工作台返回 `regionRead:true` 时还可用 `canvas_read {"sectionId":"frame","detail":"bounds"}` [只读一个区域](Desktop-MCP.md#只读一个区域)。这两个参数仅适用于实时工具。

在 Windows 或 Mac 工作台的专业模式中，点顶部「文件」，再点左侧「AI」，可查看技能安装、试用提示词和本机 MCP 说明，并复制命令或指南链接。

## Python 与原生 CLI

在仓库根目录使用 Python 3 和 Node.js 24.3+，首次运行 `npm ci`。以下命令以 PowerShell 为例。安装版把 `$tool` 换成安装目录的 `ai-tools/mgcanvas.py`，去掉 `--repo .`。示例数据取自仓库或[完整技能](../skills/mg-canvas-diagrams/SKILL.md)的 `examples`，请让 `$ex` 指向它。安装目录只附带部分示例。轻量 `read` 无需 Node 或桌面程序。

```powershell
$ex = 'skills/mg-canvas-diagrams/examples'
$tool = Join-Path $ex 'mgcanvas.py'
python -X utf8 $tool read "$ex/field-note.mgcanvas" --assets
python -X utf8 $tool --repo . tools
python -X utf8 $tool --repo . tools --op taskLink
```

## 工具目录

优先用[任务与操作速查](../skills/mg-canvas-diagrams/references/operations.md)选择对象和入口。当前源码的 `mgcanvas.py tools` 返回磁盘后端路径、支持的操作、可读类型 `inspectKinds`、图片与附件导入方式。`tools --op 操作名` 给出必填、可选字段和 `details.example` 示例。旧后端可能缺少这些能力。个人安装的技能可[指定本机源码](../skills/mg-canvas-diagrams/references/project.md#默认工作流)作为磁盘后端。Windows 实时工具以 `mgcanvas.exe tools` 或 MCP 的 `tools/list` 为准。

| 目标 | Python 轻量读取 | 需要修订或完整字段 |
| --- | --- | --- |
| 目录、备注、脑图 | `read 文件 --ids`、`--notes --query 词 --full`、`--map 图名 --branch 分支 --tasks --ids` | `inspect 文件 --kind topic --query 词`、`inspect 文件 --id 图ID` |
| 表格、日历、甘特图 | `read 文件 --tables`、`read 文件 --calendar 日历ID --month YYYY-MM` | `inspect 文件 --kind cell`、`--kind ganttTask` 或 `--kind taskLink` |
| 资源、图层、组件 | `read 文件 --assets`、`--layers`、`--components` 或 `--automation` | `inspect 文件 --kind attachment`、`--kind group`、`--kind interaction` 或 `--kind binding` |

`read` 各模式分开用。`--calendar` 省略月份可跨月读取，按有内容的日期分页。`--assets` 列出图片、文件框、Markdown 文档引用和项目组件定义。只提取指定原件用 `read 文件 --asset 资源ID --out 新路径`。续读 `inspect` 时用返回的 `nextOffset` 和 `--rev` 固定同一修订。[工程读写](../skills/mg-canvas-diagrams/references/project.md) · [备注检索](../skills/mg-canvas-diagrams/references/project.md#元素备注)

创建原生 `ink` 笔迹时，`brushVersion` 用 1、4、5、6、7、8 分别表示普通笔、铅笔、钢笔、画笔、马克笔、斜头荧光笔。旧版 2 和 3 保留回放。同一 `baseWidth` 在不同笔型上有不同的接触宽度。磁盘和实时工具直接使用 `samples` 的压力值。激光笔和橡皮指示圈仅在界面中显示。见[手写与笔压](Ink.md)。

## 批量建图与校验

专业模式「组件 → 原型设计」提供图形预设。磁盘和实时工具可用 `create` 放置原生对象。任意多边形用 `kind: "path"`、`closed: true` 和至少三个相对 `at` 的顶点，无需重复写入起点。无卡片内容的 `shape` 和矢量路径 `path` 可设 `linePattern: "dashed"`，省略或设为 `"solid"` 画实线。圆和胶囊用 `shape: "rect"`，令 `cornerRadius` 等于短边的一半，正圆另需宽高相等。自由分隔线用 `connector`，两个端点均为 `free`，设置 `routing: "straight"` 和 `arrow: "none"`。

下面从空板创建[冬季书市](../skills/mg-canvas-diagrams/examples/linked-plan.json)。临时目录可重复运行，交付文件应另存到工作目录。

```powershell
$ex = 'skills/mg-canvas-diagrams/examples'
$tool = Join-Path $ex 'mgcanvas.py'
$dir = Join-Path ([IO.Path]::GetTempPath()) ('mg-plan-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $dir | Out-Null
$board = Join-Path $dir '书市.mgcanvas'
python -X utf8 $tool --repo . new $board --ops "$ex/linked-plan.json" --check
if ($LASTEXITCODE) { throw '未成功创建工程' }
python -X utf8 $tool read $board --calendar month --month 2026-12
python -X utf8 $tool --repo . inspect $board --kind taskLink
```

`--ops` 接收 1–1000 项的 UTF-8 JSON 数组或标准输入 `-`。单独使用 `--markdown 提纲.md` 建脑图，`--mermaid 流程.mmd` 建流程。放 Markdown 正文请用 `card`。[操作数组](AI-Batches.md#用一批操作生成混合画板) · [Mermaid 与紧凑图](AI-Flow-Drawing.md) · [CSV 和 TSV](../skills/mg-canvas-diagrams/references/reports.md#已有-csv-或-tsv)

新建脑图默认向右展开（`right`），可加 `--layout timeline` 指定其他布局。磁盘批次和实时工具使用同一组[十种脑图布局](../skills/mg-canvas-diagrams/references/mindmap.md#选用结构布局)。用 `mindmap.layout` 新建，`setMapLayout` 切换整图，`topic.fields.branchStructure.layout` 调整分支。要按行列对照数据，用 `table` 创建独立表格。

`addDownstream` 与画布上的 Tab 共用创建规则。在工作台旋转节点时，自动端口就近换边，手动拖过的端点单独固定。

实时 `canvas_edit` 的 `remove` 和 `deleteTopic` 遵循当前工作台的「删除对象时一并删除连线」。默认删除两端都已绑定且失去任一端的连线，包括接在被删线上的双端绑定分支。关闭时只解除失去的绑定。先用 `canvas_plan` 检查 `removedIds` 和 `updatedIds`，切换开关后重新预演。磁盘 `apply` 的 `remove` 仍需在同一批次显式删除、解绑或改绑关联线，`deleteTopic` 保留连线并解除被删主题上的绑定。

要在画布展示 JSON，用 `card` 的 `kind:"markdown"`，在 `text` 中写带 `json` 语言标记的围栏代码块。可将标记写成 `json tree` 或 `json table` 指定视图。自动识别并缩进纯文本是[画布粘贴](Editing.md#在画布上查看-json)的行为，磁盘批次和实时工具保留传入的 Markdown 原文。

[夯和拉](Editing.md#夯和拉)在「工具箱」里创建和排序。`card` 快捷操作不接受 `tier`，已有完整数据时可用 `create` 放置[原生榜单卡片](Project-Format.md)。用 `inspect 文件 --kind shape` 找到榜单，再用 `read 文件 --assets` 核对榜单引用的图片资源。读写榜单时保留 `content.ranking` 和 `content.media` 的对应路径，纯图片项目保留空的 `text`。

用 `create` 放置[计时器](Editing.md#正计时与倒计时)，用 `inspect 文件 --kind timer` 核对保存的配置、名称和进度。下例创建 5 分钟倒计时。将 `mode` 改为 `stopwatch` 即为正计时。可用 `title` 命名。新计时器通常省略 `progress`，带[进度和分段](Project-Format.md)的计时器打开时暂停。开始、记段、贴为便签和响铃由当前窗口处理。

```json
[{"op":"create","value":{"kind":"timer","id":"discussion","at":{"x":80,"y":60},"width":352,"height":264,"rotation":0,"mode":"countdown","seconds":300,"audible":true}}]
```

用 `card` 建[计算卡片](Editing.md#计算卡片)时，`kind` 选 `calculator`，可附单行 `title` 和至少 336 的 `width`。`text` 每行写一个算式或局部变量定义，保存后用 `fields.label` 改原文。可写 `场地费 = 1,200 × 90%`，也支持全角数字和运算符。数学函数、科学计数、日期和单位换算直接写入 `text`，如 `速度 = 12 km / 30 min\n速度 转 m/s`。画布根据原文计算，无需写入结果。参见[常用算式与换算](Editing.md#常用算式与换算)。例如将以下数组交给 `--ops` 可建立[读书会预算](fixtures/Reading-Budget.mgcanvas)中的计算卡片。

```json
[
  {
    "op": "card",
    "id": "budget",
    "kind": "calculator",
    "title": "活动预算（元）",
    "x": 0,
    "y": 0,
    "text": "人数 = 30\n每人餐费 = 50\n场地费 = 800\n\n餐费 = 人数 × 每人餐费\n合计 = 餐费 + 场地费\n人均 = 合计 ÷ 人数"
  }
]
```

`tools` 返回 `newCheck:true` 时以上三种输入均可加 `--check`。原生 Windows 和 Node CLI 直接用 `new --out 报告.mgcanvas --ops ops.json`，标准输入用 `--ops -`。Windows 批次 UTF-8 上限 1 MiB。原生 CLI 与 MCP 不读取 `tableFile`，它由 Python 在本机展开成 `table`。旧后端用普通 `new`，再 `verify` 和按能力 `audit`。

批次出错不会输出半成品，不覆盖既有文件。发布前重新解析工程，核对对象 ID、顺序、类型、最终表格文字和资源字节。`verified` 是工程校验结果，`checkedCells` 是已核对的单元格总数。`audit` 按倍率 1 扫描，附计数和前五条简要提示。排版提示不阻止生成。按 `nextOffset`、`incomplete` 继续分页或分区复查。与原始资料的一致性和实际可读性仍需单独确认。需要逐项结果时省略 `--check`。

### 画布任务绑定

「嘉宾邀请」在脑图、流程、甘特行和日历四处共用 `linkId`。普通日记在 `entries`，日期标注在 `holidays`，绑定任务由稳定的本地键关联。改标注可用 `{"op":"update","id":"month","fields":{"holidays":{"2026-12-10":"启动会"}}}`。空串或 `null` 清除该日标注。不要用一个月的查询结果替换整份 `entries`。详见[日历写入规则](AI-Batches.md#编辑日历)与[从改期到按依赖顺延的示例](../skills/mg-canvas-diagrams/references/gantt.md)。

### 修改已有画板

下面继续使用临时工程，先确认四处是同一任务，再标记完成。Windows 已打开的工程有未保存编辑时走[实时连接](Desktop-MCP.md)。

```powershell
$state = python -X utf8 $tool --repo . inspect $board --kind taskLink | ConvertFrom-Json
if ($LASTEXITCODE -or $state.entries.Count -ne 4 -or $null -ne $state.nextOffset) { throw '先核对目标' }
$group = $state.entries[0].linkId
if (!$group -or @($state.entries | Where-Object { $_.linkId -cne $group }).Count) { throw '关联不一致' }
$ops = Join-Path $dir '完成.json'
'[{"op":"taskLink","id":"plan","key":"invite","action":"complete","completed":true}]' | Set-Content -Encoding utf8 $ops
python -X utf8 $tool --repo . apply $board --rev $state.revision --ops $ops
if ($LASTEXITCODE) { throw '先重读工程，检查修订、锁定与冲突' }
python -X utf8 $tool --repo . inspect $board --kind taskLink
python -X utf8 $tool --repo . verify $board
```

四处进度应同时为 100，原始日记和标注不动。`inspect --id` 返回原生字段，`update.fields` 只写修改项。除日历标注等特殊处理外，嵌套字段整体替换。组内成员传直接父组 `group`，工程锁单独成批。

修改时用 `inspect` 返回的 `revision` 和 ID 执行 `apply <工程> --rev <修订> --ops <操作数组.json>`。原生等效入口有 `mgcanvas.exe disk-tools`、`new --out`、`read --file`、`apply --file ... --batch ...` 和 `verify --file`，可在工作台关闭时运行。完整批次包含 `baseRevision`、`operationId` 和 `operations`。磁盘读取默认返回整板目录，`--args-file` 或 `--stdin` 可传 `{"detail":"outline","map":"后端程序","branch":"管理员密码","includeIds":true}`。定向查找用 `context`，已知 ID 时用 `{"detail":"full","ids":["对象ID"]}`。磁盘和实时窗口分别使用自身的修订。磁盘的 `apply` 在原子替换文件前再次核对修订，已有文件保持原始编码。

## 在 Codex App 里画图和另存

独立技能已包含图个明白网页工作台。保留 `assets`、`examples`、`references` 和许可，无需源码、Node.js、Windows 安装版或云端服务。用 Python 3 和 Codex CLI 注册一次本机 MCP App。Windows PowerShell 的默认安装路径如下。

```powershell
codex mcp add mg_canvas -- python -B -X utf8 "$HOME/.agents/skills/mg-canvas-diagrams/examples/inline-board.py" serve
```

1. 新开 Codex 对话，输入「用 $mg-canvas-diagrams 分区画出订单、支付、库存和消息队列的依赖关系」。助手创建工程后调用 `show_board`。没有发现工具时，重启客户端并核对 `codex mcp get mg_canvas`。
2. 支持 [MCP Apps](https://modelcontextprotocol.io/extensions/apps/overview) 时，先看可平移缩放的只读预览，点底部「编辑」展开完整网页工作台。编辑和预览切换时共用同一画布、选区和历史。宿主不提供全屏时会请求增加内嵌高度。
3. 点顶部「另存为」或按 Ctrl+S，输入新名称。工作台把当前工程分段交给本地服务，原文件保持不变。新副本写到同一目录，重名自动编号。以界面显示的实际路径为准。关闭前请另存。
4. 客户端无法显示嵌入界面时，请助手「给我自带完整工作台的离线网页」。用浏览器打开，点「编辑」，再「另存为」下载工程。即便接收者没有安装技能也能使用。重新打开网页从原始数据开始。网页包含工程和附件，注意保存范围。

[技能调用、格式与离线命令](../skills/mg-canvas-diagrams/references/inline-board.md)。这是独立的本机 stdio 服务，操作已经打开的桌面窗口仍使用实时 MCP。维护者用 `node scripts/build-board-app.mjs` 构建并压缩正式网页工作台。用 `node scripts/build-board-app.mjs --check` 比对网页构建与技能包，运行 `python -B -X utf8 scripts/inline_board_browser.py` 验证预览、展开、另存和重开。

## 工作台连接与渲染

| 场景 | 使用方法 |
| --- | --- |
| Windows、Mac 桌面工作台 | [配置本机 MCP](Desktop-MCP.md) · [CLI 命令和快照](Desktop-MCP.md#实时工作台) · [外部文件变更](Desktop-MCP.md#外部保存与实时协作) |
| 仓库中的 Node CLI | [桥接到指定页面](AI-Sessions.md#在打开的-html-中编辑) · [stdio](AI-Sessions.md#通过-mcp-stdio-连接授权页) · [磁盘、会话和重试](AI-Sessions.md#磁盘会话和重试) |
| 源码 PNG | `npm run build` 后用 `node scripts/mgcanvas.mjs png --file 工程.mgcanvas --out 新图.png`。依赖 Python Playwright 和本机浏览器，可加 `--id` 或 `--scale`。[坐标换算](AI-Batches.md#让-ai-读取画布-png) |
| Windows PNG | `mgcanvas.exe png --file 工程.mgcanvas --region X,Y,W,H --out 局部.png`。普通 `mgcanvas.py png` 仍使用桌面渲染器，`--repo .` 不会把普通 PNG 切换到 Node。`--frames` 另有源码路径 |
| 工作台 PNG | [导出窗口](Editing.md#导出画板为-png)可选整板、选中对象、当前视口、手动框选，设置背景、留白和尺寸预设。「当前背景」可保留[本机底色、平铺纹理和网格](Editing.md#画布背景)。可按区域框、选中对象或多个范围批量保存为 ZIP。磁盘 CLI 不读取工作台背景偏好，实时截图包含当前画布上可见的纹理 |
| 打印、只读 HTML、脑图 PDF 或幻灯片 | [按平台选择交付方式](../skills/mg-canvas-diagrams/references/workbench.md#选择交付物)。需要继续编辑时保留工程 |

### 页面画布工具

实时先用 `canvas_read {"detail":"status"}` 确认画板、修订、选区及阻塞。`canvas_plan` 可保留预演，确认后用 `canvas_edit`、同一 `baseRevision`、新 `operationId` 和 `planId` 提交。`STALE` 需重读重算，`BUSY` 保留草稿。结果未知先查证，原会话同一次请求才可用原 ID 原样重发。[工具参数](AI-Sessions.md#页面画布工具) · [预演与重试](Desktop-MCP.md#减少实时调用和传输量)

## 脑图概要

在工作台多选同图、同侧的分支主题，点「添加概要」。磁盘批次和实时命令没有单独的概要编辑操作。用 `inspect` 按脑图 ID 查看原生对象，实时读取可用 `canvas_read` 的完整详情。已有 `summaries` 按主题 ID 引用来源，调整主题时保留这些 ID。不要把同一主题重复写进多个父主题的 `childIds`。参见[操作说明](Editing.md#跨分支添加概要)与[工程格式](Project-Format.md#脑图概要)。

## 进阶操作

### 动图和文件框

[添加大图的确认框](Editing.md#文字与图片属性)只在工作台交互导入时出现。磁盘和实时工具的新增资源仍按各自操作目录校验，不会代替用户确认。读取已保存的大图工程请使用更新后的工具。

[引用文件框](Project-Format.md#附件引用)没有内嵌资源 ID。上下文中的 `reference` 标明相对或绝对引用。读取和校验工程只检查结构，不能由此推断源文件存在或已授权。磁盘和实时导入命令仍添加内嵌原件。重新定位、转为附加或引用、导出时打包到文件夹使用[工作台](Editing.md#附件引用与交接)。

制作 [Web 组件](Editing.md#web-组件)可用技能的 [web-component.py](../skills/mg-canvas-diagrams/examples/web-component.py) 从网址、HTML 单文件或站点目录生成新画板，再用 `apply` 添加按钮与[网页事件](../skills/mg-canvas-diagrams/references/web.md)。`read --ids` 显示入口和文件数，`read --assets` 可按路径核对项目资源。处理带 `web` 的附件时保留 `web.files` 中的全部资源及入口。`previewAutomation` 只报告 `webActions` 数量，CLI 和 MCP 的 `runAutomation` 遇到需要操作实际网页的指令会拒绝整次修改。静态渲染只显示封面。

[嵌入 GIF、文档与子画板](AI-Batches.md#动图和文件框)。磁盘 `addImageFile`、`addAttachmentFile` 读取明确路径，实时只传小型 Base64。`previewFrame` 标识预览条件，实际播放或翻页查 `canvas_media`。

动图返回 `paused` 时，工作台或系统可能已开启[减少动效](Editing.md#操作与性能)。`canvas_media` 只读取状态。需要查看播放效果时，可在工作台点该动图左下角的播放按钮，无需修改本机偏好。

### 多表报告

[建表和逐格核对](AI-Batches.md#多表报告)。用 `read --tables` 对比文本，`fitTableRows` 校正行高。大表用 `canvas_view.cells` 放大局部。

### 分组与工程锁定

[编组、变换和保护](AI-Batches.md#分组与工程锁定) · [查询草稿与临时图层状态](AI-Sessions.md#查询编辑阻塞与显式控制图层)。保存锁和临时锁的生命周期不同。

### 通用素材、变量和 JS / TS

[怎么选择控件、素材或程序](AI-Programs.md)。先读 `programmingEnabled`、`--automation` 和 `--components`。`previewAutomation` 隔离试算，显式 `runAutomation` 会提交文档修改。

### 联动与任务控件

[控件、表格映射与稳定键](AI-Programs.md#联动与任务控件)。`previewInteraction` 和 `previewScript` 只检查影响，自动执行权限留在工作台。

在磁盘批次或实时编辑中用 `card` 建[待办清单](../skills/mg-canvas-diagrams/references/interactions.md#待办清单)。用 `tools --op card` 确认后端支持 `kind:"todo"`。`text` 每行一项，保存后用 `fields.label` 更新。界面入口为「工具箱 → 待办清单」。

### 应用脚本与可重复验收

[事件序列与回放](AI-Programs.md#应用脚本与可重复验收)。`replay` 和 `canvas_plan.trialsOnly` 用于隔离试算。已运行的实例状态用 `canvas_read` 的 `runtime` 查。

### 独立代码库、自动布局和参数检查

[模块、布局与兼容报告](AI-Programs.md#独立代码库自动布局和参数检查)。`setModule` 管理旧式应用模块，JS / TS 使用 `setJSModule`。

### 多时刻截图

[检查运动和挂点](AI-Programs.md#多时刻截图)。`png --frames` 或 `canvas_snapshot` 的 `owner,times` 生成多帧拼图。检查当前播放请用普通实时截图。

### 自定义组件和局部编辑

[项目库和事件编辑](AI-Programs.md#自定义组件和局部编辑)。先用 `inspectProgram` 找到实际控制器，再区分单份参数、单个事件和库定义。

### 复制应用和复用逻辑

[独立副本、关联副本和局部引用](AI-Programs.md#复制应用和复用逻辑)。复制后根据返回的 `mapping` 验证副本和原件。修改程序能力时见[开发与回归](AI-Development.md)。

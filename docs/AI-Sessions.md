# Node CLI、授权网页与会话

[按目标选入口](AI-CLI.md) · [Windows 桌面 MCP](Desktop-MCP.md) · [编辑批次](AI-Batches.md) · [程序与回放](AI-Programs.md)

普通开发运行 `npm run preview -- --file 文件.mgcanvas`。需要从命令行向网页提交、读回、撤销或保存时才启动 `serve` 连接指定副本。它和 `show_board` 或 Windows 活动窗口各有自己的会话。会话文件和完整授权地址只在本机使用。

| 要做什么 | 去哪里 |
| --- | --- |
| 后台读写已经保存的文件 | [Node 命令](#仓库中的-node-cli) · [磁盘与会话的差别](#磁盘会话和重试) |
| 给指定网页发批次，检查撤销和保存 | [打开授权页](#在打开的-html-中编辑) · [连接 stdio](#通过-mcp-stdio-连接授权页) |
| 查询工具参数、锁定和焦点 | [页面工具](#页面画布工具) · [阻塞与图层](#查询编辑阻塞与显式控制图层) |
| 验证渲染、旧修订和重试 | [PNG 与坐标](AI-Batches.md#让-ai-读取画布-png) · [网页复测](#复测) |

## 仓库中的 Node CLI

从项目根目录使用 Node.js 24.3 或更新版本。命令把一个 JSON 对象写入标准输出。非 ASCII 字符使用标准 JSON 转义，在不同代码页下均可用 PowerShell 的 `ConvertFrom-Json` 还原中文。用 Node 直接调用可省去 npm 日志。

```powershell
# 首次使用或锁文件变化时先 npm ci
npm run build
node scripts/mgcanvas.mjs capabilities
$board = 'docs/fixtures/Meeting-Room-Mobile-QA.mgcanvas'
node scripts/mgcanvas.mjs inspect --file $board --kind connector
node scripts/mgcanvas.mjs inspect --file $board --map mind-booking
node scripts/mgcanvas.mjs inspect --file $board --id flow-submit
```

## 在打开的 HTML 中编辑

在第一个 PowerShell 窗口创建新目录并启动桥接。保留该窗口，打开标准输出 JSON 的完整 `url`。它只授权一个编辑页。目录已存在时可换一个名字。

```powershell
$demo = Join-Path $env:TEMP 'mgcanvas-first-session'
New-Item -ItemType Directory -Path $demo -ErrorAction Stop
Copy-Item -LiteralPath $board -Destination (Join-Path $demo 'board.mgcanvas')
node scripts/mgcanvas.mjs serve --file "$demo\board.mgcanvas" --session "$demo\session.json"
```

在第二个窗口运行以下命令。批次同时修改流程节点和脑图根主题。页面会立即显示两处修改，按一次撤销即可还原两处。

脑图主题的 `text` 可以包含多行。直接编写 JSON 时用 `"text":"预约评审\n确认时间"`。在代码中构造参数时，先写入真实换行，再交给 JSON 编码器。未设置 `appearance.width` 时，主题宽度最多为 300 个画布单位（整图缩放前）。自动换行只影响排版，读取 `text` 时保留原有换行。

```powershell
$demo = Join-Path $env:TEMP 'mgcanvas-first-session'
$session = Join-Path $demo 'session.json'
$state = node scripts/mgcanvas.mjs status --session $session | ConvertFrom-Json
$batch = @{
  baseRevision = $state.revision
  operationId = [guid]::NewGuid().ToString()
  operations = @(
    @{ op='update'; id='flow-submit'; fields=@{label='审批完成'} }
    @{ op='topic'; id='mind-booking'; topicId='topic-root'; fields=@{text="预约评审`n确认时间"} }
  )
}
$batch | ConvertTo-Json -Depth 12 | Set-Content -Encoding utf8 "$demo\batch.json"
node scripts/mgcanvas.mjs apply --session $session --batch "$demo\batch.json"
node scripts/mgcanvas.mjs inspect --session $session --id flow-submit
```

在页面双击流程节点，编辑节点文字。确认中文输入法候选并完成编辑，再移开焦点。再次运行最后一条命令可以读到人手提交的文字。CLI 的查询、导出和预览读取已提交到当前编辑历史的内容。未确认的输入、拖动或属性草稿会阻止远程编辑。

[打印预览](Editing.md#打印画板)是工作台界面操作。可用 `preview` 生成带工程的离线编辑器。没有对象选中时按 Ctrl+P 选范围和纸张，已选中对象时按 Ctrl+P 直接进入选区的系统打印对话框。磁盘批次和实时 MCP 均不发起系统打印。

```powershell
$state = node scripts/mgcanvas.mjs status --session $session | ConvertFrom-Json
node scripts/mgcanvas.mjs save --session $session --rev $state.revision
node scripts/mgcanvas.mjs export --session $session --out "$demo\edited.mgcanvas"
node scripts/mgcanvas.mjs preview --session $session --out "$demo\preview.html"
node scripts/mgcanvas.mjs pack --session $session --out "$demo\offline.zip"
node scripts/mgcanvas.mjs verify --file "$demo\offline.zip"
```

关掉桥接后，双击独立预览即可查看内嵌工程。也可以直接打开构建的 HTML，通过「打开项目」选择导出的 `.mgcanvas`。ZIP 包含原图随工程嵌入的 `board.mgcanvas`、可离线编辑的 `index.html` 和列出 SHA-256 及字节数的 `manifest.json`。打包和 ZIP 校验使用 PATH 中的 Python 3。新建、导出、预览和打包只接受尚不存在的输出路径。

## 通过 MCP stdio 连接授权页

普通开发预览和授权页都提供页面内的 `window.mgCanvasTools`。带 WebMCP 功能且在该页面公开 `modelContext.registerTool` 的浏览器，可以让其 WebMCP 客户端发现页面工具。普通预览还可直接从开发者控制台运行 `await mgCanvasTools.callTool('canvas_read')`。终端 CLI 的 `--session` 和外部 MCP 客户端的 stdio 需要下面的 `serve` 授权页。

按上面的步骤构建、启动桥接并打开完整授权地址。把以下配置加入支持 `mcpServers` 的客户端配置，将最后一个参数换成这次启动生成的 `session.json` 绝对路径。客户端会自行启动 stdio 子进程。

```json
{
  "mcpServers": {
    "mgcanvas": {
      "command": "node",
      "args": [
        "C:/path/to/MG-Canvas-Engine/scripts/mgcanvas-mcp.mjs",
        "--session",
        "C:/path/to/session.json"
      ]
    }
  }
}
```

一个 stdio 进程启动时固定到一个会话凭证。可把 `--session` 固定为一个绝对路径，每次先结束旧桥接，再用同一路径启动新桥接、打开它新打印的授权地址，并重启客户端里的 Map It Out MCP 连接。这样复用同一份客户端配置。若异常退出留下旧描述符，确认旧桥接已停止后清理该文件，再用同一路径启动。需要同时连接多张画板时，为每张画板配置不同的描述符路径和 MCP 连接。stdio 通过本机桥接工作，浏览器无需 WebMCP。

本地联调需要 Python 的官方 `mcp` SDK、`playwright` 和已安装的 Chrome。构建后运行 `python scripts/check-mcp-browser.py`，它会复制示例工程，在无头 Chrome 中验证工具目录、批量编辑、旧修订拒绝、撤销和授权页隔离。

内部桥接沿用 `POST /cli` 与页面轮询。命令 `tools/list` 的页面返回值为 `{tools}`，`tools/call` 的参数为 `{name, arguments}`，页面返回 MCP 工具结果。传输错误保留会话错误码，结果未知时先按页面工具说明核对修订与原操作 ID。适配器按顺序转发请求，已发给页面的命令由原会话收尾。会话描述符和授权地址均含凭证，应保存在本机。

## 页面画布工具

WebMCP 和本地 MCP 共用页面工具目录、当前工程和撤销历史。页面初始化和浏览器工作区恢复完成后注册工具。工作台按浏览器能力注册 WebMCP，联调时可直接使用页面暴露的 `window.mgCanvasTools`。[Chrome WebMCP 接口](https://developer.chrome.com/docs/ai/webmcp/imperative-api) · [完整输入 Schema](../platform/canvas-tools.ts)

| 工具 | 用法 |
| --- | --- |
| `canvas_read` | `detail:"status"` 只取状态和可选的 `ops` 参数定义。用 `ids` 精确读取，用 `query` 搜索 ID 或标签，用 `scope:"selection"` 或 `"viewport"` 限定范围。返回选择、视口、修订和一页对象，按 `nextOffset` 翻页。摘要默认 20 个，原生对象详情每页最多 10 个。 |
| `canvas_edit` | 可用 [planId 提交已预演的操作](Desktop-MCP.md#减少实时调用和传输量)。`operations` 按顺序处理节点、连线、卡片、表格和脑图。节点和卡片使用左上角整数世界坐标。边用 `from`、`to` 指定节点 ID，可显式指定端口。更新只提交改动字段。分组成员使用读取结果中的 `group`。 |
| `canvas_draw_flow` | 传入 `mermaid` 源码，或含 `nodes`、`edges` 和可选 `direction`、`groups` 的 `graph`。可用 `origin:{x,y}` 指定位置。省略时结合当前视口和已有空位选择摆放位置，并返回实际 `origin`。Mermaid 名字在每张图内有效，通过 `nodeIdMap`、`edgeIdMap` 取得文档 ID。单层 `subgraph` 成为原生流程组，返回的 `groups` 含实际组 ID、标题 ID 和成员节点 ID。 |
| `canvas_history` | 用 `action:"undo"` 或 `"redo"` 操作页面的共享历史。一个批次或一张新图对应一次撤销。 |
| `canvas_view` | `action:"fit"` 适配全图或指定 `ids`；`action:"locate"` 保持倍率并居中指定对象。用 `measureIds` 可以适配整张图并只测量关键标签。 |
| `canvas_snapshot` | 默认采集可见画布，包括当前动图帧和已绘出的附件页面，`region` 用 CSS 像素。另传 `owner,times` 可隔离渲染[多时刻截图](AI-Programs.md#多时刻截图)，裁剪用画板坐标 `world`。 |
| `canvas_media` | 按对象 `ids` 查播放状态和页码。无操作副作用。 |
| `canvas_audit` | 按 `zoom`、`minGap` 和 `minFontPx` 复查可见对象。可附 `includeGroups`、`includeMedia`。 |
| `canvas_plan` | 带 `baseRevision`，传 `operations` 预演或传 `repairIds` 取建议。确认结果后另行提交。 |

[查看图片响应、参数范围和完整复查步骤](Desktop-MCP.md#看当前画面并检查排版) · [Python 实测脚本](../skills/mg-canvas-diagrams/examples/review-live.py)

一次查询即可同时获得对象和文字尺寸。例如 `canvas_read({query:"撤销",limit:8})` 的 `objects` 与 `screenText` 通过同一组 ID 对应。`minFontPx` 和 `maxFontPx` 是对象文字按当前倍率换算的 CSS 字号，多种字号时报告两端。显式 ID、文字搜索、选区和视口读取只计量当前结果页。`viewport.width/height` 表示画布，`windowWidth/windowHeight` 表示浏览器窗口，`usableWidth` 是扣除侧栏后的适配宽度，`zoom` 给出最终倍率。`occlusions` 列出当前工具栏相对画布左上角占用的 CSS 像素矩形。工具的 `fit` 和键盘 `0` 都会避开这些浮栏。可以用 `canvas_edit` 调整节点的整数位置、宽高或节点与连线的 `labelFontSize`，再用 `canvas_view({action:"fit",measureIds:[...]})` 复核整图效果。只需看一个区域时，将区域内的对象 ID 传给 `fit` 的 `ids`。

下面的控制台示例读取修订，在当前工程新增一张图，再给其中一个节点改名。每个写操作都需要最近一次读取或编辑返回的 `baseRevision`，以及本次请求独有的 `operationId`。

```js
const call = async (name, args) => {
  const { structuredContent } = await window.mgCanvasTools.callTool(name, args);
  if (!structuredContent.ok) throw new Error(JSON.stringify(structuredContent));
  return structuredContent;
};
const page = await call("canvas_read", { limit: 1 });
const drawing = await call("canvas_draw_flow", {
  baseRevision: page.revision, operationId: crypto.randomUUID(),
  mermaid: "flowchart TD\nA[提交申请] --> B{审核通过}"
});
await call("canvas_edit", {
  baseRevision: drawing.revision, operationId: crypto.randomUUID(),
  operations: [{ op: "update", id: drawing.nodeIdMap.A, fields: { label: "提交申请表" } }]
});
await call("canvas_view", { action: "fit", ids: drawing.nodeIds, measureIds: [drawing.nodeIdMap.A] });
```

重试时原样重发上一次完整请求，包括当时的修订和请求 ID。回执的 `appliedRevision` 是首次提交时的版本，`revision` 是当前版本。收到 `STALE` 时先重新读取相关对象，收到 `BUSY` 时可读取 `blockingReasons`。失败的编辑批次保留批次前的文档，`operationIndex` 从零开始，Mermaid 语法错误带行列。普通编辑页将成功的内容变更交给浏览器自动保存。授权页沿用「保存到工程文件」或 CLI 的 `save` 来写磁盘。

构建后运行 `python scripts/check-canvas-tools-browser.py`。该脚本在独立 Chrome 配置中分别通过原生 WebMCP 和页面入口执行同一组操作，核对实际 Canvas 绘制的字号、两张图复用 Mermaid 名称、两个中文分组、请求重放和刷新恢复。加上 `--replay 验收目录` 可重放追加布局的原始调用，目录中包含 `seed.mgcanvas` 和 `calls.json`。

## 磁盘、会话和重试

| 入口 | 读取及写入的位置 | 并发规则 |
| --- | --- | --- |
| `--file` | 指定文件。`apply` 执行成功即保存 | 从 `inspect/status` 取磁盘修订填入 `baseRevision`。保存时持有同路径的排他锁，检查文件身份、修改时间与内容哈希，在同目录原子替换 |
| `--session` | 已授权页面的当前文档、原图和撤销历史 | `apply` 需要会话修订，一批一次撤销。`save` 或「保存到工程文件」再检查载入时或上次保存后的磁盘修订，成功才标记相应快照已保存 |
| 页面「导出」 | 浏览器下载的独立工程副本 | 保留当前页面草稿和绑定的磁盘文件。发生磁盘冲突时可用它或 CLI 的 `export --session` 另存 |
| 普通离线 HTML | 文件导入、浏览器本地副本或下载 | `preview` 生成的编辑器与 Windows 共用工作台布局。直接打开 HTML 即可编辑。「保存」写入浏览器，「文件 → 另存为」下载工程副本 |

离线批处理可用 `new --out blank.mgcanvas` 建立空白项目。对磁盘文件运行 `status --file` 后，用它的修订构造同样格式的批次，再运行 `apply --file ... --batch ...`。撤销记录只保留在当前编辑会话，重开工程重新开始一段历史。`undo`、`redo` 和 `save` 接受 `--session`、`--rev`。

会话 `apply` 收不到响应时，先用 `receipt --session ... --id ...` 查询。`appliedRevision` 是该批次生效时的修订，`revision` 是当前修订。在原会话内，相同 ID 和相同批次可以取回旧结果。更改已用 ID 的内容返回 `ID_CONFLICT`，新 ID 提交旧修订返回 `STALE`。页重载、会话重启、找不到凭证或磁盘命令断连时，先读取当前文件或编辑页并核对内容，再决定是否创建新批次。每个会话最多保留 4096 个成功批次的回执，容量用尽时可保存再开始新会话。

回环地址是 `127.0.0.1`，默认由系统分配端口。页面与 CLI 分用各自的随机凭证。服务校验端口对应的 Host 与 Origin，只接受已声明的命令，保存目标固定在启动时指定的工程。关闭启动命令即可停止服务。开发 CLI 会回收能确认由本机已退出进程留下、且属于同一项目的锁和暂存内容。活跃锁、旧式锁和无法确认归属的锁会报告 `BUSY`。桌面工作台和开发 CLI 使用同一路径的保存锁。直接写文件的程序可照常操作，工作台和 CLI 会在替换前复核磁盘版本。

| 退出码 | 含义 |
| --- | --- |
| 0 | 成功，含无变化批次 |
| 2 | 命令、数据或文档校验错误 |
| 3 | 修订、操作 ID、目标已存在、活动编辑或文件锁冲突 |
| 4 | I/O、授权、会话离线或 PNG 运行时依赖及渲染错误 |
| 5 | 请求结果未知，先查询状态与回执 |

## 查询编辑阻塞与显式控制图层

对打开的授权页面运行 `edit-state --session` 可读取所选对象 ID、选中的主题范围、聚焦主题、组内范围、`busy`、`activeDraft` 及 `blockingReasons`。可选的 `--id` 将 `layers` 限定为一个对象。每一层分别报告 `locked`、工程锁定标记（仅已保存锁定时含 `savedLock:true`）、`directlyHidden`、实际 `hidden`、导致连线隐藏的端点 `hiddenBy` 和原因码。状态响应只含标识和状态；正在输入的文字与表单数值始终留在页面。

```powershell
$state = node scripts/mgcanvas.mjs edit-state --session $session --id flow-submit | ConvertFrom-Json
$state | Select-Object selectedIds,activeDraft,blockingReasons,stateRevision
$state.layers | Format-Table id,locked,hidden,directlyHidden
```

`INSPECTOR_DRAFT` 表示属性有未提交的值；只有焦点时是 `INSPECTOR_FOCUS`，同样阻塞写入。`TEXT_EDITOR`、`MIND_TOPIC_DRAFT`、`PATH_DRAFT`、`PROPERTY_PREVIEW`、`FLOW_EDIT`、`INK_STROKE` 指向相应的输入或预览；`POINTER_GESTURE`、`PATH_TOOL`、`SAVING`、`IMPORTING`、`REOPENING` 指出交互或文件操作占用。层级原因 `LOCKED`、`HIDDEN`、`HIDDEN_ENDPOINT` 可与这些页面原因共存。涉及组、顺序或关联对象的文档编辑还需通过现有事务校验。

要主动修改某一图层，可执行以下示例。每条命令给一个目标 ID、一个明确布尔值以及 `edit-state` 返回的 `stateRevision`。该版本绑定本次页面、文档、锁定和可见性。编辑文档仍使用 `revision`。无效或陈旧请求保留页面状态，活动草稿返回 `BUSY`。响应丢失时先重新读取状态。

```powershell
$state = node scripts/mgcanvas.mjs edit-state --session $session --id flow-submit | ConvertFrom-Json
$locked = node scripts/mgcanvas.mjs set-layer --session $session --id flow-submit --rev $state.stateRevision --locked true | ConvertFrom-Json
node scripts/mgcanvas.mjs set-layer --session $session --id flow-submit --rev $locked.stateRevision --locked false
```

`--visible false|true` 使用页面的隐藏/显示规则。隐藏节点会同时隐藏其绑定连线；显示受隐藏端点影响的连线也会显示相应端点。响应的 `affectedIds` 列出实际变化的层，锁定状态独立保留。`set-layer` 仅改变本次打开期间的临时状态，不写入工程，也不增加文档修订或撤销步骤。对工程锁定执行 `--locked false` 会返回 `CONFLICT`，须用 `setLocked` 显式解锁。

## 复测

```powershell
npm run check:syntax
npm test
npm run build
npm run check:bundle
npm run obsidian:bundle
npm run check:ui-smoke
npm run check:storage-smoke
npm run check:clipboard-smoke
python scripts/check-ai-browser.py
python scripts/check-ai-browser.py --runtime
python scripts/check-ai-browser.py --png
python -B scripts/check-ai-browser.py --png --arrange --out (Join-Path $env:TEMP ('mg-arrange-proof-' + [guid]::NewGuid()))
```

`--png` 额外使用 Pillow 作为独立 PNG 解码器。它比较实际中文字形、嵌入图片四个象限和旋转三角形的内外像素，在实际页面检查草稿保密、阻塞写入、直接及间接隐藏、陈旧状态和显式解锁，并测试浏览器缺失、像素超限及输出防覆盖。加 `--out 新目录` 可保留 PNG 与可重开的测试工程。

`--arrange` 用 Pillow 在磁盘和真实页面的两种缩放下独立定位负坐标色标，按同版 `inspect` 确认 ID，再用捕获版本改文字、顶边对齐、横向等距和置顶。它核对屏上几何、一次撤销与重做、保护图层引发的整批回滚及两端导出的工程字节。页面更新后旧 PNG 请求得到 `STALE`。关桥后还会在断网 HTML 中重开排列结果并核对原图资源。`arrange/` 内保留编辑前后 PNG、初始与结果工程及记录坐标、版本和返回 ID 的 `verification.json`。

浏览器验收使用本机 Python Playwright 和 Chrome 或 Edge 的独立无界面配置。可用 `--browser EXE` 指定浏览器，用 `--out 新目录` 保留工程、HTML、ZIP、实际离线页面截图和验证记录。测试从真实页面的几何输入框和主题树读取布局坐标及后代层级，并核对一次撤销、重做和离线重开。测试还会在页面批次生效后切断调用方连接，随后真实编辑页面并核验回执。两个写入者交换保存顺序，另有两个独立 CLI 进程争用同一修订的回归。结构编辑验收分别从磁盘和浏览器会话加载含图工程，检查根分支误删整批回滚、新建和删除 ID、一次页面撤销与重做，以及回执重读。关闭桥接后，两份 HTML 均在断网 Chromium 中展示，再导入两份导出工程并重新导出，比对全部结构和原图字节。保留结果时，根目录存会话样例，`disk/` 存独立磁盘样例。

`--runtime` 单独创建临时计数器工程。检查脚本预演没有激活应用，再在浏览器点击验收、输入数字和复位。通过 CLI 会话核对实际状态及事件次序，确认工作台与原工程都没有待保存的编辑。

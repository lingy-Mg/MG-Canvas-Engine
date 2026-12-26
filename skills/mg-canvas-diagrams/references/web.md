# 制作能和画布联动的 Web 组件

用户希望在画板内显示、操作网页，或用网页驱动其他控件时，使用原生 Web 组件。只需要可点开的链接时用普通链接，需要保留一个供下载的文件时用普通附件。

[可直接打开的工程](../examples/web-events.mgcanvas) · [建板脚本](../examples/web-component.py) · [画布事件源码](../examples/web-events.json) · [网页事件源码](../examples/web-site/guide/guide.js)

## 从网址、HTML 或文件夹建板

用 Python 3 标准库运行。下面从技能目录执行，按输入选一条。输出使用新路径，放到网站目录之外。用户给的是 HTML 代码时先保存为 UTF-8 的 `.html` 文件。

```powershell
python -X utf8 examples/web-component.py --url "https://example.org/" --out 网址.mgcanvas
python -X utf8 examples/web-component.py --html 页面.html --out 单页.mgcanvas
python -X utf8 examples/web-component.py --project examples/web-site --entry guide/index.html --out 行程.mgcanvas
```

- 网址保存 HTTP 或 HTTPS 链接，生成工程时不访问网站。对方需要允许嵌入，网页消息还需网站主动接入。
- 单文件应包含用到的样式、图片和脚本。有相对路径引用时选择 `--project`，打包可以分发的静态目录。不要把开发仓库、密钥或私有文件一起带入。动态服务需要已部署的网址。
- 多个项目需要互跳时，把它们的共同父目录作为根。保留原始文件名、大小写和层级。例如[选时页](../examples/web-site/guide/index.html)以 `../route/index.html` 打开[路线页](../examples/web-site/route/index.html)，两页都引用 `../site.css`。入口写相对根的路径，不带开头斜杠。默认按根目录 `index.html`、`index.htm`、唯一 HTML 页的顺序选择。项目最多 4,096 个文件，画板全部资源合计不超过 48 MiB。
- 脚本创建易读 JSON v3 工程，网页对象 ID 是 `page`，默认位于 `(0,0)`，尺寸 `640 × 450`。`kind:"attachment"` 配合 `web.kind` 区分 `url`、`html` 和 `project`。项目里 `web.entry` 是入口路径，`assetId` 指向入口字节，每条 `web.files` 记录包含 `path` 和 `assetId`。文件随画板保存。不能把 `web` 写成普通 `control` 的类型。

已有画板优先保留原组件、编程编号和外部引用。工作台可直接拖入链接、文件或目录。也可从专业模式「组件 → 可编程控件」拖入 Web 组件，在右侧切换网址、HTML 文件或项目文件。向右侧文件列表拖放可增补资源，点 × 删除文件，删除入口后重新指定入口。需要合入已有工程时，可在新版工作台复制生成的组件及配套控件一起粘贴。跨板复制后检查外部引用。

## 让画布和网页双向通信

从上面的 `行程.mgcanvas` 开始。先看 `tools --script js` 中的 `js.web`。磁盘写入使用支持该能力的后端。没有合适后端时可直接打开随包示例，在工作台按 F4 编辑并另存。

使用可信源码时，在下列命令的子命令前加 `--repo <仓库根目录>`，例如 `python -X utf8 examples/mgcanvas.py --repo $repo verify 行程.mgcanvas`。个人技能目录已有 `local-repo.txt` 时，`$repo` 可取该文件指定的源码根目录。默认 `verify` 还可能检查本机安装版。旧桌面版可能无法识别 `Web01`，报 `scriptObjects` 无效。若 `desktopCompatible:false`，保留工程和编号，说明目标版本不兼容，用随包工作台演示，分别报告源码与安装版的结果。

```powershell
python -X utf8 examples/mgcanvas.py tools --script js
$board = python -X utf8 examples/mgcanvas.py verify 行程.mgcanvas | ConvertFrom-Json
python -X utf8 examples/mgcanvas.py apply 行程.mgcanvas --rev $board.revision --ops examples/web-events.json
python -X utf8 examples/mgcanvas.py read 行程.mgcanvas --assets
python -X utf8 examples/mgcanvas.py read 行程.mgcanvas --automation
python -X utf8 examples/mgcanvas.py verify 行程.mgcanvas
```

这组操作只应用一次。它在网页左边放置回执和三个按钮，绑定网页程序，再预演跳转。`setProgram.id` 使用对象的实际 ID，例如 `page`。在画布程序内按右侧显示的编程 ID 取对象，旧画板可能仍用 `附件01`。复制时脚本中的静态 `canvas.get` 引用随副本更新。

**画布按钮**　事件选 `press`。连接后发一条带参数的消息。

```js
const web = canvas.get("Web01")
if (web.ready) web.send("add", 1)
```

**本地 HTML 页面**　工作台自动提供 `window.mgCanvas`。在页面脚本中接收消息并回传结果。`on` 返回取消监听的函数。

```js
const count = document.querySelector("#people")
mgCanvas.on("add", step => {
  count.value = Number(count.value) + step
  mgCanvas.emit("count", { people: Number(count.value) })
})
```

**Web 组件自己的程序**　选中网页按 F4，选择「网页事件」，或用 `setProgram` 设置 `event:"web"`。`self` 就是该网页，`canvas.get("status")` 是示例中的画布显示控件。

```js
if (event.type === "message" && event.name === "count") {
  const receipt = canvas.get("status")
  receipt.value = event.data.people + " 人同行"
  self.send("reply", "画布已收到 · " + receipt.value)
}
```

| 场景 | 用法 |
| --- | --- |
| 查看状态 | `web.kind === "web"`。读取 `source`、`entry`、`url`、`ready` 和 `canGoBack`。`canvas.query({kind:"web"})` 列出可访问网页 |
| 切换页面 | `web.navigate("/route/index.html")` 或设置 `web.url`，也可 `back()`、`home()`、`reload()`。项目按当前页解析相对路径，网址只允许同源导航。换页后等待下一次 `load` 再发送 |
| 页面接入 | `event.type === "load"` 时可用 `event.url` 判断当前页面，发送初始数据 |
| 页面回传 | `message` 对应 `mgCanvas.emit(name, data)`。读取 `event.name`、`event.data`。双方也可以用 `postMessage(data)` 发送名称为 `message` 的消息 |
| 点击与选择 | 本地 `click` 对应按钮、链接或带 `data-mg-event` 的元素，`change` 对应有标识的输入框、下拉框和文本域。名称优先取 `data-mg-event`，其次 `id`、`name`。读取 `event.value`。密码、文件和隐藏输入框不自动回传 |

画布程序只通过对象和消息与网页通信。不要从画布脚本直接访问 DOM。消息使用可序列化的 JSON，限制在 65,536 个字符和 16 层嵌套以内。每次程序最多 32 个网页操作，单页每秒最多处理 32 个事件。避免消息循环。关闭编程时保留已有程序，不代用户开启。

## 外部网站如何接入

外部网站没有自动注入的 `mgCanvas`。可控制网站源码时，先按实际部署限制允许嵌入的父页面，再在页面入口监听工作台给当前框架的通道。下面用公开计数演示。每次重新加载使用新端口，双方发送 JSON 字符串。普通第三方网页无法直接读取 DOM 或自动上报选项。

```js
window.addEventListener("message", e => {
  if (e.source !== parent || e.data?.type !== "mg-web:connect" || !e.ports[0]) return
  const port = e.ports[0]
  port.onmessage = e => {
    const { name, data } = JSON.parse(e.data)
    if (name === "add" && Number.isFinite(data)) {
      const count = document.querySelector("#people")
      count.value = Number(count.value) + data
      port.postMessage(JSON.stringify({ type: "message", name: "count",
        data: { people: Number(count.value) } }))
    }
  }
  port.postMessage("ready")
})
```

## 实际验收

1. 用 `read --ids` 核对入口与文件数，`read --assets` 查每个引用，`read --automation` 查控制对象和事件。`verify` 验证工程。`previewAutomation` 的 `webActions` 表示计划操作数，不发送消息。CLI 和 MCP 的 `runAutomation` 无法派发网页操作。
2. 如果先看到预览封面，点右下角「编辑」。选中 Web 组件，按「加载网页」。点画布「加一位」，人数应从 1 变为 2，画布和页面都显示「2 人同行」。在「操作网页」中改选 13:00 并点确认，画布回执应依次更新。
3. 用画布按钮和网页链接分别进入路线页并返回。核对两个子目录的相对链接、共用样式和脚本。保存重开后重新加载网页，再检查一次。静态 PNG、封面或一次预演都无法证明实际交互已通过。
4. 交付原生工程。需要离线工作台时执行 `python -X utf8 examples/inline-board.py render 行程.mgcanvas --out 行程.html`。保留画板和引用的所有资源，说明实际验证范围。

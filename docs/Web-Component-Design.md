# Web 组件与 HTML 项目

[打开交互原型](prototypes/web-component.html) · [现有组件库](Programming.md#组件库的两种布局) · [工作台设计规范](Design.md)

**把网页直接拖到画布上，松手就显示。** 也可以先拖一个空的 Web 组件，在右侧填导航链接、选择 HTML 文件、打开全屏源码编辑器或放入多个文件。两条路径创建同一种对象。无需先建预设、保存文件或打开开发工作台。

## 先试一次

在[工作台](Editing.md#web-组件)直接拖入本页旁边的 `prototypes/islands/` 文件夹即可试用。点组件上方的「操作网页」进入网页。也可以单独打开[设计原型](prototypes/web-component.html)，保留旁边的 `islands/` 文件夹。以下三步演示原型中的交互。

- 拖左侧「Web 组件」到画布，右侧切换到「HTML 代码」，输入 `<h1>周末出发</h1>` 并点「应用到画布」。也可直接拖入本机的 HTML 文件。
- 拖「海岛手册」到画布，点「操作网页 → 查看步道 → 进入展馆」。选择 13:00，点「返回画布」移动组件，再进去查看。点「返回步道」可以从展馆回到手册，右侧「回到首页」直接回到起点。
- 「海岸配色」演示自包含的单文件，「海岛船期」用本地数据模拟网址。原型不请求外部网站，不上传文件。自己选的文件和输入的代码仅静态预览入口 HTML 和内联样式。完整资源引用、脚本和跨项目跳转由随附样例演示。

## 放到画布上

| 放入的内容 | 导入结果 |
| --- | --- |
| 网页链接 | 识别浏览器拖出的网页链接，固定为导航入口，在组件内加载。普通文字粘贴仍沿用原有行为 |
| 一个 `.html` 或 `.htm` 文件 | 作为单文件显示。若还引用外部文件，可直接补入项目目录 |
| 整个文件夹或一组包含 HTML 的文件 | 保留目录结构，放成一个 HTML 项目。优先打开根目录的 `index.html`，其次是 `index.htm`，否则打开唯一的 HTML |
| 「组件 → 原型设计 → Web 组件」 | 在落点放空框，展开右侧「内容来源」。也可把链接、文件或文件夹拖进空框。关闭编程后入口保留在「素材库 → 全部」 |

没有明确首页时，右侧列出候选页及完整相对路径。没有 HTML 的普通文件夹沿用原导入逻辑。带网站首页和 README 的目录优先按网页识别。单个 Markdown 文档连同配图仍按[已有逻辑](../app/markdown-files.ts)导入。

## 右侧属性

选中后显示「内容来源」，三个选项共用同一块区域。空组件也可以点「设置内容」展开面板。

| 选项 | 可做的事 |
| --- | --- |
| 网址 | 输入或粘贴完整导航链接，回车应用。需要恢复起点时点「回到首页」 |
| HTML 文件 | 默认显示文件名和大小。可以更换文件，或点「编辑源码」打开全屏纯文本框，粘贴或修改 HTML。支持内联样式和脚本 |
| 项目文件 | 拖到文件列表中即可追加文件或整个子目录，也可以用按钮选择。点行末 × 删除。重名文件按完整路径区分，替换同路径文件前提示 |

**固定的是组件的起点。** 网页没有地址栏。编辑者可以从属性面板改起点，浏览时翻页、滚动、输入都不会改写它。网址、单文件选择和源码修改点「应用到画布」提交。直接拖入、项目文件增删和入口选择立即生效，可在画布上撤销。删除当前入口后暂停加载，请另选一个 HTML 或撤销。原始磁盘文件不变。

## 多文件与跨项目跳转

将需要一起使用的目录放进同一个根目录，或一起拖入多个同级项目文件夹。整个项目组在一个组件里浏览。普通链接仍用原写法，无需给每张页面创建组件或手工逐条绑定。示例的文件可以直接查看。

```text
islands/
  index.html
  guide/
    index.html
    routes/lighthouse.html
    styles/guide.css
    images/bay.svg
  museum/
    index.html
    visit.js
    modules/slots.js
    data/场次.json
```

| 从哪里发起 | 文件里的引用 | 应得到的结果 |
| --- | --- | --- |
| [手册首页](prototypes/islands/guide/index.html) | `./routes/lighthouse.html?start=harbor#walk` | 打开二级页面，保留查询参数和锚点 |
| [步道页](prototypes/islands/guide/routes/lighthouse.html) | `../../museum/index.html?from=guide#visit` | 在当前组件打开展馆，展馆里的普通链接能回到手册 |
| [手册样式](prototypes/islands/guide/styles/guide.css) | `url("../images/bay.svg")` | 从样式表所在目录解析，共享给其他页面 |
| [展馆脚本](prototypes/islands/museum/visit.js) | `import("./modules/slots.js")` | 在站点环境加载模块，[模块](prototypes/islands/museum/modules/slots.js)再用 `import.meta.url` 定位并读取中文名 JSON |

### 怎样保留文件引用

- **按文件路径加载。** 每个组件维护自己的文件清单。页面使用虚拟根地址，按[地址规则](https://developer.mozilla.org/en-US/docs/Web/API/URL_API/Resolving_relative_references)解析 HTML、CSS 的 `url()` 与 `@import`、字体、图片和脚本。脚本模块的相对依赖按模块所在路径解析，项目中的 `fetch` 和 XHR 可读取本地数据。以 UTF-8 编写文本文件。
- **根目录只确定一次。** 拖入 `islands/` 时，`/guide/` 和 `/museum/` 从同一个根开始。`./` 和 `../` 保留原目录关系。各自需要独立 `/assets/` 的两个站点应分别放置。跨项目跳转要求共享一个目录树，不会跳到另一个组件的文件里。
- **明确资源边界。** 导入时只取选定文件和文件夹，跳过点开头的目录及文件和 `node_modules`。单拖 HTML 后可在「项目文件」追加缺少的样式表或图片目录。导入已构建的静态站点，使用本地依赖。外部 CDN、后端接口、服务端路由和依赖浏览器存储的应用不在本地项目支持范围内。已有线上地址可改用「网址」。
- **按真实站点验收。** 直接从磁盘打开时，浏览器对[本地文件来源](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Same-origin_policy#file_origins)的处理可能限制模块和数据请求。原型双击打开可使用链接、图片、样式和普通脚本。在本机用静态服务打开 `prototypes/web-component.html` 还可验证展馆的动态模块和 JSON，选择 13:00 时应看到「余 8 席」。

## 画布和网页怎样共用鼠标

1. **排版。** 单击选中，拖主体移动，拖边角改尺寸。滚轮和手势交给画布。缩放画布时整个网页等比缩放，改变组件宽高时网页重新排版。
2. **操作网页。** 双击或点选框外的「操作网页」。触屏点选后用同一个按钮。输入、滚动和文字选择交给网页。一次只操作一页。
3. **返回画布。** 点网页外侧常驻的「返回画布」或点画布空白处。工作台能收到 Esc 时也可退出。保留当前页和输入状态。项目内的导航历史与画布撤销分开，「回到首页」恢复指定入口。

## 网址模式的消息接口

本地 HTML 和项目内置 `window.mgCanvas`，见[画布与网页联动](Programming.md#让网页和画布互相传递消息)。外部网址由网站自己接入。工作台在框架加载后把一个新的 `MessagePort` 交给当前页。页面监听下面的连接请求，并通过该端口发送字符串 `ready`。之后双方只通过该端口传递 JSON 字符串。示例只处理一个公开的计数值。

```js
window.addEventListener("message", e => {
  if (e.source !== parent || e.data?.type !== "mg-web:connect" || !e.ports[0]) return
  const port = e.ports[0]
  port.onmessage = ({ data }) => {
    const packet = JSON.parse(data)
    if (packet.name !== "add" || !Number.isFinite(packet.data)) return
    const output = document.querySelector("#count")
    const count = Number(output.value) + packet.data
    output.value = count
    port.postMessage(JSON.stringify({ type: "message", name: "count", data: { count } }))
  }
  port.postMessage("ready")
})
```

网站可按部署环境限制允许嵌入它的父页面。接入请求不包含画板内容。网址可能重定向，`ready` 只说明当前页面已接入，不能证明网站身份。画布脚本无法读取跨域网页 DOM，也不会自动获得网站内的点击、表单值或浏览历史。页面可以主动发送 `message`、`click` 或 `change`，画板程序应检查消息名称和数据类型再使用。

## 工程与运行

- **随画板带走。** 网址保存固定入口。单页和项目保存入口路径及「相对路径 → 资源」清单，文件内容按现有[工程资源机制](Project-Format.md)去重。拖入先显示，再随画板正常保存，原目录移动后仍能使用。复制、撤销、重做和跨板粘贴带齐依赖。网页的临时输入、登录状态和访问历史不写进画板。
- **分层显示。** 场景派生边界和遮挡，工作台管理网页、手势和焦点，渲染器绘制封面。网页不能盖住上层对象或抢点击。导出图片、打印、缩略图和只读 HTML 使用静态封面或名称，不联网、不运行页面脚本。
- **隔离运行。** 用户主动拖入或应用后立即显示。粘贴 HTML 文件时先预览静态内容，点「加载网页」后才运行脚本并接入网页事件。重开画板或粘贴已有 Web 组件时先显示封面，由接收者决定是否联网或运行内容。网页不获得画板、本机文件和工作台接口权限。只在授权项目范围内导航，外部跳转需明确操作。CLI 和实时 MCP 只传配置及资源，不代替用户授权。
- **平台验证。** 浏览器用受限的 `srcdoc` 框架。原生工作台通过 `mgweb` 协议返回固定的隔离页，再通过单次消息通道载入内容。在线站点可能[禁止嵌入](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors)。可以「回到首页」重试或「返回画布」。

## 首轮验收

- 从文件管理器直接放入 HTML、文件夹和多个文件，与先放置空组件再从右侧设置得到相同结果。选错入口能更换，更新失败原内容不丢。
- 跨项目往返后仍能读取相对路径、根路径、同名文件、中文和空格路径、CSS 图片、模块、字体和 JSON。断网、缺资源、无首页或网站拒绝嵌入时可恢复。
- 保存、移走原文件、离线重开，再复制到另一块画板。检查资源完整、登录与输入信息未带走、旧工程仍可打开。
- 分别在浏览器、Windows WebView2 和 Android WebView 验证拖拽、重叠、焦点、中文输入、手势、导航限制和脚本隔离。

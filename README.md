**简体中文** · [English](README.en.md)

画板打不开或保存失败时，请保留原件。参阅[找回画板与保护原件](docs/Board-Recovery.md)查找各平台的历史副本。

[Obsidian 桌面插件](obsidian-plugin/README.md)支持在库中直接编辑和自动保存 `.mgcanvas`。点「笔记库 → 插入实时笔记」让卡片跟随整篇 Markdown、标题或块，也能在侧栏实时阅读原文。在笔记中用 `![[项目计划.mgcanvas|640x360]]` 预览整板。支持跨画板搜索正文和标签、反链定位、Bases 画板视图、索引笔记和 JSON Canvas 互转。

Windows 版点右上角「… → 设置」，在专业模式打开[「自定义界面」](docs/Editing.md#windows-自定义界面)。可以把常用按钮从「更多」拖到顶栏或画布四角，也能拖回去收起。应用后，本机打开的工作台窗口一起切换。

试用[通用组件库与画板编程](docs/Programming.md)。专业模式下点「组件」打开素材库或[原型设计](docs/Programming.md#原型设计)。可拖入浏览器和手机外框、图形及交互控件，也可点选「任意多边形」逐点绘制。Windows 版默认在左侧打开，点 × 收起。单张图片、脑图也能右键存为组件。可在「设置 → 创作与输入」关闭「原型设计」。开启后按 F4 编辑 JavaScript、TypeScript 和对象变量。用[双台计价器](docs/fixtures/Counter-10.mgcanvas)测试复制和解组，在[晨星 10](docs/fixtures/Dawn-10.mgcanvas)里试播分离与回收。请用当前源码构建的工作台打开。旧式应用见[组件工作台](docs/Component-Studio.md)。

# ![图个明白 · Map It Out](docs/images/map-it-out.png)

**图个明白**是一款适用于 Windows、Android 和 macOS 的无限画布工具。你可以先贴一张便签记下想法，拉出一棵思维导图拆解任务，再把办事顺序连成流程。文字、图片、表格和压感笔迹都可以放在同一张画板上，存成一个能继续编辑的 `.mgcanvas` 文件。

[下载 Windows、Android 和 macOS 版](https://github.com/lingy-Mg/MG-Canvas-Engine/releases/latest) · [AI 安装与使用](docs/AI-Quickstart.md) · [Android 使用指南](docs/Android.md) · [下载示例画板](docs/fixtures/Book-Swap.mgcanvas?raw=true) · [使用许可](LICENSE)

Windows、网页版和安卓平板共用工作台。默认打开**轻量模式**。双击画布写字，拖入或粘贴图片。底栏提供选择、便签、图形、连线、脑图和画笔，安卓平板还可点「多选」拖框选择。左上角的橙色笑脸可以打开最近画板。打开右上角的「设置」调整外观和语言，或切换到**专业模式**。Windows 先点「…」，手机从「菜单 → 设置」进入。

两种模式共用同一个 `.mgcanvas` 工程。收到带表格、甘特图、日历或控件的画板，可以直接打开、查看、加便签并保存。创建这些内容时切换到专业模式，原有工具、快捷键和个人布局都在。下面涉及高级工具的操作以专业模式为例。详见[工作台模式](docs/Editing.md#工作台模式)。

点底部「组件」放置[按钮、输入框、下拉框等](docs/Interaction-Guide.md)，在画布上直接操作，选中后在右侧编辑。打开[版本发布示例](docs/fixtures/Interaction-Table.mgcanvas?raw=true)可试用表格、脑图和甘特图双向同步。从「组件 → 原型设计 → … → 表格绑定」按记录生成节点。[展览排班示例](docs/fixtures/Interaction-Launch.mgcanvas?raw=true)包含表单、甘特窗口和自动脚本。普通规则随画板生效，自动脚本需单独授权。扩展脚本与表格映射使用 v10，请保留旧工程副本。详见[画板脚本使用手册](docs/Scripting.md)。

试试[极光 08 · 冰湾发射与分段回收](docs/fixtures/Polaris-08.mgcanvas)。选择「手动回收」，点「启动发射」，把顶部时间轴拖到第 38 秒后点「开伞」。选中发射按钮按 F2，打开「开发工作台 → 调试」，可以拖动挂点或一次预览多个时刻。[操作与复用](docs/Interaction-Guide.md#试用画板应用) · [用实时 WebMCP 从空板生成并检查画面](scripts/aurora-demo/README.md#极光-08)

轻量模式在「设置 → 语言」选择简体中文或 English，专业模式在「设置 → 常用设置 → 界面语言」切换。语言选择保存在本机，切换后可接着编辑同一张画板。[界面语言与性能验证](docs/Localization.md)

## 用一张图筹备社区换书日

有人带来一本旧书，怎么领券、挑书，又该找谁帮忙？左边的便签记下时间、地点和换书规则。右边的脑图把准备工作分给场地和人手。沿底部的箭头走一遍，就是读者到场后的换书流程。

![工作台里的社区换书日画板。左侧是活动便签，右侧是准备脑图，底部是四步换书流程和绘图工具栏](docs/images/book-swap-workbench.png)

**打开这张图试试。** 双击下载的 `Book-Swap.mgcanvas`，选中脑图里的「人手 / People」，按 Tab 添加一项「补充书券」。再拖动下方「领书券」的方框，两边的箭头会跟着走。按 Ctrl+S 保存，下次可以接着改。[查看画板导出的 PNG](docs/images/book-swap.png)

<details>
<summary>看看新增的「补充书券」在大纲里是什么样</summary>

选中脑图，点工作区上方的「大纲」。刚加的任务就在「人手」下面，点左侧的复选框可以标记完成。

![同一棵脑图的大纲视图，人手分支下的补充书券已被选中](docs/images/book-swap-outline.png)

</details>

## 从文档开始，把结果带走

| 手头有什么 | 可以怎么用 |
| --- | --- |
| 同一任务跨图跟踪 | 把脑图主题或流程节点拖到日历日期格，或拖动甘特行的链条关联现有任务。勾选、重开与改期会同步。[试用冬日书市](docs/fixtures/Task-Links.mgcanvas?raw=true) · [任务绑定](docs/Task-Links.md) |
| 一份项目计划 | 打开「工具箱」，选「甘特图」放到画布。点单元格编辑，拖任务条改期，按依赖顺延。已有脑图也可切换到甘特图视图。[试用开馆计划](docs/fixtures/Canvas-Gantt.mgcanvas?raw=true) · [甘特图操作](docs/Editing.md#甘特图) |
| 一份会议提纲 | 从 Markdown、OPML 或 Word（`.docx`）导入脑图。用「大纲」逐条编辑，切回「脑图」查看自动排好的分支。 |
| 几张参考图和零散笔记 | 把图片、便签、Markdown 文档和表格放在一起，用压感笔圈出重点，也可以把脑图主题直接连到流程节点。 |
| 一张要分享的画板 | 导出整板 PNG 或可缩放的[只读 HTML](docs/Editing.md#导出画板为-html)，或将整板复制为 Markdown 粘贴到文档或 AI 对话。把 `.mgcanvas` 工程发给对方，连同内嵌图片和可下载附件一起交接。 |
| 一张要打印的画板 | 选择「文件 → 打印…」或按 Ctrl+P。有选区时直接打开系统打印对话框。未选中对象时可预览整板、放大框选局部或[分成多页打印](docs/Editing.md#打印画板)。 |
| 一棵要放进报告的脑图 | 在 Windows 的「文件 → 导出」页面下方选择脑图的 SVG、PDF 或 PowerPoint。SVG 保留矢量图形与文字，PDF 和 PowerPoint 各把脑图放在一页。 |

[画布操作与快捷键](docs/Editing.md) · [脑图导入与导出](docs/Editing.md#思维导图) · [整板 Markdown](docs/Editing.md#整板-markdown)

## 下载与许可

Android 9 及以上设备请按设备架构选择 ARM64 或 x86_64 安装包。旧版若仅提供通用 APK，可直接使用。Mac 用户可下载通用 DMG（Apple 芯片和 Intel）。Mac 版采用临时签名，未经 Apple 公证，首次打开时系统可能提示无法验证开发者。

Mac 版请先把应用拖到「应用程序」。在专业模式的「设置 → 工程与启动」里可以开启后台预热和登录预热。开启「显示画板缩略图」并保存后，选中工程按空格键可在访达快速查看。加密画板不含预览。[Mac 预热与快速查看](docs/Editing.md#mac-预热与快速查看)

在发行页下载 `Map-It-Out-版本-windows-x64-setup.exe`，用同页的 `.sha256` 文件校验。安装包按当前用户安装，包含桌面工作台和 `mgcanvas.exe`。从 0.2.17 起，安装向导、开始菜单和 Windows「已安装的应用」均显示「图个明白 · Map It Out」。从 MG Canvas 升级会沿用原安装目录。[Windows 发行版本](https://github.com/lingy-Mg/MG-Canvas-Engine/releases)

从 0.2.19 起，安装向导会使用电脑上已有的 WebView2，仅在缺失时联网从微软下载。离线电脑可以先安装微软的 Evergreen 独立安装程序，再运行图个明白安装包。[微软 WebView2 下载](https://developer.microsoft.com/microsoft-edge/webview2/#download-section)

<details>
<summary>查看 Windows 安装向导</summary>

![中文 Windows 安装向导。左侧是由三个节点连成的橙色笑脸图标，以及「图个明白 · Map It Out」中英字标](docs/images/windows-setup.png)

</details>

项目源码公开，采用《MG Canvas Engine 非商业软件许可 1.0》。个人和组织可为非商业目的使用、研究和修改，并按许可条件再分发。商业使用、收费分发和收费托管须事先取得另行书面许可。你自行创作的画板和导出作品由你享有相应权利，第三方组件遵循各自的许可。[许可全文](LICENSE) · [第三方软件声明](THIRD-PARTY-NOTICES.md)

## 安装 AI 绘图技能

先按[完整安装指南](docs/AI-Quickstart.md)安装桌面版、Python 3 和技能。只读 `.mgcanvas` 可直接使用技能内的 Python 工具。Windows 桌面版提供制图、编辑、校验和 PNG 导出。Mac 版的[包内文件工具](docs/AI-Quickstart.md#使用-mac-包内文件工具)可配合 Node.js 24 使用。两端都能通过[本机 MCP](docs/Desktop-MCP.md)编辑当前工作台，也能从「文件 → 画板安全」[新建或解锁加密画板](docs/Editing.md#桌面画板安全)。加密画板禁止 MCP 访问。

**没有源码也可以画。** 拿到技能包后，将解压出的整个 `mg-canvas-diagrams` 文件夹放进 `~/.agents/skills/`。在 Codex App 新对话里选择 `$mg-canvas-diagrams`，试试这句话。

> 用 $mg-canvas-diagrams 画一张周末出游流程图，依次是乘船、登岛、午餐。

注册[本机对话画板](docs/AI-CLI.md#在-codex-app-里画图和另存)后，支持 MCP Apps 的 Codex 客户端会先打开预览。滚轮缩放、拖动平移。点「编辑」展开图个明白网页工作台，点「另存为」在原工程旁创建新副本。没有源码或不能显示对话预览时，也可以打开自带工作台的离线网页，另存时直接下载工程。

可以让助手制作可编辑的流程图、脑图、图文资料和任务画板。试试[冬季书市](docs/AI-CLI.md#批量建图与校验)，在脑图、流程、甘特图和日历四处同步一项任务，改期时保留普通日记和日期标注。打开[入场指引](skills/mg-canvas-diagrams/examples/field-note.mgcanvas)看看 Markdown 文档里的插图和可下载附件。连接工作台后还能检查排版、预演修改和查看媒体状态。[实时验收](skills/mg-canvas-diagrams/references/review.md) · [按任务查操作](skills/mg-canvas-diagrams/references/operations.md) · [素材与分组](skills/mg-canvas-diagrams/references/media-groups.md)

在目标项目目录运行下面的命令，按需保留对应的 `-a` 参数。加 `-g` 可安装到个人目录。

```sh
npx skills add lingy-Mg/MG-Canvas-Engine --skill mg-canvas-diagrams -a codex -a claude-code --copy
```

从本地克隆安装时，将仓库名换成源码目录路径。在源码根目录可先运行 `npx skills add . --list` 查看技能。也可以将完整的 `skills/mg-canvas-diagrams/` 复制到项目的 `.agents/skills/` 或个人的 `~/.agents/skills/`，保留示例、参考文件及许可。在 Codex 中用 `$mg-canvas-diagrams` 选用，在 Claude Code 中可请助手使用 `mg-canvas-diagrams`。试用时，读取技能自带的 `examples/mixed-layout.mgcanvas` 并展开「上线排期」。[技能与示例](skills/mg-canvas-diagrams/SKILL.md) · [skills.sh 技能页](https://skills.sh/lingy-mg/mg-canvas-engine/mg-canvas-diagrams) · [安装选项与版本固定](https://github.com/vercel-labs/skills/blob/main/docs/commands.md#skills-add)

安装配套的 Windows 桌面工具后，可在其安装目录运行以下命令，在后台将示例渲染为 PNG。将工程路径换成实际下载位置。实时编辑可连接已打开的工作台。[CLI 与 MCP](docs/AI-CLI.md) · [用 Mermaid 创建流程图](docs/AI-Flow-Drawing.md)

从 0.2.20 起，安装目录的 `ai-tools/mgcanvas.py` 提供统一的磁盘工具。用 `read` 看目录和 Markdown 分支，`new` 从 Markdown 或 Mermaid 建图，`inspect` 和 `apply` 定位并修改原生对象，`verify` 检查工程与附件，`png` 调用软件渲染。[命令与示例](docs/AI-CLI.md#python-与原生-cli)

```powershell
.\mgcanvas.exe png --file "C:\Boards\Book-Swap.mgcanvas" --out "C:\Boards\Book-Swap.png"
```

## 本地开发

[AI 开发导航](docs/AI-Development.md)按问题列出源码入口、样例、回归测试和平台差异。修改绘图工具时可直接查看[磁盘、会话与技能的调用路径](docs/AI-Development.md#修改-ai-工具和技能)。

Windows、Mac 和安卓支持[多人实时协作](docs/Collaboration.md)。Mac 轻量和专业模式都可以点右上角「共享」，也可以选系统菜单「文件 → 共享画板…」。点「共享此窗口」发起，或在「加入共享」粘贴邀请并在新窗口确认。Mac 默认不申请路由器端口映射。安卓手机点「菜单 → 共享」，平板点顶栏「共享」，Windows 专业模式点「共享 → 发起共享」。共享后可分别复制「网页邀请」和「客户端邀请」。网页邀请用浏览器打开，填写名称即可加入，无需安装软件。页面通过 HTTP 加载，请仅在可信网络使用。在应用内加入时粘贴客户端邀请。邀请包含地址和临时密钥，只发给信任的人。默认使用 TCP 45870，多开或占用时依次尝试至 45889。Windows 开始网络共享时默认尝试自动映射路由器端口，可提前关闭或选「frp 端口转发 → 手动设置」。不同窗口分别管理共享，停止后两种链接都失效。只想本机多开时，在「防火墙与端口」选择「仅此电脑」，共享后点「在本机添加成员」或在本机浏览器打开网页邀请。

纯前端改动直接使用浏览器开发与验收，无需反复编译 Tauri。调试网页入口需要 Node.js 24.3 或更高版本。在源码根目录运行以下命令，再打开终端给出的本机地址。

```sh
npm ci
npm run build
npm run preview
```

用 `npm run preview -- --file "画板.mgcanvas"` 可以在浏览器里直接载入已有画板和资源。每次改动只需重新构建前端并刷新网址。网页不会覆盖磁盘原件，保留修改请导出工程。[传递画板数据与离线调试](docs/Device-Testing.md#纯前端与画板数据)

React 入口为 `app/main.tsx`。浏览器、CLI 导出和 Tauri 桌面前端共用本地构建。离线调试可打开 `dist/Canvas-M5BE-Preview.html`。在 Windows x64 构建机执行 `npm run desktop:build` 生成 NSIS 安装包。[M5AS 冻结预览](preview/Canvas-M5AS-Preview.html) · [M5BD 冻结预览](preview/Canvas-M5BD-Preview.html) · [Windows 构建与验收](docs/Device-Testing.md#桌面前端与安装包)

## 验证与清理

日常开发默认只做基础检查。仅打包 Windows 版时，按[本地打包步骤](docs/Releasing.md#版本号与本地打包)核对版本并构建。更新本机后运行安装目录里的 `mgcanvas.exe self-test`。完整回归需手动启动。

| 命令 | 用途 |
| --- | --- |
| `npm test` | 基础测试，检查文档读写与校验、编辑与撤销重做、画布坐标和缩放 |
| `npm run verify` | 运行基础测试、前端构建和打包一致性检查 |
| `npm run test:full` | 手动运行全部 Node 回归 |
| `npm run verify:full` | 手动运行语法检查、全部 Node 回归、前端构建、打包一致性检查、Obsidian 编译打包和浏览器界面冒烟 |
| `npm run check:storage-smoke` | 构建后验证浏览器自动保存、冲突与恢复 |
| `npm run desktop:assets`、`npm run check:desktop` | 生成桌面前端并在 Chrome 中按 Tauri 的内容安全策略验证 |
| `npm run clean` | 清空 `dist/`、测试报告和 Python 缓存。加 `-- --native` 可一并清理 Rust 构建缓存与 Tauri 生成的 schema |

浏览器检查需要 Python Playwright 和 Google Chrome。测试截图和报告写入 `dist/qa/` 或系统临时目录，长期保存的画板请放在 `dist/` 之外。安装 Windows 版后，可用 `mgcanvas.exe self-test` 后台自检，加 `--out` 保存样例 PNG。[安装版自检](docs/Device-Testing.md#安装版后台自检)

## 反馈与参与

在本仓库里协助开发的 AI 会按[对话进度技能](skills/mg-work-progress/SKILL.md)在当前图个明白画板的空白处显示工作计划、进行中的任务和待确认问题。每个对话有自己的区域。可在聊天中要求暂停同步，未连接工作台时用聊天简图。详见[对话进度区](docs/AI-Development.md#对话进度区)。

遇到安装或画图问题，可提交应用版本、系统、复现步骤和可公开的最小示例。参与开发前可先查看项目开发指南与架构说明。[GitHub Issues](https://github.com/lingy-Mg/MG-Canvas-Engine/issues) · [开发指南](AGENTS.md)

## 使用与架构

- [手写与笔压](docs/Ink.md) · [图片与文字属性](docs/Precise-text-image-properties.md)
- [项目与渲染架构](docs/Architecture.md) · [直接编写 `.mgcanvas` 工程](docs/Project-Format.md)
- [品牌与界面设计规范](docs/Design.md) · [项目开发与提交规范](AGENTS.md) · [Windows 发版手册](docs/Releasing.md)

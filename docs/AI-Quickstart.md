# 安装和使用 AI 绘图

用已有的 Codex 或 Claude Code 会话，可以请 AI 阅读画板、把大纲或 Mermaid 变成原生图形、局部修订并检查交付结果。生成的 `.mgcanvas` 可在图个明白继续编辑。

## 选择安装方式

| 你要做什么 | 需要安装 |
| --- | --- |
| 打开和手工编辑画板 | Windows x64 桌面版 |
| 让 AI 阅读工程、查询分支和备注、取出附件 | Codex 或 Claude Code、绘图技能、Python 3 |
| 让 AI 新建、修改、校验工程和生成 PNG | Windows 桌面版、绘图技能、Python 3 |
| 让 AI 编辑当前窗口里尚未保存的内容 | 打开的 Windows 或 Mac 工作台和本机 MCP |
| 从源码在没有 Windows 工作台的环境读写工程 | 项目源码、Node.js 24.3 或更新版本、Python 3 |

图个明白的技能和本机 MCP 沿用你的 AI 客户端。画板应用、磁盘工具和本机 MCP 都在本地运行，无需另外配置模型密钥。AI 客户端会按自身配置处理你给它的内容和工具结果。

## 使用 Mac 包内文件工具

读取普通工程只需 Python 3。编辑、校验、检查布局和生成单文件预览还需在本机安装 Node.js 24.3 或更新版本。离线 PNG 导出另需 Python Playwright 和本地 Chromium 或 Chrome。应用包内已有命令行程序和离线模板，无需源码目录。程序路径包含空格，终端命令保留双引号。

~~~sh
cd "/Applications/图个明白 · Map It Out.app/Contents/Resources/ai-tools"
python3 mgcanvas.py tools
python3 mgcanvas.py read "$HOME/Desktop/Board.mgcanvas"
python3 mgcanvas.py verify "$HOME/Desktop/Board.mgcanvas"
python3 mgcanvas.py png "$HOME/Desktop/Board.mgcanvas" --region=0,0,640,480 --out "$HOME/Desktop/Board-area.png"
node scripts/ai/mgcanvas.mjs preview --file "$HOME/Desktop/Board.mgcanvas" --out "$HOME/Desktop/Board.html"
~~~

替换应用和工程路径，为导出文件使用新名称。磁盘工具读取已落盘的工程。要操作尚未保存的编辑，使用[本机 MCP](Desktop-MCP.md#mac-工作台)。加密工程需要在工作台中打开，禁止交给外部工具处理。

## 安装 Windows 桌面版

1. 打开 [GitHub 发行页](https://github.com/lingy-Mg/MG-Canvas-Engine/releases/latest)，在 Assets 下载 `Map-It-Out-版本-windows-x64-setup.exe`。升级用户直接运行新版安装程序，可沿用当前用户的安装目录。
2. 在开始菜单打开「图个明白 · Map It Out」。下载 [社区换书日示例画板](fixtures/Book-Swap.mgcanvas?raw=true)，双击画板，试着编辑一个标签，再保存一份副本。
3. 可在 PowerShell 用 `Get-FileHash -Algorithm SHA256 .\Map-It-Out-版本-windows-x64-setup.exe` 核对同一发行页的 `.sha256`。安装程序在缺少 WebView2 时联网下载运行时。[离线 WebView2 安装程序](https://developer.microsoft.com/microsoft-edge/webview2/#download-section)

## 安装绘图技能

安装 Python 3 和带 `npx` 的 Node.js。在 AI 客户端打开的项目目录执行对应的命令。

```powershell
# Codex
npx skills add lingy-Mg/MG-Canvas-Engine --skill mg-canvas-diagrams -a codex --copy

# Claude Code
npx skills add lingy-Mg/MG-Canvas-Engine --skill mg-canvas-diagrams -a claude-code --copy
```

加 `-g` 可安装到个人范围。已有本地克隆时，可将仓库名换成源码目录。手动安装时复制整个 `skills/mg-canvas-diagrams/`，项目内的 Codex 用 `.agents/skills/`，Claude Code 用 `.claude/skills/`。示例、参考文档和许可要随技能一起复制。[skills.sh 安装入口](https://skills.sh/lingy-mg/mg-canvas-engine/mg-canvas-diagrams)

安装后在 Codex 输入 `$mg-canvas-diagrams`。在 Claude Code 里输入「使用 mg-canvas-diagrams 技能」，也可先用 `/mg-canvas-diagrams` 选中已发现的技能。若会话刚启动时未加载，重新打开同一项目的会话再试。

## 从读图到交付

1. 从随技能附带的 `examples/mixed-layout.mgcanvas` 开始。提示词「读取示例画板，列出脑图标题并展开『上线排期』，包括折叠主题」。已有画板时直接给出文件路径和要查的分支、备注或附件。
2. 给出 Markdown 大纲或 Mermaid 流程图。提示词「把 `审批.mmd` 创建为可编辑流程图，保留条件分支和端点绑定，保存为 `审批流程.mgcanvas`」。思维导图可用「根据 `计划.md` 建立脑图，保留主题顺序」。
3. 给出一个明确的修改目标。提示词「在 `审批流程.mgcanvas` 的副本中，把『人工审批』改为『主管审批』，将验收要求写入该节点备注，保留其余对象」。
4. 请求 `.mgcanvas` 源文件和所需的 PNG，指定全图、对象或区域。交付前可以请助手重新读取关键节点和连线、验证工程与资源，再查看导出的图片。
5. 双击输出工程继续编辑。只需分享浏览图像时可发送 PNG；接收方需要修改时发送 `.mgcanvas`。整板 Markdown、只读 HTML 及单棵脑图的其他导出格式见[工作台导出说明](Editing.md)。

## 用命令行完成同样的工作

安装目录包含 `mgcanvas.exe` 和 `ai-tools/mgcanvas.py`。若默认路径找不到，在开始菜单对图个明白选择「打开文件所在的位置」，查看快捷方式的目标目录。升级安装保留旧目录，也可按[定位 CLI](../skills/mg-canvas-diagrams/references/desktop.md#找到并确认目标)查实际位置。

在你放置 `审批.mmd` 的项目目录打开 PowerShell，把下面第一行改成实际路径。各输出名需是尚不存在的文件。

```powershell
$install = Join-Path $env:LOCALAPPDATA '图个明白 · Map It Out'
$mg = Join-Path $install 'mgcanvas.exe'
$tool = Join-Path $install 'ai-tools/mgcanvas.py'
& $mg --version
python -X utf8 $tool tools
python -X utf8 $tool new 审批流程.mgcanvas --mermaid 审批.mmd
python -X utf8 $tool read 审批流程.mgcanvas
python -X utf8 $tool inspect 审批流程.mgcanvas --query '人工审批'
python -X utf8 $tool verify 审批流程.mgcanvas
python -X utf8 $tool png 审批流程.mgcanvas --out 审批流程.png
```

将 `inspect` 返回的 ID 写入操作数组 JSON，然后用 `apply <工程> --rev <实际修订> --ops <操作数组.json>` 提交。可用 `new --markdown 计划.md` 创建脑图。查备注加 `read --notes`，列资源加 `read --assets`，区域导出用 `png --region X,Y,WIDTH,HEIGHT`。[操作参数与示例](AI-CLI.md) · [完整磁盘工作流](../skills/mg-canvas-diagrams/references/project.md)

从源码读写时，先在克隆目录运行 `npm ci`，随后在子命令前加 `--repo <源码目录>`。读图、生成及事务编辑可用源码 CLI。上述 `mgcanvas.py png` 使用 Windows 原生渲染器。源码也可用 `node scripts/mgcanvas.mjs png` 导出 PNG，需要先构建，并准备 Python Playwright 和本地 Chromium 浏览器。[源码开发 CLI](AI-Sessions.md#仓库中的-node-cli)

## 连接当前工作台

Mac 请使用[应用包内的命令](Desktop-MCP.md#mac-工作台)。Windows 请安装桌面版，在当前 Windows 用户会话里打开目标画板。使用上节确定的 `$mg` 路径，只执行下列两组命令中的一组。

```powershell
# Codex
codex mcp add mgcanvas -- "$mg" mcp
codex mcp list

# Claude Code，在目标项目目录配置
claude mcp add --scope local --transport stdio mgcanvas -- "$mg" mcp
claude mcp list
```

在新的 AI 会话里先请求「用 mgcanvas MCP 读当前画板并告诉我标题」。确认画板后，再请求修改指定对象并按需要保存。当前窗口的修改可以直接用工作台的撤销操作。MCP 连接使用当前登录用户最近活动的工作台，切换画板后先重新读取标题和 ID。[MCP 参数与排查](Desktop-MCP.md) · [Codex MCP 文档](https://developers.openai.com/codex/mcp) · [Claude Code MCP 文档](https://code.claude.com/docs/en/mcp)

## 常见问题

| 现象 | 处理方法 |
| --- | --- |
| 技能没有出现在当前会话 | 确认安装命令在正确的项目运行。检查技能目录里有 `SKILL.md`，再重新打开该项目的会话。 |
| 只能读取，无法制图或写入 | 安装最新 Windows 发行版，检查 `mgcanvas.exe --version` 和 `mgcanvas.py tools`，或用 `--cli`、`--repo` 指定支持所需操作的后端。 |
| MCP 返回 `NO_WINDOW` | 在运行 AI 客户端的同一用户会话中打开工作台。Mac 需要指向正在运行的同一份应用。 |
| 当前画板返回 `BUSY`，或写入返回 `STALE` | 完成工作台里进行中的输入或文件操作，重新定位对象并读取修订后提交。 |
| PNG 导出失败 | 检查 WebView2 和输出路径，运行 `mgcanvas.exe self-test`，并用 `verify` 核对工程与目标构建的兼容性。 |

反馈时可附应用版本、`mgcanvas.exe --version` 输出、所用客户端、复现步骤和可公开的最小示例。[GitHub Issues](https://github.com/lingy-Mg/MG-Canvas-Engine/issues)

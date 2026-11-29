# MG Canvas Engine

在同一张无限画布上自由绘图、连接流程节点和编辑自动布局的思维导图。画板支持文字、Markdown 文档、便签、表格、图片和压感笔迹，可导出为包含图片的 `.mgcanvas` 工程。

可从 Markdown、OPML 或 Word（`.docx`）新建可编辑的脑图。Windows 工作台支持将脑图导出为 PDF、SVG 或 PowerPoint（`.pptx`）。[脑图导入与导出](docs/Editing.md#思维导图)

可将整张画布导出为可读的 Markdown 文件，或在画布空白处右键复制为 Markdown，直接粘贴到 AI 对话。[整板 Markdown](docs/Editing.md#整板-markdown)

## 下载与许可

在 GitHub Releases 下载 Windows x64 安装程序 `MG-Canvas-版本-windows-x64-setup.exe`。同页的 `.sha256` 文件用于校验下载。安装按当前用户进行，包含桌面工作台、`mgcanvas.exe` 和 WebView2 Evergreen 离线安装器。[Windows 发行版本](https://github.com/lingy-Mg/MG-Canvas-Engine/releases)

项目公开源码，采用 MG Canvas Engine 非商业软件许可 1.0。个人和组织可为非商业目的使用、研究、修改，并在保留声明的条件下再分发。商业使用、收费分发和收费托管须取得另行书面许可。第三方组件继续依各自许可授权。[非商业许可全文](LICENSE) · [第三方软件声明](THIRD-PARTY-NOTICES.md)

## 安装 AI 绘图技能

可以用 Vercel 的 `skills` CLI 安装。先在包含本技能的源码目录运行以下命令。第一条只列出可安装技能，第二条将技能复制到当前项目的 Codex 和 Claude Code 技能目录。向其他项目安装时，在目标项目中运行，并将 `.` 换成源码目录的绝对路径。只用一个客户端时，保留对应的 `-a`。加 `-g` 可安装到个人目录，供多个项目使用。[CLI 命令参考](https://github.com/vercel-labs/skills/blob/main/docs/commands.md#skills-add) · [支持的客户端](https://github.com/vercel-labs/skills/blob/main/docs/agents.md)

```sh
npx skills add . --list
npx skills add . --skill mg-canvas-diagrams -a codex -a claude-code --copy
```

在目标项目中可运行 `npx skills add lingy-Mg/MG-Canvas-Engine --skill mg-canvas-diagrams -a codex --copy`，直接从 GitHub 安装。也可在仓库名后用 `@标签` 或 `@完整提交号` 选择固定版本。[Git 来源与版本语法](https://github.com/vercel-labs/skills/blob/main/docs/commands.md#source-formats)

从包含本技能的项目源码或共享副本取得整个 [`mg-canvas-diagrams`](skills/mg-canvas-diagrams) 目录，保留 `SKILL.md`、示例、参考文件和 `LICENSE`。Codex 个人安装放到 `~/.agents/skills/mg-canvas-diagrams`（Windows 为 `%USERPROFILE%\.agents\skills\mg-canvas-diagrams`）；随某个 Git 项目使用时放到该项目的 `.agents/skills/mg-canvas-diagrams`。安装后可用 `$mg-canvas-diagrams` 选用。其他支持 Agent Skills 的客户端可将同一目录放到该客户端的技能发现路径。[Codex 技能安装与分发](https://learn.chatgpt.com/docs/build-skills#where-codex-loads-local-skills) · [Agent Skills 格式规范](https://agentskills.io/specification)

在本机运行或渲染画板还需要支持所用格式和布局的 MG Canvas。Windows 由 `mgcanvas.exe png --file` 后台生成 PNG，实时编辑才使用已打开的工作台及其 CLI 或 MCP。遇到较新样例，先用本机 `mgcanvas.exe --version` 和 `--help` 核对工具，再用样例 PNG 确认布局。[技能入口](skills/mg-canvas-diagrams/SKILL.md) · [桌面工具说明](docs/AI-CLI.md)

## 本地开发

试用、演示和人工验收直接启动 MG Canvas Windows 桌面程序。网页入口仅用于开发调试。

网页调试需要 Node.js 24.3 或更新版本。在项目根目录运行以下命令，然后打开终端显示的本机地址。

```sh
npm ci
npm run build
npm run preview
```

React 入口为 `app/main.tsx`。浏览器、CLI 导出和 Tauri 桌面前端共用本地构建。离线调试可打开构建生成的 `dist/Canvas-M5BE-Preview.html`，也可用冻结预览对照历史行为。[M5AS 基线](preview/Canvas-M5AS-Preview.html) · [M5BD 冻结预览](preview/Canvas-M5BD-Preview.html)

在 Windows x64 构建机执行 `npm ci` 和 `npm run desktop:build` 生成当前用户使用的 NSIS 安装包。安装包内含 WebView2 离线安装器。[Windows 构建条件与验收](docs/Device-Testing.md#桌面前端与安装包)

## 验证与清理

安装 Windows 版后，可运行安装目录里的 `mgcanvas.exe self-test` 自检，并用 `--out` 保存样例 PNG。自检和项目 PNG 渲染使用安装包配套的 WebView2 运行时，在后台完成。[安装版自检命令](docs/Device-Testing.md#安装版后台自检)

| 命令 | 用途 |
| --- | --- |
| `npm test` | 运行 Node 回归，包含旧工程读取、编辑事务、撤销和剪贴板 |
| `npm run verify` | 运行语法检查、Node 回归、构建、打包校验和浏览器界面冒烟 |
| `npm run check:storage-smoke` | 构建后验证浏览器自动保存、冲突与恢复 |
| `npm run desktop:assets`、`npm run check:desktop` | 生成桌面前端并在 Chrome 中按 Tauri 的 CSP 验证 |
| `npm run clean` | 清空整个 `dist/`（含导出样本）、测试报告目录和脚本的 Python 缓存 |

浏览器检查需要 Python Playwright 和 Google Chrome。运行产生的截图和报告放入 `dist/qa/` 或系统临时目录。个人画板请保存在构建目录之外。

## 开发规范

全项目遵循根目录的开发指南。修改模块前也要查看对应目录的 `AGENTS.md`。日常修改在验证后提交到本地 Git。用户明确要求发布版本时，可从公共 `main` 按发布手册执行发版命令。[项目开发与提交规范](AGENTS.md) · [Windows 发版手册](docs/Releasing.md)

## 使用与架构

- [画布操作与快捷键](docs/Editing.md) · [手写与笔压](docs/Ink.md) · [图文精确属性](docs/Precise-text-image-properties.md)
- [项目与渲染架构](docs/Architecture.md) · [Windows 验收与手机调试](docs/Device-Testing.md)
- [AI CLI、MCP 与页面工具](docs/AI-CLI.md) · [通过 Mermaid 创建流程图](docs/AI-Flow-Drawing.md)
- [直接编写 `.mgcanvas` 工程](docs/Project-Format.md)
- [MG Canvas 绘图技能](skills/mg-canvas-diagrams/SKILL.md) · [安装方法](#安装-ai-绘图技能)

维护者的原始工作副本保留清理前的预览、里程碑记录和旧验收脚本。公共仓库从审阅后的快照开始。

# 图个明白 · Map It Out 开发指南

图个明白在同一张无限画布上支持自由绘图、流程、脑图、图文资料、排期、组件和程序。新界面保持现代、清晰的默认风格。绘图时尊重工程已有风格和用户选择，区分自由定位、绑定连线和自动布局脑图。M5AS 是历史对照，当前能力以本次检出的源码、测试和实际工具目录为准。

## 每次对话的工作进度

每次对话由主助手在开工前主动读取并使用 [mg-work-progress](skills/mg-work-progress/SKILL.md)，无需用户点名。先核对当前图个明白窗口，在空白处建立本对话的深色进度区。同一对话的后续工作复用原区，随步骤切换、并行分支、反馈、返工和验证更新，交付前核对最终状态。用户要求停用或不改画板时遵从。未连接、不可写或目标不确定时用聊天简图继续，不改其他画板。见[进度区使用约定](docs/AI-Development.md#对话进度区)。

跟踪原区用画板 ID、打开会话、对话短码和相对位置，整框移动后跟随新位置。Windows 多窗口优先用 `canvas_boards` 锁定目标，后台读写和监听都带原 `boardId` 与 `sessionId`。不要切换焦点、还原最小化窗口或改投其他画板。只把本区摘要送入对话。发出原型单选后立即按技能启动 `wait`，在当前回合等待确认并继续其他分支。核对本题回执后自动恢复对应工作，试选或超时不算确认。

## 快速定位

1. 开始时运行 `git status --short --branch`，读 [README](README.md) 和改动目录的约定。保留其他任务的工作区与暂存区改动。涉及同一文件时只提交本次代码块。
2. **开发软件**先看 [AI 开发导航](docs/AI-Development.md#按现象定位)，按现象找调用点、测试和可重开的样板。再按需读[架构](docs/Architecture.md)、[工程格式](docs/Project-Format.md)或[设备验收](docs/Device-Testing.md)。设计提案、历史审查和冻结预览用于查背景。
3. **制作或修改画板**用[内置技能](skills/mg-canvas-diagrams/SKILL.md)和 [CLI 入口](docs/AI-CLI.md)。先分清对话另存、磁盘文件、Windows 当前窗口和授权网页。**维护这些工具**见[跨入口清单](docs/AI-Development.md#修改-ai-工具和技能)。
4. 使用 `git log --oneline -- 路径` 查最近修改，按行为选择[相关验证](docs/AI-Development.md#怎么选验证)。结束前检查公告、差异和本地提交。仅明确要求发布时才进入正式发版流程。

## 模块与修改边界

- 目录约定见 [core](core/AGENTS.md)、[features](features/AGENTS.md)、[app](app/AGENTS.md) 和 [platform](platform/AGENTS.md)。维护者可在原始本地仓库通过 `pre-cleanup` 查阅清理前的里程碑记录。
- core：文档模型、校验、事务和历史。features：各编辑功能的领域规则。app：DOM 界面和操作入口。platform：持久化、图片和平台适配。
- session 保留临时输入与编辑会话；scene 只派生布局、可见对象和命中顺序；renderers 只绘制，不提交编辑。保持世界坐标、CSS 像素和设备像素的边界。
- 保留选择、拖拽、缩放、撤销、剪贴板和中文输入行为。局部重构优先；不把布局、缓存或 UI 耦合进文档层。
- src-tauri 是桌面适配层。权限按需启用；浏览器或静态入口通过不代表 Windows 安装包、WebView2、实体触控板或手写笔已实测。
- Obsidian 桌面插件由 `obsidian-plugin/` 持有，主线共享协议在 `platform/obsidian/`。保持主线可以独立构建，插件改动另验库内保存、重开与嵌入。
- 不手改已封存的发行包或生成的 HTML。修改源码、补回归测试，再按脚本重新构建；涉及保存格式时验证已有工程可重开。

## 本地验证

- **默认只做基础检查。** 日常开发用 `npm test` 检查文档、编辑历史和画布坐标。需要验证前端构建时用 `npm run verify`，它已包含基础测试、构建和打包一致性检查。按改动选择直接相关的专项用例。
- **仅打包或更新本机 Windows 版**时，按[发版手册](docs/Releasing.md#版本号与本地打包)核对公告和版本、构建安装包并检查内嵌版本。更新本机后用安装目录的 `mgcanvas.exe self-test` 自检。无需另跑网页构建、全量回归、浏览器、插件或 Rust 测试。
- **完整回归仅在用户明确要求时手动运行。** `npm run test:full` 运行全部 Node 用例。`npm run verify:full` 包含全部 Node 用例、语法检查、前端构建、打包一致性检查、Obsidian 编译打包和浏览器界面冒烟。基础检查失败时，先定位并复测失败项。
- 纯前端改动（React、HTML、CSS、画布交互、渲染和组件）优先在脱离 Tauri 的浏览器中开发、调试和验收。不要为每次改动编译 Rust、重新打包或要求安装桌面版。`npm run build` 后运行 `npm run preview -- --file "画板.mgcanvas"`，打开终端输出的网址。改完前端仅重新运行 `npm run build` 并刷新页面。也可用 `node scripts/mgcanvas.mjs preview --file "画板.mgcanvas" --out "带数据的编辑器.html"` 交付自带数据的离线编辑器。保存改动请导出工程再用原生格式重开。见 [纯前端与画板数据](docs/Device-Testing.md#纯前端与画板数据)。
- 涉及 Tauri 命令、系统集成、WebView2 兼容性、真实设备或 Windows 打包时才按需编译并实测对应原生入口。日常桌面使用仍可直接启动现有 `mg-canvas-desktop.exe`。
- 需要 Node.js 24.3 或更新版本。首次运行 `npm ci` 安装锁定依赖。调试网页入口时先运行 `npm run build`，再运行 `npm run preview`，打开终端显示的本地地址。React 入口为 `app/main.tsx`，构建导出本地 bundle，浏览器加载不依赖 CDN。
- Windows 后台截图和安装版自检分别使用 `mgcanvas.exe png` 和 `mgcanvas.exe self-test`，直接查看生成的图片文件。网页专项回归使用无头浏览器。人工验收、真实设备或需要可见窗口的原生行为按对应流程验证。
- 离线对照 M5AS 基线时，可打开冻结预览 `preview/Canvas-M5AS-Preview.html`。

## 测试与产物

- 行为回归放在 `tests/*.test.ts`，优先扩展对应功能已有的用例。Node 测试共用的数据放在 `tests/fixtures/`，供导入、兼容性测试和使用手册共用的原生工程放在 `docs/fixtures/`。内置画板由 `app/` 持有，正式构建的依赖必须位于测试目录之外。
- `scripts/` 存放构建、CLI、可复跑的浏览器检查和性能测量。把一次性排查脚本和中间文件放进系统临时目录。需要在本机留存的测试截图、录制和报告统一输出到 `dist/qa/<主题>/`。
- `docs/` 维护当前操作、架构与开发说明。冻结预览仅在交付或回归有明确引用时纳入版本管理。里程碑的中间版本可从 Git 历史查阅。
- `dist/` 全部是可清理的输出。`npm run clean` 清空该目录、测试报告目录和脚本的 Python 缓存，`npm run clean -- --native` 还清理 `src-tauri/target/` 和 `src-tauri/gen/schemas/`。`npm run build` 重新生成开发版。需要长期保存的画板请导出到构建目录之外。
- 每次为用户打包 Windows 版本前都要提升版本号，涵盖本地试用、便携包、单独交付的桌面 EXE 和正式安装包。默认递增补丁号。同一次交付的所有产物使用同一个新版本号，交付前核对文件名与程序内嵌版本。步骤见 [Windows 发版手册](docs/Releasing.md#版本号与本地打包)。

## AI 绘图技能与 CLI

- 改动画板对象、编辑方式或导出能力时，核对 [内置绘图技能](skills/mg-canvas-diagrams/SKILL.md) 和 [CLI 手册](docs/AI-CLI.md) 中对应的操作。区分仅限界面的操作、磁盘批次和实时 MCP。新命令同步更新操作目录、输入校验和示例，复用工作台的领域规则。
- 在仓库根目录用 `python -X utf8 skills/mg-canvas-diagrams/examples/mgcanvas.py --repo . tools` 检查本次源码，避免误测已安装的旧 CLI。修改示例后用临时工程跑通建图、回读和校验，相关回归在 `tests/diagram-skill.test.ts`、`tests/ai-cli.test.ts` 和 `tests/canvas-tools.test.ts`。
- 技能包能单独复制使用。新增参考资料由技能入口或已有参考页链接，示例只引用包内文件或明确给出的用户输入。更新随包编辑器用 `node scripts/build-board-app.mjs` 并用 `node scripts/build-board-app.mjs --check` 对照构建结果。不要手改压缩网页或把本机路径写入技能。

## AI 维护软件内公告

- 每次完成用户能感知的新增、改进或修复，负责修改的 AI 主动根据实际差异和验证结果，用简体中文写一条给使用者看的更新说明。写清能做什么、入口或修复的现象，必要时注明平台。纯内部重构、测试、文档和打包操作无需凑条目。
- 提交前先读 `app/announcements.json` 的 `pending`，执行 `node scripts/announcements.mjs add "更新说明"` 累计写入，同一功能的后续调整合并到已有待发布条目。保留其他任务的记录，随功能一起提交。不要写入原始提示词、对话、私有路径、密钥、提交号或未经核实的计划。
- 每次 Windows 交付提升版本号后、构建前，AI 对照上次打包以来的提交补齐遗漏，提炼简短标题，执行 `node scripts/announcements.mjs archive "版本标题"`。脚本采用 Cargo 版本，将全部待发布条目归入一条新公告，保留历次公告。同一版本只归档一次，未打包时保持待发布，不提前占用版本号。
- 归档后用 `node scripts/publish.mjs --check-version X.Y.Z` 核对公告与版本，随版本提交。修改公告或发布逻辑时才运行 `node --test tests/publish.test.ts`。后续 AI 继续遵循本节，累计内容只写入公告数据。

## GitHub 发布说明

- 每次正式发布，由负责发版的 AI 汇总自上一次公开正式版以来、本次实际交付的全部用户可感知改动。用简体中文在「本次更新」下按功能合并成几条短句，写清新增、改进和修复。只在标题标明本次版本，不列中间版本号、版本数量或逐条提交记录。软件内公告仍按版本完整归档。
- 发布后按[发版手册](docs/Releasing.md#github-发布说明)更新并读回 Release 正文，核对摘要、各平台下载和校验链接、必要的安装提醒与许可信息。

## Git 提交

- 每次完成一项修改（包括源码、测试、配置和文档），运行与改动相关的验证，并在交付前执行 `git commit`，把这次修改提交到本地仓库。
- 开始时用 `git status` 确认已有改动。提交前检查 `git diff` 和 `git diff --cached`，只暂存本次任务的文件或代码块。提交说明写明改了什么，同一提交包含对应的回归和文档。
- 提交后用 `git status` 核对结果，交付时报告短提交号和验证结果。日常开发只做本地提交，不执行 `git push`。
- 用户明确要求发布某个版本时，按[发版手册](docs/Releasing.md)校对版本、提交并从公共 `main` 运行 `node scripts/publish.mjs --version X.Y.Z`，将待发提交和版本标签推送至正式仓库。跟踪 GitHub Actions 至 Release 可下载，完成上述发布说明核对后再交付。

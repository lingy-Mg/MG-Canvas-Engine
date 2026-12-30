# 给开发 AI 的项目导航

要生成或编辑用户的画板，请看[绘图技能](../skills/mg-canvas-diagrams/SKILL.md)和 [CLI 入口](AI-CLI.md)。本页用于修改软件。先读 [README](../README.md)、[根目录约定](../AGENTS.md)和改动目录的约定，然后按症状选一行，沿实际调用点和测试追踪。

## 对话进度区

主助手开工前先用 [mg-work-progress](../skills/mg-work-progress/SKILL.md)。区域位于当前图个明白画板，标题为「AI 进度 · 任务名」。顶部显示当前动作和已完成主线数，中间分行跟踪工作，底部同步问题和决定。深色底只覆盖进度区。默认保留用户视口，找不到时按 Ctrl+F 搜「AI 进度」。

| 时机 | 更新内容 |
| --- | --- |
| 新对话与续做 | 新对话在空位建立独立区域。同一对话记住画板 ID、区域短码和最新写入回执，续做先检查是否有手动改动。 |
| 并行与修复 | 主助手汇总真实分支和依赖。复验失败就重开原行，补上轮次、失败现象和下一步。 |
| 移动与读取 | 拖原生标题栏可移动整区。按对话短码定位、核对相对位置，手改单个对象时暂停覆盖。大板优先按 ID 读取，按空间筛选见[实时读取](Desktop-MCP.md#只读一个区域)。 |
| 需要选择 | 用[右侧独立问题卡](../skills/mg-work-progress/SKILL.md#在画板上单选)，立即启动本题的 `wait`。单看右栏就能知道是哪项任务、要决定什么、前提和影响。切换选项预览影响，点「确认并继续」后，仍在运行的助手核对回执、保留原题与答案、显示后续处理。没有原型能力时用聊天确认。 |
| 交付 | 核实结果再标完成。进度区是可编辑的原生对象，跟随画板撤销和保存，也会出现在整板导出中。 |

实时连接见 [桌面 MCP](Desktop-MCP.md)。不能安全更新当前窗口时，在对话内沿用简图继续。开发或调整模板时运行 `node --test tests/work-progress.test.ts`，用独立测试工作台验证多轮更新，避免拿用户内容做碰撞实验。

## 从哪里开始

```powershell
git status --short --branch
git log -6 --oneline
node --version
npm run build
npm run preview -- --file "docs/fixtures/Book-Swap.mgcanvas"
```

需要 Node.js 24.3+。首次使用或依赖变化后在根目录 `npm ci`。网页默认轻量模式，桌面和安卓平板共用工作台。需要创建高级对象时切到专业模式。浏览器改动后重跑 `npm run build` 并刷新同一网址。网页预览不会回写指定工程，验证保存时导出再重开。无界面的领域修改可以直接跑对应 Node 测试。

复现时记录入口、原始工程或最小数据、模式、选中层级、缩放、动作和预期。有旧工程时复制到系统临时目录操作。用 `git log --oneline -- 路径` 找相邻修复，`git log -S "符号名" -- 目录` 查约束的来源。历史提案和冻结 HTML 只用于比对，当前实现看源码、测试和实际回执。上一轮设计里说“准备加入”的能力可能已经落地。

## 更新依赖

- 用 `npm ci` 验证锁文件。用 `npm outdated --all` 区分直接依赖和上游约束，用 `npm audit --registry=https://registry.npmjs.org` 核对公告。Obsidian 的 `peerDependencies` 精确指定 CodeMirror 的 state 和 view，更新时用 `npm ls @codemirror/state @codemirror/view` 确认只有一份。Node 类型跟随 CI 的 Node 主版本。
- PptxGenJS 4.0.1 声明的 `image-size` 1.x 受 [ICNS 解析问题](https://github.com/advisories/GHSA-w3rx-r6r6-pgpr) 和 [JXL、HEIF 解析问题](https://github.com/advisories/GHSA-5p2g-fcmc-qvqq) 影响。根目录 `overrides` 只替换这条依赖。升级 PptxGenJS 时复查能否移除覆盖。用 `npm run desktop:assets` 后接 `python -X utf8 scripts/check-editor-interactions-browser.py --case timeline-schedule` 验证脑图导出。
- TypeScript 7 的复杂度检查由 `typescript/async` 解析文件，`typescript/ast` 遍历节点。换编译器时对照同一份源码的函数数量、总分和超限列表。用 `npm run check:types` 和 `npm run obsidian:bundle` 分别检查两个项目。
- Tauri 的 Rust、前端 API 和 CLI 要核对次版本。更新 CLI 时一并核对工作流中签名工具的版本和两份 SHA-512，运行 `node --test tests/publish.test.ts`。改动 Cargo 锁文件后按[发版手册](Releasing.md)更新 Windows 许可。更新 Android 构建工具时核对 [Kotlin 兼容表](https://kotlinlang.org/docs/gradle-configure-project.html)、Gradle Wrapper 校验值和两个架构的依赖树。

## 按现象定位

表中源码路径从仓库根目录起算。最后一列是 `tests/` 下的文件名，省略 `.test.ts`。例如 `node --test tests/task-links.test.ts tests/canvas-gantt.test.ts`。模块约定见 [app](../app/AGENTS.md)、[features](../features/AGENTS.md)、[core](../core/AGENTS.md)、[platform](../platform/AGENTS.md)。

| 任务或现象 | 先看这里，再查调用处 | 回归入口 |
| --- | --- | --- |
| Ctrl+F 查找画板、临时展开、高亮、定位和返回 | `features/board-search.ts`、`app/react/BoardSearch.tsx`、`app/board-search-controller.ts`、`app/board-search-target.ts` 和 `app/editor-runtime.ts`。用[书市交接](fixtures/Book-Handover.mgcanvas)查「书券」 | `board-search`、`board-search-navigation`、`board-search-target`、`shortcuts`，构建后运行 `python -B -X utf8 scripts/check-board-search-browser.py` |
| 顶栏、底栏、轻量或专业、菜单与窄屏 | `app/main.tsx` → `app/react/WorkspaceApp.tsx`、`DesktopWorkspaceChrome.tsx`、`ToolDock.tsx`。检查 `app/workspace-mode.ts` 与 `app/react/workspace-ui.ts` | `workspace-mode`、`workspace-design`、`desktop-layout`、`context-menu` |
| 设置、快捷键、中文和英文、按钮停靠 | `app/settings-catalog.ts`、`app/canvas-preferences.ts`、`app/react/QuickSettings.tsx`、`SettingsPanel.tsx`。文案查 `app/english.ts` 和 `scripts/build-language.mjs`，[切换语言](Localization.md) | `settings-catalog`、`shortcuts`、`dock-preferences`、`language` |
| 焦点、输入法、框选、拖动、自动避让、缩放 | `app/editor-runtime.ts` 查实际事件 → `session/editor.ts`、`session/resize.ts`、`session/drag-alignment.ts`、`features/avoidance.ts`。看预览和取消路径 | `session`、`drag-alignment`、`avoidance`、`canvas-navigation`、`node-edit-view` |
| 分组隔离、锁定、隐藏、剪贴板 | `session/group-transform.ts`、`session/layer-locks.ts`、`session/layer-visibility.ts`、`features/clipboard.ts`、`platform/canvas-clipboard.ts` | `object-groups`、`flow-groups`、`layer-locks`、`layer-visibility`、`clipboard` |
| 流程、自由连线、端口、Tab、Mermaid | `features/flow-input.ts`、`flow-keyboard.ts`、`flow-ports.ts`、`flow-route.ts` 和 `flow-drawing.ts`，[流程规则](AI-Flow-Drawing.md) | `flow-keyboard`、`flow-route`、`flow-drawing`、`connector-preview` |
| 脑图、大纲、混排和时间轴 | `app/mind-examples.ts`、`app/react/MindCreation.tsx` 负责新建，`app/mind-inspector.ts`、`app/mind-inspector-state.ts`、`app/topic-properties.ts` 和 `app/mind-inspector.css` 管理属性范围、分组和显示，`features/mindmap-*.ts` 按 `layout`、`navigation`、`levels`、`outline`、`mixed` 或 `timeline` 找实现。大纲界面在 `app/react/MindOutlineWorkbench.tsx` | `mindmap-authoring`、`mindmap-cross-layout`、`mindmap-structures`、`mindmap-navigation`、`mindmap-levels`，以及 `scripts/check-mind-*-browser.py` |
| 表格、月历、独立甘特图、跨图同步 | `features/table*.ts`、`app/calendar-editor.ts`、`features/board-gantt*.ts`。绑定从 `features/task-linking.ts` 到 `core/task-links.ts` 和 `core/history.ts`，[四处联动](Task-Links.md) | `table`、`calendar`、`canvas-gantt`、`board-gantt`、`task-links` |
| 文档、原位输入、公式、资源映射 | `app/card-editor.ts`、`app/atomic-markdown.ts`、`features/card-content.ts`、`markdown-media.ts`、`card-resources.ts`。格式查 `core/card.ts`，文字导出查 `platform/board-markdown.ts` | `card-content`、`markdown-media`、`latex`、`board-markdown` |
| 动图、嵌套画板、附件翻页、工作表 | `features/image-assets.ts`、`app/animated-image.ts`、`app/file-previews.ts`、`features/file-preview.ts`、`platform/office-preview.ts`、`scene/attachment.ts`、`app/project-viewer.ts` | `image-cache`、`file-preview`、`project-archive` |
| 手写、压感、路径、拟音 | `features/ink-input.ts`、`ink-pressure.ts`、`vector-path.ts`，声音在 `app/ink-sound.ts`、`app/sound-effects.ts`。分开验证采样、回放和[真实笔输入](Ink.md) | `ink`、`ink-capture-zoom`、`vector-path`、`sound-effects` |
| 视口漏绘、命中偏移、风格和导出差异 | `scene/board.ts`、`projector.ts`、`spatial-grid.ts` → `renderers/canvas2d/`。对照[渲染架构](Architecture.md#核心渲染引擎)与实际导出入口 | `viewport-query`、`viewport-lifecycle`、`incremental`、`drawing-theme`、`png-export` |
| 选区导出、打印裁切和分页 | [PNG 导出与分块编码](PNG-Export.md)、`app/board-downloads.ts`、`app/print-controller.ts`、`app/react/PrintDialog.tsx`、`features/print-layout.ts`。区分视口、全板、选区与纸张空间 | `png-export`、`board-downloads`、`selection-image`、`print-preview` |
| 组件、变量、JS / TS 或旧应用 | [编程模型](Programming.md)、`features/automation-*.ts`、`js-engine.ts`、`app/automation-session.ts`。旧控件和表格映射查 `features/interaction-*.ts` 和[脚本手册](Scripting.md) | `automation-program`、`automation-scopes`、`js-engine`、`component-definitions`、`interaction-operations`、`runtime-history` |
| 工程读写、恢复、外部改动、关闭窗口 | [格式](Project-Format.md)、`platform/project*.ts`、`workspace-recovery.ts`、`app/desktop-autosave.ts`、`desktop-project-watch.ts`、`desktop-close.ts`，原生查 `src-tauri/src/desktop_*.rs` | `project-archive`、`workspace-recovery`、`desktop-autosave`、`desktop-project-watch`、`desktop-close`、`desktop-placement` |
| 共享、安卓文件、平台差异 | `platform/shared-board.ts`、`app/desktop-sharing.ts`、`src-tauri/src/collaboration.rs`。安卓原件查 `app/android-files.ts`、`platform/android-document.ts`、`src-tauri/src/android_files.rs` 和 `BoardDocuments.kt`，应用内副本查 `platform/android-boards.ts`。[协作](Collaboration.md) · [安卓](Android.md) | `sharing`、`desktop-bridge`、`workspace-mode`、`android-document`、`workspace-recovery`。另测对应原生入口 |
| Obsidian 启动、库内保存和引用 | [插件说明](../obsidian-plugin/README.md)、`obsidian-plugin/src/main.ts`、`frame.ts`、`storage.ts`、`backlinks*.ts` ↔ `platform/obsidian/protocol.ts`、`app/obsidian-workspace.ts` | `obsidian-*.test.ts`、`npm run obsidian:verify` |
| AI 操作失效、文档与能力不符 | [工具入口对照](#修改-ai-工具和技能) | `diagram-skill`、`ai-cli`、`canvas-tools`、`mcp-stdio` |

## 从一次操作追到保存

1. **明确宿主**。`app/workspace-source.ts` 用 `mgcanvas-bridge` 区分授权页，`mgcanvas-project` 传入普通预览工程。`app/main.tsx` 遇到 `mgcanvas-embed` 会进入 `app/embedded-workspace.ts`，区分对话、离线技能和 Obsidian。Tauri 走 `app/desktop-bridge.ts`。相同的 React 界面可能使用不同的打开、保存、关闭路径。
2. **确定状态归属**。画板要带走的数据进文档。草稿、镜头、临时隐藏、组内编辑范围、日历翻页操作、媒体解码和程序临时帧分别留在会话或宿主，按现有契约保存月份等必要字段。顶层 `view` 由宿主按偏好保存，窗口位置留在本机。布局、空间索引和缓存由文档派生。
3. **追一次提交**。`WorkspaceApp` 将视口绑定到 `startEditor`。从触发动作定位领域函数和 `EditorSession.commitEdit`，检查 `generation`、可编辑性、原子事务、`core/history.ts` 的 `dispatch` 与监听更新。异步结果返回时检查是否已经换板。拖动预览、取消、提交分开测。无变化不入历史，撤销和重做应包含联动结果。
4. **核对派生结果**。命中异常先看文档世界坐标、视口 CSS 像素和设备像素转换，再看投影与命中顺序。先与全量重建比对再改增量逻辑。大板检查离屏裁剪、平移中的简化画面与停手精绘，使用同一工程、倍率、语言、设备像素比和冷暖启动条件。
5. **追到重开**。改持久化字段时一并查 `core/document.ts` 的版本推导、校验和历史，`platform/project.ts`、`editable-project.ts`、`project-archive.ts`，以及剪贴板、资源回收、导出、协作和工具上下文。比较 ZIP、JSON v1/v3 的对象顺序、引用和原件字节。覆盖旧工程、空操作、错误输入、保存冲突和重开，按影响选取。

### 容易混淆的几条路径

- **排期**。脑图时间轴是一种布局，脑图甘特图是主题视图，独立 `gantt` 持有任务行，带 `interaction.kind:"gantt"` 的形状投影全板任务。原生 `taskLinks` 按本地键同步，脚本表格映射用 `bindingKeys`。日历 `entries` 整体替换、`holidays` 按日合并，绑定任务单独传播。用[任务样板](fixtures/Task-Links.mgcanvas)验证一处编辑、四处回读、一次撤销。
- **媒体**。独立图片、带图节点、附件、Markdown `content.media` 和未放置组件定义都可持有资源。资源 ID 重映射、撤销后恢复和清理需一起验证。文件框有预览尺寸不代表解码成功。编辑文档时还要检查 Atomic Editor 首次延迟加载期间的输入、中文组词、拖入和粘贴。
- **编程**。普通字段规则、`interaction.script` 和 `automation` 有不同操作、权限与运行时。程序关闭时保留已有内容。复制、解组后核对局部引用、作用域及另一份实例。旧设计资料和历史审查可能描述过渡实现，先用[示例与回放](AI-Programs.md)对照当前后端。
- **大包与启动**。工作台、编程、附件、公式、字体和导出存在按需加载路径。新增静态依赖前检查 `scripts/build.mjs`、`scripts/check-bundle.mjs` 及桌面资源清单。主线不反向依赖插件目录或测试夹具。

## 修改 AI 工具和技能

| 实际入口 | 从哪条调用路径查起 |
| --- | --- |
| 磁盘读写 | `scripts/mgcanvas.mjs` 和 `app/desktop-disk-tools.ts` → `platform/disk-operations.ts`、`platform/disk-batch.ts` → `features/board-commands.ts` |
| 实时页面和桌面工具 | `platform/canvas-tools.ts`、`canvas-tool-input.ts` → `app/canvas-tool-host.ts`。WebMCP 由 `app/canvas-webmcp.ts` 注册，Windows 经 `src-tauri/src/desktop_mcp.rs` 与 `desktop_control.rs` |
| 授权网页的 CLI 会话 | `scripts/ai/bridge.mjs`、`scripts/mgcanvas-mcp.mjs`、`app/cli-bridge.ts`、`platform/live-commands.ts`。磁盘修订与会话修订分开，临时图层另有 `stateRevision` |
| 轻量读取与可移植技能 | `skills/mg-canvas-diagrams/examples/mgcanvas.py` 转发 `read` 到 `read-board.py`，`project_file.py` 分离清单与资源。对话 `show_board` 属于 `inline-board.py`，和活动窗口的 `canvas_*` 工具分开 |

新增操作先确定可在哪些入口使用。共享领域规则放在 `features/`，检查 `operationFields`、`diskOperationDetails`、实时 Schema 和输入校验。查询扩展看 `features/board-context.ts`、`board-outline.ts`，脚本另查 `loadInteractionCommands` 与动态目录。文件路径仅在磁盘端解析。检查错误索引、错误时无部分写入、同一请求重试、预演无副作用与回读。同步[操作速查](../skills/mg-canvas-diagrams/references/operations.md)、技能任务指引、示例、[CLI 手册](AI-CLI.md)和相应测试。

```powershell
$tool = 'skills/mg-canvas-diagrams/examples/mgcanvas.py'
python -X utf8 $tool --repo . tools
python -X utf8 $tool --repo . tools --op taskLink
node --test tests/diagram-skill.test.ts tests/ai-cli.test.ts tests/canvas-tools.test.ts
```

验证本次源码要看 `backend`，避免默认找到旧安装版。`read` 只读清单，不代表完整格式校验。用[临时工程示例](AI-CLI.md#批量建图与校验)跑通 `new → inspect → apply → verify`。若需更新技能自带工作台，运行 `node scripts/build-board-app.mjs`，再执行 `node scripts/build-board-app.mjs --check` 对照生成的网页与第三方声明。仅修改指引和 Python 不要求重打包。独立技能须能脱离仓库使用，引用示例放在技能包内。

## 怎么选验证

默认用 `npm test` 跑 `tests/core.test.ts`，检查文档、编辑历史和画布坐标。需要前端构建时直接用 `npm run verify`，它已包含基础测试、构建和打包一致性检查。仅打包或更新本机时，按[本地打包步骤](Releasing.md#版本号与本地打包)核对公告、版本和安装结果。

维护跨模块类型时用 `npm run check:types`。拆分复杂流程时用 `npm run check:complexity`，它会列出八个生产目录中分值达到 30 的函数。拆分后要检查原有的提前返回、异常顺序和异步状态，再跑对应行为测试。见[第二轮审计](Code-Health-Round2.md)。

下表供按改动选择专项检查。只有用户明确要求完整回归时，才手动运行 `npm run test:full`（全部 Node 用例）或 `npm run verify:full`（语法、类型、复杂度、全部 Node 用例、前端构建、打包一致性检查、Obsidian 编译打包和界面冒烟）。

| 改动范围 | 验证路径 |
| --- | --- |
| 文档或技能 | 查相对链接和锚点，执行涉及的示例。技能测试检查操作目录、实时输入、工程重开、独立分发和资源引用 |
| 保存与容灾 | `npm run check:recovery` 覆盖全部原生样板的三种编码、局部 JSON 错误、资源一致性和多重故障恢复。构建后用 `npm run check:versions` 验证工程内三版、本机十版、异常定位及恢复副本编辑重开。按平台补做[存储故障与恢复演练](Board-Recovery.md) |
| 保存性能 | `node --expose-gc scripts/bench-project-archive.ts 5 --history` 测三版 ZIP 封包及校验。`node scripts/check-board-versions.mjs --bench` 在独立 Chrome 配置中测 IndexedDB 满十版轮换、事务次数和哈希读取量，附件样本从已封包的 ZIP 开始计时。比较时固定样本和运行环境，分开运行各组 |
| 纯逻辑或事务 | 用 `node --test tests/文件名.test.ts` 验证改动涉及的行为。关注失败前后的文档、选择、资源、历史与代次 |
| 工作台和前端 | `npm run build` 后按需跑 `npm run check:ui-smoke`、`check:storage-smoke`、`check:clipboard-smoke` 或 `check:atomic`。语言、窄窗、轻量与专业都可能改变入口 |
| 控件和素材库 | 构建后执行 `python -X utf8 scripts/check-components-browser.py` 验证控件联动、甘特图、离线编辑和重开。执行 `python -X utf8 scripts/check-component-catalog.py` 验证专业模式侧栏、模拟安卓横条、项目及全局素材拖放 |
| 空闲与后台 | 构建后运行 `python -X utf8 scripts/bench-workspace-idle.py --check`，检查空板、轻量和专业模式、关闭编程、打开组件库和切回普通图。可加 `--seconds 65` 跨过一分钟。隐藏状态由脚本模拟，保留浏览器执行回调的能力。分别看应用的定时器、绘制与 Chrome 进程 CPU 时间。原生窗口最小化另测宿主和 WebView2 子进程。文件监听与恢复的单测见 `tests/desktop-project-watch.test.ts` 和 `tests/viewport-lifecycle.test.ts` |
| 画布性能 | `node scripts/bench-workbench.ts` 比较视口连续平移、随机跳转、算式与笔迹。用 `python -X utf8 scripts/bench-workbench.py --dist 旧版构建目录 新版构建目录 --runs 3 --out dist/qa/workbench/results.jsonl` 交替测量两个构建，两目录均需含独立预览 HTML。比较相同场景的多轮中位数，并核对控件实际位置、样式写入次数和素材缩略图创建次数 |
| AI 与网页 | 构建后运行 `python -X utf8 scripts/check-ai-browser.py`。按需加 `--png --arrange` 或单独用 `--runtime`。页面工具见 `scripts/check-canvas-tools-browser.py`，[更多检查](AI-Sessions.md#复测) |
| 工作台 PNG | 构建后用 `python -X utf8 scripts/check-png-export.py` 检查视口、框选、预设、批量 ZIP、像素与接缝，加 `--large` 验证 40424 × 28276 的整张图片。需要 Chrome、Playwright 和 Pillow。改动共用框选器时另验打印 |
| 打印 | 构建后用 `python -X utf8 scripts/print-preview/check.py` 验证 Chrome 和 PDF，需要 Playwright 与 PyMuPDF。实体打印机另验 |
| 桌面前端与任务拖放 | `npm run desktop:assets` 后运行 `npm run check:desktop` 或 `python -X utf8 scripts/check-task-links-browser.py`。Chrome 模拟宿主不能证明 WebView2 或原生命令正常 |
| 原生命令、设备或交付 | 查看[设备验收](Device-Testing.md)、[安卓](Android.md)及[发版手册](Releasing.md)。只有 Windows 交付打包才按约定提版本和归档。普通开发不发布 |

长期样例在 `docs/fixtures/`，Node 共用数据在 `tests/fixtures/`。一次性文件放系统临时目录，需留存的截图与报告放 `dist/qa/主题/`。提交前按[公告和 Git 约定](../AGENTS.md#ai-维护软件内公告)核对待发布条目、差异与暂存范围。交接说明修改了什么、如何验证、未覆盖的平台和本地短提交号。

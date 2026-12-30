# 图个明白 · Map It Out 架构

[按现象定位源码与回归](AI-Development.md#按现象定位) · [工程版本速查](Project-Format.md#先辨认版本) · [AI 工具调用路径](AI-Development.md#修改-ai-工具和技能) · [分层审计、度量与维护约定](Code-Health.md)

[控件与联动操作手册](Interaction-Guide.md) · [完整设计提案](Interactions.md) · [引擎与性能基线](Interaction-Engine.md) · [对象自动避让设计提案](Collision-Design.md) · [打印预览与矢量分页](Printing-Design.md) · [原型设计与图形目录](Basic-Shapes-Design.md) · [原型外框](Programming.md#原型外框)

双击 HTML 可打开装入对应工程的离线编辑器。原生工程可直接导入画板，修改卡片文字、移动节点和调整连线。

| 架构图 | 离线编辑器 | 原生工程 |
| --- | --- | --- |
| 项目总体架构 | [打开 HTML](fixtures/MG-Canvas-Project-Architecture.html) | [打开工程](fixtures/MG-Canvas-Project-Architecture.mgcanvas) |
| 核心渲染引擎 | [打开 HTML](fixtures/MG-Canvas-Rendering-Engine.html) | [打开工程](fixtures/MG-Canvas-Rendering-Engine.mgcanvas) |
| MG Canvas 架构与流程（单张画布） | | [打开工程](fixtures/MG-Canvas-架构与流程/MG-Canvas-架构与流程.mgcanvas) |

## 项目总体架构

文档、历史和网格共用 `core/ink.ts` 中的笔迹格式，采样与绘制规则留在功能层。联动规则由 `features/interaction-rules.ts` 调用计划器，底层编辑不再反向加载计划器。调整入口、Worker 或模块归属后运行 `node --test tests/architecture.test.ts` 检查入口可达性、静态导入环及核心层依赖。类型引用和运行时拼接的路径需另行复核。

`app/main.tsx` 解析入口提供的启动源，通过 `WorkspaceApp` 创建顶栏、图层、工具和对象编辑浮层。`CanvasViewport` 在布局阶段把主画布、反馈画布和视口交给 `startEditor`。每次挂载拥有一个 `EditorSession`，React 控件通过 `WorkspaceUI` 订阅各自的显示状态并派发动作。连续输入、Canvas 2D 绘制及焦点路由由运行时处理。[React 入口](../app/main.tsx) · [工作台](../app/react/WorkspaceApp.tsx) · [画布适配](../app/react/CanvasViewport.tsx) · [控件状态](../app/react/workspace-ui.ts)

| 模块 | 在一次编辑中的职责 |
| --- | --- |
| [core](../core/) | 持有文档格式、校验、原子事务、变更集和历史。持久化契约涵盖对象与资源引用、顺序、端口和分组。 |
| [features](../features/) | 将用户意图转换为领域操作。流程节点自由定位，连线保留端口和手动拐点。脑图通过主题树派生布局。手写、路径、文本、剪贴板和图片各自约束输入。 |
| [session](../session/) | 通过 `EditorSession` 管理相机、选择、锁定、手势的预览／取消／提交，以及文档代次。已确认的编辑进入 `core`；临时状态留在当前挂载。 |
| [scene](../scene/) | 根据文档和会话预览派生图元、布局、绘制和命中顺序。用变更集更新投影和空间索引。 |
| [renderers](../renderers/) | 绘制主层和指针反馈层，消费场景与位图缓存。文档使用世界坐标，命中和工具浮层使用 CSS 像素，Canvas backing store 再应用设备像素比。 |
| [app](../app/) | 组合上述模块，衔接 DOM 输入、React 控件、焦点和中文组合输入。编辑、CLI 会话和页面工具以同一会话入口提交操作。 |
| [platform](../platform/) | 管理工程编解码、手动副本、现场恢复和自动化协议。文件选择、浏览器剪贴板与图片解码目前仍由工作台运行时协调。 |

一次提交经 `editor.listen` 更新场景、图片引用、控件和绘制失效。文档变更与可恢复草稿变更同时进入保存调度。手动保存和现场恢复各有自己的存储键与并发检查。手动保存按工程格式及来源版本选择副本槽位，保留 v1–v6 工程与旧存储键的读取路径。现场恢复按入口路径记录文档、相机、图片和文字草稿，使用 IndexedDB，或在具备 Web Locks 时降级到本地存储，并用退出日志保护待写入现场。[运行时订阅](../app/editor-runtime.ts) · [手动副本](../platform/local-board-copies.ts) · [保存调度](../platform/workspace-recovery.ts) · [存储后端](../platform/workspace-store.ts)

每个工程文件保存一张无限画布。ZIP 容器把压缩的 `BoardDocument` 清单和每份原始图片、附件分开存放。文档结构由 `schemaVersion` 单独标记。工程读取入口同时识别 ZIP、易读 JSON 和旧 JSON。资源字节由 `AssetVault` 持有，并按当前文档及撤销、重做引用保留。Windows 新窗口可在[分段读取工程](Project-Format.md)时先绘制只读布局，校验通过后复用同一份场景投影。位图解码、附件预览和动图播放在首帧后按实际视口启动。原始字节用于工程导出和附件下载。[ZIP 工程](../platform/project-archive.ts) · [资源管理](../features/image-assets.ts) · [位图缓存](../app/image-cache.ts)

外部附件如何跟随源文件更新、按引用导出时如何将文件打包到同一目录，以及接收方缺少文件时如何打开画板，见[附件引用与工程交接](Attachment-References-Design.md)。

桌面工作台按首次编辑调度本机恢复记录，按最近编辑时间调度整包写回。同一窗口串行执行两种写入。未命名画板按独立草稿编号保存，已命名工程按路径匹配本机恢复记录。Windows 同步和复核暂存文件后替换原件，保留读取旧版恢复文件与 ZIP 尾部日志的能力。空白覆盖保护以最近成功写入或打开的原件为准，恢复草稿不会重置该基准。[保存调度](../app/desktop-autosave.ts) · [本机存储](../src-tauri/src/desktop_storage.rs) · [原生保存](../src-tauri/src/desktop_project.rs)

Windows 版可按画板设置密码。[工作台](../app/board-security.ts)负责密码输入和风险提示，[原生文件会话](../src-tauri/src/protected_project.rs)负责验证、整包加密、恢复和原子替换。[密钥与容器](../src-tauri/src/desktop_encryption.rs)独立于文档层。加密画板不走首帧预览、增量保存或自动脚本，锁定会关闭当前窗口。见[保护范围与验证方法](Encryption-Design.md)。

无 EXIF 方向数据的大 PNG 直接请求预览尺寸的位图。[工作台 PNG 导出](PNG-Export.md)独立分配图片采样预算，小图优先保留原始像素，大图分块渲染和压缩。工程导出保留原图字节。淘汰离屏画布时释放其像素存储。[取样与释放](../app/image-cache.ts) · [离屏画布](../renderers/canvas2d/camera-raster.ts)

同一脑图主题表最多复用最近四组布局参数。撤销到较早的参数时重新计算布局，派生图元随对应布局释放。[脑图布局](../features/mindmap-layout.ts) · [场景图元](../scene/board.ts)

[查找当前画板](Editing.md#查找当前画板)由 `features/board-search.ts` 分批遍历文档，`app/react/BoardSearch.tsx` 在打开期间持有查询和结果。工作台通过 `app/board-search-controller.ts` 管理视图与返回点，`app/board-search-target.ts` 从场景排版取得目标区域，`app/board-search-marks.ts` 在独立反馈层绘制。确认前保存、恢复与共享采用 `boardCamera()` 提供的原视图。换板或关闭查找后不复用查询。见[交互与验收](Board-Search-Design.md)。

历史已校验的脑图只改完成标记、起止日期时，按已拥有的主题重建变化行，保持其他行和连线索引。向左、向右与双向布局在行高、父项尺寸和枝线端口都不变时复用枝线和未变主题。折行、混合结构及无法证明等价的修改仍按完整路径处理。运行 `node --expose-gc scripts/bench-task-completion.ts 200` 分开测量任务变换、提交和场景更新，输出 P50、P95 毫秒，不含实际绘制。

在向左、向右和双向脑图中，一级和二级的同侧兄弟主题共用一段横向弯曲区间。曲线在最近的同级端口所在列结束，较远的端口用水平线接入。这使宽窄不同的主题仍按垂直顺序接线。备注摘要避开脑图结构线，较远的摘要用引线标明归属。无框旁注与悬浮卡片共用同一份备注和编辑会话，样式保存在工作区偏好中。编辑时优先沿用摘要或悬停预览的位置，空间不足时再避让。[脑图枝线](../scene/mindmap-branches.ts) · [备注摘要与预览](../app/element-note-bubbles.ts)

移动、缩放等几何事务在撤销历史中保留被修改的对象和共享资产清单。较早的对象表可回收，需要撤销或重做时按当时的对象重建。[编辑历史](../core/history.ts)

桌面恢复选择的事件监听由当前弹窗持有，在弹窗关闭或工作台退出时释放。[恢复弹窗](../app/recovery-dialog.ts)

Windows 工作台将文件命令与编辑对象分开。标题栏负责文件和历史，底栏负责工具选择，对象操作由当前选区决定。[属性面板](../app/desktop-properties.ts)按对象和主题标识保留当前分组，将已有表单挂载到唯一的右侧容器。切换「主题 / 分支 / 整图」只改变可见字段，输入、撤销和保存继续由同一个编辑会话处理。画布和大纲共享面板的收起状态。网页和触控布局沿用各自的上下文浮栏。

CLI 与 stdio MCP 可读取磁盘工程，或通过回环桥接操作授权浏览器页。联机命令通过活跃会话执行，使用修订号、操作 ID 和编辑阻塞条件保护批量事务。CLI 页以磁盘工程启动，手动保存发回桥接服务。本地页从内置样板或内嵌工程启动，再尝试恢复现场或打开手动副本。WebMCP 与页面工具复用同一批工具定义和会话操作。[CLI](../scripts/mgcanvas.mjs) · [联机会话](../app/cli-bridge.ts) · [页面工具](../app/canvas-tool-host.ts) · [MCP 用法](AI-CLI.md)

## 同一画板的不同入口

先追 [WorkspaceSource](../app/workspace-source.ts) 与[嵌入入口](../app/embedded-workspace.ts)。普通浏览器用本机副本和下载，授权网页由桥接服务持有磁盘修订，对话画板由本机 MCP App 写入新副本。Obsidian 的宿主负责库内保存，Windows 窗口通过原生桥绑定工程。输入、绘制和事务共用，保存回执各有归属。

| 容易混淆的状态 | 随工程持久化 | 由会话或本机维护 |
| --- | --- | --- |
| 画布和界面 | 绘图风格、对象样式、分组、保存锁，可选顶层 `view` | 轻量与专业、语言、窗口布局、组内隔离、临时锁与隐藏、输入草稿 |
| [任务](Task-Links.md) | 主题、独立甘特行、日历普通日记、标注和按键关联的任务 | 选择器路径、当前选中的行、拖动提示和顺延预览 |
| [画板编程](Programming.md) | 项目组件、对象数据、模块、程序与稳定引用 | 本机库、开关、授权、运行时、时钟和临时帧 |
| 图文与附件 | 原始资源、文档映射、文件名和对象几何 | 解码缓存、播放进度、当前工作表和预览页，部分浏览状态可在协作中同步 |

## 跨入口构建

| 入口 | 构建和存储 |
| --- | --- |
| Web | `npm run build` 生成 `dist/app` 的 HTML、CSS 和本地 React bundle。`npm run preview` 提供 HTTP 入口，存储由该来源提供。 |
| 离线 HTML | 构建将同一 bundle 和 CSS 内嵌。CLI 可向 HTML 加入工程。文件来源的存储可用性由浏览器决定，工程导入和导出用于跨来源迁移。 |
| 绘图技能 | [打包脚本](../scripts/build-board-app.mjs)压缩实际网页构建，随包 Python 通过 `mgcanvas-embed` 提供工程。对话入口与离线编辑器共用工作台。 |
| Obsidian | [插件](../obsidian-plugin/README.md)打包工作台并管理库内文件，主线提供[共享协议](../platform/obsidian/protocol.ts)。`npm run obsidian:verify` 检查构建、插件回归与宿主模拟。 |
| Tauri | `npm run desktop:assets` 为 Windows 和 Android 暂存本地入口、CSS 和主模块。整板 HTML、脑图 PDF 和 PowerPoint 的导出代码在首次导出对应格式时加载。Windows 通过 WebView2 运行，每个工作台窗口持有自己的会话和文件关联。在新窗口打开工程时，并行读取文件并创建隐藏的 WebView2，准备好画板首帧后再显示窗口。原生保存由 Rust 打开 Windows 文件对话框、检查磁盘修订并写入同一工程格式。启动窗口根据启动偏好和文件关联恢复本机笔记或打开指定工程。 |

[构建脚本](../scripts/build.mjs) · [预览服务器](../scripts/serve.mjs) · [Tauri 启动器](../src-tauri/src/main.rs) · [Tauri 配置](../src-tauri/tauri.conf.json)

Windows 主进程把工程设置、资源管理器显示偏好和启动工程选择交给现有后台线程，与主线程创建 WebView2 并行。后台线程先发布启动选择，再准备工程。窗口初始化在处理页面请求前确认选择已就绪，双方都不能在发出就绪信号前等待对方。欢迎页和设置控件共享首次查询，后续设置修改仍按顺序执行。文件中心首次打开时挂载内容并读取版本，关闭后复用。

Windows 后台预热按主进程管理。[驻留状态](../src-tauri/src/workbench/standby.rs)串行处理托盘和多窗口设置，开启时先确认 Windows 接受图标，关闭最后一个窗口后才创建无绑定的空工作台。前端安装命令接收器后标记就绪。打开请求只能认领一次，认领期间其他打开请求等待，CLI 和 MCP 无法读写隐藏画板。托盘退出逐个请求正常关闭，以窗口销毁推进，取消或保存失败时回到活动状态。所有托盘句柄在 UI 线程释放。

[开机预热](../src-tauri/src/desktop_login.rs)以当前用户登记的完整程序路径和 `--prewarm` 参数为准。登录入口同时检查预热偏好和路径归属，已有主实例时直接返回，不转发打开请求。命名测试实例把登记隔离在非启动注册表项。开机预热关闭时不会主动重建 Windows 启动项。登录时任务栏尚未就绪会限次重试，无法建立托盘或隐藏工作台超时会退出后台实例。

[三端自动更新](Auto-Update-Design.md)默认关闭。[前端](../app/desktop-software-update.ts)展示首次询问、进度与确认，[原生服务](../src-tauri/src/software_update/mod.rs)管理本机授权、GitHub 请求和验签。Windows 的[安装协调](../src-tauri/src/workbench/update.rs)逐窗保存并复核就绪状态，在事件循环和后台写入结束后启动 NSIS。macOS 和 Android [交给系统安装](../src-tauri/src/software_update/handoff.rs)，仅在重新运行时匹配目标版本才提示回顾。正式构建所需公钥和独立签名作业见[发版手册](Releasing.md#三端自动更新签名)。

测量启动时分别记录窗口可见、画板首次绘制调用、WebView2 首次内容绘制（FCP）和工程打开完成。隐藏窗口的 FCP 可能早于工程绘制。对比版本时分别使用独立的 WebView2 数据目录，区分首次创建目录和预热后新进程，预热实例需保留足够时间让缓存写入。

## 核心渲染引擎

大屏平移、缩放、低倍文字和局部重绘的实现边界、后续分工及验收指标见[渲染引擎迭代方案](Rendering-Plan.md)。

### 画板绘图风格

在 [绘图风格目录](../renderers/drawing-theme.ts) 注册稳定的 `id`、显示名称和绘制策略。设置和预览直接读取该目录。文档只保存已有的 `theme` 字符串，单独切换时复用对象、布局和空间索引。工作区明暗与脑图配色分别处理。场景按对象标记 `drawing`，表格和交互控件（含甘特图）不参与换肤。新增类型需在场景明确指定适用的绘图类别。

可分别注册配色和笔触。场景保留脑图层级、分支和日历文字、网格、日程等用途。[配色器](../renderers/drawing-palette.ts) 在可见性筛选后按用途计算底色、边框、文字、路径和局部装饰。每个不可变图元仅弱引用缓存最近一次配色结果，Canvas 和 SVG 共享。默认和手绘直接使用原图元。新增配色时同步更新设置搜索词、翻译、CLI 说明及性能脚本的可选值。

[手绘笔触](../renderers/sketch-pen.ts) 按对象或主题 ID 选择稳定变体，Canvas 2D 与 SVG 共用路径命令。矩形和多边形用局部坐标，连接线保留端点、箭头和虚线。排线由小块纹理平铺。[Canvas 缓存](../renderers/canvas2d/drawing-pen.ts) 以不可变图元为弱键，每种笔触另限量复用 512 个局部轮廓与 48 块纹理。交互视图在 45% 以下省去排线，25% 以下使用普通轮廓。切换只清除旧风格的画面缓存。

[手写风格](../renderers/pen-palettes.ts)使用配色器的 `finish` 钩子调整笔触和文字，Canvas、SVG 和只读查看器共用图元。日历标记由当前月的日程派生，缩放不写回文档。手绘和荧光手账共用一份中文字库，轻线白板与蓝墨手稿各有独立字库。[字体加载器](../app/handwriting.ts)在首次使用时按需加载。设置缩略图监听加载结果，打开设置时不会同时解码所有字库。字体就绪后刷新绘制缓存，保留原有行数、用户指定的字体和代码字体。独立 HTML 内嵌字体数据，HTTP、Android 和 macOS 按需读取本地模块。Windows 打包使用 `--desktop --windows`，编辑器和命令行共用用户缓存目录下的 `handwriting` 文件夹。工作台只接受[清单](../src-tauri/src/handwriting.rs)里的字体名，按需向 GitHub Release 请求下载地址。超过 1 MiB 的字库使用四个线程分段请求同一临时地址，失败段重试一次，分段不可用时尝试整文件。核对长度和 SHA-256 后才原子写入，读取时重新校验。隔离的 PNG 渲染器只读缓存。导出前等待字体就绪，SVG 随使用的内置字体嵌入许可声明。字体源文件的取用和子集生成见[字体脚本](../scripts/subset-handwriting.py)。

运行 `python scripts/bench-overview.py dist/Canvas-M5BE-Preview.html --drawing-theme sketch --drag --sweep --detail` 测量缩略、拖动和 100% 下的相机更新。用相同参数和 `--drawing-theme paper` 对照。

### 视口更新与缓存

每个挂载的视口只保留一个待执行的动画帧，`FramePace` 按设定的帧率放行。单纯悬停可只调用指针反馈层。主层更新后同步指针反馈。挂载的中止信号释放待执行帧、尺寸观察和原生监听；文档订阅、场景动画和位图也随卸载清理。[视口生命周期](../app/viewport-lifecycle.ts) · [帧率控制](../app/frame-pace.ts) · [运行时](../app/editor-runtime.ts)

`SceneProjection` 用提交后的变更集更新场景，也能在既有图元上叠加拖动预览及相连的线。相机平移和缩放沿用场景几何。视口查询保留绘制顺序，大板在满足条件时可使用离屏位图或只重绘拖动影响的区域。[场景投影](../scene/projector.ts) · [空间索引](../scene/spatial-grid.ts) · [相机位图](../renderers/canvas2d/camera-raster.ts) · [Canvas 2D](../renderers/canvas2d/canvas.ts)

普通对象拖动和框选在帧内合并预览，松手坐标直接用于提交。框选可复用静止底图，位于绘制顺序顶部、统一平移的实心流程节点可分层绘制。大批删除保留一份可供紧邻撤销或重做复用的投影。一次更改超过 512 个对象时直接绘制提交后的场景。Windows 工作台最小化时根据原生窗口状态暂停视口和场景动画，恢复时重绘。

Windows 的[桌面命令队列](../src-tauri/src/desktop_queue.rs)在空闲时等待通知，已提交的命令各自保留超时限制。[外部修改检查](../app/desktop-project-watch.ts)只在读到已开启的监听设置并绑定工程文件后启动。新装和升级默认开启。关闭设置会取消所有窗口的原生监听和重试，保存前的磁盘版本校验独立保留。重新开启会立即检查已绑定的工程。

普通本地 NTFS 工程通过 [ReadDirectoryChangesW](../src-tauri/src/desktop_project_watch.rs) 监听所在目录的工程文件和增量保存标记。注册后立即复核版本以覆盖注册间隙，同一时钟刻度内的等长写入还会比对内容摘要。收到通知后，工作台重新判断编辑状态，校验并同步外部修改。重新绑定或关闭窗口会取消旧监听。多硬链接、无法取得可靠版本或目录通知、文件暂时不可用或编辑器需推迟同步时，可见窗口每 750 毫秒重试。窗口隐藏或最小化时暂停定时重试，保留原生通知和进行中的检查。恢复可见后只对等待重试的工程立即补查一次。

页面隐藏或 Windows 窗口最小化都会暂停视口、控件时间轴、程序逐帧计算和甘特图日期提醒。两个状态都解除后才恢复。甘特图对话框打开时只预约下一次本地午夜，重新获得焦点时校准日期。主动启动的倒计时仍会按到期时间提醒，自动保存和协作按各自的生命周期运行。

网页和桌面工作台打开大工程时，由随构建嵌入的 Worker 解码和校验。主线程分段预建场景，再切换到已校验的不可变文档。交互视图低倍绘制复用同尺寸的轮廓，文档与便签显示正文缩略图，脑图与流程节点保留标题。导出大工程时，主线程按时间片传送已经通过编辑历史校验的快照，并保留一次原图快照供失败后重试。每次编解码完成后终止 Worker。离线 HTML 也携带该 Worker。同一文档版本和格式重复下载时复用已生成的 Blob。压缩几何历史重建对象表时复用键序列，并保持绘制顺序。[工程传输](../app/project-transfer.ts) · [工程编解码 Worker](../platform/project-worker.ts)

### 组件性能回归

打开普通画板时，编程开关本身不会触发工作台加载。切换工程时，如果新画板无需控件且没有打开的组件面板，就释放旧控件层、脚本会话和订阅。主动打开组件库后，即使保留面板，只要画板没有控件，平移也无需调度控件帧。

视口变宽、网格候选过多时，查询会按绘制顺序扫描场景，仍保留预览、隐藏和强制包含规则。平移时，网页只在静态场景中复用图层位置，遮挡仍按当前视口判断。控件复用视口周围的候选列表，越界、变更文档或切换工程时重建，拖动和预览单独处理。

计算卡片按不可变样式缓存最近两种宽度的排版。复用一行时要检查测量上下文、字体、行高位置、算式和变量依赖。前文长度变化时要更新字符偏移。修改这条路径后，用冷排版对照结果，同时检查已编辑行的结果复制和中文输入。

1. 运行 `node scripts/bench-workbench.ts`，记录混合画板视口查询、包围盒、长算式编辑和笔刷路径的中位数、P95 与校验值。跨版本比较前先核对校验值。
2. 运行 `npm run build` 和 `python -X utf8 scripts/bench-workbench.py --runs 3`。也可以用 `--dist 旧版构建目录 新版构建目录` 交替测量。两个目录都应含独立的预览 HTML。逐轮结果写入 `dist/qa/recent-perf/browser.jsonl`。
3. 浏览器基准分别测量 501 行算式末行改数字至同步布局、贴画筛选新建的缩略图、控件搜索列表的 DOM 变动，以及带网页或 3000 个控件的画板平移。平移时的 `scriptMs` 是 64 次滚轮事件期间 Chrome 记录的脚本总耗时，`p50ms` 和 `p95ms` 统计绘制回调耗时。比较时固定机器、Chrome 版本和窗口大小，另用专项回归检查交互和工程重开。

## 工作区配色

工作台默认使用炭黑画布，顶栏、菜单、对话框和浮动工具栏共用一套主题变量。窗口尺寸决定布局，明暗偏好决定配色。Windows、Android 和网页共用 [DOM 样式](../app/style.css)。[画布色板](../platform/theme.ts) 的选择轮廓与 DOM 键盘焦点同色。[品牌与界面设计规范](Design.md) 记录各颜色、圆角、图形的用途及验收方法。

[透明 PNG 母版](../app/brand-mark.png) 通过 [资源生成器](../scripts/generate-brand-assets.py) 输出各平台需要的大小。编辑器从页签图标读取同一份资源，独立预览内嵌该资源。只读 HTML 把图标字节打包进带哈希校验的脚本，通过本地 Blob 显示，保持原有内容安全策略。画布内容、用户素材和导出图像不含标识。

脑图的缤纷、靛蓝、薄荷和暖橙色板各有六组分支色，槽位沿用工程记录。浅色画布用亮色填充一级主题，二级主题在白底上混入 22% 的亮色，二级及更深的自动字色取自加深的分支线色。深色画布用分支色为节点底色和描边分层，细节文字取同色系的浅色。场景同时派生两套颜色，切换工作区主题时复用布局和命中索引。SVG、PDF、PowerPoint 和命令行 PNG 使用浅色。工作台 PNG 选择当前背景或透明背景时保留当前明暗模式，选择纯色时根据底色切换自动配色。[脑图色板](../scene/mindmap-palette.ts) · [画布色板](../platform/theme.ts) · [界面色板](../app/style.css)

从中心主题到四级分支，默认字号依次为 24、18、14、13、12，更深层沿用四级样式。测量、绘制和原位编辑共用各级的字号、字重和内边距。短中文段落末行过短时，在同一段内尝试缩短行宽，只采用行数不变且末行更充实的结果。换行和分层样式由[脑图布局](../features/mindmap-layout.ts)派生，工程保留原文。

流程、路径、笔迹及纸面对象在新建时写入固定色。流程步骤用 `#DEE9FD`／`#627BA8`，判断用 `#F6E7CF`／`#A27842`，三角形用 `#D8EFE9`／`#37877C`，无箭头的线和键盘自动创建的连线用 `#617797`，手动绘制的箭头用品牌橙 `#FF6000`，默认线宽为 2.5。深色模式默认把带填色的流程节点绘制成线框，框内用画布底色和浅色字。内置矩形、判断、三角形的描边分别用 `#7E9ACB`、`#B29261`、`#73A799`。自选描边按需要提高对比度，原来没有可见描边时用填色派生细边。启用 `nodeStyle.keepFill` 时直接采用工程保存的填充和描边。[流程线框配色](../scene/flow-palette.ts)

流程节点的可选 `nodeStyle` 保存水平和垂直文字对齐、显式字色及深色填充偏好。省略时沿用居中和自动字色。旧版 JSON 导出将它移到 `flowNodeStyles`，旧阅读器可使用原始节点。自存的外观预设只留在本机，应用时把具体值写入节点，工程不依赖预设库。

闭合路径用 `#DCE8FC`／`#5C77A4`，普通笔用 `#E34935`，荧光笔用 `#E9BB57`。便签用 `#F9E7A6`／`#BE9B50`，文档纸用 `#FCFDFF`／`#B7C5D9`。

## 迁移顺序与验收

1. **启动和持久化边界（已实施）。** 工作台通过 `WorkspaceSource` 接收本地或授权会话的启动方式。只有本地工作台打开本地画板存储。平台层持有手动副本的历史键、探测结果、并发比较基线与连接；卸载时已受理的手动保存按序完成，迟到的打开连接会关闭。工作台负责确认切换、应用保存回执及恢复焦点。验收覆盖 Web 和离线编辑、撤销、剪贴板、旧工程回读、手动重开、自动恢复冲突、组合输入，以及 CLI 页的磁盘操作。
2. **Tauri 封装和工作台 UI。** 桌面使用 `WorkspaceSource` 的本地入口、`WorkspaceApp` 及现有控件动作。布局调整须照顾画布可用区域、窗口最小尺寸、高 DPI、主题、面板焦点和快捷键。原生打开复用 `readProjectForOpen`、图片校验和文档代次检查。原生保存只接受 Windows 对话框选择或本机打开命令提供的路径，界面通过当前窗口的文件标识保存。验收先运行 `npm run desktop:assets` 和 `npm run check:desktop`，再在 Windows 安装和启动 NSIS 产物，用 WebView2 实测新建及保存、重开及导出、跨重启恢复、IME、剪贴板、触控板和手写笔。
3. **按交互边界继续拆分运行时。** `editor-runtime.ts` 仍同时协调手势、文件／剪贴板、工具状态和选区浮层。后续优先提取需要接入原生宿主的 I/O 及其生命周期，然后按独立的工具或面板迁移。每次从正常应用入口覆盖触发、取消、提交和卸载。以同一份带图片和附件的工程验证重开，以单次撤销验证事务边界。场景失效和坐标转换在修改前后应由现有渲染与设备回归对照。

[设备验收](Device-Testing.md) · [项目验证命令](../package.json)

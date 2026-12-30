# Windows 验收与手机调试

## 纯前端与画板数据

界面、画布、编辑器与组件在浏览器中独立运行。纯前端迭代不用编译 Tauri 或制作安装包。首次安装依赖用 `npm ci`。在仓库根目录执行以下命令。

```powershell
npm run build
npm run preview -- --file "docs/fixtures/Interaction-Table.mgcanvas"
```

打开终端显示的完整地址。该模式只监听本机，打开时读取指定工程，通过项目解码器校验后，把画板和资源嵌入本地编辑器。支持 ZIP 工程与可编辑 JSON。只读取已保存文件，不接管桌面窗口，也不回写原件。要传递桌面未保存的内容，先导出工程副本。普通 `npm run preview` 支持从界面打开另一个文件。

要复测组件，构建后依次执行 `python -B -X utf8 scripts/check-components-browser.py`、`python -B -X utf8 scripts/check-component-gestures.py` 和 `python -B -X utf8 scripts/check-component-variants.py`。覆盖 16 种底层类型的实际操作、整块右键和拖动、对象脚本、离线保存重开、66 项基础样式和选项排列。1280 × 720 的全览用例检查 86 个控件及勾选值。画板上至多有 192 个控件时，缩放到 15% 仍展示原生控件。控件更多时，低于 35% 会切换到简化绘制。截图位于 `dist/qa/components/` 和 `dist/qa/gestures/`。用 `node scripts/component-variants.mjs` 输出变体批次，`node scripts/component-gallery.mjs` 输出状态对照，加 `--matrix` 输出 16 × 8 配色对照。

运行 `python -B -X utf8 scripts/check-table-browser.py dist/Canvas-M5BE-Preview.html` 检查独立甘特图和关闭编程后的排期。用 `python -B -X utf8 scripts/check-interactions-browser.py` 检查旧工程、任务联动与大批量分页。

运行 `npm run desktop:assets` 后，用 `python -B -X utf8 scripts/check-gantt-browser.py` 一次检查脑图和画布甘特图。脚本在无头 Chrome 中模拟桌面文件操作，覆盖长计划、插入、任务编辑、排期和导出。截图及导出文件统一写入 `dist/qa/gantt/`。

运行 `python -B -X utf8 scripts/check-component-library.py` 会重建并离线打开两张工程，测试 61 项新增预设、状态和排列共 81 个实例，以及 9 个控件与表格共享字段的双向写入。它还会检查 35 个控件入口不重名、按属性搜索、输入类型与样式独立切换、必填多选、明暗主题、键盘输入和实时工具的一次撤销。截图在 `dist/qa/controls-plus/`。`node scripts/component-library.mjs` 可单独生成批次。基础样式和新增样式的集合由 `tests/component-variants.test.ts` 对照实际目录检查。

运行 `python -B -X utf8 scripts/check-toolbox-browser.py` 检查中英文工具箱在窗口缩放、手机和平板宽度下的单排布局、键盘和触控操作，以及画布空白处的「全板甘特图」菜单。

运行 `python -B -X utf8 scripts/check-todo-browser.py` 关闭「原型设计」，从「工具箱 → 待办清单」放置，检查连续录入、行间插入与粘贴、方向键和退格键、长行滚动、勾选、拖动与键盘排序、取消、撤销、隐藏已完成项、只读和导出重开。截图和工程在 `dist/qa/todo/`。另在触屏上用中文输入法选词再回车，确认只插入一行。拖一行右侧的六个点，核对清单边缘自动滚动且整张卡片不动。

修改前端后，在另一个终端运行 `npm run build`，刷新原地址即可。每次刷新都会重读磁盘工程和最新前端，先导出想保留的改动。用「文件」导出工程后重新打开，核对内容、附件与组件绑定。`Ctrl+C` 停止服务。`--file` 不与 `--lan` 混用。

离线调试用 `node scripts/mgcanvas.mjs preview --file "画板.mgcanvas" --out "离线编辑器.html"`。输出文件名须未被使用。这个 HTML 包含可编辑画板与原始资源，按工程文件保护。它与界面导出的只读 HTML 用途不同。

仅原生桥接、权限、WebView2 差异、设备或交付验收需要桌面验证。要检查桌面静态资源也可以先用 `npm run desktop:assets`，这一步只构建前端。

## Windows 多画板路由

构建 Windows 桌面资源后，在仓库根目录执行 `cargo build --manifest-path src-tauri/Cargo.toml --locked --features custom-protocol --bins`。用装有 pywin32 的 Python 运行 `python -B -X utf8 scripts/check-background-boards.py --folder src-tauri/target/debug`。脚本在不激活的独立 Windows 桌面和私有实例中打开两张同名画板，最小化第一张，检验 CLI、MCP、并行编辑和两张卡片各自的确认。回归同时检查前台目标未切换、后台窗口仍最小化。

## Windows 手写字体验收

用 `npm run desktop:assets -- --windows` 和 `node scripts/check-desktop.mjs` 检查 Windows 编辑器与 PNG 渲染器均未内嵌手写字库。打包后运行 `python -B -X utf8 scripts/check-windows-writing.py --gui 路径/mg-canvas-desktop.exe --cli 路径/mgcanvas.exe`。脚本会在独立实例中从 GitHub 下载真实字体，检查灰色状态、失败重试、切换顺序、共享缓存和离线 PNG。加 `--baseline 路径/旧版/mgcanvas.exe` 可与同机 0.2.78 的四种风格逐字节比较。

## 安装版后台自检

从终端运行安装目录里的 `mgcanvas.exe self-test`。以下命令从当前用户的卸载记录读取实际安装路径，适用于 0.2.17 及以上版本的全新安装和原位升级。

```powershell
$install = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\图个明白 · Map It Out'
$mg = Join-Path $install.InstallLocation.Trim('"') 'mgcanvas.exe'
& $mg self-test
& $mg self-test --out '.\Map It Out 自检.png'
```

自检在隐藏且不激活的 WebView2 中运行。它使用内置样例检查图形创建、撤销重做、工程编码与重新读取，以及 PNG 尺寸和像素。成功返回一行含 `ok: true` 和检查项的 JSON，退出码为 0。可选的 `--out` 要求目标文件尚不存在。自检使用已安装的 WebView2 运行时，可在断网时执行。

## 桌面前端与安装包

验证 Windows 固定区域时，先执行 `npm run desktop:assets`。以下命令依次覆盖编辑事务、Chrome 中的跨窗口交互与重绘、Win32 窗口和存储、独立实例 WebView2 登录恢复。最后一步使用测试注册表项和临时画板，同时核对主窗口「始终置顶」开关、窗口位置尺寸、桌面嵌入状态、小窗悬停时的图钉和取消固定，以及跨屏切换和四边贴靠。实际注销登录、实体笔、不同缩放的多屏热插拔需另行验收。

```powershell
node --test tests/desktop-pin-edit.test.ts tests/workspace-mode.test.ts tests/shortcuts.test.ts
python -X utf8 scripts/check-desktop-pins.py
cargo test --locked --manifest-path src-tauri/Cargo.toml --bin mg-canvas-desktop desktop_pin
cargo build --locked --manifest-path src-tauri/Cargo.toml --features custom-protocol --bin mg-canvas-desktop
python -X utf8 scripts/check-desktop-windows.py --pin-login-only --gui src-tauri/target/debug/mg-canvas-desktop.exe
```

在项目根目录执行 `npm run desktop:assets` 和 `npm run check:desktop`。检查会核对工作台与独立 PNG 渲染页的本地资源、工作台的 IPC 权限，以及 Chrome 中的工程导出结果。[Tauri 配置](../src-tauri/tauri.conf.json)

在已安装 Node.js、Rust x64 MSVC 工具链、Windows SDK 和 C++ Build Tools 的构建机上，从 x64 Native Tools 终端运行以下命令。npm 和 Cargo 使用仓库里的锁文件。首次构建需要取得依赖及 Tauri 的 NSIS 工具。安装包使用 Tauri 的 `downloadBootstrapper` 模式。

```powershell
npm ci
npm run desktop:build
```

默认安装包在 `src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/`，实际路径以构建输出为准。包按当前用户安装。目标机已有 WebView2 时直接使用，缺失时由安装向导联网下载引导程序并安装运行时。需要调试原生宿主时，可用 `npm exec -- tauri build --debug --no-bundle --target x86_64-pc-windows-msvc -- --locked` 单独构建调试程序。

安装向导在新装和升级时自动使用 Windows 显示语言。中文 Windows 直接进入简体中文向导，其他语言使用英文。验收时可从曾保存英文的旧版升级，确认中文 Windows 直接显示中文欢迎页和升级提示。静默安装可继续使用 `/S`。

已有 Windows 桌面和命令行二进制时，可运行 `python scripts/check-desktop-recovery.py --gui 路径/mg-canvas-desktop.exe --cli 路径/mgcanvas.exe`。脚本通过 Python Playwright 连接隔离实例的 WebView2，检查工作台菜单、画布导航、强制结束后的恢复和正常关闭时的保存。脚本也会向测试窗口发送关机查询，检查窗口答复和保存结果。Windows 会话会继续运行。

只检查窗口与视图恢复时，运行 `python scripts/check-desktop-windows.py --placement-only --gui 路径/mg-canvas-desktop.exe`。脚本用两个不同目录下的同名文件验证按文件记住大小、全局位置、屏外坐标校正、跨窗口设置同步、切换视图保存方式、F11 全屏复用、取消另存为和文件占用后重试。脚本逐屏移动隔离实例的窗口，核对工作区、屏幕标识及重新打开后的位置。用模拟记录测试原屏幕缺失、位置来自 200% 屏幕且大小来自 150% 屏幕的恢复。脚本还在同一个窗口中连续模拟 12 轮副屏断开和接回，穿插密集通知、延迟移到屏外、临时尺寸变化、松手、最小化和最大化还原。逐轮核对四条边和宽高，再验证改过的窗口大小能生效。只操作测试窗口，不改变系统显示配置。

实体混合缩放验收仍需两块不同缩放的显示器。将副屏放在主屏左边或上方，拖入窗口并记下视野、大小和距工作区左上角的距离。分别在普通、最大化、最小化和 F11 下断开副屏，检查还原后的完整外框和标题栏。保持程序运行，交替快速和间隔数秒接回、断开副屏，检查同一显示比例下窗口的宽高是否稳定。中途手动调整大小，确认后续恢复使用新尺寸。再在单屏下关闭并重开一次，接回副屏，调整副屏位置或缩放后重开，检查窗口按新比例恢复且不遮挡任务栏。重复开关，检查窗口不会逐次放大或缩小。

运行 `python scripts/check-desktop-windows.py --gui 路径/mg-canvas-desktop.exe --cli 路径/mgcanvas.exe`，验收工程窗口去重、两种打开方式、复用时的恢复与保存，以及正常退出后立即重启时的两种启动行为。脚本检查新窗口打开工程后可见、有恢复草稿时会显示选择框，并模拟设置文件被占用，验证同一路径可重试，以及强制结束后按最后一次成功写入的路径启动。脚本通过 Python Playwright 连接隔离实例的 WebView2，并操作 Windows 原生窗口。

安装后运行 `python scripts/check-desktop-sharing.py --gui 路径/mg-canvas-desktop.exe`，在同一台电脑验收两组三人协作。脚本要求传入当前系统注册的程序，使用临时工程和隔离的工作台配置，分别验证仅本机共享、局域网邀请、系统协议转发、冷启动、指针与拖动、离开和旧链接失效。第二组需要可用的局域网地址。截图保存在 `dist/qa/desktop-sharing/`，可用 `--evidence-dir` 指定其他目录。跨电脑连接和防火墙放行仍需在目标网络另行验证。[本机多开步骤](Collaboration.md#一台电脑模拟多人)

验证 Windows 深目录写入时，运行 Rust 回归 `publishes_from_long_staging_paths_and_to_long_destinations`，并用 `mgcanvas.exe png` 向深目录导出。回归覆盖暂存文件名超过系统普通路径长度、目标路径本身超过该长度，以及目标文件已存在时的覆盖保护。

运行 `python scripts/check-desktop-mindmap.py --gui 路径/mg-canvas-desktop.exe --cli 路径/mgcanvas.exe --evidence-dir dist/qa/mindmap-files`，可通过工作台文件页和 Windows 文件对话框验收中文 Markdown、OPML 和 Word 导入、撤销重做和工程重开。脚本使用 Python `comtypes` 操作 Windows 文件对话框，并检查工程 ZIP 与易读 JSON 均可连续导出和校验。用 PDF 阅读器、浏览器和 PowerPoint 打开脑图导出文件，核对中文文字、枝线和页面边界。

安装目录包含 [非商业软件许可](../LICENSE)、[第三方声明](../THIRD-PARTY-NOTICES.md) 和 [Rust 依赖许可](../THIRD-PARTY-RUST.txt)。

如果 Windows 尚未为 `.mgcanvas` 选择打开程序，安装后可在资源管理器中双击打开画板。已有默认程序时，右键文件并从「打开方式」选择「图个明白 · Map It Out」，或在 Windows 设置中更改默认程序。卸载只移除本程序注册的文件关联。

在未注册图个明白或旧版 MG Canvas 的 Windows 测试账户中，使用 PowerShell 7.4 或更新版本运行下面的安装包检查。脚本使用临时安装和独立 WebView2 数据目录，并核对后台自检、含中文与空格路径的冷启动和热打开、安装版 CLI 编辑与撤销、两种 PNG 导出、卸载及默认关联。可以用 `-PreviousInstaller` 先在同一个临时目录装入上一版，以测试升级。

```powershell
pwsh -File scripts/check-installed-desktop.ps1 -Installer "安装包路径.exe" -EvidenceDirectory dist/qa/windows-installed
```

在 Windows 测试账户安装 NSIS 包，从安装目录启动应用并验证卸载。在已有 WebView2 的测试环境断网安装并运行自检。在缺少 WebView2 的干净环境联网安装，验证安装向导从微软取得运行时并完成自检。离线部署到缺少运行时的电脑时，先单独安装微软的 Evergreen 独立安装程序。记录安装包 SHA-256、设备、DPI、系统和 WebView2 版本，再检查以下操作。

- 打开或导入混排画板，移动图形、调整绑定连线并撤销。用实体触控板沿水平、竖直和斜向双指滚动，核对惯性停止后画布静止，捏合时指针下的内容保持在原位。在不同 DPI 的显示器间移动窗口，核对指针命中与文字清晰度。
- 在编辑器切换「滚动行为」，重开检查偏好。用离线 HTML 独立切换并核对横移、纵向缩放和 Ctrl 或 ⌘ 加滚轮。核对触摸板在面板、菜单和输入框内滚动时不会移动画布。用 Safari 验证捏合不会重复缩放。
- 用中文输入法编辑流程节点和脑图主题，检查候选词确认、Tab、Enter、Esc 和失焦。用系统剪贴板复制文字、图片和混合选区。
- 用压感笔在选择、平移和连接工具下直接写轻重笔画，让手掌和笔尖同时接触。翻转支持笔尾橡皮的笔擦除一笔，确认抬笔后仍可使用原工具。书写中按 Esc 或切出窗口，确认草稿取消，再测试撤销和保存重开。用鼠标复查等宽笔迹。
- 打开「设置 → 创作与输入 → 手写压感曲线」，用实体笔在试写区由轻到重写几笔，检查实时读数，切换轻压、重压和等宽对比同一笔。拖动曲线后重启检查自定义值。在画板用普通笔和荧光笔书写，恢复默认后确认旧笔迹保持原样。
- 在窄窗口检查顶部工具栏、文件页、画布右上角的缩放控件和底部绘图工具的位置。移入和移出缩放组检查透明度变化，点百分比恢复 100%，再用「适配画布」查看整板。在轻量模式打开「设置」，点主题预览图切换明暗，切到专业模式，确认齿轮直接打开完整设置，在「常用设置」选择「跟随系统」。依次检查顶栏、工具栏、属性面板和文件页，按 Esc 返回画板。按 [品牌与界面设计规范](Design.md#验收) 核对缩放、选中状态与图标。
- 拖动画板名称旁的顶栏空白区域移动窗口，双击该区域检查最大化和还原。拖动窗口边缘调整尺寸。在文件页测试顶栏的最小化、最大化、还原和关闭。用有未保存内容的画板检查关闭流程。
- 通过「文件 → 新建 → 空白画板」和 Ctrl+N 打开独立窗口，确认原窗口仍可操作。用「文件 → 打开」中的最近工程回到已打开的窗口。用两个窗口分别编辑未命名画板，关闭后确认桌面没有新增文件。启动时继续最新笔记，另一份可从「文件 → 恢复」找回。验证移入回收站、还原、取消另存和 Ctrl+S 转正式文件。切换为「自动保存到桌面」，遇到重名时应创建新文件。关闭修改过的未保存练习画板和设为「询问保存位置」的未命名画板时，分别验证「保存…」「不保存」「取消」。取消确认或取消文件选择应回到当前画板。「不保存」应关闭窗口并移除对应草稿。
- 打开两份不同目录的同名工程。最小化其中一份，再从资源管理器打开它，检查原窗口恢复并保留选区和草稿。在设置中切换复用窗口，再打开第三份工程，检查最近活动的工作台及原工程的保存结果。分别重启验证两种启动设置，并移走上次工程验证空白回退。
- 在 Windows 测试账户中验证「系统托盘」。两项默认都关闭。开启后台预热后确认已有窗口和后台共用一个托盘图标，左击唤回、右击查看状态。用两张画板验证退出遇到未保存内容可取消。开启开机自动预热，退出并重新登录账户，确认只出现托盘图标，打开时才读取工程。验证任务栏重启后图标恢复、单独取消开机预热、关闭两项、原地更新与卸载清理。自动回归使用隔离的非启动注册表项并模拟登录参数。
- 在临时配置下准备一份打开的临时笔记、一份已移入回收站的笔记和一个带未确认输入的正式工程。进入「设置 → 保存与恢复」选择含空格和中文的目录，检查各窗口的路径同步和新修改写入位置。重启后核对输入、回收站和路径，点「恢复默认」迁回。分别测试取消选择、目录不可写和同名记录冲突，确认原件、路径及已有恢复记录未被覆盖。
- 将「启动时」设为「最近的临时笔记或空白画板」。从含中文及空格的路径打开工程，编辑后核对默认应用数据目录 `recovery/projects` 下的恢复记录，确认工程旁没有新增恢复文件或历史目录。连续编辑时确认恢复文件保持更新，停止编辑 5 秒后检查原工程包含最新内容且恢复文件已清理。再输入文字，暂不确认，等待超过 5 秒，核对恢复文件仍在且原工程未变。结束桌面进程，再启动并检查空白画板或可用的最新临时笔记。重新打开原工程时选择恢复，核对最新已写入的内容、图片和文字草稿。正常关闭后确认工程可直接重开并核对恢复文件清理。用副本模拟主文件已由外部修改，检查能否单独恢复草稿。再用非空工程测试全选删除、自动写回、手动保存和关窗，确认取消后原件未变，可恢复上次内容、另存空白或明确确认清空。

### Windows 界面布局与首屏

`npm run check:desktop` 包含 Chrome 中的双窗口布局、旧偏好迁移和面板回归。也可以单独执行 `python -X utf8 scripts/check-desktop-layout.py` 和 `python -X utf8 scripts/check-desktop-panels.py`。检查默认启动、保存后重开时都没有请求布局编辑器的脚本和样式，进入编辑模式才加载。

保留改动前的桌面资源目录和同配置构建的对照程序。下面的第一条命令使用 Chrome 和模拟桌面接口。第二条使用 Windows WebView2，在临时配置中打开工作台，检查草稿隔离、跨窗口同步和重启恢复。只传入新版程序路径时可单独做功能回归。

```powershell
python -X utf8 scripts/bench-desktop-layout.py "对照版/dist/desktop" --runs 24
python -X utf8 scripts/check-desktop-layout-windows.py "新版/mg-canvas-desktop.exe" --baseline "对照版/mg-canvas-desktop.exe" --samples 20
```

结果默认保存在 `dist/qa/desktop-layout/`。Windows 对照可用 `--reverse` 交换两版次序、用 `--out` 分开保存每轮数据。分别看首帧、画布就绪和首次平移的中位数与 P90。重载样本从页面导航开始计时，进程启动到首次内容绘制的单次时间另在终端输出。安装包、冷启动、后台预热和大型工程打开时间需要分别验证。

## 手机浏览器调试

调试触控和窄屏适配时，在测试机运行 `npm run desktop:assets`，再运行 `npm run preview -- --lan 192.168.1.20`。将示例地址换成测试机当前的局域网 IPv4，在同一局域网的手机上打开终端给出的网址，结束后用 Ctrl+C 关闭服务。

构建后可用 `python scripts/check-workspace-browser.py dist/Canvas-M5BE-Preview.html --channel chrome` 检查从 400 × 420 起的 Windows 工作台布局，以及 320 像素宽度下的模拟触控滚动。

在 Android WebView、Android Chrome 或 iPhone Safari 依次验证以下操作。

- 从未选中的脑图主题或表格分隔线拖动应平移，先选中后再拖动才编辑。长按后松手只打开菜单。进入多选，点选、取消和框选多个对象后退出，检查选择保留。
- 拖动中放下第二指，验证预览消失。双指移动和缩放后抬起一指，再平移、重新捏合，确认没有新对象或额外撤销步骤。绘制路径或分两次点按连线时重复上述操作，检查已确认的顶点或起点仍在。
- 双指操作时切到后台再返回，确认画布可再次响应。在 Android 上另测系统返回键。切换横竖屏并唤起中文键盘，检查节点编辑、工具栏焦点和项目文件导出重开。可使用同一份会议室工程比较不同设备的结果。[会议室样例](fixtures/Meeting-Room-Mobile-QA.mgcanvas)

### 安卓进程中断和多端写回

使用隔离模拟器与专用测试文件。运行 `npm run desktop:assets` 和 `python scripts/check-android-browser.py --documents-only`，验证拖动、输入法组合与取消、工作区写入卡住或空间不足、升级后同编号的副本。浏览器使用真实 IndexedDB 和模拟文件桥。安装 JDK 后运行 `node --test tests/android-write.test.ts tests/android-document.test.ts tests/workspace-recovery.test.ts tests/obsidian-storage.test.ts`，对原生尾部修改逻辑注入短写、同步改尾和截断，检查缩小后的 ZIP 仍可打开。

- 在模拟器用系统选择器打开含大附件的工程。移动节点松手后立即按 Home 并强停，再冷启动。检查新位置、原件回读结果和附件摘要。另测输入法候选仍可见时强停，重启需保留草稿，确认前原件摘要不变。
- 分别准备同长度的外部版本、仅尾部变化的版本及需要重排大附件的旧版。在原件写回前换入外部版本，检查冲突提示、原件摘要和独立本机副本。需要大范围改写时检查应用停止写回，另存后重开。
- 在写回过程中强停，检查旧版备份及本机编辑都能独立打开。恢复操作不应自动覆盖外部文件。不要在个人资料或真实同步库中执行故障注入。

## 视口性能复验

运行 `npm run build` 后，执行 `node scripts/bench-viewport.mjs` 测量视口查询耗时、对象访问次数和绘制顺序。执行 `python scripts/bench-overview.py dist/Canvas-M5BE-Preview.html --runs 1` 测量 Chrome 在 5% 缩放下的平移和缩放。加 `--check-camera` 可核对平移和缩放后的缓存与画面。

用下面的命令在 1280 × 800、3 倍像素比下复验大画板。样例含 2048 笔手写、2048 个图片实例（复用 8 张 PNG）、2048 个 CSV 附件和两个定位图形。加 `--pen` 使用当前手写笔的亚像素格式。

```powershell
python -B scripts/bench-overview.py dist/Canvas-M5BE-Preview.html --mixed --pen --dpr 3 --runs 1 --frames 96 --drag --sweep --hide-meter --check-camera --check-layer --check-smooth
```

短距离平移和缩放会先预热。`--sweep` 还会跨视口平移并往返缩放约 10 倍。对比时把旧版 HTML 作为第一个参数放在新版路径前，去掉三个 `--check-*` 参数，使用 `--runs 2` 交替执行。查看帧间隔的第 95 百分位、最长间隔和超过 25 毫秒的次数。浏览器记录的是画布更新节奏，桌面端还需用实体触控板和手写笔验收。

针对偶发卡顿，可用 `--fast-sweep` 单独测量 12 帧放大约 15 倍再用 12 帧缩回的循环。用 `--drag --quick-drag` 取消全选后固定的 180 毫秒等待。脚本仍通过浏览器发送按键、移动和按下事件。`--check-layer` 还会检查批量移动后原位置没有残影，一次撤销能逐像素恢复原画面。

| 记录项 | 读数含义（毫秒） |
| --- | --- |
| `select_to_draw_ms`、`select_draw_ms` | 全选按键到首次绘制回调结束的时间、该次回调耗时 |
| `input_to_draw_ms`、`first_draw_ms` | 首次滚轮或指针移动输入到绘制回调结束的时间、该次回调耗时 |
| `peak_draw_ms`、`max_ms` | 操作中最长绘制回调耗时、相邻画布更新的最大间隔 |
| `settle_peak_ms`、`settle_elapsed_ms` | 最后一次缩放更新到清晰画面之间最慢的动画帧回调、包含等待与分帧绘制的总用时 |

绘制回调耗时不含 GPU 完成合成和屏幕呈现的时间。比较时保持分辨率、像素比、画板和操作顺序一致，分别记录连续输入和停稳阶段。大画板全部入镜且对象可整体平移时可以复用透明对象层。另测选区超出视口、有连线或有动态附件的画板，检查回退绘制、快速反向和中途取消是否正确。

### 六种背景的连续平移和缩放

保留优化前构建的独立预览，另行构建待测版本。使用同一台电脑、同一版 Chrome，分别在默认图形设置和关闭 Canvas 2D 加速的环境下运行。

```powershell
python -B scripts/bench-background.py before.html dist/Canvas-M5BE-Preview.html --output dist/qa/background-performance/default.json
python -B scripts/bench-background.py before.html dist/Canvas-M5BE-Preview.html --software --strict --output dist/qa/background-performance/software.json
```

脚本按轮交换两个版本的先后顺序。每项预热 16 帧，再统计连续动画回调的间隔，按中位数和 P95 输出毫秒数。原始文件另存预热耗时和逐帧像素尺寸。加 `--strict` 后，任一项增加都会返回失败，便于逐项复查。用 `--objects 1920` 复查大画板，用 `--screens 1080p` 检查 1 倍像素比。

手机尺寸也使用滚轮序列，以便前后两版精确复现相同的相机移动。另在手机上单指平移、双指缩放，检查切换方向、松手和中途切换应用。高分屏连续出现调度延迟时允许临时降低移动画面的分辨率，停止后应恢复原生尺寸和清晰度。正常帧率、短促操作和单次卡顿不应触发这一调整。每种背景都要检查画面确实更新、图案跟随画板、笔迹和选框对齐。

### 平滑缩放全程往返

在含有密集中文脑图和流程图的本地画板上开启平滑缩放，从 5% 到 1600% 再回到 5%。下面的命令按相同的缩放中心跑四次往返。把工程路径换成本机文件，脚本只读取工程内容。

```powershell
python -B scripts/bench-zoom-cycle.py "画板.mgcanvas" dist/Canvas-M5BE-Preview.html --cycles 4 --dpr 2 --x .445 --y .4
```

- `--x`、`--y` 是起始总览中相对画布宽高的比例。把指针分别放在文字密集区和留白处，观察各次 `worst` 中慢帧前一帧的缩放百分比、绘制耗时和更新间隔。用 `--delta 120 --spacing 1` 模拟每帧都有滚轮输入，用 `--theme light` 复测亮色。
- 对照时在新版路径前添加旧版 HTML 路径，用 `--runs 2` 交替运行。可用 `--trace` 将逐帧计时写入 `dist/qa/` 下已有目录中的 `.jsonl` 文件。
- 仅测新版时，选用少于 120 个顶层对象、直接绘制的画板。在 60% 可见脑图或流程图文字且没有播放中动图的区域，加 `--check-sharp` 检查缩放中使用文字预览，停稳后恢复正常绘制，并与同一视角重新绘制的像素比较。
- 用默认窗口配合 `--dpr 3 --check-sharp` 测试超过 1000 万像素的画布。动画期间临时降低分辨率，停稳或中途失焦后应恢复原像素尺寸。再用 `--dpr 2` 检查普通画布在动画首帧和停稳后保持原尺寸。

# 图个明白 · Map It Out 开发指南

这是同一画布上的自由绘图、流程图和思维导图项目。桌面工作副本的基线是 M5AS。保持现代、非手绘风格；按用户意图区分自由画布、自由连线和自动布局脑图。

## 模块与修改边界

- 先读 README 和受影响目录的 AGENTS.md，按实际代码和测试确认当前行为。维护者可在原始本地仓库通过 `pre-cleanup` 查阅清理前的里程碑记录。
- core：文档模型、校验、事务和历史。features：各编辑功能的领域规则。app：DOM 界面和操作入口。platform：持久化、图片和平台适配。
- session 保留临时输入与编辑会话；scene 只派生布局、可见对象和命中顺序；renderers 只绘制，不提交编辑。保持世界坐标、CSS 像素和设备像素的边界。
- 保留选择、拖拽、缩放、撤销、剪贴板和中文输入行为。局部重构优先；不把布局、缓存或 UI 耦合进文档层。
- src-tauri 是桌面适配层。权限按需启用；浏览器或静态入口通过不代表 Windows 安装包、WebView2、实体触控板或手写笔已实测。
- 不手改已封存的发行包或生成的 HTML。修改源码、补回归测试，再按脚本重新构建；涉及保存格式时验证已有工程可重开。

## 本地验证

- 日常启动、试用、演示和人工验收直接运行 Windows 桌面程序 `mg-canvas-desktop.exe`。网页版本仅用于开发调试，包括本机预览、局域网预览、静态 HTML 和冻结预览。
- 需要 Node.js 24.3 或更新版本。首次运行 `npm ci` 安装锁定依赖。调试网页入口时先运行 `npm run build`，再运行 `npm run preview`，打开终端显示的本地地址。React 入口为 `app/main.tsx`，构建导出本地 bundle，浏览器加载不依赖 CDN。
- `npm run verify` 依次执行语法检查、Node 回归、构建、打包一致性检查和界面冒烟。界面冒烟使用 Python Playwright 和 Chrome。按改动补充保存恢复、剪贴板或真实设备回归。
- Windows 后台截图和安装版自检分别使用 `mgcanvas.exe png` 和 `mgcanvas.exe self-test`，直接查看生成的图片文件。网页专项回归使用无头浏览器。人工验收、真实设备或需要可见窗口的原生行为按对应流程验证。
- 离线对照 M5AS 基线时，可打开冻结预览 `preview/Canvas-M5AS-Preview.html`。

## 测试与产物

- 行为回归放在 `tests/*.test.ts`，优先扩展对应功能已有的用例。Node 测试共用的数据放在 `tests/fixtures/`，供导入、兼容性测试和使用手册共用的原生工程放在 `docs/fixtures/`。内置画板由 `app/` 持有，正式构建的依赖必须位于测试目录之外。
- `scripts/` 存放构建、CLI、可复跑的浏览器检查和性能测量。把一次性排查脚本和中间文件放进系统临时目录。需要在本机留存的测试截图、录制和报告统一输出到 `dist/qa/<主题>/`。
- `docs/` 维护当前操作、架构与开发说明。冻结预览仅在交付或回归有明确引用时纳入版本管理。里程碑的中间版本可从 Git 历史查阅。
- `dist/` 全部是可清理的输出。`npm run clean` 清空该目录、测试报告目录和脚本的 Python 缓存，`npm run clean -- --native` 还清理 `src-tauri/target/` 和 `src-tauri/gen/schemas/`。`npm run build` 重新生成开发版。需要长期保存的画板请导出到构建目录之外。
- 每次为用户打包 Windows 版本前都要提升版本号，涵盖本地试用、便携包、单独交付的桌面 EXE 和正式安装包。默认递增补丁号。同一次交付的所有产物使用同一个新版本号，交付前核对文件名与程序内嵌版本。步骤见 [Windows 发版手册](docs/Releasing.md#版本号与本地打包)。

## Git 提交

- 每次完成一项修改（包括源码、测试、配置和文档），运行与改动相关的验证，并在交付前执行 `git commit`，把这次修改提交到本地仓库。
- 开始时用 `git status` 确认已有改动。提交前检查 `git diff` 和 `git diff --cached`，只暂存本次任务的文件或代码块。提交说明写明改了什么，同一提交包含对应的回归和文档。
- 提交后用 `git status` 核对结果，交付时报告短提交号和验证结果。日常开发只做本地提交，不执行 `git push`。
- 用户明确要求发布某个版本时，按 [Windows 发版手册](docs/Releasing.md) 校对版本、提交并从公共 `main` 运行 `node scripts/publish.mjs --version X.Y.Z`。此操作可将待发提交和版本标签推送至正式仓库，并跟踪 GitHub Actions 至 Release 可下载。

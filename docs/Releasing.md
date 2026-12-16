# Windows 发版

正式仓库是 `lingy-Mg/MG-Canvas-Engine`，默认分支是 `main`。版本由 `src-tauri/Cargo.toml` 的 `[package].version` 决定。GitHub Actions 在 Windows x64 上构建、安装并验收 NSIS 安装包，通过后将安装 EXE 和 SHA-256 文件发布到同名版本标签。

## 版本号与本地打包

每次交付打包都先使用一个更高且未交付过的版本号。本地试用包、便携包、单独交付的桌面 EXE 和正式安装包都适用。默认递增补丁号，例如 `0.2.0` 到 `0.2.1`。同一次交付的安装包和便携包共用一个版本号。

1. 更新 `src-tauri/Cargo.toml` 的 `[package].version` 和 `Cargo.lock` 中 `mg-canvas-desktop` 的锁定版本。如果 Tauri 配置显式设置了 `version`，同步更新。
2. 按下节归档软件内公告，核对版本号。
3. 从更新后的源码执行 `npm run desktop:build`。若本地试用窗口占用目标 EXE，核对可执行文件的完整路径后正常关闭该构建目录的开发版窗口。遇到保存提示时先保留编辑内容，不强制结束进程。便携包使用同次构建生成的桌面和 CLI 程序。
4. 在包名里带上新版本号。检查安装包和桌面 EXE 的 Windows 文件属性，以及 `mgcanvas.exe --version`，确认三者都显示新版本。

从 0.2.17 起，对外交付文件名为 `Map-It-Out-X.Y.Z-windows-x64-setup.exe`，系统显示名为「图个明白 · Map It Out」。在干净的 Windows 测试账户中，给 `scripts/check-installed-desktop.ps1` 同时传入 `-PreviousInstaller` 和 `-Installer` 可验证旧安装目录、唯一卸载记录、文件关联和版本。

「图个明白」的橙色笑脸由两个深色节点和一个白色节点组成，右上角有两道橙色光。透明 PNG 母版为 [app/brand-mark.png](../app/brand-mark.png)，主色为 `#FF6000`、`#171614` 和白色。保留原有留白和透明背景，避免给图标加方形底板。

界面颜色和状态遵循 [品牌与界面设计规范](Design.md)。更新母版后，在已安装 Pillow 的 Windows 环境运行 `python scripts/generate-brand-assets.py`，同步生成工作台和浏览器共用的 `app/brand-icon.png`、Windows 多尺寸 ICO、PNG、安装向导位图、Android 各密度启动图标与中英文首页横幅。运行 `python scripts/generate-brand-assets.py --check` 核对资源。重新构建后，复查明暗两种主题、Android 圆形遮罩、README 中的工作台和大纲截图，以及新版本安装向导的实际截图。

`npm run desktop:build` 先编译独立的 x64 缩略图 DLL，再通过 `windows/thumbnail.json` 与三款工程图标一起打包。安装后检查橙色分支默认值、图标切换、打开和关闭缩略图后保存同一画板的效果，以及覆盖升级后两项偏好是否保留。资源管理器需允许显示缩略图。只运行便携版或测试实例时，文件关联设置不可用。

架构说明中的两张离线编辑器来自 `docs/fixtures/MG-Canvas-Project-Architecture.mgcanvas` 和 `docs/fixtures/MG-Canvas-Rendering-Engine.mgcanvas`。运行 `npm run build` 后，分别使用 `node scripts/mgcanvas.mjs preview --file <工程路径> --out <新文件路径>` 生成 HTML，在断网条件下核对画板和标识，再更新同名的文档附件。保留 `preview/` 里的冻结版本。

## 归档软件内公告

开发时由修改代码的 AI 按 [项目指令](../AGENTS.md#ai-维护软件内公告) 撰写中文说明，用 `node scripts/announcements.mjs add "更新说明"` 追加到 [公告数据](../app/announcements.json) 的 `pending`。程序随包读取这些文字，离线可用，不会在用户电脑上调用 AI。首次收录的历史根据仓库提交和本地打包记录整理，未能核实的版本跳过。

每次 Windows 交付都核对上次打包后的改动。补齐、合并待发布说明后，执行以下命令，将标题和版本号换成本次实际内容。

```sh
node scripts/announcements.mjs archive "版本标题"
node --test tests/publish.test.ts
node scripts/publish.mjs --check-version X.Y.Z
```

归档读取 Cargo 版本，把累计的说明放到 `history` 首位并清空 `pending`。旧公告保留原文，同一版本的其他产物复用这次归档。将公告数据随版本号提交。正式发布和标签检查都会核对最新公告版本，并拒绝遗留的待发布条目。

## 准备版本并发布

1. 将待发功能和相应说明提交到公共工作副本的 `main`。确认 `origin` 指向正式仓库且远端有 `main` 分支。
2. 按上节更新版本号并确认 `Cargo.lock` 只产生预期变化。
3. 验证受影响的功能并提交版本变更。使用已登录 GitHub 且能推送正式仓库的 Git 与 GitHub CLI，在干净的 `main` 工作树运行以下命令。

   ```sh
   node scripts/publish.mjs --version X.Y.Z
   ```

4. 打开命令输出的 Actions 地址。也可在 Actions 中获取运行编号后执行以下命令，等待工作流结束并查询 Release。

   ```sh
   gh run watch RUN_ID --exit-status --repo lingy-Mg/MG-Canvas-Engine
   gh release view vX.Y.Z --repo lingy-Mg/MG-Canvas-Engine
   ```

发版命令原子推送 `main` 和新标签。相同版本已经发布时返回 Release 链接，已有同标签的运行在进行时返回运行链接，失败后可从指向同一提交的工作副本重跑命令。已有标签指向其他提交时，使用下一个版本。若 GitHub 上传中断留下草稿，维护者应先检查草稿及校验值，再决定发布草稿或清理草稿并重跑。

## Windows 验收

普通分支推送和 PR 执行只读构建与验收。正式标签推送和在该标签上的手动重跑使用相同检查。Windows 验收会执行 `npm run verify`、桌面资源检查、Rust release 单元测试和 `npm run desktop:build`，再对实际生成的安装程序运行 `scripts/check-installed-desktop.ps1`。安装和桌面 CLI、PNG 验收通过后，独立的发布作业核对原始标签和安装包校验值。安装日志可从对应 Actions 运行下载。[GitHub Actions 事件与手动运行](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_dispatch)

## 更新 Rust 依赖许可清单

更改 Windows 运行时依赖时，在项目根目录生成并审阅 `THIRD-PARTY-RUST.txt`，与依赖变更一并提交。[cargo-about 用法](https://embarkstudios.github.io/cargo-about/cli/generate/index.html)

```sh
cargo install cargo-about --version 0.9.3 --locked --features cli
cargo about generate --locked --features custom-protocol --manifest-path src-tauri/Cargo.toml --config scripts/windows-licenses.toml --output-file THIRD-PARTY-RUST.txt scripts/windows-licenses.hbs
```

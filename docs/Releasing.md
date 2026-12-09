# Windows 发版

正式仓库是 `lingy-Mg/MG-Canvas-Engine`，默认分支是 `main`。版本由 `src-tauri/Cargo.toml` 的 `[package].version` 决定。GitHub Actions 在 Windows x64 上构建、安装并验收 NSIS 安装包，通过后将安装 EXE 和 SHA-256 文件发布到同名版本标签。

## 版本号与本地打包

每次交付打包都先使用一个更高且未交付过的版本号。本地试用包、便携包、单独交付的桌面 EXE 和正式安装包都适用。默认递增补丁号，例如 `0.2.0` 到 `0.2.1`。同一次交付的安装包和便携包共用一个版本号。

1. 更新 `src-tauri/Cargo.toml` 的 `[package].version` 和 `Cargo.lock` 中 `mg-canvas-desktop` 的锁定版本。如果 Tauri 配置显式设置了 `version`，同步更新。
2. 从更新后的源码执行 `npm run desktop:build`。便携包使用同次构建生成的桌面和 CLI 程序。
3. 在包名里带上新版本号。检查安装包和桌面 EXE 的 Windows 文件属性，以及 `mgcanvas.exe --version`，确认三者都显示新版本。

从 0.2.17 起，对外交付文件名为 `Map-It-Out-X.Y.Z-windows-x64-setup.exe`，系统显示名为「图个明白 · Map It Out」。在干净的 Windows 测试账户中，给 `scripts/check-installed-desktop.ps1` 同时传入 `-PreviousInstaller` 和 `-Installer` 可验证旧安装目录、唯一卸载记录、文件关联和版本。

图标母版在 `app/brand-mark.svg`。更新图标后，在安装了 Pillow 和 resvg-py 的 Windows 环境运行 `python scripts/generate-brand-assets.py`，重新生成多尺寸 ICO、PNG 和安装向导位图。网页标签、独立 HTML 和工作台直接使用母版。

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

普通分支推送和 PR 执行只读构建与验收。正式标签推送和在该标签上的手动重跑使用相同检查。Windows 验收会执行 `npm run verify`、桌面资源检查、Rust release 单元测试和 `npm run desktop:build`，再对实际生成的安装程序运行 `scripts/check-installed-desktop.ps1`。安装和桌面 CLI、PNG 验收通过后，独立的发布作业核对原始标签和安装包校验值。安装版验收还用随安装器分发的 AI 工具创建 Markdown 脑图与 Mermaid 流程，读取分支、编辑及查询备注、检查文件、导出 PNG，并通过已安装的 MCP 读取工作台。安装日志、生成的示例画板和 PNG 可从对应 Actions 运行下载。发版后从公开 Release 下载安装器和 SHA-256 文件，核对版本号、摘要、README 下载链接与[新用户指南](AI-Quickstart.md)。[GitHub Actions 事件与手动运行](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_dispatch)

## 更新 Rust 依赖许可清单

更改 Windows 运行时依赖时，在项目根目录生成并审阅 `THIRD-PARTY-RUST.txt`，与依赖变更一并提交。[cargo-about 用法](https://embarkstudios.github.io/cargo-about/cli/generate/index.html)

```sh
cargo install cargo-about --version 0.9.3 --locked --features cli
cargo about generate --locked --features custom-protocol --manifest-path src-tauri/Cargo.toml --config scripts/windows-licenses.toml --output-file THIRD-PARTY-RUST.txt scripts/windows-licenses.hbs
```

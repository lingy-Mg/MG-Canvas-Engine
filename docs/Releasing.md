# Windows、Android、macOS 和 Obsidian 桌面插件发版

正式仓库是 `lingy-Mg/MG-Canvas-Engine`，默认分支是 `main`。三个平台共用 `src-tauri/Cargo.toml` 的 `[package].version`。推送 `vX.Y.Z` 标签后，[GitHub Actions 工作流](../.github/workflows/windows.yml) 核对版本和标签指向，并行构建下表的四个主程序安装包和两个独立版本的 [Obsidian 插件包](#obsidian-桌面插件同步发布)。全部验收通过后，发布作业再次核对标签、六个包的 SHA-256、主程序安装包和更新日志的签名。同一条 Release 共 14 个附件，包含六个包、各自的 `.sha256` 文件和两份更新清单。

| 平台 | `latest.json` 中的 `platforms` 键 | 下载文件 | 自动检查 |
| --- | --- | --- | --- |
| Windows x64 | `windows-x86_64` | `Map-It-Out-X.Y.Z-windows-x64-setup.exe` | 安装、桌面 CLI 和 PNG 自检 |
| Android 9 及以上，ARM64 手机和平板 | `android-aarch64` | `Map-It-Out-X.Y.Z-android-arm64.apk` | 仅含 arm64-v8a 原生库，核对包名、版本、对齐和签名 |
| Android 9 及以上，x86_64 模拟器或设备 | `android-x86_64` | `Map-It-Out-X.Y.Z-android-x86_64.apk` | 仅含 x86_64 原生库，核对包名、版本、对齐和签名 |
| macOS | `darwin-universal` | `Map-It-Out-X.Y.Z-macos-universal.dmg` | 只读挂载，检查应用签名、版本和 Apple 芯片、Intel 两种架构 |

macOS 目前采用 [Tauri 临时签名](https://v2.tauri.app/distribute/sign/macos/#ad-hoc-signing)，未经 Apple 公证。首次打开时系统可能提示无法验证开发者。Mac 版使用本机副本和菜单导入、导出，Windows 专用 CLI、工程文件关联和共享功能不在 Mac 版验收范围内。

## Obsidian 桌面插件同步发布

插件版本 `A.B.C` 和最低 Obsidian 版本只读自 [manifest.json](../obsidian-plugin/manifest.json)。发布前检查插件及内嵌编辑器的实际改动。需要让已有用户收到新版提示时，单独递增插件版本。仅主程序升版时可沿用原插件版本，无需另打插件标签。主程序标签只用来定位同一条 Release。

只读作业 `obsidian` 从同一提交构建、运行插件测试并核对两种 ZIP 的清单、许可、文件结构和内嵌资源。标准包 `map-it-out-A.B.C.zip` 带有 `runtime/`，社区兼容包 `map-it-out-A.B.C-community.zip` 将资源放进 `main.js`。移动预览包不参加发布。插件作业不读取主程序签名密钥。发布作业按产物 ID 下载，复核两个文件与构建作业输出和校验文件的摘要，缺包或不一致时停止发布。

独立清单 `obsidian-latest.json` 记录插件 ID、版本、最低 Obsidian 版本、主程序标签，以及 `packages.standard` 和 `packages.community` 的下载地址、SHA-256 和字节数。插件只在用户点击「检查更新」时读取清单，按插件版本判断是否提示。安装由用户手动完成，见[安装与更新](../obsidian-plugin/README.md#检查插件更新)。插件包不走三端的自动安装或更新签名流程。

在仓库根目录运行以下命令复核两种发行包。最后一步使用新的空目录。

```sh
npm run obsidian:build
node --test tests/obsidian-*.test.ts
node scripts/obsidian-release.mjs --stage dist/qa/obsidian-release
```

## 三端自动更新签名

首次发布支持自动更新的版本前，按 [Tauri 签名说明](https://v2.tauri.app/plugin/updater/#signing-updates)在受信任的离线环境生成专用密钥，设置强密码，在仓库外分别保管并备份。已有正式密钥时沿用原密钥。三端共用一对更新密钥。更新签名用于核验最终安装包，与 Windows Authenticode、Android 应用签名、macOS 应用签名和公证相互独立。

在正式仓库建立 [GitHub 环境](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments) `windows-updater`，仅允许受保护的 `v*` 标签部署，设置审核人。按下表配置，密钥文件内容直接使用 Tauri 输出的单行 Base64 文本，避免再次编码。

| 存放位置 | 名称 | 内容 |
| --- | --- | --- |
| 仓库 Actions 变量 | `MGCANVAS_UPDATE_PUBKEY` | `.pub` 文件内容，供三端正式构建和发布验签使用 |
| `windows-updater` 环境密钥 | `TAURI_SIGNING_PRIVATE_KEY` | 加密的私钥文件内容 |
| `windows-updater` 环境密钥 | `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | 私钥密码 |

**本机测试包可接收 GitHub 正式版。** 本机 Release 构建从 [updater.pub](../src-tauri/updater.pub) 内置公开验签密钥，无需配置更新私钥或仓库变量。若显式设置 `MGCANVAS_UPDATE_PUBKEY`，必须与此文件一致。Windows 用 `npm run desktop:build` 打包后自动检查主程序，安装后才启用更新入口。macOS 使用通用应用。Android 还需沿用[正式应用签名](Android.md#构建与安装)。调试构建、Windows 便携版和普通 GitHub 分支产物不提供更新。

`release-info` 作业先核对版本、归档公告和提交是否属于 `main`。正式仓库标签构建核对仓库变量与源码中的公钥后才传给三端。三端检出同一提交，分别检查 Windows 主程序、Android 两种架构的原生库和 macOS 通用应用中的两个架构是否都包含同一公钥。分支构建反向检查产物没有内置该公钥。

三端沿用 `windows-updater` 环境。独立的 `sign-updates` 作业按产物 ID 取回验收通过的 NSIS 安装包、已完成 Android 应用签名的两个 APK 和最终 DMG，逐一复核摘要。该作业不检出源码，仅在签名步骤读取更新私钥和密码。更新 Tauri CLI 时同步核对工作流内两份 npm 包的版本及 SHA-512 与 `package-lock.json` 一致。

标签构建运行 `node scripts/announcements.mjs release-notes X.Y.Z`，只取[归档公告](#归档软件内公告)中与当前版本一致的首条记录，按 `version`、`title`、`changes` 的顺序生成 `Map-It-Out-X.Y.Z-notes.json`。文件使用 UTF-8 紧凑 JSON，无 BOM 和尾部换行。签名作业分别签署四个最终安装包和这份日志，每次都用 `--app-version X.Y.Z` 绑定版本。发布作业用 [Minisign](https://jedisct1.github.io/minisign/) 独立验证五份文件及签名中的文件名与版本。

主程序的 `latest.json` 沿用 [Tauri 静态清单格式](https://v2.tauri.app/plugin/updater/#static-json-file)。`version` 与标签一致，`platforms` 包含上表四个键。每项的 `url` 指向同一标签下对应的安装包，`signature` 是安装包的完整 `.sig` 文本，`size` 是文件字节数。顶层的 `releaseNotes` 中，`body` 是上一步签名的 JSON 原文字符串，`signature` 是日志独立的 `.sig` 文本。两者只随 `latest.json` 发布。旧客户端可忽略新增字段。后续编辑 GitHub Release 正文不会改写已签名的日志。

缺少配置、校验失败、任一安装包超过 256 MiB 或最终清单超过 64 KiB 时停止发布。修改工作流后运行 `node --test tests/publish.test.ts`，测试使用临时密钥和模拟发行命令。

未内置公钥的旧包需要先手动安装一次支持更新的版本。测试包和正式版都只接收版本号更高的正式版。例如测试包为 `0.9.4` 时，发布 `0.9.4` 不会触发下载，`0.9.5` 才会。正式发布前需核对已交付的测试包版本号。后续换钥须先用旧钥签发兼容新公钥的过渡版，同步维护源码公钥和仓库变量。若丢失原私钥，只能引导仍信任旧钥的用户手动安装新版本。

## Android 签名配置

首次打标签前，在正式仓库的 [Settings → Secrets and variables → Actions](https://github.com/lingy-Mg/MG-Canvas-Engine/settings/secrets/actions) 配置以下仓库密钥。后续版本沿用同一签名，确保可以覆盖升级。已有正式签名时请使用原密钥，并在仓库外安全备份密钥库和密码。

| 名称 | 内容 |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | 密钥库文件的单行 Base64 |
| `ANDROID_KEYSTORE_PASSWORD` | 密钥库密码 |
| `ANDROID_KEY_ALIAS` | 签名密钥别名 |
| `ANDROID_KEY_PASSWORD` | 私钥密码，与密钥库密码相同时可省略 |

首次创建密钥可在 PowerShell 中执行下列命令。已有密钥时跳过 `keytool`，将路径和别名换成实际值。密码由命令交互读取。

```powershell
$repo = "lingy-Mg/MG-Canvas-Engine"
$store = Join-Path $HOME "map-it-out-release.p12"
keytool -genkeypair -storetype PKCS12 -keystore $store -alias map-it-out -keyalg RSA -keysize 3072 -validity 10000
[Convert]::ToBase64String([IO.File]::ReadAllBytes($store)) | gh secret set ANDROID_KEYSTORE_BASE64 --repo $repo
gh secret set ANDROID_KEY_ALIAS --body map-it-out --repo $repo
gh secret set ANDROID_KEYSTORE_PASSWORD --repo $repo
```

本地试用按[安卓构建与安装](Android.md#构建与安装)操作。正式构建直接调用 Tauri 的 `--split-per-abi`，由独立作业使用 [apksigner](https://developer.android.com/tools/apksigner) 为两个未签名 APK 签名。两个 APK 的唯一签名证书都须匹配 [android-release.sha256](../src-tauri/android-release.sha256)，该指纹从已核对文件摘要的 GitHub v0.2.52 正式 APK 提取。密钥缺失、签名失败或证书不同会中止发布。

如需提前试跑，在 Actions 中选择「Windows, Android & macOS → Run workflow」，选择分支。可下载 `android-apks` 和 `macos-universal` 产物。前者包含两个单架构安装包及各自的校验文件。分支试跑使用一次性 Android 测试签名，不能覆盖安装正式版，也不会创建 Release。不要分发中间产物 `android-unsigned`。在标签上手动运行会按正式流程发布。

## 版本号与本地打包

每次交付打包都先使用一个更高且未交付过的版本号。本地试用包、便携包、单独交付的桌面 EXE 和正式安装包都适用。默认递增补丁号，例如 `0.2.0` 到 `0.2.1`。同一次交付的安装包和便携包共用一个版本号。

1. 更新 `src-tauri/Cargo.toml` 的 `[package].version` 和 `Cargo.lock` 中 `mg-canvas-desktop` 的锁定版本。各平台 Tauri 配置沿用 Cargo 版本。Android 版本码按 `主版本 × 1000000 + 次版本 × 1000 + 补丁号` 计算，主版本小于 2100，次版本和补丁号均小于 1000。
2. [归档软件内公告](#归档软件内公告)，用 `node scripts/publish.mjs --check-version X.Y.Z` 核对版本号。
3. 从更新后的源码执行 `npm run desktop:build`。若本地试用窗口占用目标 EXE，核对可执行文件的完整路径后正常关闭该构建目录的开发版窗口。遇到保存提示时先保留编辑内容，不强制结束进程。便携包使用同次构建生成的桌面和 CLI 程序。
4. 在包名里带上新版本号。检查安装包和桌面 EXE 的 Windows 文件属性，以及 `mgcanvas.exe --version`，确认三者都显示新版本。
5. 如需更新本机，沿用原安装目录，核对安装记录和已安装程序的版本，再从该目录运行 [`mgcanvas.exe self-test`](Device-Testing.md#安装版后台自检)。

以上是本地打包和更新的默认检查。桌面构建已生成所需的前端资源。无需额外执行 `npm run verify`、浏览器、插件或 Rust 测试。下列专项检查按改动选用，完整回归仅在明确要求时手动运行。

从 0.2.17 起，对外交付文件名为 `Map-It-Out-X.Y.Z-windows-x64-setup.exe`，系统显示名为「图个明白 · Map It Out」。在干净的 Windows 测试账户中，给 `scripts/check-installed-desktop.ps1` 同时传入 `-PreviousInstaller` 和 `-Installer` 可验证旧安装目录、唯一卸载记录、文件关联和版本。从较低版本的 Map It Out 升级时，可加 `-UpdateMode` 专测自动更新的 NSIS 安装路径。该脚本还核对新装标记和拒绝同版本更新，不触发自动重启。

「图个明白」的橙色笑脸由两个深色节点和一个白色节点组成，右上角有两道橙色光。透明 PNG 母版为 [app/brand-mark.png](../app/brand-mark.png)，主色为 `#FF6000`、`#171614` 和白色。保留原有留白和透明背景，避免给图标加方形底板。

界面颜色和状态遵循 [品牌与界面设计规范](Design.md)。更新母版后，在已安装 Pillow 的 Windows 环境运行 `python scripts/generate-brand-assets.py`，同步生成工作台和浏览器共用的 `app/brand-icon.png`、Windows 多尺寸 ICO、PNG、安装向导位图、Android 各密度启动图标与中英文首页横幅。运行 `python scripts/generate-brand-assets.py --check` 核对资源。重新构建后，复查明暗两种主题、Android 圆形遮罩、README 中的工作台和大纲截图，以及新版本安装向导的实际截图。

`npm run desktop:build` 先编译独立的 x64 缩略图 DLL，再通过 `windows/thumbnail.json` 与三款工程图标一起打包。修改文件关联或缩略图功能后，检查橙色分支默认值、图标切换、打开和关闭缩略图后保存同一画板的效果，以及覆盖升级后两项偏好是否保留。资源管理器需允许显示缩略图。只运行便携版或测试实例时，文件关联设置不可用。

Windows 打包通过 `src-tauri/windows/release.toml` 对缩略图 DLL 和两个程序启用 Rust 体积优化、完整 LTO、单个代码生成单元和符号剥离，保留 panic 展开。NSIS 使用 32 MiB 字典做 LZMA 固实压缩。可用 `7z l` 检查安装包的 `LZMA:25` 标记，并用 `7z t` 校验。

工作台只嵌入 `dist/desktop`。Windows 命令行工具单独嵌入 `dist/desktop-cli` 内经 Brotli 压缩的 PNG 渲染页和脚本。两者均无需随附前端目录，手写字体沿用本机缓存。执行 `npm run desktop:assets -- --windows` 后运行 `node scripts/check-desktop.mjs` 核对两份资源清单。可将安装包里的两个程序分别解到空目录，运行 `python -X utf8 scripts/check-desktop-cli.py --gui <工作台路径> --cli <命令行路径>` 检查独立渲染和桌面通信。

架构说明中的两张离线编辑器来自 `docs/fixtures/MG-Canvas-Project-Architecture.mgcanvas` 和 `docs/fixtures/MG-Canvas-Rendering-Engine.mgcanvas`。运行 `npm run build` 后，分别使用 `node scripts/mgcanvas.mjs preview --file <工程路径> --out <新文件路径>` 生成 HTML，在断网条件下核对画板和标识，再更新同名的文档附件。保留 `preview/` 里的冻结版本。

## 手写字体资源

Windows 使用独立的 [handwriting-v1](https://github.com/lingy-Mg/MG-Canvas-Engine/releases/tag/handwriting-v1) 资源发行页。更新字体时应发布新的 `handwriting-vN` 标签，保留旧附件和许可，使用 `--latest=false`，同步更新下载路径、大小和校验值。不要覆盖旧版依赖的附件。

查询各文件下载次数可运行以下命令。测试下载和重试也可能计入，多个风格会共用相同文件，不能据此直接计算用户数。

```sh
gh api repos/lingy-Mg/MG-Canvas-Engine/releases/tags/handwriting-v1 --jq '.assets[] | [.name, .download_count] | @tsv'
```

## 归档软件内公告

公告中的微信邀请有有效期。换码时，用安装了 `qrcode` 的 Python 运行 `python scripts/wechat-invite.py "微信二维码中的原始邀请链接" YYYY-MM-DD`，将日期替换为微信标注的失效日。脚本离线生成 [二维码和日期](../app/wechat-invite.json)，常规构建无需安装此库。请在重新构建后核对扫码结果。北京时间失效日零点起，已安装的版本会提示该码过期，QQ 入口不受影响。新码随新构建分发。

开发时由修改代码的 AI 按 [项目指令](../AGENTS.md#ai-维护软件内公告) 撰写中文说明，用 `node scripts/announcements.mjs add "更新说明"` 追加到 [公告数据](../app/announcements.json) 的 `pending`。程序随包读取这些文字，离线可用，不会在用户电脑上调用 AI。首次收录的历史根据仓库提交和本地打包记录整理，未能核实的版本跳过。

每次 Windows 交付都核对上次打包后的改动。补齐、合并待发布说明后，执行以下命令，将标题和版本号换成本次实际内容。

```sh
node scripts/announcements.mjs archive "版本标题"
node scripts/publish.mjs --check-version X.Y.Z
```

归档读取 Cargo 版本，把累计的说明放到 `history` 首位并清空 `pending`。旧公告保留原文，同一版本的其他产物复用这次归档。将公告数据随版本号提交。正式发布和标签检查都会核对最新公告版本，并拒绝遗留的待发布条目。修改公告或发布逻辑时，另跑 `node --test tests/publish.test.ts`。

本次归档也会用于三端安装前的更新提示。标题提炼最重要的变化，每条用一两句简体中文写清使用场景、入口或修复的现象，重要改动排在前面。标题最多 160 个 Unicode 码点，正文 1–100 条，每条最多 1024 个码点。均为非空单行纯文本，去掉首尾空白，不含控制字符或双向文本控制符。签名用的整条 JSON 记录最多 48 KiB。完整清单还需计入 JSON 再次转义和五份签名的大小。

可在公告条目开头写 `【新增】`、`【优化】`、`【修复】` 或 `【安全】` 指定分类。更新面板把标记排成带图标的分类标签，未标注的历史条目按首句归类。建议第一句直接写出用户能做什么，把入口和操作细节放在后面。较长的日志优先展示适用于 Windows 的 3–4 条重点，展开后可读全部内容。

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

5. Release 可下载后，回读[主程序清单](https://github.com/lingy-Mg/MG-Canvas-Engine/releases/latest/download/latest.json)，核对版本、四个安装包各自的链接与字节数、归档日志和五份签名。回读[插件清单](https://github.com/lingy-Mg/MG-Canvas-Engine/releases/latest/download/obsidian-latest.json)，核对插件版本、最低宿主版本和标签，下载两种 ZIP 核对大小与 SHA-256。再按下节写入并核对公开发布说明。若更新异常，先将 Latest 指回上一可信正式版，修复后用更高版本发布。

发版命令原子推送 `main` 和新标签。相同版本已经发布时返回 Release 链接，已有同标签的运行在进行时返回运行链接，失败后可从指向同一提交的工作副本重跑命令。已有标签指向其他提交时，使用下一个版本。若 GitHub 上传中断留下草稿，维护者应先检查草稿及校验值，再决定发布草稿或清理草稿并重跑。

## GitHub 发布说明

沿用[精简版发布说明](https://github.com/lingy-Mg/MG-Canvas-Engine/releases/tag/v0.2.52)的结构。标题只标本次版本，正文先放「下载安装」，再放「本次更新」，末尾保留许可和代码变更链接。

1. 找到上一次已公开的正式 Release。对照两个发行标签之间的实际差异和[软件内公告](../app/announcements.json)，覆盖这段时间交付的全部功能、改进和修复。仅打过标签、构建失败或仅供本地试用的版本不作为起点。
2. 用简体中文按功能合并相关改动，每条用一两句说清用户能做什么、哪里更方便或修复了什么。多次调整只写最终效果，不列中间版本号、版本和条目总数、提交清单或构建过程。软件内的逐版公告保持完整。
3. 保留各平台安装包和 SHA-256 下载链接、适用系统与必要的签名提醒。单独列出插件版本、最低 Obsidian 版本、两种 ZIP 和校验文件链接及安装说明。将完整正文保存为 UTF-8 Markdown 文件，用下列命令更新并读回。核对摘要无遗漏，确认下载和校验链接均指向本次实际发布的附件。

```sh
gh release edit vX.Y.Z --repo lingy-Mg/MG-Canvas-Engine --notes-file release-notes.md
gh release view vX.Y.Z --repo lingy-Mg/MG-Canvas-Engine --json body,assets,url
```

## Windows 验收

GitHub Actions 在普通分支推送和 PR 上执行 Windows 只读构建与验收。正式标签推送和在该标签上的手动重跑也会执行这些检查。工作流通过 `npm run verify` 进行基础检查，另外执行桌面资源与界面检查、Rust release 单元测试和 `npm run desktop:build`，再对生成的安装包运行 `scripts/check-installed-desktop.ps1`。安装版验收会按[AI 使用指南](AI-Quickstart.md)创建脑图与流程图，检查分支、备注、文件校验和 PNG 导出，并用 MCP 读取工作台。安装日志和示例文件可从对应 Actions 运行下载。[GitHub Actions 事件与手动运行](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_dispatch)

## 更新 Rust 依赖许可清单

更改 Windows 运行时依赖时，在项目根目录生成并审阅 `THIRD-PARTY-RUST.txt`，与依赖变更一并提交。[cargo-about 用法](https://embarkstudios.github.io/cargo-about/cli/generate/index.html)

```sh
cargo install cargo-about --version 0.9.3 --locked --features cli
cargo about generate --locked --features custom-protocol --manifest-path src-tauri/Cargo.toml --config scripts/windows-licenses.toml --output-file THIRD-PARTY-RUST.txt scripts/windows-licenses.hbs
```

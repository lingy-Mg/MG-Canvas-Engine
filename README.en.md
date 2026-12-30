[简体中文](README.md) · **English**

# ![Map It Out · 图个明白](docs/images/map-it-out.png)

**Map It Out** is an infinite canvas for Windows, Android and macOS. Start with a sticky note, branch an idea into a mind map, then draw a flowchart to show what happens next. Text, images, tables and pressure-sensitive ink share the same board. Save it all in one editable `.mgcanvas` file.

[Download for Windows, Android and macOS](https://github.com/lingy-Mg/MG-Canvas-Engine/releases/latest) · [Android guide](docs/Android.md) · [Download the bilingual sample board](docs/fixtures/Book-Swap.mgcanvas?raw=true) · [Read the license](LICENSE)

The [Obsidian desktop plugin](obsidian-plugin/README.md) edits and autosaves `.mgcanvas` files in your vault. Use the **Vault** menu to follow a Markdown note, heading or block on a card, read the source in a live side panel, search board text and tags, or copy an object embed. For a whole board, try `![[Plan.mgcanvas|640x360]]`. Browse boards in Bases and optionally generate a Markdown index note for native search and Graph.

On Windows, click **…** in the upper right and choose **设置** (Settings). On other platforms, open Settings with the gear button or from the menu. Choose **English** under **语言** (Language) in Lite mode or **常用设置 → 界面语言** (General → Interface language) in Pro mode. This preference stays on the device. Your board text and undo history stay intact.

Click the orange smile in the upper left to see recent boards. The charcoal workspace uses solid orange for the active tool and an orange outline for selected objects. On Windows, click the sun or moon in the lower-right corner to switch between light and dark. To match your system theme, open Settings and select the System preview (跟随系统).

## Plan a community book swap

A reader arrives with a book. Where do they get a token? Who helps them find the shelves? The sticky note records when and where to meet and how the exchange works. The mind map groups the preparation into space and people. Follow the arrows along the bottom to see the swap from a reader’s point of view.

![The workbench showing an event note on the left, a preparation mind map on the right, and the four-step book exchange above the drawing toolbar](docs/images/book-swap-workbench.png)

**Try it on the board.** Double-click the downloaded `Book-Swap.mgcanvas`. Select “人手 / People” in the mind map and press Tab to add “Refill tokens.” Drag the “领书券 / Collect a token” box in the flowchart and watch the arrows on both sides follow it. Press Ctrl+S to pick up where you left off next time. [View the exported board as a PNG](docs/images/book-swap.png)

<details>
<summary>See where “Refill tokens” appears in the outline</summary>

Select the mind map and choose 大纲 (Outline) at the top of the work area. The task you just added appears under “People.” Tick its checkbox when the tokens are ready.

![Outline of the same mind map with Refill tokens selected under People](docs/images/book-swap-outline.png)

</details>

## Bring a document in, take your work out

| What you have | What you can do |
| --- | --- |
| A meeting outline | Import Markdown, OPML or Word (`.docx`) as a mind map. Edit items in the outline view (大纲), then switch back to the map (脑图) to see the branches arranged automatically. |
| Reference images and loose notes | Place images, sticky notes, Markdown documents and tables together. Circle a detail with a pressure-sensitive pen or connect a mind-map topic directly to a flowchart node. |
| A board to share | Export a whole-board PNG or a zoomable [read-only HTML file](docs/Editing.md#导出画板为-html), or copy the board as Markdown for a document or AI chat. Send the `.mgcanvas` project to share the editable board with its embedded images and downloadable attachments. |
| A mind map for a report | In the Windows app, open File → Export (文件 → 导出) and choose SVG, PDF or PowerPoint under Export mind map. SVG preserves vector shapes and text. PDF and PowerPoint place the map image on one page or slide. |

The in-depth guides are in Chinese. [Canvas controls and shortcuts](docs/Editing.md) · [Mind-map import and export](docs/Editing.md#思维导图) · [Whole-board Markdown](docs/Editing.md#整板-markdown)

## Download and license

For Android 9 or later, choose the ARM64 or x86_64 APK for your device. Some earlier releases provide a universal APK. The universal macOS DMG supports Apple Silicon and Intel. It uses an ad-hoc signature and has not been notarized by Apple. macOS may warn that the developer cannot be verified.

Download `Map-It-Out-VERSION-windows-x64-setup.exe` from the releases page. Use the accompanying `.sha256` file to verify the download. The per-user installer includes the workbench and `mgcanvas.exe`. Starting with 0.2.17, the installer, Start menu and Windows Installed apps list display “图个明白 · Map It Out”. Upgrades from MG Canvas use the existing installation directory. [Windows releases](https://github.com/lingy-Mg/MG-Canvas-Engine/releases)

Starting with 0.2.19, setup uses the WebView2 Runtime already on the PC and downloads it from Microsoft only if missing. On offline PCs, install the Evergreen Standalone Installer before running Map It Out setup. [Get Microsoft WebView2](https://developer.microsoft.com/microsoft-edge/webview2/#download-section)

<details>
<summary>Preview the Windows installer</summary>

![Windows welcome screen in Simplified Chinese. The smiling orange node icon and bilingual Map It Out wordmark appear on the left.](docs/images/windows-setup.png)

</details>

The source is publicly available under the **MG Canvas Engine Non-Commercial Software License 1.0**. Individuals and organizations may use, study, modify and redistribute the software for non-commercial purposes under the license terms. Commercial use, paid distribution and paid hosting require prior written permission. You retain your rights to the boards and exports you create. Third-party components retain their own licenses. [Full license](LICENSE) · [Third-party notices](THIRD-PARTY-NOTICES.md)

## Install the AI diagramming skill

Use the latest Windows release for native project creation, editing, verification, and PNG export. The skill can read `.mgcanvas` boards with Python 3 alone. For changes in a running workbench, connect the local MCP server. [Complete setup and AI workflows (Chinese)](docs/AI-Quickstart.md) · [Skill on skills.sh](https://skills.sh/lingy-mg/mg-canvas-engine/mg-canvas-diagrams)

The [linked schedule example](docs/AI-CLI.md#批量建图与校验) keeps one task in sync across a mind map, a flowchart, a Gantt chart and a calendar. The [visitor guide](skills/mg-canvas-diagrams/examples/field-note.mgcanvas) embeds an illustration and a downloadable attachment in Markdown. See the [operation index](skills/mg-canvas-diagrams/references/operations.md) for more examples.

You can use the skill without the source code. Unzip the full `mg-canvas-diagrams` directory into `~/.agents/skills/` and [register its local MCP App](docs/AI-CLI.md#在-codex-app-里画图和另存). In a compatible client, open a preview, choose **编辑** to expand the web workbench, and **另存为** to save a new project alongside the original. The self-contained offline page uses the same workbench and downloads the new file in a browser.

To install with Node.js, run this command in the target project. Keep the `-a` options for the clients you use, or add `-g` for a personal installation.

```sh
npx skills add lingy-Mg/MG-Canvas-Engine --skill mg-canvas-diagrams -a codex -a claude-code --copy
```

To install from a local clone, replace the repository name with its path. From the clone's root, run `npx skills add . --list` to list skills. For a manual install, copy all of `skills/mg-canvas-diagrams/`, including its examples, references and license, into the project's `.agents/skills/` or your personal `~/.agents/skills/`. Invoke it in Codex with `$mg-canvas-diagrams`. [Skill and examples](skills/mg-canvas-diagrams/SKILL.md) · [Install options and version pinning](https://github.com/vercel-labs/skills/blob/main/docs/commands.md#skills-add)

With the Windows desktop tools installed, run this command from their installation directory to render the sample in the background. Substitute the path where you saved the board. An assistant can also connect to a running workbench for live edits. [CLI and MCP](docs/AI-CLI.md) · [Create flowcharts with Mermaid](docs/AI-Flow-Drawing.md)

Starting with 0.2.20, the installer includes `ai-tools/mgcanvas.py`. Use `read` for a directory or Markdown branch, `new` to create from Markdown or Mermaid, and `inspect` and `apply` to edit by ID and revision. `verify` checks the board and its resources. `png` uses the desktop renderer. [Commands and examples](docs/AI-CLI.md#python-与原生-cli)

```powershell
.\mgcanvas.exe png --file "C:\Boards\Book-Swap.mgcanvas" --out "C:\Boards\Book-Swap.png"
```

## Local development

The [AI development guide](docs/AI-Development.md) maps features to source files, sample boards and tests. It also covers the CLI, live tools and portable skill.

Launch `mg-canvas-desktop.exe` for everyday use and manual acceptance testing on Windows. To debug the web frontend, install Node.js 24.3 or newer, run the following commands from the repository root, and open the local address printed in the terminal.

```sh
npm ci
npm run build
npm run preview
```

The React entry point is `app/main.tsx`. The browser, CLI exports and Tauri desktop frontend share the local build. Open `dist/Canvas-M5BE-Preview.html` for offline debugging. On a Windows x64 build machine, run `npm run desktop:build` to produce the NSIS installer. [Frozen M5AS preview](preview/Canvas-M5AS-Preview.html) · [Frozen M5BD preview](preview/Canvas-M5BD-Preview.html) · [Windows build and acceptance testing](docs/Device-Testing.md#桌面前端与安装包)

## Verification and cleanup

Daily checks use the basic suite. For a local Windows build, follow the [packaging steps](docs/Releasing.md#版本号与本地打包). After updating, run `mgcanvas.exe self-test` from the installation folder. Run full regressions manually when needed.

| Command | What it checks |
| --- | --- |
| `npm test` | Document round trips and validation, editing, undo and redo, canvas coordinates and zoom |
| `npm run verify` | Basic tests, frontend build and bundle consistency |
| `npm run test:full` | All Node regression tests, run manually |
| `npm run verify:full` | Manual check of syntax, all Node tests, frontend build, bundle consistency, Obsidian build and browser UI smoke tests |
| `npm run check:storage-smoke` | Browser autosave, conflicts and recovery after building |
| `npm run desktop:assets`, then `npm run check:desktop` | Builds desktop assets and checks them in Chrome with Tauri's content security policy |
| `npm run clean` | Clears `dist/`, test reports and Python caches. Add `-- --native` to also clear Rust build output and generated Tauri schemas |

Browser checks require Python Playwright and Google Chrome. Screenshots and reports go to `dist/qa/` or the system temporary directory. Keep boards you want to retain outside `dist/`. For an installed copy, run `mgcanvas.exe self-test` and add `--out` to save a sample PNG. [Installed-app self-test](docs/Device-Testing.md#安装版后台自检)

## Support and contributions

Include your app version, operating system, steps to reproduce, and a sample board you can share when reporting a problem. [GitHub Issues](https://github.com/lingy-Mg/MG-Canvas-Engine/issues) · [Development guide](AGENTS.md)

## Guides and architecture

- [Handwriting and pen pressure](docs/Ink.md) · [Text and image properties](docs/Precise-text-image-properties.md)
- [Project and renderer architecture](docs/Architecture.md) · [Author a `.mgcanvas` file](docs/Project-Format.md)
- [Brand and interface guidelines (Chinese)](docs/Design.md) · [Development and commit guidelines](AGENTS.md) · [Windows release guide](docs/Releasing.md)

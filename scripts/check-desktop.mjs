import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliDecompressSync } from "node:zlib";

const root = fileURLToPath(new URL("../", import.meta.url));
const host = resolve(root, "src-tauri");
const read = (file) => readFile(file, "utf8");
const json = async (file) => JSON.parse(await read(file));
const config = await json(resolve(host, "tauri.conf.json"));
const { app, build, bundle } = config;

assert.equal(config.$schema, "https://schema.tauri.app/config/2");
assert.equal(config.identifier, "app.mgcanvas.desktop");
assert.deepEqual(build, {
  beforeBuildCommand: "npm run desktop:assets",
  frontendDist: "../dist/desktop",
});
assert.equal(app.windows.length, 1);
assert.equal(app.windows[0].label, "main");
assert.equal(app.windows[0].title, "图个明白 · Map It Out");
assert.equal(config.productName, app.windows[0].title);
assert.equal(app.windows[0].url, "index.html");
assert.equal(app.windows[0].dragDropEnabled, false);
assert.equal(app.withGlobalTauri, false);
assert.deepEqual(app.security.capabilities, ["workbench"]);
assert.equal(app.security.assetProtocol, undefined);
assert.equal(config.plugins, undefined);
assert.deepEqual((await readdir(resolve(host, "capabilities"))).sort(), ["android-workbench.json", "workbench.json"]);
assert.deepEqual(await json(resolve(host, "capabilities/workbench.json")), {
  identifier: "workbench",
  webviews: ["main", "project-*"],
  permissions: [
    "allow-desktop-bridge", "core:app:allow-version", "core:window:allow-set-theme",
    "core:window:allow-minimize", "core:window:allow-is-maximized", "core:window:allow-toggle-maximize",
    "core:window:allow-is-always-on-top", "core:window:allow-set-always-on-top",
    "core:window:allow-is-fullscreen", "core:window:allow-set-fullscreen",
    "core:window:allow-start-dragging", "core:window:allow-internal-toggle-maximize",
  ],
});
assert.deepEqual((await readdir(resolve(host, "permissions"))).sort(), ["android-export.toml", "desktop-bridge.toml"]);
assert.match(await read(resolve(host, "permissions/desktop-bridge.toml")),
  /^\[\[permission\]\]\s+identifier = "allow-desktop-bridge"\s+description = "[^"\r\n]+"\s+commands\.allow = \["desktop_pins", "desktop_share", "desktop_open_link", "open_sticky_link", "desktop_next", "desktop_board_state", "desktop_complete", "desktop_show_project_recovery", "desktop_new_project", "desktop_close_project", "desktop_cancel_quit", "desktop_software_update", "desktop_project_settings", "desktop_placement", "desktop_save_project", "desktop_checkpoint", "desktop_drafts", "desktop_versions", "desktop_project_update", "desktop_bind_project", "desktop_open_project", "desktop_import_mindmap", "desktop_export_document", "desktop_project_data", "desktop_unlock_project", "desktop_unlock_copy", "desktop_project_upload", "desktop_copy_image", "desktop_fonts", "desktop_writing", "macos_clipboard", "macos_export"\]\s*$/);

function checkCsp(csp, expected) {
  assert.deepEqual(csp.split(";").map((entry) => entry.trim()).filter(Boolean).sort(),
    expected.sort());
}

checkCsp(app.security.csp, [
  "default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "worker-src blob:", "style-src 'self'", "img-src 'self' blob:",
  "font-src 'self'", "connect-src ipc: http://ipc.localhost", "form-action 'none'",
  "object-src 'none'", "base-uri 'none'", "frame-src http: https: mgweb:",
]);
const renderer = await read(resolve(host, "src/desktop_png.rs"));
const nativeContext = await read(resolve(host, "src/lib.rs"));
assert.match(nativeContext, /register_uri_scheme_protocol\("mgweb"/);
assert.match(nativeContext, /sandbox allow-scripts; default-src 'none'; base-uri https:\/\/web\.invalid/);
assert.doesNotMatch(await read(resolve(host,"src/web-frame.html")), /__TAURI|allow-same-origin/);
const workbench = await read(resolve(host, "src/main.rs"));
assert.equal((nativeContext.match(/tauri::generate_context!\(/g) ?? []).length, 1);
assert.match(workbench, /mg_canvas_desktop::desktop_context\(\)/);
assert.doesNotMatch(workbench, /generate_context!\(/);
assert.match(renderer, /tauri::generate_context!\(assets = renderer_assets\(\)\)/);
assert.doesNotMatch(renderer, /mg_canvas_desktop::desktop_context\(\)/);
assert.match(renderer, /const WEBVIEW: &str = "png-render";/);
assert.match(renderer, /const SCHEME: &str = "mgcanvas-render";/);
assert.match(renderer, /\.visible\(false\)\s*\.focused\(false\)\s*\.focusable\(false\)\s*\.skip_taskbar\(true\)/);
const renderCsp = renderer.match(/const CSP: &str = "([^"]+)";/)?.[1];
assert(renderCsp, "missing PNG renderer CSP");
checkCsp(renderCsp, [
  "default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "img-src blob:", "connect-src 'self'",
  "form-action 'none'", "base-uri 'none'", "frame-ancestors 'none'",
]);
assert.doesNotMatch(renderer, /\.invoke_handler\s*\(/);

assert.equal(bundle.active, true);
assert.deepEqual(bundle.targets, ["nsis"]);
assert.equal(bundle.externalBin, undefined);
assert.deepEqual(bundle.resources, {
  "icons/board-face.ico": "board-face.ico",
  "icons/board-branch.ico": "board-branch.ico",
  "icons/board-tag.ico": "board-tag.ico",
  "../skills/mg-canvas-diagrams/examples/mgcanvas.py": "ai-tools/mgcanvas.py",
  "../skills/mg-canvas-diagrams/examples/read-board.py": "ai-tools/read-board.py",
  "../skills/mg-canvas-diagrams/examples/project_file.py": "ai-tools/project_file.py",
  "../skills/mg-canvas-diagrams/examples/review-ops.json": "ai-tools/review-ops.json",
  "../skills/mg-canvas-diagrams/examples/review-live.py": "ai-tools/review-live.py",
  "../skills/mg-canvas-diagrams/examples/media-ops.json": "ai-tools/media-ops.json",
  "../skills/mg-canvas-diagrams/examples/attachment-ops.json": "ai-tools/attachment-ops.json",
  "../skills/mg-canvas-diagrams/examples/attachment-frames.json": "ai-tools/attachment-frames.json",
  "../skills/mg-canvas-diagrams/examples/native-scene.mjs": "ai-tools/native-scene.mjs",
  "../skills/mg-canvas-diagrams/examples/sheet-probe.py": "ai-tools/sheet-probe.py",
  "../LICENSE": "LICENSE",
  "../THIRD-PARTY-NOTICES.md": "THIRD-PARTY-NOTICES.md",
  "../THIRD-PARTY-RUST.txt": "THIRD-PARTY-RUST.txt",
});
assert.deepEqual(bundle.fileAssociations, [{
  ext: ["mgcanvas"], name: "MGCanvas.Project", description: "图个明白画板 · Map It Out board",
}]);
assert.deepEqual(bundle.windows, {
  nsis: {
    installMode: "currentUser",
    installerHooks: "windows/installer-hooks.nsh",
    installerIcon: "icons/icon.ico",
    uninstallerIcon: "icons/icon.ico",
    headerImage: "icons/installer-header.bmp",
    sidebarImage: "icons/installer-sidebar.bmp",
    languages: ["SimpChinese", "English"],
    displayLanguageSelector: false,
  },
  webviewInstallMode: { type: "downloadBootstrapper" },
});
const hooks = await read(resolve(host, bundle.windows.nsis.installerHooks));
assert.match(hooks, /^SetCompressorDictSize 32\s*$/m);
assert.match(hooks, /WriteRegStr HKCU "Software\\Classes\\mgcanvas" "URL Protocol" ""/);
assert.match(hooks, /WriteRegStr HKCU "Software\\Classes\\mgcanvas\\shell\\open\\command".*MAINBINARYNAME.*%1/);
assert.match(hooks, /!macro NSIS_HOOK_PREUNINSTALL[\s\S]*?ReadRegStr.*mgcanvas\\shell\\open\\command[\s\S]*?MAINBINARYNAME[^\n]*%1[\s\S]*?DeleteRegKey HKCU "Software\\Classes\\mgcanvas"/);
assert.doesNotMatch(hooks, /^\s*!(?:define|insertmacro)\s+MUI_LANGDLL_/m);
assert.match(hooks, /WriteRegStr SHCTX "\S+\\OpenWithProgids" "\$\{FILECLASS\}" ""/);
assert.doesNotMatch(hooks, /(?:WriteReg\w+|DeleteReg\w+)[^\r\n]*\bUserChoice\b/);
const crate = await read(resolve(host, "Cargo.toml"));
assert.match(crate, /^\s*default-run = "mg-canvas-desktop"\s*$/m);
assert.deepEqual(await readdir(resolve(host, "src/bin")), ["mgcanvas.rs"]);
assert.deepEqual(bundle.icon, ["icons/icon.ico", "icons/icon.png"]);
const icon = await readFile(resolve(host, bundle.icon[0]));
assert.equal(icon.readUInt16LE(2), 1);
const iconSizes = Array.from({length:icon.readUInt16LE(4)}, (_,i)=>icon[6+i*16] || 256);
for (const size of [16, 24, 32, 48, 128, 256]) assert(iconSizes.includes(size));
for (const [path,width,height] of [[bundle.windows.nsis.headerImage,150,57],[bundle.windows.nsis.sidebarImage,164,314]]) {
  const bitmap = await readFile(resolve(host, path));
  assert.equal(bitmap.toString("ascii",0,2),"BM");
  assert.equal(bitmap.readInt32LE(18),width);
  assert.equal(bitmap.readInt32LE(22),height);
}
const macIcon = await readFile(resolve(host, bundle.icon[1]));
assert.equal(macIcon.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");

const staged = resolve(host, build.frontendDist);
const fileIcons = ["board-branch.ico","board-face.ico","board-tag.ico"];
assert.deepEqual((await readdir(staged)).sort(), ["app", ...fileIcons, "brand-icon.png", "index.html", "pin.html"]);
const pinEntry=await read(resolve(staged,"app/pin.js"));
assert(pinEntry.length<24000 && pinEntry.includes("BroadcastChannel") && !pinEntry.includes("__TAURI_INTERNALS__"));
const cli = resolve(root, "dist/desktop-cli");
assert.deepEqual((await readdir(cli)).sort(), ["desktop-png.js.br", "png-render.html.br"]);
const page = brotliDecompressSync(await readFile(resolve(cli, "png-render.html.br")));
assert.deepEqual(page, await readFile(resolve(root, "app/png-render.html")));
const png = brotliDecompressSync(await readFile(resolve(cli, "desktop-png.js.br")));
assert(png.includes("/writing/") && !png.includes("desktop_writing") && !png.includes("d09GMgAB"));
for (const name of fileIcons) {
  const content = await readFile(resolve(staged,name));
  assert.deepEqual(content,await readFile(resolve(host,"icons",name)));
  assert.equal(content.readUInt16LE(2),1);
  assert.deepEqual(Array.from({length:content.readUInt16LE(4)},(_,i)=>content[6+i*16]||256),iconSizes);
}
assert.deepEqual(await readFile(resolve(staged, "brand-icon.png")), await readFile(resolve(root, "app/brand-icon.png")));
const appAssets=await readdir(resolve(staged, "app"));
const packs=["fineline","handwriting","manuscript"];
const cachedFonts=!appAssets.includes("handwriting.js");
assert.equal((await json(resolve(host,"tauri.windows.conf.json"))).build.beforeBuildCommand,"npm run desktop:assets -- --windows");
assert(appAssets.includes("latex"));
assert.deepEqual(appAssets.filter(name=>name!=="latex").sort(),
  ["announcements.js", "atomic-markdown.js", "avoidance.js", "board-html.js", "design-preview.js", "interactions.js", "layout-editor.css", "layout-editor.js", "main.js", "mindmap-pdf.js", "mindmap-pptx.js", "share.css", "sharing.js", "style.css",
    "pin.css","pin.js",...(cachedFonts?[]:packs.map(pack=>pack+".js"))].sort());
for (const [path, references] of [
  ["index.html", ["./brand-icon.png", "./app/style.css", "./app/main.js"]],
  ["pin.html", ["./app/pin.css", "./app/pin.js", "./brand-icon.png"]],
  ["png-render.html", ["./app/desktop-png.js"]],
]) {
  const html = path === "png-render.html" ? page.toString("utf8") : await read(resolve(staged, path));
  if (path === "index.html") assert(html.includes(`<title>${app.windows[0].title}</title>`));
  assert.doesNotMatch(html, /<script\b[^>]*>\s*[^<\s]/i);
  assert.deepEqual([...html.matchAll(/\b(?:src|href)\s*=\s*["']([^"']+)["']/gi)]
    .map((match) => match[1]).filter(ref=>!(/^#(?:glyph-[a-z0-9-]+|mind-branches|section-frame)$/.test(ref)&&html.includes('id="'+ref.slice(1)+'"'))), references);
}
assert.equal(await read(resolve(staged, "app/style.css")),
  await read(resolve(root,"dist/app/style.css")));
assert.equal(await read(resolve(staged,"app/layout-editor.css")),await read(resolve(root,"app/layout-editor.css")));
const nativeEditor = await readFile(resolve(staged, "app/main.js"));
assert(nativeEditor.includes('import("./layout-editor.js")'));
assert(!nativeEditor.includes("layout-editor-search"));
assert((await read(resolve(staged,"app/layout-editor.js"))).includes("openLayoutEditor"));
assert(nativeEditor.includes('import("./latex/latex.js")'));
assert(nativeEditor.includes('import("./atomic-markdown.js")'));
assert(nativeEditor.includes('import("./interactions.js")'));
assert(nativeEditor.includes('import("./avoidance.js")'));
if(cachedFonts){
  assert(nativeEditor.includes("desktop_writing"));
  for(const font of ["Brush","Draft","Fineline","Journal","Notes","Script"]){
    const prefix=(await readFile(resolve(root,"assets/handwriting",font+".woff2"))).toString("base64").slice(0,100);
    assert(!nativeEditor.includes(prefix)&&!png.includes(prefix),font+" is duplicated in the Windows bundle");
  }
}else for(const pack of packs){
  assert(nativeEditor.includes(`import("./${pack}.js")`));
  assert.deepEqual(await readFile(resolve(staged,`app/${pack}.js`)),await readFile(resolve(root,`dist/app/${pack}.js`)));
}
assert(!nativeEditor.includes('import("./english.js")'));
const formulas=await readdir(resolve(staged,"app/latex"));
assert(formulas.includes("latex.js")&&formulas.every(name=>/^[\w-]+\.js$/.test(name)));
assert(formulas.some(name=>name.startsWith("MhchemConfiguration-")));
const sharing = await readFile(resolve(staged, "app/sharing.js"));
assert(nativeEditor.includes('import("./sharing.js")') && sharing.includes('from"./main.js"'));
assert(!nativeEditor.includes("desktop_share") && sharing.includes("desktop_share"));
assert.deepEqual(await readFile(resolve(staged, "app/share.css")), await readFile(resolve(root, "app/share.css")));
assert(!(await read(resolve(staged, "app/style.css"))).includes("#shared-pointers"));
const webEditor = await readFile(resolve(root, "dist/app/main.js"));
assert(webEditor.includes('import("./layout-editor.js")')&&!webEditor.includes("layout-editor-search"));
assert(nativeEditor.length < webEditor.length, "The native entry should defer export code");
for (const file of ["announcements.js", "board-html.js", "design-preview.js", "mindmap-pdf.js", "mindmap-pptx.js"]) {
  assert(nativeEditor.includes(`import("./${file}")`), `Missing deferred import of ${file}`);
}
console.log(`Native entry ${nativeEditor.length} bytes (single-file entry ${webEditor.length} bytes).`);
console.log("Desktop asset allowlist, deferred exports, isolated IPC and NSIS configuration verified.");

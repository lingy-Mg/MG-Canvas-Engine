import {spawn} from "node:child_process";
import {cp, readFile, mkdtemp, mkdir, rm, writeFile, access, readdir} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,join} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import assert from "node:assert/strict";
import {chromium} from "playwright-core";
import {PDFDocument} from "pdf-lib";
import {isProjectArchive, readProjectVersion, readValidatedProjectInput, writeProjectArchive} from "../platform/project-archive.ts";
import {blankBoard} from "../platform/project-format.ts";
import {checkNotes} from "./note-smoke.mjs";
import {checkIndexNotes} from "./index-smoke.mjs";
import {checkLiveReader} from "./live-reader-smoke.mjs";
import {checkLiveNotes} from "./live-notes-smoke.mjs";
import {checkBases} from "./bases-smoke.mjs";

const executable = process.env.OBSIDIAN_EXE ?? join(process.env.LOCALAPPDATA ?? "", "Programs/Obsidian/Obsidian.exe");
await access(executable);
const base = await mkdtemp(join(tmpdir(), "map-it-out-qa-"));
const profile = join(base, "Roaming", "obsidian");
const vault = join(base, "TestVault");
const config = join(vault, ".obsidian");
const plugin = "map-it-out";
const example = "Book-Swap.mgcanvas";
const stress = process.argv.includes("--stress");
const performanceTest = stress ? await import("./switch-stress.mjs") :
  process.argv.includes("--perf") ? await import("./performance.mjs") : null;
const community = process.argv.includes("--community");
const mobile = process.argv.includes("--mobile");
async function setup() {
  await mkdir(profile, {recursive:true});
  const asar = process.env.OBSIDIAN_ASAR;
  if (asar) await cp(asar, join(profile,basename(asar)));
  await mkdir(config, {recursive:true});
  await cp(join("dist/obsidian",mobile?"mobile":community?"community":"",plugin), join(config, "plugins", plugin), {recursive:true});
  await writeFile(join(config, "community-plugins.json"), JSON.stringify([plugin]));
  await writeFile(join(config, "app.json"), JSON.stringify({showUnsupportedFiles:true,livePreview:true}));
  await writeFile(join(profile, "obsidian.json"), JSON.stringify({
    vaults:{"123abc456def123a":{path:vault,ts:Date.now(),open:true}},updateDisabled:true,
  }));
  const board = await readValidatedProjectInput(await readFile("docs/fixtures/" + example));
  const zip = await writeProjectArchive(board.document, new Map(board.assets.map(a => [a.id,a.bytes])));
  await writeFile(join(vault, example), await zip.bytes());
  await writeFile(join(vault, "Plan.mgcanvas"), new Uint8Array(blankBoard("Plan")));
  await writeFile(join(vault, "Note.md"), "# Example\n\n![[Plan.mgcanvas]]\n\nText\n");
  await cp("app/brand-icon.png", join(vault,"插图.png"));
  const pdf = await PDFDocument.create();
  pdf.addPage();
  await writeFile(join(vault,"文档.pdf"),await pdf.save());
  await writeFile(join(vault,"数据.csv"),"A,B\n1,2");
  await performanceTest?.fixtures(vault);
}

async function waitFor(fn, timeout = 15000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const result = await fn();
    if (result) return result;
    await delay(100);
  }
  throw new Error("Timed out: " + fn.toString().slice(0,150));
}

// Use only a disposable profile and vault. Never attach to a running instance.
await setup();
let browser, page;
const child = spawn(executable, ["--user-data-dir=" + profile, "--remote-debugging-port=0",
  ...(stress&&!process.argv.includes("--software")?[]:["--disable-gpu"]),"--no-update"], {
  env:{...process.env, APPDATA:join(base, "Roaming"), LOCALAPPDATA:join(base, "Local"), XDG_CONFIG_HOME:join(base, "Roaming")},
  windowsHide:true, stdio:"ignore",
});
try {
  const port = await waitFor(async () => {
    if (child.exitCode !== null) throw new Error("Obsidian exited during startup");
    return (await readFile(join(profile,"DevToolsActivePort"),"utf8").catch(() => "")).split("\n")[0];
  });
  browser = await chromium.connectOverCDP("http://127.0.0.1:" + port);
  const context = browser.contexts()[0];
  page = await waitFor(() => context.pages().find(p => p.url().includes("app://obsidian.md/index.html")));
  page.setDefaultTimeout(10000);
  page.on("pageerror", error => console.error("page error",error.message.slice(0,200)));
  page.on("console", msg => {if(msg.type() === "error") console.error(msg.text().slice(0,220));});
  await page.waitForFunction(() => window.app?.workspace?.layoutReady);
  assert.equal(await page.evaluate(() => window.app.vault.adapter.getBasePath()), vault);
  console.log("Isolated Obsidian vault ready");
  const trust = page.locator(".modal button").filter({hasText:/^信任|我信任|Trust author|Trust the author/i});
  if (await trust.count()) {
    await trust.first().click();
    // Trusting a fresh vault can open Settings after the plugin has loaded.
    // Obsidian will otherwise send the next command dialog to that window.
    await page.waitForFunction(()=>activeDocument.querySelector(".mod-settings"),null,{timeout:2000}).catch(()=>{});
    await page.evaluate(()=>window.app.setting.close());
    await page.waitForFunction(()=>activeDocument===document);
  }
  else console.log(await page.locator(".modal button").allTextContents());
  await checkBoards(page);
} catch (error) {
  if (page && !page.isClosed()) console.error(await page.evaluate(() => ({
    md:document.querySelector(".workspace-leaf.mod-active .view-content")?.innerText?.slice(0,200),
    embeds:Array.from(document.querySelectorAll(".internal-embed,.mg-board-embed"), el => el.outerHTML.slice(0,260)),
    status:document.querySelector(".workspace-leaf.mod-active .mgc-status")?.textContent,
    messages:Array.from(document.querySelectorAll(".notice"), el => el.textContent?.slice(0,200)),
    modals:Array.from(document.querySelectorAll(".modal-title"), el => el.textContent),
  })).catch(() => ""));
  throw error;
} finally {
  if (browser) {
    await Promise.race([browser.newBrowserCDPSession().then(session => session.send("Browser.close")).catch(() => {}), delay(1200)]);
    await browser.close();
  }
  for (let i=0; i<30 && child.exitCode === null; i++) await delay(100);
  if (child.exitCode === null) child.kill();
  await rm(base,{recursive:true,force:true,maxRetries:5,retryDelay:200});
}

// Explicit opt-in for a live, read-only request. The normal vault smoke stays offline.
async function checkPluginUpdates(page) {
  const installed = await page.evaluate(async id => {
    const {setting,plugins} = window.app;
    await setting.open();
    await setting.openTabById(id);
    return plugins.plugins[id].manifest.version;
  }, plugin);
  const label = "插件更新 · " + installed;
  await page.waitForFunction(label => Array.from(activeDocument.querySelectorAll(".setting-item"))
    .some(row => row.textContent.includes(label)), label);
  const click = await page.evaluate(label => {
    const row = Array.from(activeDocument.querySelectorAll(".setting-item")).find(el=>el.textContent.includes(label));
    const button = row.querySelector("button");
    const initial = button.textContent;
    button.click();
    return {initial, disabled:button.disabled};
  }, label);
  assert.deepEqual(click, {initial:"检查更新", disabled:true});
  await page.waitForFunction(label => Array.from(activeDocument.querySelectorAll(".setting-item"))
    .some(row => row.textContent.includes(label) && row.textContent.includes("重新检查") && !row.querySelector("button").disabled),
    label, {timeout:45000});
  const result = await page.evaluate(label => {
    const row = Array.from(activeDocument.querySelectorAll(".setting-item")).find(el=>el.textContent.includes(label));
    return {description:row.querySelector(".setting-item-description").textContent, link:row.querySelector("a")?.href};
  }, label);
  if (result.link) assert.match(result.link, /^https:\/\/github\.com\/lingy-Mg\/MG-Canvas-Engine\/releases\/tag\/v\d+\.\d+\.\d+$/);
  assert.match(result.description,/插件|当前|GitHub/);
  console.log("Desktop plugin",installed,result.description);
}

async function checkBoards(page) {
  const command = id => page.evaluate(id => window.app.commands.executeCommandById("map-it-out:" + id),id);
  const open = file => page.evaluate(async path => {
    const app = window.app;
    await app.workspace.getLeaf("tab").openFile(app.vault.getFileByPath(path));
  },file);
  const frame = page.frameLocator(".mgc-view:visible iframe");
  const status = page.locator(".mgc-status:visible");
  const loaded = () => frame.locator("#canvas").waitFor();
  const read = async file => readValidatedProjectInput(new Uint8Array(await readFile(join(vault,file))));
  const shape = async (x,y) => {
    await frame.locator("#tool-shapes").click();
    await frame.locator("#shape-decision").click();
    await frame.locator("#canvas").click({position:{x,y}});
    await frame.locator("textarea:visible").first().press("Enter");
  };
  // A filesystem poll can observe the brief truncate/write interval.
  const count = async path => (await read(path).catch(() => undefined))?.document.order.length;
  async function checkRescue(){
    const name="Fields.mgcanvas",copy="Fields - 恢复副本.mgcanvas";
    const damaged=JSON.stringify({...JSON.parse(new TextDecoder().decode(blankBoard("Fields"))),objects:[
      {id:"preserved",kind:"shape",at:{x:0,y:0},label:"保留原文"},
      {id:"damaged",kind:"shape",at:{x:190,y:0},label:"损坏位置",width:-1},
    ]});
    await assert.rejects(readValidatedProjectInput(damaged));
    await page.evaluate(async({name,damaged})=>{
      const {vault,workspace}=window.app;
      const file=await vault.create(name,damaged);
      await workspace.getLeaf("tab").openFile(file);
    },{name,damaged});
    await page.waitForFunction(path=>window.app.workspace.getActiveFile()?.path===path,copy);
    await loaded();
    await status.waitFor({state:"hidden"});
    assert(isProjectArchive(await readFile(join(vault,copy))));
    const restored=await read(copy);
    assert.equal(restored.document.objects.preserved.label,"保留原文");
    assert.equal(restored.document.objects.damaged.label,"损坏位置");
    assert.equal(restored.recoveredVersion,undefined);
    assert.equal(restored.rescueIssues,undefined);
    const notice=frame.locator(".rescue-notice");
    await notice.locator(":scope > button").click();
    const issue=notice.locator("li").filter({hasText:"objects[1].width"});
    await issue.locator("button").click();
    await notice.locator("section").waitFor({state:"hidden"});
    await frame.locator('.rescue-markers [data-rescue-id="damaged"]').waitFor();
    await shape(100,160);
    await page.keyboard.press("Control+s");
    await waitFor(async()=>await count(copy)===3);
    await page.evaluate(async path=>{
      const leaf=window.app.workspace.getLeavesOfType("mgcanvas-board").find(l=>l.view.file?.path===path);
      if(!leaf.view.session.frame.iframe.inert)throw Error("Original is still editable");
      await leaf.view.save();
      leaf.detach();
    },name);
    assert.equal(await readFile(join(vault,name),"utf8"),damaged);
    await open(copy);
    await loaded();
    await status.waitFor({state:"hidden"});
    assert.equal(await notice.count(),0);
    assert.deepEqual((await readdir(vault)).filter(file=>file.startsWith("Fields - ")),[copy]);
    console.log("Damaged JSON opened as a marked, editable ZIP copy and preserved the original");
  }
  async function checkMirror(archive,expected){
    const torn=Buffer.from(archive);
    const start=torn.indexOf("board.json")-30;
    assert.equal(torn.readUInt32LE(start),0x04034b50);
    torn[start+30+torn.readUInt16LE(start+26)+torn.readUInt16LE(start+28)]^=1;
    assert.equal((await readValidatedProjectInput(torn)).recoveredVersion,0);
    await page.evaluate(async value=>{
      const {vault,workspace}=window.app;
      const file=await vault.createBinary("Damaged.mgcanvas",Uint8Array.from(atob(value),ch=>ch.charCodeAt(0)).buffer);
      await workspace.getLeaf("tab").openFile(file);
    },torn.toString("base64"));
    const path="Damaged - 恢复副本.mgcanvas";
    await waitFor(async()=>await count(path)===expected);
    await page.waitForFunction(path=>window.app.workspace.getActiveFile()?.path===path,path);
    await loaded();
    await status.waitFor({state:"hidden"});
    assert.equal((await read(path)).recoveredVersion,undefined);
    const notice=frame.locator(".rescue-notice");
    await notice.locator(":scope > button").click();
    await notice.locator("li code").filter({hasText:"board.json"}).waitFor();
    await notice.locator("header button").click();
    await page.evaluate(async()=>{
      const leaf=window.app.workspace.getLeavesOfType("mgcanvas-board").find(leaf=>leaf.view.file?.path==="Damaged.mgcanvas");
      await leaf.view.save();
      leaf.detach();
    });
    assert.deepEqual(await readFile(join(vault,"Damaged.mgcanvas")),torn);
    console.log("A torn primary manifest used the ZIP mirror and opened a verified, marked copy");
    return path;
  }
  await page.waitForFunction(() => window.app.commands.commands["map-it-out:new-board"] !== undefined);
  if (await page.locator(".modal-title").filter({hasText:"CLI"}).count()) await page.keyboard.press("Escape");
  if (process.argv.includes("--updates")) return checkPluginUpdates(page);
  if (performanceTest) return performanceTest.measure({page,open,frame,example,community});
  if (process.argv.includes("--switches")) return (await import("./switch-smoke.mjs")).checkSwitches({page,open,frame,example,shape,count,waitFor});
  if (process.argv.includes("--embeds")) return checkEmbeds(page);
  if (process.argv.includes("--media")) return checkCanvasMedia(page,command,count);
  if (process.argv.includes("--index")) return checkIndexNotes({page,command,waitFor,read});
  if (process.argv.includes("--notes")) return checkNotes({page,command,waitFor,read});
  if (process.argv.includes("--reader")) return checkLiveReader({page,command,waitFor,read});
  if (process.argv.includes("--live-notes")) return checkLiveNotes({page,command,waitFor,read});
  if (process.argv.includes("--bases")) return checkBases(page);
  if (process.argv.includes("--rescue")) {
    await checkRescue();
    return checkMirror(await readFile(join(vault,"Fields - 恢复副本.mgcanvas")),3);
  }
  await open(example);
  await loaded();
  await frame.locator("#canvas-navigation").waitFor();
  await frame.locator("#desktop-settings-open").waitFor();
  const announcement=frame.locator("#desktop-announcement-toggle");
  const announcementPanel=frame.locator("#desktop-announcement");
  await announcement.waitFor();
  assert.equal(await announcement.getAttribute("aria-expanded"),"false");
  await announcement.click();
  await announcementPanel.locator(".announcement-entries details[open]").first().waitFor();
  const copyGroup=announcementPanel.getByRole("button",{name:"复制群号",exact:true});
  if (!(await copyGroup.isVisible())) await announcementPanel.getByRole("button",{name:"QQ 交流群",exact:true}).click();
  await copyGroup.click();
  await announcementPanel.getByRole("status").filter({hasText:"已复制群号"}).waitFor({state:"attached"});
  await page.evaluate(() => {
    const open=window.open;
    window.open=(url,...rest)=>{
      window.open=open;
      document.body.dataset.announcementUrl=String(url);
      return null;
    };
  });
  await announcementPanel.getByRole("button",{name:"GitHub 项目主页",exact:true}).click();
  await page.waitForFunction(() => document.body.dataset.announcementUrl==="https://github.com/lingy-Mg/MG-Canvas-Engine");
  await announcementPanel.getByRole("button",{name:"关闭公告",exact:true}).click();
  await announcementPanel.waitFor({state:"hidden"});
  assert.equal(await frame.locator(".header:visible,#project-title:visible,#save:visible").count(),0);
  assert.equal(await page.locator('[data-type="mgcanvas-board"] > .view-header:visible').count(),0);
  await page.mouse.move(1,1);
  await mkdir("dist/qa/obsidian", {recursive:true});
  await page.locator(".workspace-leaf-content[data-type=mgcanvas-board]:visible").screenshot({path:"dist/qa/obsidian/board.png"});
  const gear=frame.locator("#desktop-settings-open");
  const settings=frame.locator("#desktop-settings");
  const closeSettings=settings.locator(".settings-close button");
  await gear.click();
  await frame.locator("#quick-settings #switch-workspace-mode").click();
  await announcement.waitFor();
  await gear.click();
  await closeSettings.click();
  await settings.waitFor({state:"hidden",timeout:2000});
  console.log("Professional settings close button passed");
  const snap=settings.locator("#settings-grid-snap");
  const canvasSettings=settings.locator('[data-settings-page="canvas"]');
  const dataPath=join(config,"plugins",plugin,"data.json");
  const prefs=async()=>readFile(dataPath,"utf8").then(JSON.parse).catch(()=>undefined);
  const original = await readFile(join(vault,example));
  await gear.click();
  await settings.locator("#workspace-theme label:has(#theme-dark)").click();
  await settings.locator("#workspace-language").selectOption("en");
  await canvasSettings.click();
  await snap.click();
  await page.keyboard.press("Escape");
  await settings.waitFor({state:"hidden",timeout:2500});
  await waitFor(async()=>{
    const saved=await prefs();
    return saved?.theme==="dark"&&saved.mode==="pro"&&saved.preferences?.["mg-canvas:workspace-grid-snap"]==="on"&&
      saved.preferences?.["mg-canvas:workspace-language"]==="en";
  });
  assert.equal(await page.evaluate(()=>localStorage.getItem("mg-canvas:workspace-grid-snap")),null);
  await page.locator(".mgc-panel:visible").screenshot({path:"dist/qa/obsidian/pro.png"});
  // Closing the dialog unmounts its controls. Keep the first board's switch
  // mounted while checking that changes from a second tab reach it.
  await gear.click();
  await canvasSettings.click();
  assert.equal(await snap.getAttribute("aria-checked"),"true");
  const firstBoard=await (await page.locator(".mgc-view:visible iframe").elementHandle()).contentFrame();
  await open("Plan.mgcanvas");
  await loaded();
  await gear.click();
  await canvasSettings.click();
  assert.equal(await snap.getAttribute("aria-checked"),"true");
  await snap.click();
  // A hidden leaf can stop receiving animation frames. Poll from the runner.
  const peerSnap=()=>firstBoard.locator("#settings-grid-snap").getAttribute("aria-checked");
  await waitFor(async()=>await peerSnap()==="false");
  await snap.click();
  await waitFor(async()=>await peerSnap()==="true");
  await closeSettings.click();
  await page.evaluate(() => window.app.workspace.activeLeaf.detach());
  await page.waitForFunction(path=>window.app.workspace.getActiveFile()?.path===path,example);
  await closeSettings.click();
  await waitFor(async()=>(await prefs())?.preferences?.["mg-canvas:workspace-grid-snap"]==="on");
  console.log("Open boards share vault preferences");
  await page.evaluate(() => window.app.workspace.activeLeaf.detach());
  assert.deepEqual(await readFile(join(vault,example)),original);
  await page.evaluate(async id=>{
    await window.app.plugins.disablePlugin(id);
    await window.app.plugins.enablePlugin(id);
  },plugin);
  await open("Plan.mgcanvas");
  await loaded();
  await gear.click();
  assert.equal(await settings.locator("#workspace-language").inputValue(),"en");
  assert(await settings.locator("#theme-dark").isChecked());
  await settings.locator("#workspace-language").selectOption("zh-CN");
  await settings.locator("#workspace-theme label:has(#theme-system)").click();
  await canvasSettings.click();
  assert.equal(await snap.getAttribute("aria-checked"),"true");
  await snap.click();
  await settings.locator("#switch-workspace-mode").click();
  await settings.waitFor({state:"hidden"});
  await waitFor(async()=>(await prefs())?.mode==="lite");
  console.log("Vault settings, plugin restart, Escape and mode switch passed");
  console.log("Floating controls without header passed");
  await shape(120,130);
  await page.keyboard.press("Control+z");
  await frame.locator("#undo:disabled").waitFor({state:"attached"});
  await page.keyboard.press("Control+Shift+z");
  await frame.locator("#undo:enabled").waitFor({state:"attached"});
  await page.keyboard.press("Control+s");
  await waitFor(async () => await count("Plan.mgcanvas") === 1,2500);
  console.log("Manual save, undo, redo passed");
  await open("Note.md");
  const preview = page.frameLocator(".mg-board-preview:visible iframe");
  await preview.locator(".board-surface").waitFor();
  console.log("Live Preview passed");
  await page.evaluate(async () => {
    const leaf = window.app.workspace.activeLeaf;
    const state = leaf.getViewState();
    state.state.mode = "preview";
    await leaf.setViewState(state);
  });
  await page.locator(".markdown-reading-view .mg-board-preview iframe").waitFor();
  await preview.locator(".board-surface").waitFor();
  // Explicitly request a second editor for the conflict check below.
  await page.locator(".mg-board-open:visible").click({modifiers:["Control"]});
  await loaded();
  console.log("Reading view and reopen passed");
  await shape(210,190);
  await waitFor(async () => await count("Plan.mgcanvas") === 2);
  console.log("Autosave passed");
  assert(await command("export-markdown"));
  await waitFor(async () => (await readdir(vault)).includes("Plan.md"));
  assert((await readFile(join(vault,"Plan.md"),"utf8")).includes("需要判断"));
  console.log("Markdown export passed");
  assert(await command("new-board"));
  await loaded();
  await shape(130,160);
  await frame.locator("#undo:enabled").waitFor({state:"attached"});
  await page.evaluate(() => window.app.workspace.activeLeaf.detach());
  await waitFor(async () => await count("未命名画板.mgcanvas") === 1);
  console.log("New board and close before autosave passed");
  const activate = index => page.evaluate(index => {
    const w = window.app.workspace;
    w.setActiveLeaf(w.getLeavesOfType("mgcanvas-board").filter(l => l.view.file.path === "Plan.mgcanvas")[index],{focus:true});
  },index);
  await activate(0);
  await status.filter({hasText:"库中的画板已更改"}).waitFor();
  await shape(310,150);
  await page.keyboard.press("Control+s");
  const copy = "Plan - 冲突副本.mgcanvas";
  await waitFor(async () => await count(copy) === 2);
  assert.equal(await count("Plan.mgcanvas"),2);
  const next = await read(copy), old = await read("Plan.mgcanvas");
  assert.notDeepEqual(next.document.objects,old.document.objects);
  console.log("Concurrent leaves preserve both versions");
  const before = await count(example);
  await open(example);
  await loaded();
  await page.evaluate(async () => {
    const app = window.app;
    await app.fileManager.renameFile(app.workspace.getActiveFile(),"Archive.mgcanvas");
  });
  await page.locator('.mgc-panel:visible iframe[title="Archive"]').waitFor();
  const drag = async (name,x,y) => {
    const source = page.locator('.nav-file-title[data-path="'+name+'"]');
    await source.scrollIntoViewIfNeeded();
    const a = await source.boundingBox(), b = await page.locator(".mgc-panel:visible").boundingBox();
    assert(a && b);
    await page.mouse.move(a.x+55,a.y+8);
    await page.mouse.down();
    await page.mouse.move(a.x+90,a.y+9,{steps:8});
    await page.locator(".mg-note-drop:visible").waitFor();
    await page.mouse.move(b.x+x,b.y+y,{steps:15});
    await page.mouse.up();
  };
  for (const [i,name] of ["插图.png","文档.pdf","数据.csv","Note.md"].entries()) {
    await drag(name,i===3?70:260+i*90,i===3?145:200);
    await waitFor(async () => await count("Archive.mgcanvas") === before + i+1);
    console.log("Explorer drop and autosave passed",name);
  }
  const archive = await readFile(join(vault,"Archive.mgcanvas"));
  assert(isProjectArchive(archive));
  const result = await read("Archive.mgcanvas");
  assert(JSON.stringify(result.document).includes("[[Note.md]]"));
  assert(JSON.stringify(result.document).includes("Text"));
  for (const name of ["插图.png","文档.pdf","数据.csv"]) {
    const bytes = await readFile(join(vault,name));
    assert(result.assets.some(a=>bytes.equals(a.bytes)));
  }
  console.log("Rename, explorer drag and ZIP reopen passed");
  const setTheme = theme => page.evaluate(async theme => {
    const plugin = window.app.plugins.plugins["map-it-out"];
    plugin.settings.theme = theme;
    await plugin.preferences();
  },theme);
  for (const theme of ["dark","light"]) {
    await setTheme(theme);
    await frame.locator('html[data-workspace-theme="' + theme + '"]').waitFor({state:"attached"});
  }
  console.log("Theme updates passed");
  await page.locator(".mgc-panel:visible").screenshot({path:"dist/qa/obsidian/attachments.png"});
  await frame.locator("#canvas").dblclick({position:{x:90,y:165}});
  await page.waitForFunction(() => window.app.workspace.getActiveFile()?.path === "Note.md");
  const backlink = page.locator(".mgc-backlinks:visible button").filter({hasText:"Archive.mgcanvas"});
  await backlink.waitFor();
  assert(await backlink.evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight));
  await page.evaluate(async () => {
    const app = window.app;
    await app.fileManager.renameFile(app.workspace.getActiveFile(),"笔记 已改名.md");
  });
  await backlink.click();
  await loaded();
  assert.equal(await page.evaluate(()=>window.app.workspace.getActiveFile().path),"Archive.mgcanvas");
  assert.equal(await readFile(join(vault,"笔记 已改名.md"),"utf8"),"# Example\n\n![[Plan.mgcanvas]]\n\nText\n");
  console.log("Note card and backlink navigation passed");
  await activate(1);
  await loaded();
  assert(await command("export-canvas"));
  await page.waitForFunction(() => window.app.workspace.getActiveFile()?.path === "Plan.canvas");
  assert.equal(JSON.parse(await readFile(join(vault,"Plan.canvas"),"utf8")).nodes.length,2);
  assert(await command("import-canvas"));
  await waitFor(async () => await count("Plan 2.mgcanvas") === 2);
  await loaded();
  assert.equal(await count("Plan.mgcanvas"),2);
  console.log("JSON Canvas copies passed");
  // Use the name of a file that actually exists. A plain drag must never
  // look it up by name, and an identical paste creates a separate object.
  const text = "笔记 已改名.md";
  const selection = await page.evaluate(text => {
    const span = document.body.createSpan({text});
    span.style.cssText = "position:fixed;left:12px;top:160px;z-index:9999;user-select:text";
    getSelection().selectAllChildren(span);
    span.addEventListener("dragend",()=>span.remove(),{once:true});
    const rect = span.getBoundingClientRect();
    return {x:rect.left+12,y:rect.top+rect.height/2};
  },text);
  const panel = await page.locator(".mgc-panel:visible").boundingBox();
  await page.mouse.move(selection.x,selection.y);
  await page.mouse.down();
  await page.mouse.move(selection.x+40,selection.y,{steps:8});
  await page.locator(".mg-note-drop:visible").waitFor();
  await page.mouse.move(panel.x+80,panel.y+110,{steps:15});
  await page.mouse.up();
  const labels = async () => Object.values((await read("Plan 2.mgcanvas")).document.objects)
    .filter(obj=>obj.label===text).map(obj=>obj.id);
  await waitFor(async () => (await labels()).length===1);
  const dragged = await labels();
  const canvas = frame.locator("#canvas");
  await canvas.hover({position:{x:400,y:220}});
  await canvas.focus();
  // Supply a fixture to the browser's real paste event without writing the OS clipboard.
  await canvas.evaluate((canvas,text) => {
    canvas.addEventListener("paste",event=>{
      const data = new DataTransfer();
      data.setData("text/plain",text);
      Object.defineProperty(event,"clipboardData",{value:data});
    },{capture:true,once:true});
  },text);
  await page.keyboard.press("Control+v");
  await waitFor(async () => (await labels()).length===2);
  await page.keyboard.press("Control+z");
  await waitFor(async () => (await labels()).length===1);
  assert.deepEqual(await labels(),dragged);
  await page.keyboard.press("Control+z");
  await waitFor(async () => (await labels()).length===0);
  console.log("Identical text drop, paste and independent undo passed");
  await canvas.focus();
  await page.keyboard.press("Control+p");
  await page.locator(".prompt-input:visible").waitFor();
  assert.equal(await frame.locator("dialog[open]").count(),0);
  await page.keyboard.press("Escape");
  await page.locator(".prompt-input:visible").waitFor({state:"hidden"});
  await canvas.focus();
  assert(await command("insert-vault-file"));
  const picker=page.locator('.prompt-input[placeholder*="搜索笔记"]');
  await picker.fill(text);
  await page.locator(".suggestion-item:visible").filter({hasText:text}).first().click();
  await waitFor(async()=>await count("Plan 2.mgcanvas")===3);
  const inserted=await read("Plan 2.mgcanvas");
  assert(JSON.stringify(inserted.document).includes("[["+text+"]]"));
  assert(await command("rebuild-board-backlinks"));
  console.log("Host command palette, vault picker and reindex passed");
  // Refuse just this board's writes in the disposable vault, then retry the
  // same close shortcut without waiting for the next autosave.
  assert.deepEqual(await page.evaluate(async()=>{
    const versions=window.app.plugins.plugins["map-it-out"].versions;
    const before=(await indexedDB.databases()).some(db=>db.name.startsWith("mg-canvas-board-versions:obsidian:"));
    return [versions.enabled(),before,versions.setEnabled(true)];
  }),[false,false,true]);
  await page.evaluate(()=>{
    const {vault}=window.app, write=vault.modifyBinary;
    vault.modifyBinary=async function(file,...args) {
      if(file.path==="Plan 2.mgcanvas")throw new Error("simulated write failure");
      return write.call(this,file,...args);
    };
    window.restoreWrite=()=>{vault.modifyBinary=write;};
  });
  await shape(185,180);
  await canvas.focus();
  await page.keyboard.press("Control+w");
  await status.filter({hasText:"simulated write failure"}).waitFor();
  assert.equal(await count("Plan 2.mgcanvas"),3);
  assert.equal(await page.evaluate(()=>window.app.workspace.getActiveFile()?.path),"Plan 2.mgcanvas");
  assert.equal(await page.evaluate(async()=>{
    const versions=window.app.plugins.plugins["map-it-out"].versions;
    await versions.pending;
    return (await versions.library(false).list("Plan 2.mgcanvas")).length;
  }),0);
  await page.evaluate(()=>window.restoreWrite());
  await canvas.focus();
  await page.keyboard.press("Control+w");
  await page.waitForFunction(()=>!window.app.workspace.getLeavesOfType("mgcanvas-board")
    .some(leaf=>leaf.view.file?.path==="Plan 2.mgcanvas"));
  assert.equal(await count("Plan 2.mgcanvas"),4);
  console.log("Close shortcut blocked failed write, then saved the latest edit on retry");
  await page.locator('.nav-file-title[data-path="Plan 2.mgcanvas"]').click({button:"right"});
  await page.locator(".menu-item").filter({hasText:"将写入前的备份另存为画板副本"}).click();
  await waitFor(async () => await count("Plan 2 - 恢复副本.mgcanvas") === 3);
  await page.waitForFunction(()=>window.app.workspace.getActiveFile()?.path==="Plan 2 - 恢复副本.mgcanvas");
  await loaded();
  assert.equal(await count("Plan 2.mgcanvas"),4);
  console.log("Recovery menu reopened the pre-write version as a separate board");
  // Lose the path in this disposable vault. The snapshot command must work
  // without a file-menu entry or any live editor for the original board.
  await page.evaluate(async()=>{
    const vault=window.app.vault;
    await vault.rename(vault.getFileByPath("Plan 2.mgcanvas"),"Moved.mgcanvas");
  });
  assert(await command("recover-board"));
  await page.locator(".suggestion-item:visible").filter({hasText:"Plan 2 · 最近编辑"}).first().click();
  await waitFor(async()=>await count("Plan 2 - 恢复副本 2.mgcanvas")===4);
  assert.equal(await count("Moved.mgcanvas"),4);
  assert.equal(await count("Plan 2.mgcanvas"),undefined);
  console.log("Snapshot command restored the last edit without the original path");
  // Local history is independent of both the original and the hidden vault
  // snapshots. Turning off future collection must leave this copy readable.
  assert.equal(await page.evaluate(async()=>{
    const versions=window.app.plugins.plugins["map-it-out"].versions;
    await versions.pending;
    return versions.setEnabled(false);
  }),false);
  assert(await command("local-versions"));
  await page.locator(".suggestion-item:visible").filter({hasText:"Plan 2.mgcanvas"}).first().click();
  await waitFor(async()=>await count("Plan 2 - 恢复副本 3.mgcanvas")===4);
  await page.waitForFunction(()=>window.app.workspace.getActiveFile()?.path==="Plan 2 - 恢复副本 3.mgcanvas");
  await loaded();
  assert.equal(await count("Plan 2.mgcanvas"),undefined);
  assert.equal(await count("Moved.mgcanvas"),4);
  console.log("Opt-in local history excluded a failed write and restored a missing board after disabling");
  await page.evaluate(async()=>{
    const {vault,workspace}=window.app;
    const file=await vault.createBinary("Plan 2.mgcanvas",new TextEncoder().encode("{").buffer);
    await workspace.getLeaf("tab").openFile(file);
  });
  await status.getByRole("button",{name:"从本机历史恢复"}).click();
  await page.locator(".suggestion-item:visible").filter({hasText:"Plan 2.mgcanvas"}).first().click();
  await waitFor(async()=>await count("Plan 2 - 恢复副本 4.mgcanvas")===4);
  assert.equal(await readFile(join(vault,"Plan 2.mgcanvas"),"utf8"),"{");
  console.log("Unreadable original offered recovery and kept its exact bytes");

  // The archive saved earlier carries three verified generations with
  // attachments. Choose the middle one, then tear just the primary manifest.
  await open("Archive.mgcanvas");
  await loaded();
  await status.waitFor({state:"hidden"});
  assert(await command("board-history"));
  const previous=frame.locator("dialog.board-versions section>div").filter({hasText:"上一版"});
  await previous.getByRole("button",{name:"恢复副本"}).click();
  await waitFor(async()=>await count("Archive - 恢复副本.mgcanvas")===before+3);
  const chosen=await read("Archive - 恢复副本.mgcanvas");
  for(const name of ["插图.png","文档.pdf","数据.csv"]){
    const bytes=await readFile(join(vault,name));
    assert(chosen.assets.some(asset=>bytes.equals(asset.bytes)));
  }
  assert.deepEqual(await readFile(join(vault,"Archive.mgcanvas")),archive);
  const recoveredPath=await checkMirror(archive,before+4);
  await page.evaluate(path=>{
    const {vault,workspace}=window.app,write=vault.modifyBinary;
    vault.modifyBinary=async function(file,...args){
      if(file.path===path){
        vault.modifyBinary=write;
        window.slowRevision=workspace.activeLeaf.view.session.snapshots.cached.revision;
        await new Promise(resolve=>{window.finishWrite=resolve;});
      }
      return write.call(this,file,...args);
    };
  },recoveredPath);
  await shape(180,190);
  await page.waitForFunction(()=>!!window.finishWrite);
  await shape(290,260);
  await page.waitForFunction(()=>window.app.workspace.activeLeaf.view.session.snapshots.cached?.revision>window.slowRevision);
  await page.evaluate(()=>window.finishWrite());
  await waitFor(async()=>await count(recoveredPath)===before+6);
  const consecutive=await readFile(join(vault,recoveredPath));
  assert.equal((await readProjectVersion(consecutive,1)).document.order.length,before+5);
  assert.equal((await readProjectVersion(consecutive,2)).document.order.length,before+4);
  console.log("Edits during a slow vault write kept both consecutive predecessors");
  const originalBoard=await readFile(join(vault,"Plan.mgcanvas"));
  // Keep the normal route broken throughout recovery. Repeating the same
  // navigation or accepting a port without waiting for ready must not pass.
  for (const blocked of ["mg-connect","ready","empty-page"]) {
    const fault = await page.addInitScript(blocked=>{
      if (window.parent===window) return;
      if (location.href==="about:srcdoc") {
        window.addEventListener("message",event=>{
          if (event.source===window.parent && event.data?.type==="mg-offer" && event.ports.length)
            window.receivedHostPort=true;
        },true);
      } else if (blocked==="ready" && location.protocol==="blob:") {
        const post=MessagePort.prototype.postMessage;
        MessagePort.prototype.postMessage=function(msg,...args) {
          if (msg?.type!=="ready") return post.call(this,msg,...args);
          window.parent.postMessage({type:"test-dropped-ready"},"*");
        };
      }
    },blocked);
    try {
      await page.evaluate(blocked=>{
        const original=window.setTimeout;
        const create=URL.createObjectURL, text=Blob.prototype.text, blob=Response.prototype.blob;
        if (blocked==="empty-page") {
          // Simulate a broken HTML Blob store. The replacement page must
          // still launch without using Response.blob or reading the stale URL.
          Response.prototype.blob=async function() {
            const result=await blob.call(this);
            return result.size>2*1024*1024 ? new Blob([]) : result;
          };
          Blob.prototype.text=function() {
            return this.type.startsWith("text/html") ? Promise.resolve("") : text.call(this);
          };
          URL.createObjectURL=function(value) {
            if(value.type?.startsWith("text/html")){
              window.blockedHandshake=true;
              return create.call(this,new Blob([],{type:"text/html"}));
            }
            return create.call(this,value);
          };
        }
        const intercept=event=>{
          if (event.source!==document.querySelector(".workspace-leaf.mod-active .mgc-frame")?.contentWindow) return;
          if (blocked==="mg-connect" && event.data?.type==="mg-connect") {
            event.stopImmediatePropagation();
            event.ports[0].close();
            window.blockedHandshake=true;
          }
          if (blocked==="ready" && event.data?.type==="test-dropped-ready") window.blockedHandshake=true;
        };
        window.addEventListener("message",intercept,true);
        window.setTimeout=(fn,ms,...args)=>original(fn,ms===12000?2000:ms,...args);
        window.restoreHandshake=()=>{
          URL.createObjectURL=create;
          Blob.prototype.text=text;
          Response.prototype.blob=blob;
          window.setTimeout=original;
          window.removeEventListener("message",intercept,true);
          delete window.blockedHandshake;
          delete window.restoreHandshake;
        };
      },blocked);
      await open("Plan.mgcanvas");
      await page.waitForFunction(()=>window.blockedHandshake &&
        document.querySelector(".workspace-leaf.mod-active .mgc-frame")?.hasAttribute("srcdoc"),null,{timeout:25000});
      await loaded();
      await status.waitFor({state:"hidden"});
      assert(await page.locator(".mgc-view:visible iframe[srcdoc]").evaluate(el=>
        el.hasAttribute("sandbox") && !el.sandbox.contains("allow-same-origin")));
      assert(await frame.locator("#canvas").evaluate(el=>el.ownerDocument.defaultView.receivedHostPort));
      // The fallback also has to import modules through the sandbox.
      await announcement.click();
      await announcementPanel.locator(".announcement-entries details[open]").first().waitFor();
      await announcementPanel.getByRole("button",{name:"关闭公告",exact:true}).click();
      await page.evaluate(()=>{ window.blockedHandshake=false; });
      await open("Plan.mgcanvas");
      await loaded();
      await status.waitFor({state:"hidden"});
      assert.equal(await page.evaluate(()=>window.blockedHandshake),false,"a new tab repeated the blocked connection");
      assert.equal(await page.locator(".mgc-view:visible iframe[srcdoc]").count(),1);
      assert.deepEqual(await readFile(join(vault,"Plan.mgcanvas")),originalBoard);
      console.log("Recovered from blocked",blocked,"via host port without changing the original");
    } finally {
      await page.evaluate(()=>window.restoreHandshake?.());
      await fault.dispose();
    }
    // Switching plugins clears the window-specific preference for the next fault.
    await page.evaluate(async id=>{
      await window.app.plugins.disablePlugin(id);
      await window.app.plugins.enablePlugin(id);
    },plugin);
  }
  // Hold the final handshake and advance only the host's slow startup hint.
  const hold=await page.addInitScript(()=>{
    if(window.parent===window)return;
    const post=MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage=function(msg,...args) {
      if(msg?.type!=="loaded")return post.call(this,msg,...args);
      window.finishBoardStartup=()=>post.call(this,msg,...args);
    };
  });
  await page.evaluate(()=>{
    const original=window.setTimeout;
    window.setTimeout=(fn,ms,...args)=>original(fn,ms===8000?1:ms,...args);
    window.restoreTimers=()=>{window.setTimeout=original;};
  });
  await open("Plan.mgcanvas");
  await status.filter({hasText:"仍在初始化画布"}).waitFor();
  await page.evaluate(()=>window.restoreTimers());
  await hold.dispose();
  await loaded();
  await frame.locator("#canvas").evaluate(el=>el.ownerDocument.defaultView.finishBoardStartup());
  await status.waitFor({state:"hidden"});
  console.log("Slow startup kept the frame and accepted late readiness");
  const noCanvas=await page.addInitScript(()=>{
    if(window.parent!==window)HTMLCanvasElement.prototype.getContext=()=>null;
  });
  await open("Plan.mgcanvas");
  await status.filter({hasText:"无法创建 Canvas 2D"}).waitFor();
  await noCanvas.dispose();
  await status.getByRole("button",{name:"重试"}).click();
  await loaded();
  await status.waitFor({state:"hidden"});
  assert.deepEqual(await readFile(join(vault,"Plan.mgcanvas")),originalBoard);
  console.log("Canvas initialization failure reported immediately and retry preserved the board");
  // Exercise every generated import facade in an actual opaque-origin frame.
  // Discover entries at runtime so new mainline modules join this check automatically.
  const modules = await frame.locator("#canvas").evaluate(async el=>{
    const doc = el.ownerDocument;
    const {imports} = JSON.parse(doc.querySelector('script[type="importmap"]').textContent);
    for (const key of Object.keys(imports)) {
      const api = await import(new URL(key,doc.baseURI).href);
      if (!Object.keys(api).length || Object.values(api).includes(undefined))
        throw Error("Missing module exports: " + key);
    }
    return Object.keys(imports).length;
  });
  assert(modules>0);
  console.log("Offline deferred modules passed",modules);
  await checkRescue();
  await checkEmbeds(page);
  await checkIndexNotes({page,command,waitFor,read});
  await checkNotes({page,command,waitFor,read});
  await checkCanvasMedia(page,command,count);
  await checkLiveReader({page,command,waitFor,read});
  await checkLiveNotes({page,command,waitFor,read});
  await checkBases(page);
}

async function checkCanvasMedia(page,command,count){
  const board="Media.mgcanvas";
  await page.evaluate(async data=>{
    const {vault,workspace}=window.app;
    await workspace.getLeaf("tab").openFile(await vault.create("Media.mgcanvas",data));
  },new TextDecoder().decode(blankBoard("Media")));
  await page.waitForFunction(()=>window.app.workspace.activeLeaf.view.session?.frame.loaded);
  const originals=["插图.png","文档.pdf"];
  for(const [i,name] of originals.entries()){
    await page.evaluate(async name=>{
      const {vault,workspace}=window.app;
      const frame=workspace.activeLeaf.view.session.frame;
      frame.file(name,await vault.readBinary(vault.getFileByPath(name)),140,160);
    },name);
    await waitFor(async()=>await count(board)===i+1);
  }
  const dialog=page.locator(".modal:visible").filter({hasText:"将画板中的图片和 PDF"});
  assert(await command("export-canvas"));
  await dialog.getByRole("button",{name:"取消",exact:true}).click();
  await dialog.waitFor({state:"hidden"});
  assert(!(await readdir(vault)).some(name=>name.startsWith("Media - 资源-")||name==="Media.canvas"));
  assert(await command("export-canvas"));
  await dialog.getByRole("button",{name:"另存画布和附件"}).click();
  await page.waitForFunction(()=>window.app.workspace.getActiveFile()?.path==="Media.canvas");
  const {nodes}=JSON.parse(await readFile(join(vault,"Media.canvas"),"utf8"));
  assert.equal(nodes.length,2);
  for(const name of originals){
    const node=nodes.find(n=>n.type==="file"&&n.file.endsWith(name.slice(-4)));
    assert(node&&/^Media - 资源-[0-9a-f]{8}-[12]\.(?:png|pdf)$/.test(node.file));
    assert.deepEqual(await readFile(join(vault,node.file)),await readFile(join(vault,name)));
  }
  assert(await command("import-canvas"));
  await waitFor(async()=>await count("Media 2.mgcanvas")===2);
  assert.equal(await count(board),2);
  console.log("Canvas media cancellation, byte-for-byte image/PDF export and file-node reimport passed");
}

async function checkEmbeds(page) {
  const path="Embed Plan.mgcanvas";
  const board=JSON.stringify({...JSON.parse(new TextDecoder().decode(blankBoard("Embed Plan"))),objects:[
    {id:"first",kind:"shape",at:{x:0,y:0},fill:"#ff2222"},
    {id:"second",kind:"shape",at:{x:4800,y:0},fill:"#22ff22"},
  ]});
  await page.evaluate(async({path,board})=>{await window.app.vault.create(path,board);},{path,board});
  for(const [mode,id,link,width,height] of [
    ["source","first","![[Embed Plan.mgcanvas#^first|300x190]]",300,190],
    ["preview","second","![340x215](Embed%20Plan.mgcanvas#%5Esecond)",340,215],
  ]){
    await page.evaluate(async({mode,link})=>{
      const {workspace,vault}=window.app;
      const note=await vault.create("Embed "+mode+".md","# Test\n\n"+link+"\n\nText\n");
      await workspace.getLeaf("tab").openFile(note,{state:{mode,source:false}});
    },{mode,link});
    const view=mode==="source"?".markdown-source-view":".markdown-reading-view";
    const embed=page.locator(".workspace-leaf.mod-active "+view+" .mg-board-embed:visible");
    const canvas=embed.frameLocator("iframe").locator("#canvas");
    await canvas.waitFor();
    assert.deepEqual(await embed.evaluate(el=>[el.offsetWidth,el.querySelector(".mg-board-preview").offsetHeight]),[width,height]);
    // A whole-board fit leaves only a few colored pixels on either side.
    // Focusing must make the intended shape visible at a usable scale.
    const shows=color=>canvas.evaluate((el,color)=>{
      const data=el.getContext("2d").getImageData(0,0,el.width,el.height).data;
      let count=0;
      for(let i=0;i<data.length;i+=4){
        const contrast=color==="blue"?data[i+2]-Math.max(data[i],data[i+1]):
          color==="first"?data[i]-data[i+1]:data[i+1]-data[i];
        if(contrast>100)count++;
      }
      return count>500;
    },color);
    await waitFor(()=>shows(id));
    // A source save must update the pixels and keep the object framed,
    // including a second refresh after adopting a new editor generation.
    const original=await embed.locator("iframe").elementHandle();
    const replace=text=>page.evaluate(async({path,text})=>{
      const {vault}=window.app;
      await vault.modify(vault.getFileByPath(path),text);
    },{path,text});
    await replace(board.replace(id==="first"?"#ff2222":"#22ff22","#2222ff"));
    await waitFor(()=>shows("blue"));
    await replace(board);
    await waitFor(()=>shows(id));
    assert(await original.evaluate(el=>el.isConnected),"preview was recreated");
    await original.dispose();
    await embed.locator(".mg-board-open").click();
    await page.waitForFunction(path=>{
      const {workspace}=window.app;
      return workspace.getActiveFile()?.path===path&&workspace.activeLeaf.view.session?.frame.loaded;
    },path);
    const selected=await page.evaluate(async()=>{
      const frame=window.app.workspace.activeLeaf.view.session.frame;
      return (await frame.query({action:"selection"})).selection;
    });
    assert.deepEqual(selected,[id]);
  }
  assert.equal(await readFile(join(vault,path),"utf8"),board);
  await page.evaluate(path=>window.app.workspace.openLinkText(path+"#^second","Embed preview.md","tab"),path);
  await page.waitForFunction(()=>window.app.workspace.activeLeaf.view.session?.frame.loaded);
  const copied=await page.evaluate(async()=>{
    const view=window.app.workspace.activeLeaf.view;
    let text;
    const clipboard=navigator.clipboard;
    Object.defineProperty(clipboard,"writeText",{configurable:true,value:async value=>{text=value;}});
    try{await view.noteAction("embed");}
    finally{delete clipboard.writeText;}
    return text;
  });
  assert.equal(copied,"![[Embed Plan.mgcanvas#^second]]");
  console.log("Wiki and Markdown embeds refreshed in place twice and reopened each target without edits");
}

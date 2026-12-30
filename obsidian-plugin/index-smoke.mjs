import assert from "node:assert/strict";
import {blankBoard} from "../platform/project-format.ts";

export async function checkIndexNotes({page,command,waitFor,read}){
  const path="NativeIndex.mgcanvas",index="NativeIndex - 画板索引.md";
  const data=JSON.stringify({...JSON.parse(new TextDecoder().decode(blankBoard("NativeIndex"))),objects:[
    {id:"card",kind:"shape",at:{x:0,y:0},label:"联动测试 #主题/一 [目标](NativeTarget.md)"},
  ]});
  await page.evaluate(async({path,data})=>{
    const {vault,workspace}=window.app;
    await vault.create("NativeTarget.md","# Target\n\n正文\n");
    await workspace.getLeaf("tab").openFile(await vault.create(path,data),{eState:{subpath:"#^card"}});
  },{path,data});
  const boardReady=()=>page.waitForFunction(path=>{
    const {workspace}=window.app;
    return workspace.getActiveFile()?.path===path&&workspace.activeLeaf.view.session?.frame.loaded;
  },path);
  await boardReady();
  const frame=page.frameLocator(".mgc-view:visible iframe");
  await frame.locator("#obsidian-vault").click();
  const menu=page.locator(".menu:visible").filter({hasText:"生成并随保存更新画板索引笔记"});
  await menu.getByText("生成并随保存更新画板索引笔记",{exact:true}).click();
  await page.waitForFunction(index=>window.app.workspace.getActiveFile()?.path===index,index);
  await page.waitForFunction(({path,index})=>{
    const cache=window.app.metadataCache;
    const links=cache.resolvedLinks[index];
    return links?.[path]&&links["NativeTarget.md"];
  },{path,index});
  const props=await page.evaluate(index=>window.app.metadataCache.getFileCache(window.app.vault.getFileByPath(index)).frontmatter,index);
  assert.equal(props["mgcanvas-objects"],1);
  assert.deepEqual(props.tags,["主题/一"]);
  const contents=()=>page.evaluate(index=>window.app.vault.read(window.app.vault.getFileByPath(index)),index);
  assert.match(await contents(),/NativeIndex\.mgcanvas#\^card/);
  const activate=()=>page.evaluate(path=>{
    const {workspace}=window.app;
    workspace.setActiveLeaf(workspace.getLeavesOfType("mgcanvas-board").find(l=>l.view.file?.path===path),{focus:true});
  },path);
  const append=async(text,n)=>{
    await activate();
    await boardReady();
    await page.evaluate(text=>window.app.workspace.activeLeaf.view.session.frame.dropText(text,200,140),text);
    await waitFor(async()=>(await read(path).catch(()=>{}))?.document.order.length===n);
  };
  await append("保存后自动更新",2);
  await waitFor(async()=>(await contents()).includes("保存后自动更新"));
  const edited=await contents()+"\n手动编辑\n";
  await page.evaluate(async({index,edited})=>{
    const {vault}=window.app;
    await vault.modify(vault.getFileByPath(index),edited);
  },{index,edited});
  await append("不能覆盖修改",3);
  await page.waitForFunction(path=>!window.app.loadLocalStorage("map-it-out:index:"+path),path);
  assert.equal(await contents(),edited);
  console.log("Index linked note and board in Obsidian metadata, synced on save and protected edits");

  await page.evaluate(async()=>{
    const {workspace,vault}=window.app;
    await workspace.getLeaf("tab").openFile(vault.getFileByPath("NativeTarget.md"),{state:{mode:"source",source:true}});
    const editor=workspace.activeLeaf.view.editor;
    editor.focus();
    editor.setCursor({line:2,ch:2});
  });
  assert(await command("create-embed-board"));
  const current=()=>page.evaluate(()=>window.app.workspace.activeLeaf.view.editor.getValue());
  await waitFor(async()=>/正文\n!\[\[未命名画板.*\.mgcanvas\]\]/.test(await current()));
  assert(await command("embed-board"));
  await page.locator(".suggestion-item:visible").filter({hasText:path}).first().click();
  await waitFor(async()=>(await current()).includes("![[NativeIndex.mgcanvas]]"));
  console.log("Created and embedded a new board, and embedded an existing one without replacing text");
}

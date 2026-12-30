import assert from "node:assert/strict";
import {blankBoard} from "../platform/project-format.ts";

// The caller has already verified that this is the disposable smoke vault.
export async function checkLiveReader({page,command,waitFor,read}){
  const path="Reader Demo.mgcanvas",note="Reader Source.md",moved="Reader Moved.md";
  const objects=[
    {id:"read-all",kind:"shape",at:{x:0,y:0},label:"[[Reader Source.md]]"},
    {id:"read-many",kind:"shape",at:{x:250,y:0},label:[
      "[[Reader Source.md#值班]]","[单个块](Reader%20Source.md#%5Eshelf)","[[Reader Demo.mgcanvas]]",
    ].join(" ")},
  ];
  const board=JSON.stringify({...JSON.parse(new TextDecoder().decode(blankBoard("Reader Demo"))),objects});
  const source=value=>[
    "# 值班","**"+value+"**","","# 归档","只在全文中显示。","","书架检查。 ^shelf","",
    "![[Reader Demo.mgcanvas]]","","![[Reader Child]]","","末尾文字。",
  ].join("\n");
  await page.evaluate(async({path,note,board,markdown})=>{
    const {vault,workspace}=window.app;
    await vault.create("Reader Child.md","子笔记初稿。\n");
    await vault.create(note,markdown);
    const file=await vault.create(path,board);
    await workspace.getLeaf("tab").openFile(file,{eState:{subpath:"#^read-all"}});
  },{path,note,board,markdown:source("上午开门")});
  await page.waitForFunction(({path,note})=>{
    const {workspace,vault,metadataCache}=window.app;
    return workspace.getActiveFile()?.path===path&&workspace.activeLeaf.view.session?.frame.loaded&&
      !!metadataCache.getFileCache(vault.getFileByPath(note))?.blocks?.shelf;
  },{path,note});
  const panel=page.locator(".workspace-leaf.mod-active .mgc-panel");
  const reader=panel.locator(".mgc-live-reader");
  const body=reader.locator(".mgc-live-content");
  const change=markdown=>page.evaluate(async({note,markdown})=>{
    const {vault}=window.app;
    await vault.modify(vault.getFileByPath(note),markdown);
  },{note,markdown});

  assert.equal(await reader.count(),0);
  assert(await command("read-live-note"));
  await body.locator("strong").filter({hasText:"上午开门"}).waitFor();
  assert((await body.innerText()).includes("末尾文字。"));
  assert.equal(await reader.locator(".mg-board-embed,iframe").count(),0);
  await change(source("中午开门"));
  await body.locator("strong").filter({hasText:"中午开门"}).waitFor();
  await body.getByText("子笔记初稿。",{exact:false}).first().waitFor();
  await page.evaluate(async()=>{
    const {vault}=window.app;
    await vault.modify(vault.getFileByPath("Reader Child.md"),"子笔记修订。\n");
  });
  await body.getByText("子笔记修订。",{exact:false}).first().waitFor();
  await panel.screenshot({path:"dist/qa/obsidian/live-reader.png"});
  await checkDraft(page,note,source("分栏草稿"));
  await body.locator("strong").filter({hasText:"中午开门"}).waitFor();
  // Constrain this leaf only. The board must remain usable above the reader.
  assert(await panel.evaluate(el=>{
    const old=el.style.width;
    el.style.width="420px";
    const board=el.querySelector(".mgc-frame").getBoundingClientRect();
    const reader=el.querySelector(".mgc-live-reader").getBoundingClientRect();
    el.style.width=old;
    return board.height>0&&reader.height>0&&reader.top>=board.bottom-1;
  }));
  await reader.getByRole("button",{name:"关闭实时阅读"}).click();
  assert.equal(await reader.count(),0);

  await page.evaluate(()=>window.app.workspace.activeLeaf.view.session.frame.focusObject("read-many"));
  await waitFor(()=>page.evaluate(async()=>{
    const frame=window.app.workspace.activeLeaf.view.session.frame;
    return (await frame.query({action:"selection"})).selection[0]==="read-many";
  }));
  assert(await command("read-live-note"));
  const choices=reader.locator(".mgc-live-choice");
  await choices.first().waitFor();
  assert.equal(await choices.count(),2);
  await choices.filter({hasText:"#值班"}).click();
  await body.locator("strong").filter({hasText:"中午开门"}).waitFor();
  assert(!(await body.innerText()).includes("只在全文中"));
  await change(source("临时改名").replace("# 值班","# 改名"));
  await reader.getByText("找不到引用的标题或块",{exact:false}).waitFor();
  assert.equal(await body.count(),0);
  await change(source("下午开门"));
  await body.locator("strong").filter({hasText:"下午开门"}).waitFor();
  await reader.getByRole("button",{name:"选择其他笔记"}).click();
  await choices.filter({hasText:"#^shelf"}).click();
  await body.getByText("书架检查。",{exact:false}).first().waitFor();
  assert(!/只在全文中|下午开门|末尾文字/.test(await body.innerText()));
  await page.evaluate(async({note,moved})=>{
    const {vault}=window.app;
    await vault.rename(vault.getFileByPath(note),moved);
  },{note,moved});
  await reader.locator(".mgc-live-header strong").filter({hasText:"Reader Moved"}).waitFor();
  await reader.getByRole("button",{name:"打开原文"}).click();
  await page.waitForFunction(moved=>window.app.workspace.getActiveFile()?.path===moved,moved);
  await page.evaluate(path=>{
    const {workspace}=window.app;
    workspace.setActiveLeaf(workspace.getLeavesOfType("mgcanvas-board").find(l=>l.view.file?.path===path),{focus:true});
  },path);
  await reader.waitFor();
  await page.evaluate(async moved=>{
    const {vault}=window.app;
    await vault.delete(vault.getFileByPath(moved));
    await vault.create(moved,"同路径新笔记。 ^shelf\n");
  },moved);
  await reader.getByText("笔记已移除",{exact:false}).waitFor();
  assert.equal(await body.count(),0);
  await reader.getByRole("button",{name:"关闭实时阅读"}).click();
  const saved=(await read(path)).document;
  assert.deepEqual(saved.order.map(id=>saved.objects[id].label),objects.map(row=>row.label));
  console.log("Live Markdown reader refreshed full notes, headings and blocks, tracked renames and ignored replacements");
}

async function checkDraft(page,note,draft){
  await page.evaluate(async({note,draft})=>{
    const {workspace,vault,metadataCache}=window.app;
    const board=workspace.activeLeaf,file=vault.getFileByPath(note);
    const split=workspace.getLeaf("split");
    await split.openFile(file,{state:{mode:"source",source:true}});
    const view=split.view,editor=view.editor;
    const original=editor.getValue(),stored=await vault.read(file);
    const save=view.save,request=view.requestSave;
    // Hold this disposable note's save to ensure the reader is using the
    // editor, and inject a late metadata notification from the prior save.
    view.save=async()=>{};
    view.requestSave=()=>{};
    try{
      editor.setValue("快速输入");
      editor.setValue(draft);
      const reader=board.view.contentEl.querySelector(".mgc-live-reader");
      for(let n=0;n<100&&!reader.innerText.includes("分栏草稿");n++)
        await new Promise(resolve=>setTimeout(resolve,50));
      if(!reader.innerText.includes("分栏草稿"))throw Error("Draft not rendered");
      metadataCache.trigger("changed",file,stored,metadataCache.getFileCache(file));
      await new Promise(resolve=>setTimeout(resolve,300));
      if(!reader.innerText.includes("分栏草稿")||reader.querySelector(".mg-board-embed"))
        throw Error("A stale metadata event replaced the draft or reopened the board");
      if(await vault.read(file)!==stored)throw Error("The draft was already saved");
    }finally{
      editor.setValue(original);
      view.save=save;
      view.requestSave=request;
      split.detach();
      workspace.setActiveLeaf(board,{focus:true});
    }
  },{note,draft});
  console.log("Unsaved split editor changes took precedence over the prior save");
}

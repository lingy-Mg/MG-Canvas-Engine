import assert from "node:assert/strict";
import {blankBoard} from "../platform/project-format.ts";

// Run only from smoke.mjs after checking the disposable vault's identity.
export async function checkNotes({page,command,waitFor,read}) {
  const path="接力测试.mgcanvas",note="换书值班.md";
  const board=JSON.stringify({...JSON.parse(new TextDecoder().decode(blankBoard("接力测试"))),objects:[
    {id:"near",kind:"shape",at:{x:0,y:0},label:"接力清单 #演练/交接中"},
    {id:"match",kind:"shape",at:{x:2400,y:0},label:"接力清单 #演练/交接"},
  ]});
  const source=text=>[
    "---","aliases: [书市备忘]","---","# 简介","不应带入卡片。","","# 交接",text,"",
    "# 归档","请保留旧名单。","","检查第二排书架。 ^shelf","","按时归还钥匙。","",
  ].join("\n");
  await page.evaluate(async({path,note,board,markdown})=>{
    const {vault}=window.app;
    await vault.create(path,board);
    await vault.create(note,markdown);
  },{path,note,board,markdown:source("上午开门。")});
  await page.waitForFunction(note=>{
    const {vault,metadataCache}=window.app;
    return !!metadataCache.getFileCache(vault.getFileByPath(note))?.blocks?.shelf;
  },note);

  const query=action=>page.evaluate(action=>window.app.workspace.activeLeaf.view.session.frame.query({action}),action);
  async function checkSelection(id){
    await page.waitForFunction(path=>{
      const {workspace}=window.app;
      return workspace.getActiveFile()?.path===path&&workspace.activeLeaf.view.session?.frame.loaded;
    },path);
    assert.deepEqual((await query("selection")).selection,[id]);
  }
  assert(await command("search-board-text"));
  const search=page.locator(".mgc-board-query:visible");
  await search.fill("接力清单 tag:演练/交接");
  await page.locator(".mgc-search-status:visible").filter({hasText:/^找到 1 个对象/}).waitFor({timeout:30000});
  assert.equal(await page.locator(".mgc-search-path:visible").innerText(),path);
  await search.press("Enter");
  await checkSelection("match");
  console.log("Board text and exact nested tag search opened the matched object");

  const suggestion=text=>page.locator(".suggestion-item:visible").filter({hasText:text});
  async function insert(anchor,text){
    assert(await command("insert-note-section"));
    await page.locator('.prompt-input[placeholder*="选择要引用"]').fill("书市备忘");
    await suggestion(note).click();
    await suggestion(anchor).click();
    const card=await waitFor(async()=>{
      const [row]=(await query("excerpts")).cards;
      return row?.link===note+anchor&&row;
    });
    assert.equal(card.label.split("\n\n")[1],text);
    return card;
  }
  async function modify(markdown){
    // Wait for the actual Obsidian metadata event before checking an opt-out.
    await page.evaluate(async({note,markdown})=>{
      const {vault,metadataCache}=window.app;
      const file=vault.getFileByPath(note);
      let ref,timer;
      const parsed=new Promise((resolve,reject)=>{
        ref=metadataCache.on("changed",(changed,data)=>{if(changed===file&&data===markdown)resolve();});
        timer=setTimeout(()=>reject(new Error("Missing metadata change")),10000);
      });
      try{await vault.modify(file,markdown);await parsed;}
      finally{metadataCache.offref(ref);clearTimeout(timer);}
    },{note,markdown});
  }
  const heading=await insert("#交接","# 交接\n上午开门。");
  const vaultButton=page.frameLocator(".mgc-view:visible iframe").getByRole("button",{name:"笔记库",exact:true});
  const followItem=page.locator(".menu-item:visible").filter({hasText:"未跟随 · 刷新或跟随选中笔记"});
  await modify(source("上午调整。\n123123123\n\n- [x] 已分类\n- [ ] 开门\n\n> [!example] 今日推荐\n> 欢迎。"));
  assert.equal((await query("excerpts")).cards[0].label,heading.label);
  await vaultButton.click();
  await followItem.click();
  const modal=page.locator(".modal:visible").filter({hasText:note+"#交接"});
  await modal.getByRole("combobox").selectOption("excerpt");
  await modal.getByRole("button",{name:"仅刷新一次",exact:true}).click();
  const once=await waitFor(async()=>{
    const row=(await query("excerpts")).cards[0];
    return row.label.includes("123123123")&&row;
  });
  assert(once.label.includes("- [x] 已分类\n- [ ] 开门")&&once.label.includes("> [!example] 今日推荐\n> 欢迎。"));
  await modify(source("重新开门。"));
  await page.waitForTimeout(500);
  assert.equal((await query("excerpts")).cards[0].label,once.label);
  await vaultButton.click();
  await followItem.click();
  assert((await modal.innerText()).includes(note+"#交接"));
  await modal.getByRole("combobox").selectOption("excerpt");
  await modal.getByRole("button",{name:"跟随摘录",exact:true}).click();
  await page.locator(".notice").filter({hasText:"已开始跟随"}).waitFor();
  await vaultButton.click();
  await page.locator(".menu-item:visible").filter({hasText:"正在跟随摘录（仅本标签）"}).waitFor();
  await page.keyboard.press("Escape");
  console.log("An existing snapshot showed status, refreshed tasks and callouts once, then opted into live updates");
  await modify(source("中午开门。"));
  const updated=heading.label.replace("上午开门。","中午开门。");
  await waitFor(async()=>(await query("excerpts")).cards[0]?.label===updated);
  assert(await command("toggle-note-excerpt"));
  await page.locator(".notice").filter({hasText:"已停止跟随原文"}).waitFor();
  await modify(source("下午开门。"));
  const block=await insert("#^shelf","检查第二排书架。");
  assert(await command("save-board"));
  const saved=await waitFor(async()=>{
    const data=await read(path).catch(()=>undefined);
    return data?.document.objects[block.id]&&data.document;
  });
  assert.equal(saved.objects[heading.id].label,updated);
  assert.equal(saved.objects[block.id].label,block.label);
  console.log("Note aliases, heading and block excerpts, opt-in updates and opt-out persisted");

  assert(await command("board-outgoing"));
  await suggestion(note+"#交接").waitFor();
  await suggestion(note+"#^shelf").click();
  await page.waitForFunction(note=>window.app.workspace.getActiveFile()?.path===note,note);
  const links=page.locator(".workspace-leaf.mod-active .mgc-backlinks button");
  await links.filter({hasText:"对象 2/2"}).waitFor();
  await page.locator('.workspace-leaf.mod-active .mgc-backlinks button[title$="#^'+heading.id+'"]').click();
  await checkSelection(heading.id);
  assert.equal((await query("excerpts")).cards[0].label,updated);
  console.log("Outgoing section links opened the note and per-object backlinks reopened the saved card");
}

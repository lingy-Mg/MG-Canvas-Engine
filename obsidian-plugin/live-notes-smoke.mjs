import assert from "node:assert/strict";
import {blankBoard} from "../platform/project-format.ts";

// Test only via the disposable vault in smoke.mjs. Check the saved files as
// well as the live frame, including an edit while the board has no open view.
export async function checkLiveNotes({page,command,waitFor,read}){
  const board="值班安排.mgcanvas",note="实时值班.md",moved="实时值班调整.md";
  const source=text=>["# 安排","**"+text+"**","","- [ ] 灯光","- [x] 门禁","","# 仅供内部","不要复制这一部分。"].join("\n");
  const handWritten={id:"standalone",kind:"shape",at:{x:1200,y:0},content:{kind:"sticky"},label:"![[实时值班]]"};
  const raw=JSON.stringify({...JSON.parse(new TextDecoder().decode(blankBoard("值班安排"))),objects:[handWritten]});
  await page.evaluate(async({board,note,md,raw})=>{
    const {vault,workspace}=window.app;
    await vault.create(note,md);
    await workspace.getLeaf("tab").openFile(await vault.create(board,raw));
  },{board,note,md:source("今天上午"),raw});
  const ready=()=>page.waitForFunction(({board,note})=>{
    const {workspace,vault,metadataCache}=window.app;
    return workspace.getActiveFile()?.path===board&&workspace.activeLeaf.view.session?.frame.loaded&&
      metadataCache.getFileCache(vault.getFileByPath(note))?.headings?.length===2;
  },{board,note});
  const query=id=>page.evaluate(id=>window.app.workspace.activeLeaf.view.session.frame.query(
    {action:"excerpts",ids:id?[id]:undefined}),id);
  const record=()=>page.evaluate(board=>window.app.loadLocalStorage("map-it-out:follow:"+board),board);
  const update=(text,path=note)=>page.evaluate(async({md,path})=>{
    const {vault}=window.app;
    await vault.modify(vault.getFileByPath(path),md);
  },{md:source(text),path});
  await ready();
  const insert=async()=>{
    assert(await command("insert-live-note"));
    await page.locator('.prompt-input[placeholder*="要实时嵌入"]').fill(note);
    await page.locator(".suggestion-item:visible").filter({hasText:note}).click();
    await page.locator(".suggestion-item:visible").filter({hasText:"#安排"}).click();
    return page.locator(".modal:visible").filter({hasText:"插入实时笔记"});
  };
  const cancel=await insert();
  await cancel.getByRole("button",{name:"取消",exact:true}).click();
  assert.equal((await query()).cards.length,0);
  assert.equal(await record(),null);
  const modal=await insert();
  assert((await modal.innerText()).includes(note+"#安排"));
  await modal.getByRole("combobox").selectOption("full");
  await modal.getByRole("button",{name:"跟随全文",exact:true}).click();
  const row=await waitFor(async()=>(await query()).cards?.[0]);
  const id=row.id;
  assert(row.label.includes("**今天上午**")&&row.label.includes("- [x] 门禁")&&!row.label.includes("不要复制"));
  const local=await waitFor(async()=>(await record())?.[0]);
  assert.equal(local.mode,"full");
  assert(!JSON.stringify(local).includes("今天上午"));
  const matches=text=>waitFor(async()=>{
    const label=(await query(id)).cards?.[0]?.label;
    return label?.includes(text)&&label;
  });
  const saved=text=>waitFor(async()=>{
    const project=await read(board).catch(()=>undefined);
    return project?.document.objects[id]?.label?.includes(text);
  });
  await update("中午");
  await update("下午");
  await matches("**下午**");
  await saved("**下午**");
  await page.evaluate(async()=>{
    const leaf=window.app.workspace.activeLeaf;
    await leaf.view.save();
    await leaf.detach();
  });
  await page.waitForFunction(board=>!window.app.workspace.getLeavesOfType("mgcanvas-board")
    .some(leaf=>leaf.view.file?.path===board),board);
  await update("关板后改为明早");
  await page.evaluate(async board=>{
    const {workspace,vault}=window.app;
    await workspace.getLeaf("tab").openFile(vault.getFileByPath(board));
  },board);
  await ready();
  const refreshed=await matches("关板后改为明早");
  assert(!refreshed.includes("不要复制"));
  await saved("关板后改为明早");
  await update("标题消失时不应扩展到全文");
  await page.evaluate(async note=>{
    const {vault}=window.app;
    await vault.modify(vault.getFileByPath(note),"# 已撤下\n标题以外的内容不可写入卡片。");
  },note);
  await page.locator(".notice").filter({hasText:"未找到对应的标题或块"}).first().waitFor();
  assert(!(await query(id)).cards[0].label.includes("标题以外"));
  await update("恢复原来的标题");
  await matches("恢复原来的标题");
  await page.evaluate(async({note,moved})=>{
    const {vault}=window.app;
    await vault.rename(vault.getFileByPath(note),moved);
  },{note,moved});
  await matches(moved+"#安排");
  await waitFor(async()=>(await record())?.[0]?.path===moved);
  await update("重命名后继续",moved);
  await matches("重命名后继续");
  await saved("重命名后继续");
  assert(await command("manage-live-notes"));
  const list=page.locator(".modal:visible").filter({hasText:"管理实时笔记"});
  assert((await list.innerText()).includes(moved));
  await list.getByRole("button",{name:"停止跟随",exact:true}).click();
  assert.equal(await record(),null);
  await update("已停止",moved);
  await page.waitForTimeout(500);
  assert((await query(id)).cards[0].label.includes("重命名后继续"));
  console.log("Live note headings retained Markdown, followed saves and renames, caught up on reopen and stopped locally");

  // A link in an existing file is inert until the user chooses a source.
  assert.equal((await query(handWritten.id)).cards[0].label,handWritten.label);
  await page.evaluate(id=>window.app.workspace.activeLeaf.view.session.frame.focusObject(id),handWritten.id);
  await waitFor(async()=>(await query()).cards[0]?.id===handWritten.id);
  assert(await command("toggle-note-excerpt"));
  const follow=page.locator(".modal:visible").filter({hasText:"刷新或跟随笔记"});
  assert((await follow.innerText()).includes(moved));
  await follow.getByRole("combobox").selectOption("full");
  await follow.getByRole("button",{name:"跟随全文",exact:true}).click();
  await waitFor(async()=>(await record())?.[0]?.path===moved);
  await update("整篇都更新",moved);
  const full=await waitFor(async()=>{
    const card=(await query(handWritten.id)).cards[0];
    return card?.label.includes("整篇都更新")&&card;
  });
  assert(full.label.includes("# 仅供内部"));
  await page.evaluate(async path=>{
    const {vault}=window.app;
    await vault.delete(vault.getFileByPath(path));
    await vault.create(path,"同名替代笔记");
  },moved);
  await waitFor(async()=>!(await record()));
  await page.waitForTimeout(500);
  assert.equal((await query(handWritten.id)).cards[0].label,full.label);
  console.log("Standalone Wiki embed only followed the confirmed note and ignored a replacement at the same path");

  // A board may store only the confirmed child block. Test the real index,
  // a sibling in the same file, and a child edit with the board closed.
  const child="余书去向.md",parent="换书规则.md";
  const rule=["---","负责人: 示例","---","# 一枚书签，换一本书","**10:30** 开门","%%不要分享%%",
    "","- [x] 备好书签","","> [!example] 今日推荐","> 车票当书签","","## 闭市后",
    "![[余书去向#^shelf]]","","![[余书去向#清单]]"].join("\n");
  const childText=color=>"**16:30** "+color+"周转箱。 ^shelf\n\n## 清单\n内部清点表";
  const edit=async(path,text)=>page.evaluate(async({path,text})=>{
    const {vault}=window.app;
    await vault.modify(vault.getFileByPath(path),text);
  },{path,text});
  await page.evaluate(async({child,parent,rule,text})=>{
    const {vault}=window.app;
    await vault.create(child,text);
    await vault.create(parent,rule);
  },{child,parent,rule,text:childText("蓝色")});
  await page.waitForFunction(({child,parent})=>{
    const {vault,metadataCache}=window.app;
    return metadataCache.getFileCache(vault.getFileByPath(child))?.blocks?.shelf&&
      metadataCache.getFileCache(vault.getFileByPath(parent))?.embeds?.length===2;
  },{child,parent});
  assert(await command("insert-live-note"));
  await page.locator('.prompt-input[placeholder*="要实时嵌入"]').fill(parent);
  await page.locator(".suggestion-item:visible").filter({hasText:parent}).click();
  await page.locator(".suggestion-item:visible").filter({hasText:"整篇笔记"}).click();
  assert.equal(await modal.getByRole("combobox").inputValue(),"body");
  const embeds=modal.locator(".mgc-follow-embeds");
  assert((await embeds.innerText()).includes(child+"#^shelf"));
  await embeds.locator(".setting-item").filter({hasText:"#清单"}).locator(".checkbox-container").click();
  await modal.getByRole("button",{name:"跟随正文",exact:true}).click();
  const body=await waitFor(async()=>(await record())?.find(row=>row.mode==="body"));
  assert.deepEqual(body.targets,[{path:child,subpath:"#^shelf"}]);
  const verify=async(color,extra="")=>{
    const value=await waitFor(async()=>{
      const label=(await query(body.id)).cards[0]?.label;
      return label?.includes("> **16:30** "+color)&&label.includes(extra)&&label;
    });
    for(const part of ["# 一枚书签，换一本书","**10:30**","- [x] 备好书签","> [!example] 今日推荐","![[余书去向#清单]]"])
      assert(value.includes(part),part);
    assert(!/负责人|不要分享|内部清点表|\^shelf|同名替代笔记/.test(value));
    await waitFor(async()=>(await read(board).catch(()=>undefined))?.document.objects[body.id]?.label===value);
    return value;
  };
  await verify("蓝色");
  await edit(child,childText("橙色"));
  await verify("橙色");
  await page.evaluate(async()=>{
    const leaf=window.app.workspace.activeLeaf;
    await leaf.view.save();
    await leaf.detach();
  });
  await edit(child,childText("红色"));
  await page.evaluate(async board=>{
    const {workspace,vault}=window.app;
    await workspace.getLeaf("tab").openFile(vault.getFileByPath(board));
  },board);
  await page.waitForFunction(board=>window.app.workspace.getActiveFile()?.path===board&&
    window.app.workspace.activeLeaf.view.session?.frame.loaded,board);
  await verify("红色");
  await edit(parent,rule+"\n\n新增链接 ![[实时值班调整]]");
  const after=await verify("红色","新增链接");
  await page.evaluate(async child=>{
    const {vault}=window.app;
    await vault.delete(vault.getFileByPath(child));
    await vault.create(child,"同名替代笔记 ^shelf");
  },child);
  await waitFor(async()=>!(await record()));
  await page.waitForTimeout(500);
  assert.equal((await query(body.id)).cards[0].label,after);
  console.log("Note body followed only the selected block across edits and reopen, ignored new links and stopped on replacement");
}

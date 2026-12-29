import {test} from "node:test";
import assert from "node:assert/strict";
import type {BoardObject} from "../core/document.ts";
import {WorkspaceUI} from "../app/react/workspace-ui.ts";
import {quickSettingsFor,recoverySettings,settingsFor,visibleSettings} from "../app/settings-catalog.ts";
import {liteCommand,liteDock,liteMenu,modeKey,professionalObject,readMode,rememberMode} from "../app/workspace-mode.ts";

test("workspace preference defaults to Lite and does not follow another live window",t=>{
  const data=new Map<string,string>([["mg-canvas:desktop-layout","custom"]]);
  t.after(()=>{Reflect.deleteProperty(globalThis,"window");});
  Object.assign(globalThis,{window:{localStorage:{
    getItem:(key:string)=>data.get(key)??null,setItem:(key:string,value:string)=>data.set(key,value),
  }}});
  assert.equal(readMode(),"lite");
  assert.equal(data.has(modeKey),false);
  const open=new WorkspaceUI();
  assert.ok(rememberMode("pro"));
  assert.equal(new WorkspaceUI().mode.read(),"pro");
  assert.ok(open.lite());
  assert.equal(data.get("mg-canvas:desktop-layout"),"custom");
  data.set(modeKey,"unknown");
  assert.equal(readMode(),"lite");
  Object.defineProperty(window,"localStorage",{get(){throw new Error("blocked");}});
  assert.equal(readMode(),"lite");
  assert.equal(rememberMode("pro"),false);
});

test("the Lite rail and the stock desktop and web rails start without labels or keycaps",t=>{
  Object.assign(globalThis,{__DESKTOP_LAYOUT__:true});
  t.after(()=>{Reflect.deleteProperty(globalThis,"__DESKTOP_LAYOUT__");});
  assert(liteDock.hidden.includes("labels")&&liteDock.hidden.includes("keys"));
  for(const platform of ["web","offline","desktop"] as const){
    const ui=new WorkspaceUI(platform);
    assert.equal(ui.desktop,platform!=="web");
    assert.deepEqual(ui.dockPreferences.read().hidden,["labels","keys"]);
  }
});

test("commands from the toolbar, custom shortcuts and overflow use the same mode",()=>{
  const ui=new WorkspaceUI(),actions:string[]=[];
  assert.deepEqual(liteDock.order,["sticky","shapes","connect","mind","ink"]);
  const basic=["tool-select",...liteDock.order.map(k=>"tool-"+k),"tool-image","save","project-export-png","redo"];
  const advanced=["tool-table","place-table","tool-calendar","tool-calculator","tool-tier","tool-timer","tool-gantt","tool-stickers","place-task-gantt","tool-document",
    "tool-path","tool-section","tool-interactions","tool-unknown","convert-markdown","import-markdown","add-section",
    "mind-add-time","toggle-layers","shortcut-settings","path-edit","wrap-section"];
  for(const key of [...basic,...advanced]){
    ui.on(key,"click",()=>actions.push(key));
    ui.dispatch(key,"click",new Event("click"));
  }
  assert.deepEqual(actions,basic);
  assert.ok(advanced.every(id=>!liteCommand(id)));
  ui.mode.set("pro");
  for(const key of advanced)ui.dispatch(key,"click",new Event("click"));
  assert.deepEqual(actions,[...basic,...advanced]);
});

test("nested menus omit advanced creation and never cut an object that cannot be pasted",()=>{
  const hierarchy=["topic-parent","topic-indent","topic-outdent"];
  assert.deepEqual(liteMenu(hierarchy.map(key=>({key}))).map(item=>item.key),hierarchy);
  const entries=[{key:"start",separator:true},{key:"copy",quick:"copy" as const},{key:"cut",quick:"cut" as const},
    {key:"sub",children:[{key:"duplicate"},{key:"board-program"}]},{key:"sep",separator:true},
    {key:"more",children:[{key:"wrap-section"},{key:"save-component"}]}];
  assert.deepEqual(liteMenu(entries).map(item=>item.key),["copy","cut","duplicate"]);
  assert.deepEqual(liteMenu(entries,true).map(item=>item.key),["copy"]);
  for(const kind of ["table","gantt","calendar","section","path","attachment"])
    assert.ok(professionalObject({kind} as BoardObject));
  assert.ok(professionalObject({kind:"shape",content:{kind:"markdown"}} as BoardObject));
  assert.ok(professionalObject({kind:"shape",interaction:{kind:"button"}} as BoardObject));
  for(const kind of ["mindmap","shape","image","ink","connector","text"])
    assert.equal(professionalObject({kind} as BoardObject),false);
});

test("Lite keeps Windows pin commands on the board and inside the selection output menu",()=>{
  const output={key:"export-selection",children:[{key:"copy-selection-png"},{key:"export-selection-svg"},{key:"pin-selection"}]};
  assert.deepEqual(liteMenu([{key:"desktop-pins"}]),[{key:"desktop-pins"}]);
  assert.deepEqual(liteMenu([output],true)[0].children?.map(item=>item.key),["copy-selection-png","pin-selection"]);
});

test("Pro opens the complete catalog by category while Lite file recovery exposes only drafts",()=>{
  const base=["appearance","canvas","interaction","selection","creation"];
  for(const surface of ["windows","offline","native","web","android"] as const){
    const pages=settingsFor(surface),windows=surface==="windows";
    assert.deepEqual(pages.map(page=>page.id),windows?[...base,"project","save","share"]:surface==="android"?[...base,"share"]:base);
    const ids=pages.flatMap(page=>[...visibleSettings(pages,page.id,"").items]);
    assert.equal(ids.length,windows?45:surface==="android"?32:30);
    assert.equal(ids.includes("desktopDock"),windows);
    assert.equal(ids.includes("attachmentMode"),windows);
    assert.deepEqual([...visibleSettings(pages,"interaction","画布音效").items],["sounds"]);
    assert.equal(new Set(ids).size,ids.length);
    assert.deepEqual([...visibleSettings(pages,"appearance","原型设计").items],["programming"]);
    const recovery=recoverySettings(pages);
    assert.deepEqual([...visibleSettings(recovery,"save","").items],windows?["drafts"]:[]);
  }
});

test("Mac exposes sharing in Lite and Pro, including the default name and management search",()=>{
  const ui=new WorkspaceUI("mac");
  assert.ok(ui.mac&&ui.projectFiles&&!ui.windows);
  assert.equal(liteCommand("desktop-share"),true);
  assert.equal(liteCommand("board-find"),true);
  const pages=settingsFor("mac");
  assert.deepEqual([...visibleSettings(pages,"share","").items],["name"]);
  assert.deepEqual([...visibleSettings(pages,undefined,"管理共享").items],["name"]);
  assert.deepEqual([...visibleSettings(pages,undefined,"默认名称").pages],["share"]);
  for(const surface of ["offline","native","web"] as const)
    assert.equal(settingsFor(surface).some(page=>page.id==="share"),false);
});

test("Mac provides login prewarming and Quick Look without Windows shell options",()=>{
  const pages=settingsFor("mac");
  assert.deepEqual([...visibleSettings(settingsFor("windows"),undefined,"托盘").items],["prewarm","startAtLogin"]);
  const fields=(query:string)=>[...visibleSettings(pages,undefined,query).items];
  assert.deepEqual(fields("快速启动"),["prewarm"]);
  assert.deepEqual(fields("登录项"),["startAtLogin"]);
  assert.deepEqual(fields("Quick Look"),["thumbnails"]);
  assert.deepEqual(fields("访达"),["thumbnails"]);
  assert.deepEqual([...visibleSettings(settingsFor("windows"),undefined,"Quick Look").items],[]);
  assert.deepEqual(fields("工程文件图标"),[]);
  assert.deepEqual(fields("桌面嵌入"),[]);
  assert.deepEqual(fields("托盘"),[]);
  for(const id of ["prewarm","startAtLogin","thumbnails","desktopDock"])
    assert.ok(!quickSettingsFor("mac").some(g=>g.items.some(item=>item.id===id)));
});

import {test} from "node:test";
import assert from "node:assert/strict";
import type {BoardObject} from "../core/document.ts";
import {WorkspaceUI} from "../app/react/workspace-ui.ts";
import {commonSettings,settingsFor,visibleSettings} from "../app/settings-catalog.ts";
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

test("commands from the toolbar, custom shortcuts and overflow use the same mode",()=>{
  const ui=new WorkspaceUI(),actions:string[]=[];
  assert.deepEqual(liteDock.order,["sticky","shapes","connect","mind","ink"]);
  const basic=["tool-select",...liteDock.order.map(k=>"tool-"+k),"tool-image","save","project-export-png","redo"];
  const advanced=["tool-table","place-table","tool-calendar","tool-gantt","place-task-gantt","tool-document",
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

test("common settings reuse the full searchable catalog and isolate recovery in Lite",()=>{
  const all=settingsFor("windows"),pages=commonSettings(all);
  assert.deepEqual(pages.map(page=>page.id),["canvas","creation","project","system"]);
  const ids=pages.flatMap(page=>[...visibleSettings(pages,page.id,"").items]);
  assert.equal(new Set(ids).size,17);
  for(const setting of ["theme","language","drafts","dock","programming","name"] as const)
    assert.equal(ids.includes(setting),false);
  assert.deepEqual([...visibleSettings(all,"canvas","可编程控件").items],["programming"]);
  assert.equal(all.flatMap(p=>p.groups.flatMap(g=>g.items)).length,34);
  const recovery=commonSettings(all,true);
  assert.deepEqual([...visibleSettings(recovery,"save","").items],["drafts"]);
  for(const surface of ["native","web","android"] as const)
    assert.deepEqual(commonSettings(settingsFor(surface)).map(page=>page.id),["canvas","creation"]);
});

import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {workbenchHost,type WorkbenchSource} from "../app/interaction-host.ts";
import {ViewState} from "../app/react/workspace-ui.ts";
import {decodeProject} from "../platform/project.ts";
import {EditorSession} from "../session/editor.ts";
import type {CellRange} from "../features/table.ts";

function fixture(){
  const doc=decodeProject(readFileSync("docs/fixtures/Interaction-Tasks.mgcanvas","utf8")).document;
  const editor=new EditorSession(doc,{zoom:1,offset:{x:0,y:0}}),events:string[]=[];
  let range:CellRange|undefined;
  const source:WorkbenchSource={
    editor,canvas:{} as HTMLCanvasElement,signal:new AbortController().signal,desktop:false,sharing:false,
    workspaceMode:new ViewState<"lite"|"pro">("pro"),componentDock:{dock:"bottom",page:"assets",pinned:false},
    ready:()=>true,covered:()=>false,showGantt:()=>{},nativeFaces:()=>{},animation:()=>{},componentMenu:()=>{},
    tables:{table:{id:"report"},startEdit:()=>events.push("table"),get range(){return range;},select(next){range=next;}},
    ui:{control:id=>({read:()=>({disabled:id==="undo",hidden:id==="mind-add-time"})}),dispatch:id=>events.push(id)},
    hit:()=>undefined,mask:()=>{},outlineEditor:{active:false,open:()=>events.push("outline"),find:()=>events.push("find"),query:s=>events.push(s)},
    focusOutlineTopic:()=>true,selectedTopic:()=>undefined,editCaption:item=>events.push("edit "+item.id),native:tx=>tx,notify:()=>{},locate:id=>events.push(id),
    blocked:()=>false,canExport:()=>true,command:name=>events.push(name),download:id=>events.push(id),
    shortcut:name=>events.push(name),text:()=>events.push("text")
  };
  return {editor,source,host:workbenchHost(source),events};
}
test("deferred host only forwards named, available workbench requests",()=>{
  const {host,events,source}=fixture();
  for(const action of ["desktop-open","desktop-save-as","mind-export-svg","desktop-share","window-close","cut","undo","attachment","mind-add-time"])
    assert.equal(host.request(action),false,action);
  assert.deepEqual(events,[]);
  source.desktop=true;
  assert.ok(host.request("mind-export-svg"));
  source.canExport=()=>false;
  assert.equal(host.request("mind-export-pdf"),false);
  assert.ok(host.request("tool-text"));
  assert.ok(host.request("copy"));
  assert.ok(host.request("ink-pen"));
  assert.ok(host.request("ink-swatch-e34935"));
  assert.equal(host.request("ink-swatch-deadbe"),false);
  assert.ok(host.request("tool-element-notes"));
  source.blocked=()=>true;
  assert.equal(host.request("save"),false);
  assert.deepEqual(events,["mind-export-svg","text","copy","ink-pen","ink-swatch-e34935","tool-element-notes"]);
});
test("host locates the right table and adds a timeline point using a normal edit",()=>{
  const {host,editor}=fixture();
  const range={anchor:{row:0,col:0},focus:{row:0,col:1}};
  host.locate({id:"other"},range);
  assert.equal(host.selection("report"),undefined);
  host.locate({id:"report"},range);
  assert.deepEqual(host.selection("report"),range);
  assert.equal(host.selection("other"),undefined);
  const before=editor.doc;
  assert.ok(host.child({id:"project",topicId:"root"},"评审","2026-06-18","2026-06-19"));
  const map=editor.doc.objects.project;
  assert.ok(map.kind==="mindmap"&&Object.values(map.topics).some(t=>t.text==="评审"&&t.date==="2026-06-18"&&t.endDate==="2026-06-19"));
  editor.undo();assert.equal(editor.doc,before);
});

test("workbench preview rejects selection changes even with no history revision",()=>{
  const {host,editor,source,events}=fixture();
  assert.equal(host.guard("save"),undefined);
  assert.equal(host.request("duplicate"),false);
  editor.select("report");source.tables.select({anchor:{row:1,col:0},focus:{row:2,col:1}});
  const revision=editor.history.revision,cut=host.guard("cut")!;
  assert.match(cut.summary,/R2C1 → R3C2/);cut.check();
  assert.ok(host.request("edit"));assert.deepEqual(events,["table"]);
  source.tables.select({anchor:{row:0,col:0},focus:{row:2,col:1}});
  assert.throws(cut.check,/选区已变化/);
  const copy=host.guard("duplicate")!;
  editor.select("result");assert.throws(copy.check,/选区已变化/);
  assert.ok(host.request("duplicate"));
  editor.select("project");
  source.selectedTopic=()=>({mapId:"project",topicId:"acceptance"});
  const branch=host.guard("copy-markdown")!;
  source.selectedTopic=()=>undefined;assert.throws(branch.check,/选区已变化/);
  assert.equal(editor.history.revision,revision);
  assert.equal(host.request("convert-text"),false);
  host.outline({id:"project",topicId:"acceptance"},"交付");
  assert.deepEqual(events.slice(-4),["project","outline","find","交付"]);
});

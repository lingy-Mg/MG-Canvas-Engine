import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {assertDocument,type BoardDocument} from "../core/document.ts";
import {localToWorld,worldToScreen} from "../core/geometry.ts";
import {validGanttTasks,type GanttObject} from "../core/gantt.ts";
import {captureClipboard,decodeClipboard,encodeClipboard,pasteClipboard} from "../features/clipboard.ts";
import {deleteBoardSelection} from "../features/flow.ts";
import {resolveFlowEndpoint} from "../features/flow-ports.ts";
import {commitChart,ganttPlan,resolveDependencies} from "../features/gantt.ts";
import {cellAction,createGantt,type ChartAction} from "../features/gantt-chart.ts";
import {chartHit,chartLayout,previewSchedule} from "../features/gantt-geometry.ts";
import {AssetVault} from "../features/image-assets.ts";
import {encodeBoardMarkdown} from "../platform/board-markdown.ts";
import {ganttCsv,ganttSvg} from "../platform/gantt-export.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {encodeProjectArchive,readProjectArchive} from "../platform/project-archive.ts";
import {checkedHead} from "../platform/workspace-store.ts";
import {buildScene,hitTest} from "../scene/board.ts";
import {EditorSession} from "../session/editor.ts";
import {resizeObject} from "../session/resize.ts";

const sample=(name:string)=>decodeProject(readFileSync(new URL("../docs/fixtures/"+name+".mgcanvas",import.meta.url),"utf8")).document;
const doc=sample("Canvas-Gantt"),chart=doc.objects.schedule as GanttObject;
const camera={zoom:1.5,offset:{x:70,y:60}},vault=new AssetVault();
const current=(e:EditorSession)=>e.doc.objects.schedule as GanttObject;
const edit=(e:EditorSession,a:ChartAction)=>commitChart(e,current(e),e.generation,a);
const empty:BoardDocument={id:"board",schemaVersion:1,theme:"paper",assets:{},order:[],objects:{}};

test("large canvas charts cull offscreen rows without cutting crossing dependencies or changing exports",()=>{
  const n=1000;
  const tasks=Array.from({length:n},(_,i)=>({id:"t"+i,text:"第"+i+"项",date:i?"2026-12-24":"2026-12-10",
    ...(i===n-1?{predecessors:["t0"]}:{})}));
  const large={...chart,at:{x:0,y:0},height:152+n*38,tasks};
  const doc:BoardDocument={...empty,schemaVersion:13,order:["schedule"],objects:{schedule:large}};
  assertDocument(doc);
  const start=108+500*38,area={min:{x:0,y:start},max:{x:1000,y:start+400}};
  const group=buildScene(doc)[0],visible=group.gantt!(area,1);
  assert(visible.length<900);
  assert(visible.some(p=>p.kind==="text"&&p.text==="第505项"));
  assert(!visible.some(p=>p.kind==="text"&&p.text==="第0项"));
  assert(visible.some(p=>p.kind==="path"&&p.color==="#94a4ba"&&p.points[0].y<area.min.y&&p.points.at(-1)!.y>area.max.y));
  assert.equal(group.gantt!(area,1),visible);
  const small=group.gantt!({min:area.min,max:{x:1000,y:large.height}},.03);
  assert(!small.some(p=>p.kind==="text"&&p.text==="第505项"));
  assert(group.items.some(p=>p.kind==="text"&&p.text==="第0项"));
  assert(group.items.some(p=>p.kind==="text"&&p.text==="第999项"));
  const rotated=buildScene({...doc,objects:{schedule:{...large,rotation:.35}}})[0];
  assert(rotated.gantt!(area,1).some(p=>p.kind==="text"&&p.text==="第505项"));
  assert(rotated.items.some(p=>p.kind==="text"&&p.text==="第999项"));
});

test("canvas Gantt is a single selectable object with its own hierarchy, progress and attached endpoint",()=>{
  assert.equal(doc.schemaVersion,13);
  assert(!Object.values(doc.objects).some(o=>o.kind==="mindmap"));
  const scene=buildScene(doc),plan=ganttPlan(chart,"2026-12-20");
  assert.equal(hitTest(scene,{x:600,y:50},0),"schedule");
  assert.equal(hitTest(scene,{x:400,y:600},0),"schedule");
  assert.equal(plan.progress,39);assert.equal(plan.total,12);
  assert.equal(plan.byId.get("space")!.progress,24);
  assert.equal(plan.byId.get("space")!.summary,true);
  assert.equal(plan.byId.get("space")!.start,"2026-12-19");
  assert.match(ganttCsv(plan),/书架制作与进场/);assert.match(ganttSvg(plan),/冬日书房/);
  assert.match(encodeBoardMarkdown(doc,"冬日书房"),/图书上架与索引.*书架制作与进场、阅读灯安装/);
  const line=doc.objects.handoff;
  assert(line.kind==="connector");
  const before=resolveFlowEndpoint(doc,line.from)!;
  const editor=new EditorSession(doc,camera);editor.select(chart.id);
  assert(editor.moveSelection({x:18,y:21}));
  const after=resolveFlowEndpoint(editor.doc,line.from)!;
  assert.equal(after.x-before.x,18);assert.equal(after.y-before.y,21);
  assert.deepEqual(current(editor).tasks,chart.tasks);
  editor.undo();assert.deepEqual(editor.doc,doc);
  const resized=resizeObject(chart,"se",{x:90,y:100},false);
  assert(resized?.kind==="gantt");
  assert.equal(resized.width,1350);
});

test("Gantt gestures snap in chart coordinates at non-unit zoom, resize dates, cancel on pinch and undo once",()=>{
  for(const rotation of [0,Math.PI/2]){
    const item={...chart,rotation};
    const editor=new EditorSession({...doc,objects:{...doc.objects,schedule:item}},camera);
    const {axis,bars}=chartLayout(item),bar=bars[5]!;
    const point=(x:number)=>localToWorld({x,y:317},item);
    const from=point(bar.x+bar.width/2),hit=chartHit(item,from);
    assert(hit?.kind==="bar"&&hit.drag.mode==="move");
    const a=worldToScreen(from,camera),b=worldToScreen(point(bar.x+bar.width/2+axis.zoom*2),camera);
    const press=(type="mouse")=>editor.down(1,type,a,chart.id,false,false,{id:chart.id,range:hit.drag});
    press();editor.move(1,b);
    assert(editor.preview);assert.equal(current(editor).tasks[5].date,"2026-12-19");
    editor.pointerCancelled(1);assert(!editor.preview);assert.equal(editor.history.revision,0);
    press("touch");editor.move(1,b);editor.down(2,"touch",a,undefined,true);
    editor.up(2,a);editor.up(1,b);assert.equal(editor.history.revision,0);
    press();editor.up(1,b);
    assert.equal(current(editor).tasks[5].date,"2026-12-21");assert.equal(current(editor).tasks[5].endDate,"2026-12-27");
    assert.equal(editor.history.past.length,1);
    assert.equal(resolveDependencies(current(editor)).size,4);
    edit(editor,{kind:"resolve"});assert.equal(current(editor).tasks[13].date,"2027-01-05");
    editor.undo();assert.equal(current(editor).tasks[13].date,"2027-01-03");
    editor.undo();assert.deepEqual(current(editor),item);
    for(const [mode,x] of [["start",bar.x+2],["finish",bar.x+bar.width-2]] as const){
      const handle=chartHit(item,point(x));
      assert(handle?.kind==="bar"&&handle.drag.mode===mode);
      const next=previewSchedule(item,handle.drag,1);
      assert.equal(next.tasks[5].date,mode==="start"?"2026-12-20":"2026-12-19");
      assert.equal(next.tasks[5].endDate,mode==="start"?"2026-12-25":"2026-12-26");
    }
  }
});

test("drawing an interval uses both touched cells, even when starting near a boundary",()=>{
  const item={...createGantt({x:0,y:0}),height:228,tasks:[{id:"one",text:"任务"},{id:"two",text:"验收",date:"2026-12-22"}],
    range:["2026-12-10","2026-12-23"] as const};
  const {axis}=chartLayout(item);
  for(const [start,finish,days] of [[1.9,2.1,2],[2.1,1.9,2],[1.1,1.9,1]]){
    const e=new EditorSession({...empty,schemaVersion:13,order:[item.id],objects:{[item.id]:item}},camera);
    const point=(n:number)=>({x:464+n*axis.zoom,y:127}),from=point(start);
    const hit=chartHit(item,from);
    assert(hit?.kind==="bar"&&hit.drag.mode==="draw");
    e.down(1,"mouse",worldToScreen(from,camera),item.id,false,false,{id:item.id,range:hit.drag});
    e.up(1,worldToScreen(point(finish),camera));
    const task=(e.doc.objects[item.id] as GanttObject).tasks[0];
    assert.equal(task.date,"2026-12-11");
    assert.equal(task.endDate,days===1?"2026-12-11":"2026-12-12");
    assert.equal(e.history.past.length,1);
  }
});

test("chart editing, reordering and dependency cleanup are atomic, with guards for locks and replaced snapshots",()=>{
  const e=new EditorSession(doc,camera),update=(index:number,field:Parameters<typeof cellAction>[2],v:string)=>
    edit(e,cellAction(current(e),index,field,v));
  update(5,"text","书架制作与进场");assert.equal(e.history.revision,0);
  update(5,"owner","周末");update(5,"progress","70");update(5,"duration","1");
  assert.equal(current(e).tasks[5].endDate,"2026-12-19");
  assert.throws(()=>commitChart(e,chart,e.generation,{kind:"delete",id:"stock"}));
  assert.throws(()=>update(5,"progress","101"));
  edit(e,{kind:"complete",id:"space",complete:true});
  assert.equal(current(e).tasks[5].progress,100);
  e.undo();assert.equal(current(e).tasks[5].progress,70);
  edit(e,{kind:"reorder",id:"space",delta:1});
  assert.deepEqual(current(e).tasks.slice(-5).map(t=>t.id),["space","shelves","lights","stock","ready"]);
  e.undo();
  edit(e,{kind:"delete",id:"space"});
  assert.equal(current(e).tasks.find(t=>t.id==="training")?.predecessors,undefined);
  assert.equal(current(e).height,chart.height-5*38);
  e.undo();
  const child=edit(e,{kind:"save",id:"space",add:true,input:{text:"通电",owner:"",progress:0,predecessors:["lights"]}});
  assert.equal(current(e).tasks[9].id,child);
  assert.equal(current(e).tasks[9].parentId,"space");
  const before=e.doc;
  assert.throws(()=>edit(e,{kind:"save",id:"lights",input:{text:"灯",owner:"",progress:0,predecessors:[child]}}));
  assert.equal(e.doc,before);
  assert(e.setBoardLocks([chart.id],true));assert.equal(e.doc.schemaVersion,13);assertDocument(e.doc);
  assert.throws(()=>update(5,"owner","王明"));
  assert.deepEqual(decodeProject(encodeProject(e.doc,vault)).document,structuredClone(e.doc));
});

test("project v3, legacy JSON and ZIP round trip, mixed v5 groups and independent clipboard copies retain local IDs",async()=>{
  for(const encoding of ["legacy","editable"] as const)assert.deepEqual(decodeProject(encodeProject(doc,vault,{},encoding)).document,doc);
  assert.deepEqual((await readProjectArchive(await encodeProjectArchive(doc,vault))).document,doc);
  assert.equal(checkedHead({version:1,token:"token",camera,lineage:13}).lineage,13);
  const copy=decodeClipboard(encodeClipboard(captureClipboard(doc,[chart.id],vault)!))!;
  for(const start of [empty,sample("M5X-Flow-Groups")]){
    const e=new EditorSession(start,camera);
    assert(pasteClipboard(e,vault,copy));
    const cloned=e.doc.objects[e.selection!];assert(cloned.kind==="gantt"&&cloned.id!==chart.id);
    assert.equal(e.doc.schemaVersion,13);
    if(start.flowGroups)assert.equal(e.doc.flowGroups!.baseVersion,13);
    assert.deepEqual(cloned.tasks,chart.tasks);assertDocument(e.doc);
    commitChart(e,cloned,e.generation,cellAction(cloned,5,"progress","92"));
    assert.equal(chart.tasks[5].progress,35);
    assert(deleteBoardSelection(e));assert.equal(e.doc.schemaVersion,start.schemaVersion);
    e.undo();assert.equal(e.doc.schemaVersion,13);
    assert.equal((e.doc.objects[cloned.id] as GanttObject).tasks[5].progress,92);
  }
});

test("reject malformed dates, duplicate or detached tasks, invalid owners, cyclic dependencies and incompatible schemas",()=>{
  const task={id:"a",text:"甲"},b={id:"b",text:"乙",parentId:"a"};
  assert(validGanttTasks([task,b]));assert(validGanttTasks([]));
  for(const tasks of [[b],[task,task],[task,{...b,predecessors:["c"]}],
    [task,{id:"c",text:"丙"},b],[{...task,predecessors:["b"]},{...b,predecessors:["a"]}],
    ...[{progress:110},{progress:-1},{owner:" "},{progress:1.5},{date:"2026-02-29"},{endDate:"2027-01-01"},
      {date:"2026-01-02",endDate:"2026-01-01"},{text:" "},{childIds:[]}].map(fields=>[{...task,...fields}])]){
    assert(!validGanttTasks(tasks),JSON.stringify(tasks));
  }
  assert.throws(()=>assertDocument({...doc,schemaVersion:8}));
  assert.throws(()=>assertDocument({...empty,schemaVersion:13}));
  const item=createGantt({x:0,y:0},"2026-12-21"),hit=chartHit(item,{x:560,y:127});
  assert(hit?.kind==="bar");
  const moved=previewSchedule(item,hit.drag,2);
  assert.deepEqual(chartLayout(moved).axis,chartLayout(item).axis);
  const single={...item,height:190,tasks:[{id:"one",text:"任务"}]};
  const blank=chartHit(single,{x:600,y:127});
  assert(blank?.kind==="bar"&&blank.drag.mode==="draw");
  assert.equal(previewSchedule(single,blank.drag,0).tasks[0].date,previewSchedule(single,blank.drag,0).tasks[0].endDate);
});

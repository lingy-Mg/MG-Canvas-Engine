import test from "node:test";
import assert from "node:assert/strict";
import {assertDocument,type BoardDocument,type GanttObject as BoardView,type MindMap} from "../core/document.ts";
import {boardSource,canEditChart,chartFor,projectBoardChart} from "../features/board-gantt.ts";
import {newComponent} from "../features/components.ts";
import {connectFlow} from "../features/flow.ts";
import {cellAction,createBoardGantt,type ChartAction} from "../features/gantt-chart.ts";
import {chartHit,chartLayout} from "../features/gantt-geometry.ts";
import {commitChart,ganttPlan} from "../features/gantt.ts";
import {AssetVault} from "../features/image-assets.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {buildScene} from "../scene/board.ts";
import {EditorSession} from "../session/editor.ts";

const camera={zoom:1,offset:{x:0,y:0}};
function session(scoped=false){
  const view=createBoardGantt({x:0,y:0},"view");
  const plan:MindMap={kind:"mindmap",id:"plan",origin:{x:1600,y:50},layout:"right",rootId:"root",topics:{
    root:{id:"root",text:"书市",collapsed:true,childIds:["a","b"]},
    a:{id:"a",text:"布展",childIds:[],collapsed:false,date:"2026-12-20",endDate:"2026-12-22",task:{owner:"李",progress:25}},
    b:{id:"b",text:"验收",childIds:[],collapsed:false,date:"2026-12-23",task:{predecessors:["a"]}}
  }};
  const ticket=newComponent("task","ticket",{x:1800,y:400});
  const doc:BoardDocument={schemaVersion:9,id:"board",theme:"paper",assets:{},order:["plan","ticket","view"],objects:{
    plan,ticket:{...ticket,label:"开幕",interaction:{...ticket.interaction,task:{date:"2026-12-24",after:{id:"plan",topicId:"b"},gap:2}}},
    view:scoped?{...view,interaction:{...view.interaction,target:{id:"plan",topicId:"a"},field:"date"}}:view
  }};
  assertDocument(doc);
  return new EditorSession(doc,camera);
}
const view=(e:EditorSession)=>e.doc.objects.view as BoardView;
const map=(e:EditorSession)=>e.doc.objects.plan as MindMap;
const current=(e:EditorSession)=>chartFor(e,view(e));
const save=(e:EditorSession,action:ChartAction)=>commitChart(e,current(e),e.generation,action);

test("board and project charts use identical canvas cells, bars and handles without persisting derived rows",()=>{
  const e=session(),chart=current(e);
  assert.deepEqual(chart.tasks.map(t=>t.id),["plan/root","plan/a","plan/b","ticket/"]);
  assert.equal(chart.tasks[1].parentId,"plan/root");
  assert.equal(map(e).topics.root.collapsed,true);
  assert.equal(boardSource(chart)?.refs.get("plan/a")?.topicId,"a");
  assert.equal(ganttPlan(chart,"2026-12-21").conflicts,1);
  save(e,{kind:"resolve"});
  assert.equal(e.doc.objects.ticket.interaction?.task?.date,"2026-12-26");
  assert.equal(e.history.past.length,1);
  const equivalent={...current(e)};
  const bound=buildScene(e.doc).find(g=>g.id==="view")!;
  const native=buildScene({...e.doc,objects:{...e.doc.objects,view:equivalent}}).find(g=>g.id==="view")!;
  assert.deepEqual(bound.items,native.items);
  e.undo();assert.equal(e.doc.objects.ticket.interaction?.task?.date,"2026-12-24");
  save(e,cellAction(current(e),1,"owner","小林"));
  save(e,cellAction(current(e),1,"progress","45"));
  save(e,cellAction(current(e),3,"text","正式开幕"));
  save(e,cellAction(current(e),3,"duration","3"));
  assert.deepEqual(map(e).topics.a.task,{owner:"小林",progress:45});
  assert.equal(e.doc.objects.ticket.interaction?.task?.endDate,"2026-12-26");
  assert.equal(current(e).tasks[3].text,"正式开幕");
  const reopened=decodeProject(encodeProject(e.doc,new AssetVault())).document;
  assert.deepEqual(reopened.objects.view,view(e));
  assert.equal(reopened.objects.view.kind,"shape");
  assert(!("tasks" in reopened.objects.view));
  assert.deepEqual(current(new EditorSession(reopened,camera)).tasks,current(e).tasks);
});

test("dragging a board row previews, cancels and commits a single source edit; dragging never replaces the binding",()=>{
  const e=session(),original=view(e),chart=current(e),{axis,bars}=chartLayout(chart),bar=bars[1]!;
  const a={x:bar.x+bar.width/2,y:165},b={x:a.x+axis.zoom*2,y:a.y},hit=chartHit(chart,a);
  assert(hit?.kind==="bar"&&hit.drag.mode==="move");
  const drag=()=>{e.down(1,"mouse",a,"view",false,false,{id:"view",range:hit.drag});e.move(1,b);};
  drag();
  assert(e.preview);assert.equal(map(e).topics.a.date,"2026-12-20");
  e.pointerCancelled(1);assert.equal(e.history.past.length,0);
  drag();e.up(1,b);
  assert.equal(map(e).topics.a.date,"2026-12-22");assert.equal(map(e).topics.a.endDate,"2026-12-24");
  assert.deepEqual(view(e),original);
  assert.equal(e.history.past.length,1);
  e.undo();assert.equal(map(e).topics.a.date,"2026-12-20");
});

test("row locks, hidden objects and stale forms are respected in both placed and temporary board views",()=>{
  const e=session(),chart=current(e);
  e.setLayerLocks(["plan"],true);
  assert(!canEditChart(e,chart,"plan/a"));assert(canEditChart(e,chart,"ticket/"));
  assert.throws(()=>save(e,{kind:"complete",id:"plan/a",complete:true}),/锁定/);
  e.setLayerLocks(["plan"],false);
  e.setLayerVisibility(["ticket"],false);
  assert.equal(current(e).tasks.length,3);
  const temporary=projectBoardChart(e.doc,e.hiddenIds);
  commitChart(e,temporary,e.generation,{kind:"complete",id:"plan/root",complete:true});
  assert(map(e).topics.a.completed&&map(e).topics.b.completed);
  assert.equal(e.doc.order.length,3);
  assert.throws(()=>commitChart(e,temporary,e.generation,{kind:"complete",id:"plan/a",complete:false}),/已更新/);
  e.undo();assert(!map(e).topics.a.completed);
});

test("deleting either a collapsed topic or an independent task through a chart follows the connector preference",()=>{
  for(const id of ["plan/a","ticket/"]){
    const e=session(),line=connectFlow(e,{kind:"anchor",objectId:"plan",topicId:"a",portId:"east"},
      {kind:"anchor",objectId:"ticket",portId:"west"})!;
    const before=e.doc;
    save(e,{kind:"delete",id});assert(!e.doc.objects[line.id]);
    e.undo();assert.strictEqual(e.doc,before);
    e.deleteConnectedLines=false;
    save(e,{kind:"delete",id});
    const kept=e.doc.objects[line.id];assert(kept.kind==="connector");
    assert.equal(kept.from.kind,id==="plan/a"?"free":"anchor");
    assert.equal(kept.to.kind,id==="ticket/"?"free":"anchor");
    e.undo();assert.strictEqual(e.doc,before);
  }
});

test("adding a task in a scoped chart preserves its scope, adjusts height and undoes the source and binding together",()=>{
  const e=session(true),original=view(e);
  assert.equal(current(e).tasks.length,1);
  const key=save(e,cellAction(current(e),1,"add","印刷"));
  const ref=boardSource(current(e))!.refs.get(key)!;
  assert.deepEqual(current(e).tasks.map(t=>t.text),["布展","印刷"]);
  assert.equal(e.doc.objects[ref.id].interaction?.kind,"task");
  assert.equal(view(e).height,Math.round(original.height*6/5));
  assert.deepEqual(view(e).interaction.target,original.interaction.target);
  save(e,{kind:"delete",id:key});assert(!e.doc.objects[ref.id]);
  e.undo();assert(e.doc.objects[ref.id]);
  e.undo();assert.deepEqual(view(e),original);assert(!e.doc.objects[ref.id]);
  const sub=save(e,{kind:"save",id:"plan/a",add:true,input:{text:"海报",owner:"李",progress:10,predecessors:[]}});
  assert.equal(current(e).tasks.find(t=>t.id===sub)!.parentId,"plan/a");
  assert.equal(map(e).topics.a.childIds.length,1);
  e.undo();assert.equal(map(e).topics.a.childIds.length,0);
});

test("a pinned topic does not pull in unrelated descendants when a user adds a subtask",()=>{
  const e=session(),original=view(e);
  const pinned={...original,interaction:{...original.interaction,aliases:{pinned:{id:"plan",topicId:"root"}}}};
  assert(e.commitEdit({label:"限定范围",patches:[{op:"putObject",value:pinned}]},e.generation));
  assert.deepEqual(current(e).tasks.map(t=>t.text),["书市"]);
  save(e,{kind:"save",id:"plan/root",add:true,input:{text:"印刷",owner:"",progress:0,predecessors:[]}});
  assert.deepEqual(current(e).tasks.map(t=>t.text),["书市","印刷"]);
  assert.equal(map(e).topics.root.childIds.length,3);
  e.undo();assert.deepEqual(view(e),pinned);
});

test("a linked task respects source read-only mode and dependency edits cannot introduce a cross-object cycle",()=>{
  const e=session(),ticket=e.doc.objects.ticket;
  const cycle={kind:"save",id:"plan/a",input:{text:"布展",progress:25,owner:"李",predecessors:["ticket/"]}} as const;
  assert.throws(()=>save(e,cycle),/循环/);
  assert.equal(e.history.past.length,0);
  assert(ticket.kind==="shape"&&ticket.interaction);
  const locked={...ticket,interaction:{...ticket.interaction,settings:{readOnly:true}}} as const;
  assert(e.commitEdit({label:"只读",patches:[{op:"putObject",value:locked}]},e.generation));
  assert(!canEditChart(e,current(e),"ticket/"));
  assert.throws(()=>save(e,{kind:"resolve"}),/锁定/);
  assert.equal(e.doc.objects.ticket.interaction?.task?.date,"2026-12-24");
});

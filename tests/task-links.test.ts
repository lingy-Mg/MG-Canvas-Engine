import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {EditorSession} from "../session/editor.ts";
import {dispatch} from "../core/history.ts";
import {assertDocument,type BoardDocument,type BoardObject} from "../core/document.ts";
import {taskValue,memberOf,taskGroups} from "../core/task-links.ts";
import {AssetVault} from "../features/image-assets.ts";
import {captureClipboard,pasteClipboard} from "../features/clipboard.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {encodeProjectArchive,readProjectArchive} from "../platform/project-archive.ts";
import {setTopicCompletion} from "../features/mindmap.ts";
import {calendarLayout} from "../scene/calendar-layout.ts";
import {createBoardGantt} from "../features/gantt-chart.ts";
import {scheduleRows} from "../features/task-view.ts";
import {LayerSearch} from "../app/layer-search.ts";
import {TaskOverlayIndex} from "../app/task-overlay-index.ts";
import {appointments,searchCalendar} from "../features/calendar-notes.ts";
import {taskTree,taskTrail} from "../features/task-finder.ts";
import {transactionFor,lookup} from "../features/interaction-edits.ts";
import {readField} from "../features/interaction-values.ts";
import {commitChart,ganttPlan} from "../features/gantt.ts";
import {bindTask,linkedPoints,atDay,detachTask,reviseTask,requireTask} from "../features/task-linking.ts";

const sample=decodeProject(readFileSync(new URL("../docs/fixtures/Task-Links.mgcanvas",import.meta.url),"utf8")).document;
const e=()=>new EditorSession(sample,{zoom:1,offset:{x:0,y:0}});
const map={id:"plan",key:"design"},chart={id:"schedule",key:"design"},flow={id:"design",key:"node"};
const item=(ed:EditorSession,id:string)=>ed.doc.objects[id];
const group=(doc:BoardDocument)=>linkedPoints(doc,map);
const calendar=group(sample).find(r=>r.id==="month")!;
const state=(doc:BoardDocument)=>group(doc).map(p=>requireTask(doc.objects[p.id],p.key));
const vault=new AssetVault();
function replace(doc:BoardDocument,value:BoardObject){return {...doc,objects:{...doc.objects,[value.id]:value}};}

test("task overlay retains its lists for edits, then follows link membership, paint order, undo and board switches",()=>{
  const ed=e(),index=new TaskOverlayIndex();
  let before=ed.doc;
  ed.listen(change=>{
    if(before===ed.doc)return;
    index.changed(before,ed.doc,change);
    before=ed.doc;
  });
  const current=()=>{
    const doc=ed.doc,entries=index.read(doc);
    assert.deepEqual(entries.linked,doc.order.filter(id=>doc.objects[id].taskLinks));
    assert.deepEqual(entries.charts,doc.order.filter(id=>["calendar","gantt"].includes(doc.objects[id].kind)));
    assert.equal(entries.hasCalendar,entries.charts.includes("month"));
    return entries;
  };
  const first=current();
  assert(ed.commitEdit(reviseTask(ed.doc,calendar,{...state(ed.doc)[0],progress:55}),ed.generation));
  assert.equal(current(),first);
  const source={id:"setup",key:"node"};
  assert(ed.commitEdit(bindTask(ed.doc,source,{kind:"calendar",id:"month",day:"2026-12-19"}),ed.generation));
  assert(current().linked.includes("setup"));
  ed.undo();assert(!current().linked.includes("setup"));
  ed.redo();assert(current().linked.includes("setup"));
  assert(ed.commitEdit({label:"重排",patches:[{op:"setOrder",ids:[...ed.doc.order].reverse()}]},ed.generation));
  current();
  assert(ed.commitEdit({label:"删除",patches:[{op:"removeObject",id:"month"}]},ed.generation));
  assert(!current().hasCalendar);
  ed.undo();assert(current().hasCalendar);
  assert.deepEqual(index.read(sample),first);
});

test("native task group reconciles every source in the original transaction without controls or scripts",()=>{
  const ed=e();
  assert.equal(group(sample).length,4);
  assert(!Object.values(sample.objects).some(o=>o.interaction));
  assert(setTopicCompletion(ed,{mapId:"plan",topicId:"design"},true));
  assert(state(ed.doc).every(s=>s.progress===100));assert.equal(ed.history.past.length,1);
  const a=state(ed.doc)[0];
  assert(ed.commitEdit(reviseTask(ed.doc,calendar,{...a,progress:0}),ed.generation));
  assert(state(ed.doc).every(s=>s.progress===0));
  const g=item(ed,"schedule");assert(g.kind==="gantt");
  commitChart(ed,g,ed.generation,{kind:"dates",id:"design",dates:{date:"2026-12-29",endDate:"2027-01-02"}});
  assert(state(ed.doc).every(s=>s.endDate==="2027-01-02"));
  const f=item(ed,"design");assert(f.kind==="shape");
  assert(ed.commitEdit({label:"改名",patches:[{op:"putObject",value:{...f,label:"冬日海报"}}]},ed.generation));
  assert(state(ed.doc).every(s=>s.text==="冬日海报"));
  const before=ed.doc;
  assert(ed.commitEdit(reviseTask(ed.doc,calendar,atDay({...state(before)[0],progress:68,owner:"梁雨"},"2027-01-08")),ed.generation));
  assert(state(ed.doc).every(s=>s.progress===68&&s.endDate==="2027-01-12"&&s.owner==="梁雨"));
  assert.equal(ed.history.past.length,5);ed.undo();assert.deepEqual(ed.doc,before);ed.redo();
  assert.equal(item(ed,"month").kind,"calendar");
});

test("task search can walk a branch, combine ancestor, title and owner, and disambiguate collapsed names",()=>{
  const map=sample.objects.plan;assert(map.kind==="mindmap");
  const tree=taskTree(map),visual=tree.path("design")[1];
  assert.deepEqual(tree.find("冬日书市 林溪 定稿").map(row=>row.key),["design"]);
  assert.equal(tree.find("嘉宾",visual).length,0);
  assert.deepEqual(tree.find("",visual).map(e=>e.key),map.topics[visual].childIds);
  assert.equal(taskTrail(map,"design",true),"冬日书市  ›  视觉  ›  主视觉定稿");
  const children=map.topics[visual].childIds;
  const copy={...map,topics:{...map.topics,[visual]:{...map.topics[visual],collapsed:true},
    [children[1]]:{...map.topics[children[1]],text:"嘉宾邀请"}}};
  assert.equal(taskTree(copy).find("嘉宾邀请").length,2);
  assert.deepEqual(taskTree(copy).find("视觉 邀请").map(e=>e.key),[children[1]]);
  assert.deepEqual(taskTree(copy).find("邀请",visual).map(e=>e.key),[children[1]]);
});

test("a board task view can edit a linked plan alongside a standalone chart and reopen both",async()=>{
  const ed=e(),view=createBoardGantt({x:2000,y:50},"overview");
  assert(ed.commitEdit({label:"插入全板任务视图",patches:[{op:"putObject",value:view}]},ed.generation));
  const before=ed.doc;
  const findRow=(doc:BoardDocument)=>scheduleRows(lookup(doc),doc.order,view.interaction,Infinity)
    .find(r=>r.ref.id===map.id&&r.ref.topicId===map.key);
  const row=findRow(ed.doc);assert(row);
  assert(ed.commitEdit(transactionFor(lookup(ed.doc),[
    {target:row.ref,field:"owner",value:"叶明"},{target:row.ref,field:"progress",value:"65"}
  ]),ed.generation));
  assert(state(ed.doc).every(s=>s.owner==="叶明"&&s.progress===65));
  const g=item(ed,"schedule");assert(g.kind==="gantt");
  commitChart(ed,g,ed.generation,{kind:"dates",id:"design",dates:{date:"2026-12-19",endDate:"2026-12-21"}});
  const doc=(await readProjectArchive(await encodeProjectArchive(ed.doc,vault))).document;
  assert.deepEqual(doc.objects.overview,view);
  assert.equal(doc.objects.schedule.kind,"gantt");
  assert.equal(findRow(doc)?.date,"2026-12-19");
  assert(state(doc).every(s=>s.date==="2026-12-19"&&s.endDate==="2026-12-21"&&s.progress===65&&s.owner==="叶明"));
  ed.undo();ed.undo();assert.deepEqual(ed.doc,before);
});

test("existing topic controls see native edits and preserve the same completion flag without a script",()=>{
  const ed=e(),target={id:"plan",topicId:"design"};
  const set=(field:"progress"|"completed",value:string)=>ed.commitEdit(transactionFor(lookup(ed.doc),[{target,field,value}]),ed.generation);
  assert.equal(readField(lookup(ed.doc),target,"progress"),"40");
  assert(set("completed","true"));assert(state(ed.doc).every(v=>v.progress===100));
  assert(set("progress","52"));assert(state(ed.doc).every(v=>v.progress===52));
  const plan=item(ed,"plan");assert(plan.kind==="mindmap");
  assert.equal(ganttPlan(plan,"2026-12-13").byId.get("design")!.progress,52);
  assert(ed.commitEdit(reviseTask(ed.doc,calendar,{...state(ed.doc)[0],progress:36}),ed.generation));
  assert.equal(readField(lookup(ed.doc),target,"progress"),"36");
  assert(!Object.values(ed.doc.objects).some(o=>o.interaction));
});

test("drops create once, follow stable IDs, reschedule and detach without deleting either endpoint",()=>{
  const ed=e(),source={id:"setup",key:"node"},to={kind:"calendar" as const,id:"month",day:"2026-12-15"};
  assert(ed.commitEdit(bindTask(ed.doc,source,to),ed.generation));
  const ref=linkedPoints(ed.doc,source).find(p=>p.id==="month")!;
  assert.notEqual(ref.key,calendar.key);
  assert(ed.commitEdit(bindTask(ed.doc,source,{...to,day:"2026-12-31"}),ed.generation));
  assert.equal(item(ed,"month").taskLinks!.length,6);
  assert.equal(requireTask(item(ed,"month"),ref.key).date,"2026-12-31");
  assert(ed.commitEdit(detachTask(ed.doc,ref),ed.generation));
  assert.equal(linkedPoints(ed.doc,source).length,0);
  assert.equal(requireTask(item(ed,"month"),ref.key).text,"现场搭建");
  ed.undo();assert.equal(linkedPoints(ed.doc,source).length,2);
  assert(ed.commitEdit({label:"移除日历",patches:[{op:"removeObject",id:"month"}]},ed.generation));
  assert.equal(group(ed.doc).length,3);assertDocument(ed.doc);
});

test("conflicting, hidden and locked writes cannot partially update a group",()=>{
  const ed=e();
  const updates=[map,flow].flatMap((ref,i)=>reviseTask(ed.doc,ref,{...state(ed.doc)[0],text:"标题"+i}).patches);
  assert.throws(()=>dispatch(ed.history,{label:"冲突",patches:updates}),/冲突/);
  assert(ed.setLayerVisibility(["design"],false));
  const initial=ed.doc;
  assert(!ed.commitEdit(reviseTask(initial,map,{...state(initial)[0],progress:87}),ed.generation));
  assert.equal(ed.doc,initial);assert(ed.showAllLayers());
  assert(ed.setBoardLocks(["design"],true));
  const before=ed.doc;
  assert(!ed.commitEdit(reviseTask(before,calendar,{...state(before)[0],progress:100}),ed.generation));
  assert.equal(ed.doc,before);
  assert(!ed.commitEdit(reviseTask(before,chart,{...state(before)[0],date:undefined,endDate:undefined}),ed.generation));
  assert.equal(ed.doc,before);
  const c=sample.objects.month;
  assert.throws(()=>assertDocument(replace(sample,{...c,taskLinks:c.taskLinks!.map(m=>({...m,progress:112}))})));
  assert.throws(()=>assertDocument(replace(sample,{...c,taskLinks:c.taskLinks!.map(m=>({...m,group:"stray"}))})));
});

test("calendar notes become addressable tasks, branch completion fans out, and undo restores raw notes",()=>{
  const ed=e(),root={id:"plan",key:"root"};
  assert(ed.commitEdit(bindTask(ed.doc,root,{kind:"note",id:"month",day:"2026-12-03",index:0,keep:"source"}),ed.generation));
  const ref=linkedPoints(ed.doc,root).find(p=>p.id==="month")!;
  assert(ed.commitEdit(reviseTask(ed.doc,ref,{...requireTask(item(ed,"month"),ref.key),progress:100}),ed.generation));
  assert(state(ed.doc).every(s=>s.progress===100));
  assert.equal(requireTask(item(ed,"plan"),"open").progress,100);
  ed.undo();ed.undo();assert.deepEqual(ed.doc,sample);
});

test("starting at a new node can join an existing group and retain the chosen content",()=>{
  const ed=e(),source={id:"setup",key:"node"};
  assert(ed.commitEdit(bindTask(ed.doc,source,{kind:"existing",...map,keep:"target"}),ed.generation));
  assert.equal(group(ed.doc).length,5);assert(state(ed.doc).every(v=>v.progress===40&&v.text==="主视觉定稿"));
  ed.undo();
  assert(ed.commitEdit(bindTask(ed.doc,source,{kind:"existing",...map,keep:"source"}),ed.generation));
  assert.equal(group(ed.doc).length,5);
  assert(state(ed.doc).every(v=>v.text==="现场搭建"&&v.date==="2026-12-15"&&v.endDate==="2026-12-17"));
});

test("older standalone v9 charts reopen on the calendar-aware document schema",()=>{
  const original=decodeProject(readFileSync(new URL("../docs/fixtures/Canvas-Gantt.mgcanvas",import.meta.url),"utf8")).document;
  const data=JSON.parse(encodeProject(original,vault,{},"legacy"));
  data.document.schemaVersion=9;
  const restored=decodeProject(JSON.stringify(data)).document;
  assert.equal(restored.schemaVersion,13);assert.deepEqual(restored.objects,original.objects);
});

test("a cross-map aggregate cycle is refused before a normal leaf edit can be trapped",()=>{
  const raw=JSON.parse(readFileSync(new URL("../docs/fixtures/Task-Links.mgcanvas",import.meta.url),"utf8"));
  raw.objects=["left","right"].map((id,i)=>({kind:"mindmap",id,origin:{x:450*i,y:0},
    topics:[{id:"r",text:"分支"+i},{id:"a",parentId:"r",text:"任务 A"},{id:"b",parentId:"r",text:"任务 B"}]}));
  const ed=new EditorSession(decodeProject(JSON.stringify(raw)).document,{zoom:1,offset:{x:0,y:0}});
  const link=(a:string,b:string)=>ed.commitEdit(bindTask(ed.doc,{id:a,key:"r"},
    {kind:"existing",id:b,key:"a",keep:"source"}),ed.generation);
  let message="";ed.onTaskLinkError=m=>message=m;
  assert(link("left","right"));
  const before=ed.history;
  assert(!link("right","left"));
  assert.equal(ed.history,before);assert.match(message,/循环依赖/);
  assert(setTopicCompletion(ed,{mapId:"left",topicId:"b"},true));
  assert.equal(requireTask(ed.doc.objects.right,"a").progress,50);
  ed.undo();assert.deepEqual(ed.doc,before.doc);

  // Recover a previously saved cyclic board without dropping data or blocking unlink.
  for(const [i,o] of raw.objects.entries()){
    o.topics[1].text=raw.objects[1-i].topics[0].text;
    o.taskLinks=[{key:"r",group:"g"+i},{key:"a",group:"g"+(1-i)}];
  }
  const restored=new EditorSession(decodeProject(JSON.stringify(raw)).document,{zoom:1,offset:{x:0,y:0}});
  assert(restored.commitEdit(detachTask(restored.doc,{id:"right",key:"r"}),restored.generation));
  assert(setTopicCompletion(restored,{mapId:"left",topicId:"b"},true));
  assert.equal(requireTask(restored.doc.objects.right,"a").progress,50);
});

test("bulk completion updates all linked rows once and deleting both charts retains independent dated entries",()=>{
  const raw=JSON.parse(readFileSync(new URL("../docs/fixtures/Task-Links.mgcanvas",import.meta.url),"utf8"));
  const entries=Array.from({length:384},(_,i)=>({key:"t"+i,group:"g"+i}));
  const values=entries.map(({key},i)=>({id:key,text:"验收"+i,date:"2026-12-15",owner:"林溪"}));
  const calendar=raw.objects.find((o:BoardObject)=>o.kind==="calendar");
  const chart=raw.objects.find((o:BoardObject)=>o.kind==="gantt");
  raw.objects=[
    {id:"tree",kind:"mindmap",origin:{x:0,y:0},taskLinks:entries,topics:[{id:"root",text:"项目",collapsed:true},
      ...values.map(({owner,...v})=>({...v,parentId:"root",task:{owner}}))]},
    {...chart,taskLinks:entries,tasks:values},
    {...calendar,taskLinks:values.map(({id,text,date,owner},i)=>({key:id,group:entries[i].group,text,date,owner,progress:0}))}
  ];
  const ed=new EditorSession(decodeProject(JSON.stringify(raw)).document,{zoom:1,offset:{x:0,y:0}});
  const before=ed.doc;
  assert(setTopicCompletion(ed,{mapId:"tree",topicId:"root"},true));
  const after=ed.doc,plan=after.objects.schedule,month=after.objects.month;
  assert(plan.kind==="gantt"&&month.kind==="calendar");
  assert(plan.tasks.every(t=>t.progress===100&&t.owner==="林溪"));
  assert(appointments(month,"2026-12-15").every(t=>t.progress===100));
  assert.equal(ed.history.past.length,1);
  ed.undo();assert.deepEqual(ed.doc,before);ed.redo();assert.deepEqual(ed.doc,after);
  assert(ed.commitEdit({label:"移除图表",patches:[{op:"removeObject",id:"tree"},{op:"removeObject",id:"schedule"}]},ed.generation));
  const kept=ed.doc.objects.month;
  assert(kept.kind==="calendar"&&kept.taskLinks?.length===entries.length);
  assert(kept.taskLinks.every(t=>t.progress===100&&!t.group));
  const found=[...searchCalendar(kept,"林溪","2026-12-15","")];
  assert.equal(found.length,entries.length);assert.equal(found[0].key,"t0");
  assert.deepEqual(new LayerSearch().list(ed.doc,"验收383"),["month"]);
  ed.undo();assert.deepEqual(ed.doc,after);
});

test("calendar checkmarks in task names never override the shared progress or read hidden task titles",()=>{
  const o=sample.objects.month;assert(o.kind==="calendar");
  const date="2026-12-15",label="✓ 交付";
  const tasks=[{key:"first",text:label,date,progress:0},...Array.from({length:100},(_,i)=>({
    date,key:"entry"+i,progress:0,get text(){if(i>10)throw new Error("read outside preview");return "验收";}
  }))];
  const render=calendarLayout({...o,entries:{},taskLinks:tasks});
  const shown=render(1,"2026-12-01");
  const name=shown.find(p=>p.kind==="text"&&p.text===label);
  assert(name?.kind==="text");
  assert(shown.some(p=>p.kind==="text"&&p.text==="☐"&&p.at.y===name.at.y));
  const ordinary=calendarLayout({...o,entries:{},taskLinks:[{...tasks[0],text:"交付"}]})(1,"2026-12-01");
  assert(ordinary.some(p=>p.kind==="text"&&p.text==="交付"&&p.color===name.color));
  assert(shown.some(p=>p.kind==="text"&&/^另 \d+ 条$/.test(p.text)));
  assert(render(.1,"2026-12-01").length<shown.length);
});

test("searching calendar entries includes linked tasks by owner and date alongside ordinary drafts in date order",()=>{
  const o=sample.objects.month;assert(o.kind==="calendar");
  const matches=[...searchCalendar(o,"林溪","2026-12-14","林溪准备资料")];
  assert.equal(matches[0].line,"林溪准备资料");assert.equal(matches[0].index,0);
  assert.equal(matches[1].key,calendar.key);
  assert.equal([...searchCalendar(o,"2026-12-17","2026-12-14","")][0].key,calendar.key);
  assert.deepEqual([...new LayerSearch().list(sample,"林溪")].sort(),["month","schedule"]);
});

test("partial clipboard strips bindings, full copies get independent group and topic IDs and project round trips",async()=>{
  for(const encoding of ["legacy","editable"] as const){
    const doc=decodeProject(encodeProject(sample,vault,{},encoding)).document;
    assert.deepEqual(state(doc),state(sample));
  }
  const doc=(await readProjectArchive(await encodeProjectArchive(sample,vault))).document;
  assert.deepEqual(state(doc),state(sample));
  const ed=e(),copy=(ids:string[])=>pasteClipboard(ed,vault,captureClipboard(sample,ids,vault)!);
  assert(copy(["schedule"]));assert(!item(ed,ed.selection!).taskLinks);
  assert(copy(["plan","schedule","month","design"]));
  const ids=ed.selectedIds,copyChart=ids.map(id=>item(ed,id)).find(o=>o.kind==="gantt")!;
  const groupId=memberOf(copyChart,"design")!.group!;
  assert.notEqual(groupId,memberOf(item(ed,"plan"),"design")!.group);
  const points=taskGroups(ed.doc.objects).get(groupId)!;
  assert.equal(points.length,4);assert(points.every(p=>ids.includes(p.id)));
  const copyRef=points.find(p=>p.id===copyChart.id)!;
  assert(ed.commitEdit(reviseTask(ed.doc,copyRef,{...state(ed.doc)[0],progress:71}),ed.generation));
  assert(points.every(p=>taskValue(item(ed,p.id),p.key)?.progress===71));
  assert(state(ed.doc).every(t=>t.progress===40));
});

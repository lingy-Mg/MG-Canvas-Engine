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

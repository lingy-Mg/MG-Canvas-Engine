import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {calendarDay} from "../core/calendar-date.ts";
import {validateDocument,type MindMap} from "../core/document.ts";
import {taskOrder} from "../core/topic-task.ts";
import {captureClipboard,decodeClipboard,encodeClipboard,pasteClipboard} from "../features/clipboard.ts";
import {commitGantt,dragDates,editTask,ganttPlan,resolveDependencies,visibleGanttRows,type GanttAction} from "../features/gantt.ts";
import {calendarTicks,calendarZoom,dayMax,dayMin,ganttAxis,ganttBar,weekday} from "../features/gantt-calendar.ts";
import {AssetVault} from "../features/image-assets.ts";
import {getMap,planTopicDeletion,planTopicPaste,selectedTopicTrees,withTopicDate} from "../features/mindmap.ts";
import {ganttCsv,ganttSvg} from "../platform/gantt-export.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {encodeProjectArchive,readProjectArchive} from "../platform/project-archive.ts";
import {EditorSession} from "../session/editor.ts";

const {document:doc}=decodeProject(readFileSync(new URL("../docs/fixtures/Gantt-Opening.mgcanvas",import.meta.url),"utf8"));
const source=doc.objects.opening as MindMap,today="2026-12-20";
const camera={zoom:1,offset:{x:0,y:0}};
const current=(editor:EditorSession)=>getMap(editor,source.id)!;
const apply=(editor:EditorSession,action:GanttAction)=>commitGantt(editor,current(editor),editor.generation,action);
const input={text:"书架制作与进场",owner:"周然",progress:35,predecessors:["approve"],date:"2026-12-19",endDate:"2026-12-25"};

test("Gantt derives spans and unrounded leaf progress, keeping ancestors in search without changing the outline",()=>{
  const map={...source,topics:{...source.topics,space:{...source.topics.space,collapsed:true}}};
  const plan=ganttPlan(map,today),space=plan.byId.get("space")!;
  assert.deepEqual([plan.first,plan.last,plan.total,plan.done,plan.progress],["2026-12-10","2027-01-03",12,3,39]);
  assert.deepEqual([space.start,space.finish,space.summary,space.progress],["2026-12-19","2026-12-30",true,24]);
  assert.equal(map.topics.space.date,undefined);
  assert.deepEqual(plan.byId.get("report")!.waiting,["open"]);
  const folded=new Set(["space"]);
  const filter=(term:string,kind:Parameters<typeof visibleGanttRows>[3])=>visibleGanttRows(plan,folded,term,kind).map(row=>row.topic.id);
  assert(!filter("","全部任务").includes("shelves"));
  assert.deepEqual(filter("周然","未完成"),["space","shelves","ready"]);
  assert.deepEqual(filter("","未排期"),["launch","report"]);
  assert.deepEqual(filter("","里程碑"),["design","approve","space","ready","launch","open"]);
  assert.equal(map.topics.space.collapsed,true);
  const explicit=ganttPlan(withTopicDate(map,"space","2026-12-22")!,today).byId.get("space")!;
  assert.equal(explicit.summary,false);assert.equal(explicit.finish,"2026-12-22");
});

test("move/resize uses whole calendar days, clamps handles and preserves one-day ranges vs milestones",()=>{
  const span={date:"2028-02-28",endDate:"2028-03-01"};
  assert.deepEqual(dragDates(span,"move",1),{date:"2028-02-29",endDate:"2028-03-02"});
  assert.deepEqual(dragDates(span,"start",10),{date:span.endDate,endDate:span.endDate});
  assert.deepEqual(dragDates(span,"finish",-10),{date:span.date,endDate:span.date});
  assert.equal(dragDates({date:"0001-01-01"},"move",-1),undefined);
  assert.equal(dragDates({date:"9999-12-30",endDate:"9999-12-31"},"move",1),undefined);
  assert.equal(dragDates({date:span.date},"move",1)?.endDate,undefined);
  assert(!dragDates({date:span.date},"start",1));
});

test("dependencies cascade once in topological order, preserve slack, skip completed and undated rows, reject overflow",()=>{
  const later=withTopicDate(source,"shelves","2026-12-21","2026-12-27")!;
  const map={...later,topics:Object.fromEntries(Object.entries(later.topics).reverse())};
  assert.deepEqual(ganttPlan(map,today).byId.get("stock")!.conflicts,["shelves"]);
  const changes=resolveDependencies(map);
  assert.deepEqual([...changes.keys()],["stock","ready","training","open"]);
  assert.deepEqual(changes.get("stock"),{date:"2026-12-28",endDate:"2026-12-31"});
  assert.equal(changes.get("open")!.date,"2027-01-05");
  assert(!resolveDependencies(withTopicDate(source,"survey","2026-12-15")!).size);
  assert.throws(()=>resolveDependencies(withTopicDate(map,"shelves","9999-12-31")!),/超出/);
  const editor=new EditorSession({...doc,objects:{opening:map}},camera);
  const initial=editor.doc;
  apply(editor,{kind:"resolve"});apply(editor,{kind:"resolve"});
  assert.equal(editor.history.past.length,1);
  assert.equal(current(editor).topics.open.date,"2027-01-05");
  editor.undo();assert.equal(editor.doc,initial);editor.redo();
  assert.equal(ganttPlan(current(editor),today).conflicts,0);
});

test("task edits, completion, hierarchy and dependency pruning are atomic and respect the generation, locks and visibility",()=>{
  const editor=new EditorSession(doc,camera),original=current(editor);
  const action={kind:"save",id:"shelves",input} as const;
  apply(editor,action);assert.equal(editor.history.past.length,0);
  assert.throws(()=>apply(editor,{...action,input:{...input,predecessors:["ready"]}}),/循环/);
  assert.throws(()=>apply(editor,{...action,input:{...input,progress:15.5}}));
  assert.throws(()=>commitGantt(editor,original,Symbol(),action));
  editor.setLayerLocks(["opening"],true);
  assert.throws(()=>apply(editor,action));editor.setLayerLocks(["opening"],false);
  editor.setLayerVisibility(["opening"],false);
  assert.throws(()=>apply(editor,action));editor.showAllLayers();
  assert.equal(editor.history.past.length,0);
  apply(editor,{...action,input:{...input,owner:"李佳",progress:100}});
  assert.equal(current(editor).topics.shelves.completed,true);
  assert.deepEqual(current(editor).topics.shelves.task,{owner:"李佳",predecessors:["approve"]});
  assert.throws(()=>commitGantt(editor,original,editor.generation,action));
  apply(editor,{kind:"complete",id:"space",complete:true});
  assert.equal(ganttPlan(current(editor),today).byId.get("space")?.progress,100);
  apply(editor,{kind:"complete",id:"space",complete:false});
  assert.equal(ganttPlan(current(editor),today).byId.get("space")?.progress,0);
  const id=apply(editor,{kind:"save",id:"space",input,add:true});
  assert.equal(current(editor).topics.space.childIds.at(-1),id);
  apply(editor,{kind:"reorder",id,delta:-1});
  assert.equal(current(editor).topics.space.childIds.at(-2),id);
  const before=editor.doc;
  apply(editor,{kind:"delete",id:"design"});
  assert.deepEqual(current(editor).topics[id].task,{owner:input.owner,progress:35});
  editor.undo();assert.equal(editor.doc,before);
  assert.deepEqual(current(editor).topics[id].task?.predecessors,["approve"]);
});

test("legacy sidecar, editable and archive reopen without stale, self, repeated, unknown or cyclic dependencies",async()=>{
  const vault=new AssetVault();
  for(const encoding of ["legacy","editable"] as const){
    const file=encodeProject(doc,vault,undefined,encoding);
    assert.deepEqual(decodeProject(file).document.objects.opening,source);
    if(encoding==="legacy"){
      const raw=JSON.parse(file);
      assert.equal(raw.document.objects.opening.topics.shelves.task,undefined);
      const fields=raw.topicTasks.opening;
      assert.deepEqual(fields.shelves,source.topics.shelves.task);
      for(const task of [{owner:" "},{owner:"A".repeat(65)},{progress:100},{progress:0},{other:true},{},
        {predecessors:[]},{predecessors:["unknown"]},{predecessors:["shelves"]},{predecessors:["stock"]},{predecessors:["approve","approve"]}]){
        fields.shelves=task;
        assert.throws(()=>decodeProject(JSON.stringify(raw)));
      }
    }
  }
  const file=await encodeProjectArchive(doc,vault);
  assert.deepEqual((await readProjectArchive(file)).document.objects.opening,source);
  const old=decodeProject(readFileSync(new URL("../docs/fixtures/Timeline-Launch.mgcanvas",import.meta.url),"utf8"));
  const plan=ganttPlan(old.document.objects.launch as MindMap,today);
  assert.equal(plan.byId.get("venue")?.progress,100);assert.equal(plan.map.layout,"timeline");
  assert.deepEqual(decodeProject(encodeProject(old.document,vault)).document,old.document);
});

test("tree fragments drop crossing dependencies and both clipboard paths remap retained endpoints",()=>{
  const editor=new EditorSession(doc,camera),vault=new AssetVault();
  const fragment=decodeClipboard(encodeClipboard(captureClipboard(doc,["opening"],vault)!))!;
  assert(pasteClipboard(editor,vault,fragment));
  const clone=editor.doc.objects[editor.selection!] as MindMap;
  const byName=(map:MindMap,text:string)=>Object.values(map.topics).find(t=>t.text===text)!;
  assert.deepEqual(byName(clone,"书架制作与进场").task?.predecessors,[byName(clone,"设计定稿").id]);
  assert.notEqual(byName(clone,"设计定稿").id,"approve");
  const trees=selectedTopicTrees(source,id=>["space","stock","shelves"].includes(id));
  assert.deepEqual(trees[0].topics.stock.task?.predecessors,["shelves"]);
  assert.equal(trees[0].topics.shelves.task?.predecessors,undefined);
  const next=planTopicPaste(source,"project",trees)!.map;
  const group=next.topics[next.topics.project.childIds.at(-1)!];
  assert.deepEqual(next.topics[group.childIds[1]].task?.predecessors,[group.childIds[0]]);
  assert.deepEqual(validateDocument({...doc,objects:{opening:next}}),[]);
  assert.deepEqual(planTopicDeletion(source,"shelves")!.map.topics.stock.task?.predecessors,["lights"]);
});

test("ticks, one-day bars, millennia-wide plans and deep dependencies stay bounded",()=>{
  const first=calendarDay("2028-02-27")!,last=first+7;
  const days=calendarTicks(first,last,36);
  assert.equal(days.length,8);assert(days[0].weekend);assert.equal(days[2].label.slice(0,2),"29");
  assert(calendarTicks(first,last,12).every(t=>weekday(t.day)===0&&t.end-t.day===7));
  assert.equal(calendarTicks(first,last,3.5)[0].end-first,3);
  const zoom=calendarZoom("全览",dayMax-dayMin+1,920);
  assert(calendarTicks(dayMin,dayMax,zoom).length<20);
  assert(ganttAxis(dayMin,dayMax,36,first,920).width<8_001_000);
  const plan=ganttPlan(source,today),row=plan.byId.get("approve")!;
  assert(ganttBar(row,ganttAxis(first,last,36,first,920))!.milestone);
  const many=Object.fromEntries(Array.from({length:25000},(_,i)=>[String(i),{...source.topics.open,id:String(i),task:i?{predecessors:[String(i-1)]}:undefined}]));
  assert.equal(taskOrder(many)?.length,25000);
});

test("CSV protects spreadsheet formulas and SVG includes all descendants, escaped labels, milestones and links",()=>{
  const map=editTask(source,"shelves",{...input,text:'=1,"<&>',owner:" @SUM(A1)"});
  const plan=ganttPlan(map,today),csv=ganttCsv(plan),svg=ganttSvg(plan);
  assert(csv.startsWith("\ufeff"));assert(csv.includes(`"'=1,""<&>"`));assert(csv.includes(`"'@SUM(A1)"`));
  assert.equal(csv.trim().split("\r\n").length,plan.rows.length+1);
  assert(svg.includes("&lt;&amp;&gt;"));assert(!svg.includes("<&>"));
  // Same envelope required by DocumentExportFormat::Svg on Windows.
  assert(svg.startsWith("<?xml ")&&svg.endsWith("</svg>\n"));
  assert(svg.includes("marker-end"));assert(svg.includes("读者反馈整理"));
});

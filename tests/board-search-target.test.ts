import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {boardSearchTarget} from "../app/board-search-target.ts";
import type {BoardDocument,BoardObject} from "../core/document.ts";
import {boxBounds,type Rect} from "../core/geometry.ts";
import {searchBoard} from "../features/board-search.ts";
import {calendarCell,createCalendar} from "../features/calendar.ts";
import {newCard} from "../features/card-content.ts";
import {chartLayout,ganttFrame} from "../features/gantt-geometry.ts";
import {revealTopicPath} from "../features/mindmap.ts";
import {topicBox,topicWorldBox} from "../features/mindmap-layout.ts";
import {cellRange,createTable,rangeBox} from "../features/table.ts";
import {decodeProject} from "../platform/project.ts";
import type {DrawGroup} from "../scene/board.ts";
import {calendarDayView,calendarTaskBox} from "../scene/calendar-layout.ts";
import {connectorLabelBounds} from "../scene/connector-labels.ts";
import {layoutMindSummaries} from "../scene/mindmap-summary.ts";
import {SceneProjection} from "../scene/projector.ts";
import {largeBoard} from "./fixtures/large-board.ts";

const fixture=(name:string)=>decodeProject(readFileSync(new URL("../docs/fixtures/"+name+".mgcanvas",import.meta.url),"utf8")).document;
const single=(item:BoardObject):BoardDocument=>({id:"b",schemaVersion:16,theme:"paper",objects:{[item.id]:item},order:[item.id],assets:{}});
const query=(doc:BoardDocument,q:string)=>[...searchBoard(doc,q)].filter(h=>h!==undefined);
function lazy(group:DrawGroup){
  return Object.create(group,{items:{get(){throw Error("Do not project every row to locate a single result");}}}) as DrawGroup;
}
function inside(inner:Rect,outer:Rect){
  assert.ok(inner.min.x>=outer.min.x&&inner.min.y>=outer.min.y&&inner.max.x<=outer.max.x&&inner.max.y<=outer.max.y);
}

test("a folded match follows its visible ancestor and temporary expansion on the correct transformed map",()=>{
  const item=fixture("M5AI-Topic-Tree").objects["booking-map"];
  assert.ok(item.kind==="mindmap");
  const map={...item,boardTransform:{scale:1.25,rotation:.6}},doc=single(map);
  const [a,b]=query(doc,"复核"),group=lazy(new SceneProjection(doc).group(a.id)!);
  const folded=boardSearchTarget(a,doc,group,1)!;
  assert.equal(folded.foldedBy,"desk");
  assert.deepEqual(folded.owner,topicBox(map,"desk")!.box);
  assert.deepEqual(folded.bounds,boxBounds(topicBox(map,"desk")!.box));
  const opened=revealTopicPath(map,a.topicId!),active=boardSearchTarget(a,doc,group,1,opened)!;
  assert.equal(active.foldedBy,undefined);
  assert.deepEqual(active.owner,topicBox(opened,a.topicId!)!.box);
  assert.deepEqual(active.bounds,boxBounds(topicBox(opened,a.topicId!)!.box));
  inside(active.highlights[0],active.bounds);
  assert.notDeepEqual(active.bounds,boardSearchTarget(b,doc,group,1,opened)!.bounds);
  assert.equal(map.topics.desk.collapsed,true);
});

test("summary targets use the title, leaving the bracket and source topics unmarked",()=>{
  const doc=fixture("Mind-Summary"),[hit]=query(doc,"易错"),map=doc.objects[hit.id];
  assert.ok(map.kind==="mindmap");
  const group=lazy(new SceneProjection(doc).group(hit.id)!);
  const target=boardSearchTarget(hit,doc,group,1)!;
  assert.deepEqual(target.bounds,boxBounds(topicWorldBox(map,layoutMindSummaries(map)[0].box)));
  inside(target.highlights[0],target.bounds);
  assert.equal(boardSearchTarget(hit,doc,undefined,1),undefined);
});

test("a rotated cell stays with its stable keys across a row move and disappears on deletion",()=>{
  const table={...createTable({x:110,y:75}),rotation:Math.PI/3,bindingKeys:{rows:[2,5],cols:[3,7],next:8},
    cells:[[{text:""},{text:""}],[{text:""},{text:"确认预算"}]]};
  const [hit]=query(single(table),"预算");
  function target(o:typeof table){
    const doc=single(o);
    return boardSearchTarget(hit,doc,lazy(new SceneProjection(doc).group(hit.id)!),1);
  }
  const original=target(table)!;
  assert.deepEqual(boxBounds(original.owner!),boxBounds(table));
  assert.equal(original.owner!.rotation,table.rotation);
  assert.deepEqual(original.outline,rangeBox(table,cellRange({row:1,col:1})));
  assert.deepEqual(original.bounds,boxBounds(rangeBox(table,cellRange({row:1,col:1}))));
  inside(original.highlights[0],original.bounds);
  const moved={...table,bindingKeys:{...table.bindingKeys,rows:[5,2]},cells:[...table.cells].reverse()};
  assert.deepEqual(target(moved)!.bounds,boxBounds(rangeBox(moved,cellRange({row:0,col:1}))));
  assert.equal(target({...table,bindingKeys:{...table.bindingKeys,rows:[2,6]}}),undefined);
});

test("linked tasks resolve separately to a Gantt row and the visible calendar strip",()=>{
  const doc=fixture("Task-Links"),hits=query(doc,"主视觉定稿"),scene=new SceneProjection(doc);
  const job=hits.find(h=>h.kind==="gantt")!,entry=hits.find(h=>h.kind==="calendar")!;
  const chart=doc.objects[job.id],calendar=doc.objects[entry.id];
  assert.ok(chart.kind==="gantt"&&calendar.kind==="calendar");
  const row=boardSearchTarget(job,doc,lazy(scene.group(job.id)!),1)!;
  assert.deepEqual(boxBounds(row.owner!),boxBounds(chart));
  const short=query(doc,"定稿").find(h=>h.kind==="gantt")!;
  const mark=boardSearchTarget(short,doc,lazy(scene.group(job.id)!),1)!.highlights[0];
  inside(mark,row.highlights[0]);
  assert.ok(mark.min.x>row.highlights[0].min.x);
  assert.equal(row.bounds.min.y,chart.at.y+(ganttFrame.top+job.row!*ganttFrame.row)*chartLayout(chart).sy);
  inside(row.highlights[0],row.bounds);
  const group=lazy(scene.group(entry.id)!),strip=boardSearchTarget(entry,doc,group,1)!;
  assert.deepEqual(boxBounds(strip.owner!),boxBounds(calendar));
  assert.deepEqual(strip.bounds,boxBounds(calendarTaskBox(calendar,entry.key!,1)!));
  inside(strip.highlights[0],strip.bounds);
  const compact=boardSearchTarget(entry,doc,group,.1)!;
  assert.equal(compact.fallback,"day");
  assert.deepEqual(compact.bounds,boxBounds(calendarCell(calendar,entry.day!)!));
});

test("calendar holidays, repeated colored notes, and off-month results have distinct targets",()=>{
  const day="2026-12-05",item={...createCalendar({x:3,y:10},"2026-12"),
    entries:{[day]:"✓ 🔵 复核\n复核","2027-01-05":"复核"},holidays:{[day]:"复核节"}};
  const doc=single(item),group=lazy(new SceneProjection(doc).group(item.id)!);
  const [holiday,first,second,other]=query(doc,"复核").map(h=>boardSearchTarget(h,doc,group,1)!);
  assert.ok(holiday.bounds.max.y<first.bounds.min.y&&first.bounds.max.y<second.bounds.min.y);
  assert.ok(first.highlights[0].min.x>second.highlights[0].min.x);
  assert.equal(other.fallback,"month");
  assert.deepEqual(other.bounds,group.bounds);
  const date=query(doc,day)[0];
  const dayTarget=boardSearchTarget(date,doc,group,1)!;
  assert.deepEqual(dayTarget.bounds,boxBounds(calendarCell(item,day)!));
  inside(dayTarget.highlights[0],dayTarget.bounds);
});

test("a calendar note after a blank line follows the visible strip across zoom levels",()=>{
  const day="2026-12-05",item={...createCalendar({x:3,y:10},"2026-12"),
    entries:{"2026-12-04":"复核",[day]:"初稿\n\n✓ 🔵 复核"}};
  const doc=single(item),group=lazy(new SceneProjection(doc).group(item.id)!);
  const hit=query(doc,"复核").find(h=>h.day===day)!;
  assert.equal(hit.row,2);
  const cell=boxBounds(calendarCell(item,day)!);
  const compact=boardSearchTarget(hit,doc,group,1)!;
  assert.equal(compact.fallback,"day");
  assert.deepEqual(compact.bounds,cell);
  const expanded=boardSearchTarget(hit,doc,group,2)!;
  inside(expanded.bounds,cell);
  assert.equal(expanded.highlights.length,1);
  const [mark]=expanded.highlights;
  inside(mark,expanded.bounds);
  assert.equal(calendarDayView(item,day,{x:(mark.min.x+mark.max.x)/2,y:(mark.min.y+mark.max.y)/2},2),hit.row);
});

test("a long plain text and styled Markdown locate the actual match, including repeated spans",()=>{
  const doc=single({kind:"text",id:"t",at:{x:25,y:10},width:180,height:50,rotation:0,
    text:"说明\r\n\n".repeat(60)+"🚩预算 预算",fontSize:16,color:"#64748b",align:"left"});
  const [hit]=query(doc,"预算"),group=new SceneProjection(doc).group(hit.id)!;
  const tail=boardSearchTarget(hit,doc,group,1)!;
  assert.deepEqual(boxBounds(tail.owner!),group.bounds);
  assert.ok(tail.bounds.min.y>group.bounds.max.y-30);
  assert.equal(tail.highlights.length,2);
  assert.ok(tail.highlights[0].max.x<tail.highlights[1].min.x);
  const card=single(newCard("markdown",{x:40,y:30},"# 通知\n正文\n\n修改**书**券 书券"));
  const [word]=query(card,"书券"),part=boardSearchTarget(word,card,new SceneProjection(card).group(word.id),1)!;
  inside(part.bounds,boxBounds(part.owner!));
  assert.ok(part.owner!.height>part.bounds.max.y-part.bounds.min.y);
  assert.equal(part.highlights.length,3);
  assert.equal(part.bounds.min.x,part.highlights[0].min.x);
  assert.equal(part.bounds.max.x,part.highlights[1].max.x);
  assert.ok(part.highlights[2].min.x>part.bounds.max.x);
});

test("checklist targets disambiguate a checked marker and repeated x titles",()=>{
  const doc=single(newCard("todo",{x:40,y:30},"- [x] x\n - [ ] x")),scene=new SceneProjection(doc);
  const [a,b]=query(doc,"x").map(h=>boardSearchTarget(h,doc,scene.group(h.id),1)!);
  assert.ok(a.highlights[0].max.y<b.highlights[0].min.y);
  inside(a.highlights[0],a.bounds);
  inside(b.highlights[0],b.bounds);
});

test("connector targets follow the projected caption instead of the entire route",()=>{
  const doc=largeBoard(10).document,[a,b]=query(doc,"提交"),scene=new SceneProjection(doc),group=scene.group(a.id)!;
  const target=boardSearchTarget(a,doc,group,1)!;
  assert.deepEqual(boxBounds(target.owner!),connectorLabelBounds(group));
  assert.deepEqual(target.bounds,connectorLabelBounds(group));
  assert.equal(target.highlights.length,1);
  assert.equal(boardSearchTarget(a,doc,scene.group(b.id),1),undefined);
});

test("calendar and attachment captions follow the rotation of the parent object",()=>{
  const at={x:60,y:10},rotation=Math.PI/2;
  const file:BoardObject={kind:"attachment",name:"简报预算.pdf",width:220,height:64,id:"a",assetId:"file",rotation,at};
  const calendar={...createCalendar(at,"2026-12"),rotation,entries:{"2026-12-05":"预算"}};
  for(const item of [file,calendar]){
    const doc=single(item),[hit]=query(doc,"预算"),group=new SceneProjection(doc).group(hit.id)!;
    const part=boardSearchTarget(hit,doc,group,1)!;
    assert.equal(part.owner!.rotation,rotation);
    assert.deepEqual(boxBounds(part.owner!),boxBounds(item));
    inside(part.bounds,group.bounds);
    if(item.kind==="calendar"){
      const {min,max}=part.bounds;
      assert.equal(calendarDayView(item,hit.day!,{x:(min.x+max.x)/2,y:(min.y+max.y)/2},1),hit.row);
    }
    inside(part.highlights[0],part.bounds);
    assert.ok(part.bounds.max.y-part.bounds.min.y>part.bounds.max.x-part.bounds.min.x);
  }
});

test("a sticky, a shape and a section retain the full frame as the active owner",()=>{
  const at={x:50,y:70};
  const items=[
    newCard("sticky",at,"先核对\n再签字"),
    {kind:"section",at,id:"s",rotation:0,title:"交接",description:"先核对",color:"blue",width:480,height:340},
    {kind:"shape",at,id:"f",rotation:.2,shape:"rect",width:150,height:80,cornerRadius:4,fill:"#fff",stroke:"#333",label:"先核对"},
  ] satisfies BoardObject[];
  for(const item of items){
    const doc=single(item),[hit]=query(doc,"核对");
    const part=boardSearchTarget(hit,doc,new SceneProjection(doc).group(hit.id),1)!;
    assert.deepEqual(boxBounds(part.owner!),boxBounds(item));
    inside(part.highlights[0],boxBounds(part.owner!));
  }
});

test("tier titles, ranked tiles and pool entries map to their own painted areas",()=>{
  const card=newCard("tier",{x:50,y:70});
  const ranking={tiers:[{name:"核对",color:"#ff8177",items:[{text:"先核对"}]}],pool:[{text:"再核对"}]};
  const doc=single({...card,label:"核对",content:{...card.content,ranking}}),scene=new SceneProjection(doc);
  const parts=query(doc,"核对").map(h=>boardSearchTarget(h,doc,scene.group(h.id),1)!);
  for(const p of parts)inside(p.highlights[0],p.bounds);
  const [title,label,ranked,pool]=parts;
  assert.ok(title.bounds.max.y<=label.bounds.min.y);
  assert.ok(label.bounds.max.x<ranked.bounds.min.x);
  assert.ok(ranked.bounds.max.y<pool.bounds.min.y);
});

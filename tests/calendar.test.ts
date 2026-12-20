import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {assertDocument,contentVersion,type BoardDocument,type BoardObject} from "../core/document.ts";
import {MAX_DAY_TEXT,type CalendarObject} from "../core/calendar.ts";
import {localToWorld} from "../core/geometry.ts";
import {calendarGrid,calendarHit,calendarMonth,createCalendar,editDay,localDay,shiftMonth} from "../features/calendar.ts";
import {readBoard,executeBatch} from "../features/board-commands.ts";
import {captureClipboard,decodeClipboard,encodeClipboard,pasteClipboard} from "../features/clipboard.ts";
import {AssetVault} from "../features/image-assets.ts";
import {placementBox} from "../features/placement.ts";
import {encodeBoardMarkdown} from "../platform/board-markdown.ts";
import {encodeProject,decodeProject} from "../platform/project.ts";
import {encodeProjectArchive,readProjectArchive} from "../platform/project-archive.ts";
import {buildScene} from "../scene/board.ts";
import {EditorSession} from "../session/editor.ts";
import {resizeObject} from "../session/resize.ts";

const camera={zoom:1,offset:{x:0,y:0}};
const calendar=()=>createCalendar({x:32,y:-11},"2024-02");
const board=(item:CalendarObject):BoardDocument=>({id:"calendar",schemaVersion:11,theme:"paper",assets:{},
  objects:{[item.id]:item},order:[item.id]});
const leap="2024-02-29";
const put=(e:EditorSession,value:CalendarObject)=>e.commitEdit({label:"日程",patches:[{op:"putObject",value}]},e.generation,[value.id]);

test("calendar month boundaries, Monday / Sunday alignment, leap days, rotated picks and header navigation",()=>{
  assert.equal(localDay(new Date(2025,0,1,0,1)),"2025-01-01");
  assert.equal(shiftMonth("0001-01",-1),"0001-01");
  assert.equal(shiftMonth("9999-12",1),"9999-12");
  assert.equal(shiftMonth("2024-01",-1),"2023-12");
  assert.equal(shiftMonth("2024-12",1),"2025-01");
  const item=calendar();
  for(const [month,count,rows,lead] of [["2024-02",29,5,3],["2021-02",28,4,0],["2027-05",31,6,5],
      ["2100-02",28,4,0],["9999-12",31,5,2],["0001-01",31,5,0]] as const){
    const cal={...calendarMonth(item,month),rotation:.87};
    const grid=calendarGrid(cal);
    assert.deepEqual([grid.count,grid.rows,grid.lead],[count,rows,lead]);
    assert.equal(calendarGrid({...cal,weekStart:0}).lead,(lead+1)%7);
    const hit=(x:number,y:number)=>calendarHit(cal,localToWorld({x,y},cal));
    for(const cell of grid.cells)assert.deepEqual(hit(cell.x+10,cell.y+10),{day:cell.day});
    if(lead)assert.equal(hit(18,grid.top+10),undefined);
    assert.deepEqual(hit(cal.width-20,24),{month:shiftMonth(month,1)});
    assert.deepEqual(hit(cal.width-60,24),{month:shiftMonth(month,-1)});
    assert.equal(hit(10,27),undefined);
  }
});

test("one edit per day, empty lines, clearing, cross-month entries, history and atomic rejection",()=>{
  const cal=calendar(),e=new EditorSession(board(cal),camera);
  const edited=editDay(cal,leap,"  开会  \r\n\n整理反馈 ");
  assert.equal(edited.entries[leap],"开会\n整理反馈");
  assert.equal(editDay(edited,leap,"开会\n整理反馈\n"),edited);
  assert.throws(()=>editDay(edited,"2023-02-29","无效"));
  assert.throws(()=>editDay(edited,leap,"x".repeat(MAX_DAY_TEXT+1)));
  assert.ok(put(e,edited));
  assert.ok(!put(e,edited));
  assert.equal(e.history.past.length,1);
  const march=calendarMonth(edited,"2024-03");
  assert.ok(put(e,march));
  assert.ok(put(e,editDay(march,"2024-03-01","出差")));
  assert.ok(put(e,editDay(e.doc.objects[cal.id] as CalendarObject,leap,"  ")));
  assert.deepEqual((e.doc.objects[cal.id] as CalendarObject).entries,{"2024-03-01":"出差"});
  e.undo();
  assert.deepEqual((e.doc.objects[cal.id] as CalendarObject).entries,{[leap]:"开会\n整理反馈","2024-03-01":"出差"});
  e.redo();
  const before=e.doc;
  assert.throws(()=>executeBatch(e,new AssetVault(),[{op:"update",id:cal.id,fields:{lines:4}},
    {op:"update",id:cal.id,fields:{month:"2024-13"}}]));
  assert.equal(e.doc,before);
  assert.deepEqual(readBoard(e.doc,{kind:"calendar"}),[e.doc.objects[cal.id]]);
});

test("calendar schema is strict and wins over extended scripts regardless of order",()=>{
  const cal=calendar(),script={kind:"shape",interaction:{version:2}} as BoardObject;
  assert.equal(contentVersion([script,cal]),11);
  assert.equal(contentVersion([cal,script]),11);
  assert.equal(contentVersion([script]),10);
  assert.throws(()=>assertDocument({...board(cal),schemaVersion:10}));
  assert.throws(()=>assertDocument({...board(cal),objects:{},order:[]}));
  for(const fields of [{month:"0000-01"},{month:"2024-2"},{month:"2024-13"},{weekStart:2},{weekends:0},
    {entries:null},{entries:[]},{entries:{"2025-02-29":"x"}},{entries:{[leap]:" "}},{entries:{[leap]:22}},
    {entries:{[leap]:"a\n\nb"}},{entries:{[leap]:"a".repeat(MAX_DAY_TEXT+1)}},{lines:1.5},{lines:7},
    {accent:"red"},{color:"none"},{background:"transparent"},{width:0},{unexpected:true}]){
    assert.throws(()=>assertDocument(board({...cal,...fields} as CalendarObject)),JSON.stringify(fields));
  }
});

test("legacy and grouped projects reopen, clipboard copies are independent and deleting the last calendar restores the schema",async()=>{
  for(const fixture of ["M5V-Drag-Alignment","M5X-Flow-Groups"]){
    const old=decodeProject(readFileSync(new URL("../docs/fixtures/"+fixture+".mgcanvas",import.meta.url),"utf8"));
    const vault=new AssetVault(old.assets),e=new EditorSession(old.document,camera);
    const item={...editDay(editDay(calendar(),leap,"接站"),"2024-04-20","交付"),weekStart:0 as const,weekends:false,
      lines:3,background:"#ffffff",color:"#332211",accent:"#123456"};
    assert.ok(put(e,item));assert.equal(e.doc.schemaVersion,11);
    for(const encoding of ["legacy","editable"] as const){
      const next=decodeProject(encodeProject(e.doc,vault,{encoding}));
      assert.deepEqual(next.document,structuredClone(e.doc));
    }
    const archive=await encodeProjectArchive(e.doc,vault);
    assert.deepEqual((await readProjectArchive(archive)).document,structuredClone(e.doc));
    const clip=captureClipboard(e.doc,[item.id],vault)!;
    assert.ok(pasteClipboard(e,vault,decodeClipboard(encodeClipboard(clip))!));
    const copy=e.doc.objects[e.selection!] as CalendarObject;
    assert.notEqual(copy.id,item.id);
    assert.deepEqual(copy.entries,item.entries);
    assert.ok(put(e,editDay(copy,leap,"修改副本")));
    assert.equal((e.doc.objects[item.id] as CalendarObject).entries[leap],"接站");
    e.undo();e.undo();
    assert.ok(e.commitEdit({label:"删除",patches:[{op:"removeObject",id:item.id}]},e.generation));
    assert.equal(e.doc.schemaVersion,old.document.schemaVersion);
    assert.deepEqual(structuredClone(e.doc.flowGroups),old.document.flowGroups);
    e.undo();e.undo();assert.deepEqual(e.doc,old.document);
  }
});

test("placement, resizing, zoom detail, visible-month images and complete Markdown",()=>{
  const cal=editDay(editDay(calendar(),leap,"开会\n整理反馈\n回家\n完成"),"2024-03-01","跨月条目");
  const placed=placementBox("calendar",{x:120,y:55},camera,{x:720,y:480});
  assert.deepEqual(placed,{at:{x:120,y:55},width:600,height:425});
  const resized=resizeObject(cal,"se",{x:-800,y:-600},false) as CalendarObject;
  assert.equal(resized.width,294);assert.equal(resized.height,276);assert.equal(resized.entries,cal.entries);
  const doc=board(cal),[g]=buildScene(doc);
  const texts=(items:typeof g.items)=>items.flatMap(p=>p.kind==="text"?[p.text]:[]);
  assert.ok(texts(g.items).includes("开会"));
  assert.ok(texts(g.items).includes("另 2 条"));
  assert.ok(!texts(g.items).includes("跨月条目"));
  assert.ok(!texts(g.calendar!(.5)).includes("开会"));
  assert.ok(texts(g.calendar!(2)).includes("完成"));
  assert.ok(texts(g.calendar!(.5)).includes("29"));
  assert.match(encodeBoardMarkdown(doc,"计划"),/2024-02-29.*开会.*整理反馈.*完成[\s\S]*2024-03-01.*跨月条目/);
});

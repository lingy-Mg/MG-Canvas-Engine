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
import {calendarNote,markNote,noteLines,searchCalendar,transferNote,writeNote} from "../features/calendar-notes.ts";
import {calendarHoliday,editHolidays} from "../features/calendar-holidays.ts";
import {calendarLayout,calendarDayView} from "../scene/calendar-layout.ts";
import {checkedHead} from "../platform/workspace-store.ts";
import {LayerSearch} from "../app/layer-search.ts";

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

test("day drafts validate date, original text, length and selection before recovery",()=>{
  const target={kind:"calendar",id:"cal",day:leap,before:"原有内容"};
  const draft={target,value:"原有内容\n草稿",start:3,end:6};
  const head={version:1,token:"token",camera,draft};
  assert.deepEqual(checkedHead(head).draft,draft);
  for(const patch of [{target:{...target,day:"2023-02-29"}},{target:{...target,before:1}},
    {value:"x".repeat(MAX_DAY_TEXT+1)},{value:"不规范\r换行内容"},{end:999}]){
    assert.throws(()=>checkedHead({...head,draft:{...draft,...patch}}));
  }
});

test("checklist markers preserve distinct lines, color and completion through v11 and Markdown",()=>{
  const raw="\n碰头\n碰头\n  ";
  assert.deepEqual(noteLines(raw).map(r=>r.index),[1,2]);
  const marked=markNote(markNote(raw,2,{done:true}),2,{mark:"🔵"});
  assert.equal(marked,"\n碰头\n✓ 🔵 碰头\n  ");
  assert.equal(markNote(marked,2,{done:false,mark:""}),raw);
  assert.equal(calendarNote("✓没有空格").done,false);
  assert.throws(()=>markNote(raw,1,{mark:"invalid"}));
  assert.throws(()=>markNote("a".repeat(MAX_DAY_TEXT),0,{done:true}));
  const doc=board(editDay(calendar(),leap,marked));
  assertDocument(doc);
  const reopened=decodeProject(encodeProject(doc,new AssetVault(),{encoding:"editable"}));
  assert.deepEqual(reopened.document,structuredClone(doc));
  assert.ok(encodeBoardMarkdown(doc,"日历").includes("✓ 🔵 碰头"));
  const painted=buildScene(doc)[0].items;
  assert.ok(painted.some(p=>p.kind==="text"&&p.text==="✓ 碰头"));
  assert.ok(painted.some(p=>p.kind==="box"&&p.fill==="#3982e6"));
});

test("rescheduling and copying append across months atomically, including duplicates and full destinations",()=>{
  const to="2025-01-01";
  const cal=editDay(editDay(calendar(),leap,"出差\n✓ 🔵 订票"),to,"元旦");
  const e=new EditorSession(board(cal),camera);
  const copy=transferNote(cal,leap,cal.entries[leap],1,to,true);
  assert.equal(copy.entries[leap],cal.entries[leap]);
  assert.equal(copy.entries[to],"元旦\n✓ 🔵 订票");
  const moved=transferNote(cal,leap,cal.entries[leap],1,to,false);
  assert.equal(moved.month,"2025-01");
  assert.deepEqual(moved.entries,{[leap]:"出差",[to]:"元旦\n✓ 🔵 订票"});
  assert.ok(put(e,moved));e.undo();assert.deepEqual(e.doc.objects[cal.id],cal);
  e.redo();assert.deepEqual(e.doc.objects[cal.id],moved);
  assert.equal(transferNote(moved,leap,"出差",0,to,false).entries[leap],undefined);
  const full=editDay(cal,to,"a".repeat(MAX_DAY_TEXT));
  for(const date of [leap,"2024-13-01",to]){
    assert.throws(()=>transferNote(full,leap,cal.entries[leap],0,date,false));
  }
  assert.equal(full.entries[leap],cal.entries[leap]);
});

test("calendar and layer searches include other months and only the current version of a draft",()=>{
  const cal=editDay(editDay(calendar(),"2027-01-01","✓ 🔴 QA 交付"),leap,"旧版");
  const results=(key:string)=>[...searchCalendar(cal,key,leap,"\nqa 准备")];
  assert.deepEqual(results("QA").map(m=>[m.date,m.index]),[[leap,1],["2027-01-01",0]]);
  assert.deepEqual(results("旧版"),[]);
  assert.equal(results("2027-01").length,1);
  const layers=new LayerSearch();
  assert.deepEqual(layers.list(board(cal),"交付"),[cal.id]);
  assert.deepEqual(layers.list(board(cal),"2027-01-01"),[cal.id]);
});

test("dates stay unlabelled across months and years, including schedules on former holidays",()=>{
  assert.equal(calendarHoliday("2026-01-01"),"");
  const item=editDay(calendar(),"2026-01-01","取件");
  for(const year of [2022,2024,2026,2027,2028,2030,2126]){
    for(let i=1;i<=12;i++){
      const month=calendarMonth(item,year+"-"+String(i).padStart(2,"0"));
      for(const {day} of calendarGrid(month).cells)assert.equal(calendarHoliday(day,month),"",day);
    }
  }
  const markdown=encodeBoardMarkdown(board(item),"日历");
  assert.match(markdown,/2026-01-01 +取件/);
  assert.doesNotMatch(markdown,/元旦/);
});

test("quick edits preserve line identity, completion and color, even with blank draft rows",()=>{
  const value="同名\n\n✓ 🔵 同名\n同名";
  assert.equal(writeNote(value,2," 调整 "),"同名\n\n✓ 🔵 调整\n同名");
  assert.equal(writeNote(value,2,""),"同名\n\n同名");
  assert.equal(writeNote(value,undefined,"下一条"),value+"\n下一条");
  assert.equal(writeNote("",undefined,"  新增  "),"新增");
  assert.equal(writeNote(value,undefined," "),value);
  assert.throws(()=>writeNote(value,1,"改错行"));
  assert.throws(()=>writeNote(value,0,"两\n行"));
  assert.throws(()=>writeNote("甲".repeat(3999),undefined,"乙"),/4000/);
  assert.throws(()=>writeNote(value,2,"乙".repeat(4000)),/4000/);
});

test("compact cells reveal legible text on zoom, overflow opens checklist and date labels are independent of weekends",()=>{
  const item=editDay(calendar(),leap,"开会\n审核\n归档\n提交");
  const fitted=calendarLayout(item)(.35).find(p=>p.kind==="text"&&p.text==="29");
  assert.ok(fitted?.kind==="text"&&fitted.size*.35>=11);
  for(const size of [{width:420,height:420},{width:294,height:276}]){
    const paint=calendarLayout({...item,...size});
    assert.ok(!paint(1).some(p=>p.kind==="text"&&p.text==="开会"));
    assert.ok(paint(4).some(p=>p.kind==="text"&&p.text==="开会"));
  }
  const overflow=calendarLayout(item)(1).find(p=>p.kind==="text"&&p.text==="另 2 条");
  assert.ok(overflow?.kind==="text");
  assert.equal(calendarDayView(item,leap,overflow.at,1),"list");
  assert.equal(calendarDayView(item,leap,overflow.at,2),3);
  for(const zoom of [1,2]){
    const notes=calendarLayout(item)(zoom).filter(p=>p.kind==="text"&&item.entries[leap].split("\n").includes(p.text));
    assert.equal(notes.length,zoom===1?2:4);
    notes.forEach((p,index)=>{
      assert.ok(p.kind==="text");
      assert.equal(calendarDayView(item,leap,p.at,zoom),index);
      assert.equal(calendarDayView(item,leap,p.at,.4),"write");
    });
  }
  const labels=(weekends:boolean)=>calendarLayout({...item,weekends})().flatMap(p=>p.kind==="text"?[p.text]:[]);
  assert.deepEqual(labels(true),labels(false));
  assert.deepEqual(labels(true).filter(s=>/春节|休|班/.test(s)),[]);
  const named=editHolidays(item,{"2024-02-10":"春节"});
  const label=calendarLayout(named)().find(p=>p.kind==="text"&&p.text==="春节");
  assert.ok(label?.kind==="text");
  assert.equal(calendarDayView(item,"2024-02-10",label.at,1),"write");
  assert.equal(calendarDayView(named,"2024-02-10",label.at,1),"holiday");
});

test("legacy empty labels and custom names reopen without generating defaults",()=>{
  const item={...calendar(),holidays:{"2024-02-10":"","2024-02-29":"纪念日"}};
  const doc={...board(item),schemaVersion:12} as const;
  assertDocument(doc);
  const reopened=decodeProject(encodeProject(doc,new AssetVault())).document.objects[item.id] as CalendarObject;
  assert.equal(calendarHoliday("2024-02-10",reopened),"");
  assert.equal(calendarHoliday(leap,reopened),"纪念日");
  assert.deepEqual(editHolidays(reopened,{"2024-02-10":null}).holidays,{[leap]:"纪念日"});
  assert.equal(editHolidays(reopened,{[leap]:""}).holidays,undefined);
});

test("manual date labels round-trip as v12 and clearing them preserves schedules",async()=>{
  const day="2024-02-10",cal=editDay(calendar(),day,"✓ 🔵 见朋友\n取件");
  const e=new EditorSession(board(cal),camera),vault=new AssetVault();
  const current=()=>e.doc.objects[cal.id] as CalendarObject;
  const patch=(holidays:unknown)=>executeBatch(e,vault,[{op:"update",id:cal.id,fields:{holidays}}]);
  assert.equal(editHolidays(cal,{[day]:""}),cal);
  patch({[day]:"新年", [leap]:"纪念日"});
  assert.equal(e.doc.schemaVersion,12);
  assert.equal(contentVersion([cal,current()]),12);
  assert.equal(contentVersion([current(),cal]),12);
  assert.deepEqual(current().entries,cal.entries);
  assert.equal(calendarHoliday(day,current()),"新年");
  assert.ok(new LayerSearch().list(e.doc,"纪念日").includes(cal.id));
  assert.match(encodeBoardMarkdown(e.doc,"日历"),/新年.*见朋友.*取件[\s\S]*纪念日/);
  assert.throws(()=>assertDocument({...e.doc,schemaVersion:11}));
  assert.throws(()=>assertDocument({...board(cal),schemaVersion:12}));
  for(const holiday of [null,[],{"2023-02-29":"无效"},{[day]:1},{[day]:" a"},{[day]:"a\nb"},{[day]:"甲".repeat(33)}]){
    const before=e.doc;
    assert.throws(()=>patch(holiday));assert.equal(e.doc,before);
    assert.throws(()=>assertDocument({...e.doc,objects:{[cal.id]:{...current(),holidays:holiday}}}));
  }
  patch({[day]:""});
  assert.deepEqual(current().holidays,{[leap]:"纪念日"});
  assert.equal(calendarHoliday(day,current()),"");
  assert.equal(calendarHoliday(leap,current()),"纪念日");
  assert.deepEqual(current().entries,cal.entries);
  for(const encoding of ["editable","legacy"] as const)
    assert.deepEqual(decodeProject(encodeProject(e.doc,vault,{encoding})).document,structuredClone(e.doc));
  assert.deepEqual((await readProjectArchive(await encodeProjectArchive(e.doc,vault))).document,structuredClone(e.doc));
  const clip=captureClipboard(e.doc,[cal.id],vault)!;
  assert.ok(pasteClipboard(e,vault,decodeClipboard(encodeClipboard(clip))!));
  assert.deepEqual((e.doc.objects[e.selection!] as CalendarObject).holidays,current().holidays);
  e.undo();
  patch({[day]:"春节"});
  assert.equal(current().holidays?.[day],"春节");
  patch({[day]:null,[leap]:null});
  assert.equal(e.doc.schemaVersion,11);
  assert.deepEqual(current(),cal);
  e.undo();assert.equal(calendarHoliday(day,current()),"春节");
  e.redo();assert.equal(calendarHoliday(day,current()),"");
});

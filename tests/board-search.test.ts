import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import type {BoardDocument,BoardObject,MindMap,ShapeObject,Topic} from "../core/document.ts";
import {timerDefaults} from "../core/timer.ts";
import {SearchCache,searchBoard,type SearchHit,type SearchOptions} from "../features/board-search.ts";
import {newCard} from "../features/card-content.ts";
import {createCalendar} from "../features/calendar.ts";
import {createTable} from "../features/table.ts";
import {decodeProject} from "../platform/project.ts";
import {EditorSession} from "../session/editor.ts";
import {layerSearchBoard,numberedLayers} from "./fixtures/layer-search.ts";

const at={x:0,y:0};
const sample=(name:string)=>decodeProject(readFileSync(new URL("../docs/fixtures/"+name+".mgcanvas",import.meta.url),"utf8")).document;
const winter=sample("Task-Links"),booking=sample("M5AI-Topic-Tree");
const find=(doc:BoardDocument,query:string,cache?:SearchCache,include?:(id:string)=>boolean)=>
  [...searchBoard(doc,query,include,cache)].filter((hit):hit is SearchHit=>!!hit);
const match=(doc:BoardDocument,query:string,options:SearchOptions,cache?:SearchCache)=>
  [...searchBoard(doc,query,undefined,cache,options)].filter((hit):hit is SearchHit=>!!hit);
function board(...items:BoardObject[]):BoardDocument{
  return {schemaVersion:16,id:"example",theme:"paper",order:items.map(i=>i.id),
    objects:Object.fromEntries(items.map(i=>[i.id,i])),assets:{}};
}

test("board search keeps four physical locations per linked task, with no projected duplicates",()=>{
  const hits=find(winter,"主视觉定稿");
  assert.deepEqual(hits.map(h=>h.kind),["topic","shape","gantt","calendar"]);
  assert.deepEqual(hits.map(h=>h.id),["plan","design","schedule","month"]);
  assert(hits[0].group&&hits.every(h=>h.group===hits[0].group));
  assert.equal(hits[0].topicId,"design");assert.equal(hits[2].taskId,"design");assert.equal(hits[2].row,2);
  assert.equal(hits[3].day,"2026-12-15");assert(hits[3].key);
  assert.equal(find(winter,"现场搭建").length,4);
  const setup=find(winter,"  现场搭建\t周然  ");
  assert.deepEqual(setup.map(h=>h.id),["plan","schedule","month"]);
  assert(setup.every(h=>h.field==="owner"&&h.text==="周然"&&h.path.includes("现场搭建")));
  assert.equal(find(winter,"主视觉定稿 2026-12-17").length,4);
  assert.equal(find(winter,"开幕 周然").length,0);
  assert.equal(find(winter,"志愿者培训")[0].day,"2026-12-12");
  assert.deepEqual(find(winter,"筹备进度").map(h=>h.field),["title"]);
});

test("short numeric terms skip projected dates by default, but explicit dates still search all task hosts",()=>{
  const cache=new SearchCache();
  for(const query of ["1","12","026"]){
    assert.deepEqual(find(winter,query,cache),[]);
    const hits=match(winter,query,{includeDates:true},cache);
    assert.equal(hits.length,21);
    assert.deepEqual(new Set(hits.map(h=>h.kind)),new Set(["topic","shape","gantt","calendar"]));
    assert(hits.every(h=>h.field==="date"&&h.text.includes(query)));
  }
  for(const query of ["2026","2026-12","12-15","2026-12-15"]){
    assert.equal(find(winter,query,cache).length,query.endsWith("15")?4:21);
    assert.deepEqual(match(winter,query,{includeDates:false},cache),[]);
  }
  assert.deepEqual(find(winter,"主视觉定稿 17",cache),[]);
  assert.deepEqual(match(winter,"主视觉定稿 17",{includeDates:true},cache).map(h=>h.field),Array(4).fill("endDate"));
  assert.deepEqual(find(winter,"1",cache),[]);
});

test("user-entered numbers, dates and owners remain searchable without inferring a match from the day",()=>{
  const day="2026-12-15";
  const doc=board({...createCalendar(at,"2026-12"),entries:{[day]:"到场登记\n第1项\n2026-12-15"},holidays:{[day]:"开放日"},
    taskLinks:[{key:"arrival",date:day,text:"到场签字",owner:"组1",progress:0}]});
  assert.deepEqual(find(doc,"1").map(h=>[h.field,h.text]),[["text","第1项"],["text",day],["owner","组1"]]);
  assert.deepEqual(find(doc,"1 到场").map(h=>h.text),["组1"]);
  assert.deepEqual(find(doc,"1 开放日"),[]);
  assert.deepEqual(match(doc,"12-15",{includeDates:false}).map(h=>h.text),[day]);
  assert.equal(match(doc,"1",{includeDates:true}).length,5);
  const item=find(doc,"1 2026").find(h=>h.path==="第1项");
  assert(item);assert.deepEqual(item.spans,[{start:0,end:4}]);
});

test("exact numeric matches skip partial numbers in both the result count and original highlights",()=>{
  const note=newCard("sticky",at,"10 21 A12 1 张，第1项，11 01\nA12\n第1项\n10");
  const doc=board(note);
  assert.equal(find(doc,"1").length,4);
  const hits=match(doc,"1",{exact:true});
  assert.equal(hits.length,2);assert.equal(hits[0].count,2);
  assert.deepEqual(hits[0].spans,[{start:10,end:11},{start:15,end:16}]);
  assert.deepEqual(hits[0].sourceSpans,hits[0].spans);
  assert.equal(hits[1].sourceStart,note.label.lastIndexOf("第1项")+1);
  assert.deepEqual(match(board({...note,label:"𝟚1，1𝟚"}),"1",{exact:true}),[]);
  assert.deepEqual(match(winter,"1",{exact:true,includeDates:true}),[]);
  assert.equal(match(winter,"12-15",{exact:true}).length,4);
});

test("exact terms use whole Latin words and complete Han fields, including each path component",()=>{
  const md=newCard("markdown",at,"# 换书日\n## 开场前\n  书券  \n备用书券\n书券登记\nbook_1 bookcase prebook book2 BOOK, **Book**!\nCafe\u0301 caféine");
  const doc=board(md),exact=(q:string)=>match(doc,q,{exact:true});
  assert.equal(exact("书券").length,1);
  assert.equal(exact("换书日 开场前 书券")[0].text.trim(),"书券");
  assert.deepEqual(exact("换书 开场前 书券"),[]);
  assert.deepEqual(exact("备用 书券"),[]);
  const [books]=exact("换书日 BOOK book");
  assert.equal(books.count,2);
  assert.deepEqual(books.sourceSpans?.map(s=>md.label.slice(s.start,s.end)),["BOOK","Book"]);
  const [cafe]=exact("CAFÉ");
  assert.equal(cafe.count,1);assert.equal(md.label.slice(cafe.sourceStart,cafe.sourceEnd),"Cafe\u0301");
});

test("collapsed descendants keep their owner, breadcrumb, sibling number and original grapheme",()=>{
  const hits=find(booking,"复核");
  assert.deepEqual(hits.map(h=>[h.id,h.topicId]),[["booking-map","dup-a"],["booking-map","dup-same"],
    ["booking-map","dup-b"],["archive-map","dup-a"],["node",undefined]]);
  assert.deepEqual(find(booking,"现场 复核").map(h=>[h.ordinal,h.foldedBy]),[["1/2","desk"],["2/2","desk"]]);
  assert.deepEqual(find(booking,"会议室预约").map(h=>h.topicId),["root"]);
  assert.equal(find(booking,"复核 归档")[0].path,"会议室预约 › 归档");
  const [hit]=find(booking,"CAFÉ");
  assert.equal(hit.text,"Cafe\u0301");assert.deepEqual(hit.spans,[{start:0,end:5}]);
  assert.deepEqual([hit.sourceStart,hit.sourceEnd],[0,5]);
  assert.equal(find(booking,"dup-a").length,0);
  assert.equal(find(booking,"保留折叠")[0].foldedBy,"closed-other");
});

test("the editable handover board matches the preview, including repeated words, locked note and two real files",()=>{
  const book=sample("Book-Handover"),rows=find(book,"书券");
  assert.deepEqual(rows.map(row=>row.kind),["markdown","markdown","sticky","cell","cell","attachment"]);
  assert.equal(rows[1].count,2);
  assert.ok(book.layerLocks?.ids.includes(rows[2].id));
  assert.equal(rows[3].path,"领用清单 › B3");assert.equal(rows[4].path,"领用清单 › B4");
  assert.equal(rows[5].text,"书券印刷稿.pdf");assert.equal(find(book,"志愿者排班.xlsx").length,1);
  assert.equal(Object.keys(book.assets).length,2);
});

test("canvas scope filters before text extraction, including hidden endpoints, without excluding locks",()=>{
  const line=winter.objects.step0;
  assert(line.kind==="connector");
  const doc={...winter,objects:{...winter.objects,step0:{...line,label:"定稿备注线"}}};
  const ed=new EditorSession(doc,{zoom:1,offset:at}),cache=new SearchCache();
  const search=()=>find(ed.doc,"定稿",cache,id=>!ed.isHidden(id)&&ed.isInEditingScope(id));
  assert.equal(search().length,5);
  ed.setLayerLocks(["schedule"],true);
  ed.setLayerVisibility(["design"],false);
  const before=ed.history;
  assert.deepEqual(search().map(h=>h.id),["plan","schedule","month"]);
  assert.equal(ed.history,before);
  ed.showAllLayers();
  assert.equal(search().length,5);
  assert.deepEqual(find(doc,"定稿",cache,id=>id==="design").map(h=>h.id),["design"]);
  assert.deepEqual([...searchBoard(doc," \t\n",()=>assert.fail("empty query scanned the board"))],[]);
});

test("long text and Markdown search visible paragraphs, not syntax, hidden links or calculated outputs",()=>{
  const md=newCard("markdown",at,"# 换书日\n## 开场前\n发放**书券**后收回[书券](https://hidden.example/)\n\n## 闭馆\n核对库存");
  const note=newCard("sticky",at,"换班提醒\n备用书券在蓝色文件夹里。");
  const todo=newCard("todo",at,"- [x] 清点书券"),calc=newCard("calculator",at,"100+107");
  const text=booking.objects["qa-label"];assert(text.kind==="text");
  const doc=board(md,note,{...todo,content:{...todo.content,title:"事项"}},
    {...calc,content:{...calc.content,title:"入场总数"}},{...text,text:"第一行\n"+"甲".repeat(8000)+"备用书券"});
  const hits=find(doc,"书券");
  assert.deepEqual(hits.map(h=>h.kind),["markdown","sticky","todo","text"]);
  const [paragraph]=find(doc,"换书日 开场前 书券");
  assert.equal(paragraph.text,"发放书券后收回书券");assert.equal(paragraph.count,2);
  assert.equal(paragraph.paragraph,3);assert.equal(paragraph.path,"换书日 › 开场前");
  assert.deepEqual(paragraph.sourceSpans?.map(m=>md.label.slice(m.start,m.end)),["书券","书券"]);
  const [cross]=find(doc,"发放书券");
  assert.equal(md.label.slice(cross.sourceStart,cross.sourceEnd),"发放**书券");
  assert.deepEqual(cross.spans,[{start:0,end:4}]);
  assert.equal(find(doc,"换班 蓝色")[0].paragraph,2);
  assert.equal(find(doc,"闭馆 书券").length,0);
  assert.equal(find(doc,"事项 清点")[0].text,"清点书券");
  assert.equal(find(doc,"入场总数")[0].field,"title");
  assert.equal(find(doc,"入场 107")[0].text,"100+107");
  assert(hits[3].text.startsWith("…")&&hits[3].text.length<64);
  assert.equal(hits[3].sourceStart,8006);
  for(const missing of ["**","hidden.example","[x]","207"])assert.deepEqual(find(doc,missing),[]);
});

test("literal case-insensitive highlighting honors original graphemes and skips inactive syntax",()=>{
  const note=newCard("sticky",at,"Cafe\u0301 😀 👩‍💻 İ7.* 終 Cafe\u0301");
  const doc=board(note);
  const hit=find(doc,"CAFÉ café")[0];
  assert.equal(hit.count,2);
  assert.deepEqual(hit.spans.map(m=>hit.text.slice(m.start,m.end)),["Cafe\u0301","Cafe\u0301"]);
  for(const [query,original] of [["💻","👩‍💻"],["i","İ"],[".*",".*"],["終","終"]]){
    const [result]=find(doc,query);
    assert.equal(note.label.slice(result.sourceStart,result.sourceEnd),original);
    assert.equal(result.text.slice(result.spans[0].start,result.spans[0].end),original);
  }
});

test("task notes, flow remarks and summary labels have separate stable targets",()=>{
  const map=booking.objects["booking-map"],shape=booking.objects.node,line=winter.objects.step0;
  assert(map.kind==="mindmap"&&shape.kind==="shape"&&line.kind==="connector");
  const doc=board({...map,topics:{...map.topics,"dup-a":{...map.topics["dup-a"],note:"值班记录"}},
    summaries:[{id:"report",topicIds:["desk","calendar"],text:"值班小结",offsetY:10}]},
    {...shape,note:"值班表"},{...line,note:"值班顺序",label:"交接"},
    {...shape,id:"control",interaction:{version:1,kind:"text",value:"值班输入",script:"值班脚本"}});
  const hits=find(doc,"值班");
  assert.deepEqual(hits.map(h=>h.kind),["note","summary","note","note"]);
  assert.equal(hits[0].topicId,"dup-a");assert.equal(hits[0].foldedBy,"desk");
  assert.equal(hits[1].summaryId,"report");
  assert.equal(find(doc,"值班 复核单")[0].id,"node");
  assert.equal(find(doc,"交接 顺序")[0].id,"step0");
});

test("tables use row-major addresses and stable keys, never combining different cells",()=>{
  const grid={...createTable(at),id:"tickets",rotation:.25,
    cells:[["岗位","物料"],["签到台","名牌"],["兑换台","纸质书券"],["机动组","备用书券"]].map(row=>row.map(text=>({text}))),
    bindingKeys:{rows:[0,1,3,2],cols:[1,0],next:4}};
  const doc={...board(grid),scriptObjects:{ids:{tickets:"表格01"},last:{表格:1},names:{tickets:"领用清单"}}};
  const cache=new SearchCache();
  const hits=find(doc,"领用清单 书券",cache);
  assert.deepEqual(hits.map(h=>[h.path,h.row,h.col,h.rowKey,h.colKey]),[["领用清单 › B3",2,1,3,0],["领用清单 › B4",3,1,2,0]]);
  for(const missing of ["表格01","签到 书券","名牌 书券","领用清单"])assert.deepEqual(find(doc,missing,cache),[]);
  assert.deepEqual(find(doc,"1 岗位",cache),[]);
  assert.deepEqual(find({...doc,scriptObjects:{...doc.scriptObjects,names:{tickets:"清单1"}}},"1 纸质",cache),[]);
  assert.equal(find(doc,"A1 岗位",cache)[0].path,"领用清单 › A1");
  assert.deepEqual(match(doc,"B3 纸质书券",{exact:true},cache).map(h=>h.row),[2]);
  assert.deepEqual(match(doc,"B3 书券",{exact:true},cache),[]);
  assert.equal(find({...doc,scriptObjects:{...doc.scriptObjects,names:{tickets:"明细"}}},"明细 备用",cache).length,1);
  const moved={...grid,cells:[...grid.cells.slice(0,2),grid.cells[3],grid.cells[2]],
    bindingKeys:{...grid.bindingKeys,rows:[0,1,2,3]}};
  const after=find(board(moved),"纸质书券",cache)[0];
  assert.equal(after.path,"B4");assert.equal(after.rowKey,hits[0].rowKey);
});

test("calendar searches all months in order and separates daily text, custom labels and linked tasks",()=>{
  const doc=board({...createCalendar(at,"2026-12"),entries:{"2027-02-01":"到场","2026-12-09":"✓ 🔵 到场登记\n第二次到场"},
    holidays:{"2026-12-09":"到场日","2026-12-07":""},
    taskLinks:[{key:"entry",date:"2026-12-09",owner:"林溪",text:"到场签字",progress:0}]});
  const hits=find(doc,"到场");
  assert.deepEqual(hits.map(h=>h.text),["到场日","到场登记","第二次到场","到场签字","到场"]);
  assert.deepEqual(hits.map(h=>h.row),[undefined,0,1,undefined,0]);
  assert.equal(hits[0].field,"holiday");assert.equal(hits[3].key,"entry");assert.equal(hits[4].day,"2027-02-01");
  assert.equal(find(doc,"2026-12-09 到场").length,4);assert.equal(find(doc,"2026-12-07").length,0);
  assert.equal(find(doc,"登记 签字").length,0);assert.equal(find(doc,"林溪 签字")[0].text,"林溪");
});

test("file names, tiers including the pool, timer and section descriptions are distinct from internal data",()=>{
  const tier=newCard("tier",at,"书摊推荐");
  const doc=board({...tier,content:{...tier.content,ranking:{
    tiers:[{name:"首选",color:"#ff8177",items:[{text:"旧书摊"}]}],pool:[{text:"绘本摊"}]}}},
    {kind:"section",id:"zone",title:"阅读区",description:"两个书摊",color:"blue",at,width:240,height:160,rotation:0},
    {kind:"timer",id:"clock",title:"收摊提醒",at,...timerDefaults},
    {kind:"attachment",id:"internal",at,width:200,height:120,rotation:0,name:"书摊图.pdf",reference:{kind:"relative",path:"./internal/files/original.pdf"}});
  assert.deepEqual(find(doc,"摊").map(h=>[h.kind,h.field]),[["tier","title"],["tier","item"],["tier","item"],
    ["section","description"],["timer","title"],["attachment","title"]]);
  assert.equal(find(doc,"首选 书摊")[0].row,0);
  assert.equal(find(doc,"绘本")[0].row,1);
  assert.equal(find(doc,"阅读区 书摊").length,1);
  assert.equal(find(doc,"internal").length,0);
});

test("cached projections follow board order and skip nonmatching work across 20,000 layers",()=>{
  const base=numberedLayers(20000),cache=new SearchCache();
  let reads=0;
  const objects=Object.fromEntries(base.order.map(id=>{
    const item=base.objects[id] as ShapeObject;
    return [id,{...item,get label(){reads++;return item.label;}}];
  }));
  const doc={...base,objects};
  const scan=searchBoard(doc,"absent",undefined,cache);
  const start=scan.next();
  assert(!start.done&&start.value===undefined&&reads<100);scan.return(undefined);
  assert.deepEqual(find(doc,"batch 19999",cache).map(h=>h.id),["s-19999"]);
  // The one object suspended at the checkpoint may be read again after cancellation.
  const full=reads;
  assert(full>=20000&&full<=20001);
  const reversed={...doc,order:[...doc.order].reverse()};
  assert.deepEqual(find(reversed,"Batch 0000",cache).slice(0,2).map(h=>h.id),["s-10000","s-9"]);
  assert.equal(reads,full);
  cache.clear();
  assert.equal(find(layerSearchBoard(),"review 东区",cache).length,2);
});

test("a single 10,000-cell table and a long document both yield on misses and resume with complete results",()=>{
  const table={...createTable(at),cells:Array.from({length:100},(_,r)=>Array.from({length:100},(_,c)=>({text:r===99&&c===99?"终点":"…"})))};
  const md={...newCard("markdown",at),label:"说明\n".repeat(10000)+"终点"};
  for(const doc of [board(table),board(md)]){
    const cache=new SearchCache(),scan=searchBoard(doc,"终点",undefined,cache);
    assert.deepEqual(scan.next(),{done:false,value:undefined});
    scan.return(undefined);
    const hits=find(doc,"终点",cache);
    assert.equal(hits.length,1);
    if(hits[0].kind==="cell")assert.equal(hits[0].path,"CV100");
    else assert.equal(hits[0].paragraph,10001);
  }
  const [hit]=find(board({...md,label:"复".repeat(30000)}),"复");
  assert.equal(hit.count,30000);assert.equal(hit.sourceSpans?.length,16);
});

test("16,000 levels are traversed iteratively, retaining full ancestor matching and a bounded display path",()=>{
  const n=16000,topics:Record<string,Topic>=Object.create(null);
  for(let i=0;i<n;i++){
    const text=i===0?"根部":i===53?"中间":i===n-1?"深处目标":"层";
    topics["t"+i]={id:"t"+i,text,childIds:i===n-1?[]:["t"+(i+1)],collapsed:i%31===0};
  }
  const map:MindMap={kind:"mindmap",id:"chain",origin:at,layout:"right",rootId:"t0",topics};
  const doc=board(map),cache=new SearchCache();
  const [hit]=find(doc,"根部 中间 目标",cache);
  assert.equal(hit.topicId,"t15999");assert.equal(hit.foldedBy,"t0");assert(hit.path.startsWith("根部 › …")&&hit.path.length<32);
  assert.equal(find(doc,"根部 层",cache).length,n-3);
  assert.equal(find(doc,"根部",cache).length,1);
  assert(map.topics.t0.collapsed);
});

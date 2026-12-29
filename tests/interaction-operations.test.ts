import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {EditorSession} from "../session/editor.ts";
import {AssetVault} from "../features/image-assets.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {encodeProjectArchive,readProjectInput} from "../platform/project-archive.ts";
import {planBoardOperations} from "../features/board-commands.ts";
import {compileScript} from "../features/interaction-script.ts";
import {activateProgram,contextFor,scriptInputs} from "../features/interaction-programs.ts";
import {transactionFor,lookup,choices,controlWrites} from "../features/interaction-edits.ts";
import {watchRules} from "../features/interaction-rules.ts";
import type {PlanningOptions} from "../features/interaction-planner.ts";
import {cleanup,rememberGenerated,staleMapping} from "../features/interaction-cleanup.ts";
import {planCommands} from "../features/interaction-planner.ts";
import type {Interaction} from "../core/interactions.ts";

function example(title:string){
  const source=readFileSync("docs/Scripting.md","utf8").split(/^### /m).find(section=>section.startsWith(title));
  const code=source?.match(/^```text\r?\n([\s\S]*?)\r?\n```/m)?.[1];
  assert.ok(code);return code;
}
const demo=()=>new EditorSession(decodeProject(readFileSync("docs/fixtures/Interaction-Tasks.mgcanvas","utf8")).document,{zoom:1,offset:{x:0,y:0}});
const source={id:"result"},record={id:"report",row:0,col:1},placeholder={id:"again"},grid={id:"report"};
const task={id:"project",topicId:"acceptance"};
function configure(e:EditorSession,script:string,options:Partial<Interaction>={}){
  const interaction:Interaction={version:2,kind:"button",command:"script",script,aliases:{source,record,grid,task},...options};
  assert.ok(e.commitEdit({label:"配置",patches:[{op:"putObject",value:{...e.doc.objects.handover,interaction}}]},e.generation));
  assert.equal(e.doc.schemaVersion,10);
}
function plan(e:EditorSession,available=(id:string)=>!e.isLocked(id)&&!e.isHidden(id),options:PlanningOptions={}){
  const c=e.doc.objects.handover.interaction!;
  const inputs=contextFor(c,lookup(e.doc)),program=compileScript(c.script!,inputs,true);
  const result=planCommands(e.doc,"handover",c,program,available,(prior,ops)=>planBoardOperations(e,prior,ops),options);
  return {...result,...e.prepareConfirmation(result.tx)};
}
test("script creates, connects, edits and removes in one confirmed history entry",async()=>{
  const e=demo();
  configure(e,example("示例五"),{aliases:{source,record,placeholder},retain:"reuse"});
  const before=e.doc;
  assert.throws(()=>plan(e,id=>id!==placeholder.id),/锁定/);
  const run=plan(e);
  assert.equal(e.doc,before);
  const id=run.views[0].ref.id;
  assert.equal(run.after.objects[id].kind,"shape");
  assert.ok(Object.values(run.after.objects).some(o=>o.kind==="connector"&&o.label==="送审"&&o.to.kind==="anchor"&&o.to.objectId===id));
  run.commit();
  assert.throws(()=>run.commit(),/预演/);
  assert.equal(e.doc.objects.again,undefined);
  const t=e.doc.objects.report;
  assert.ok(t.kind==="table"&&t.cells[0][1].text==="复核中");
  assert.ok(e.doc.objects.handover.interaction?.aliases?.placeholder.lost);
  assert.equal(e.doc.objects.handover.interaction?.outputs?.review.id,id);
  const vault=new AssetVault();
  for(const doc of [decodeProject(encodeProject(e.doc,vault)).document,decodeProject(encodeProject(e.doc,vault,{encoding:"editable"})).document,
    (await readProjectInput(await encodeProjectArchive(e.doc,vault))).document]){
    assert.equal(doc.schemaVersion,10);
    assert.equal(doc.objects.handover.interaction?.outputs?.review.id,id);
  }
  e.undo();assert.equal(e.doc,before);e.redo();assert.ok(e.doc.objects[id]);
});
test("named results survive repeated runs, stale previews do not",()=>{
  const e=demo();
  configure(e,`let sheet = table.create(3, 3, 40, 20)
let row = table.append(sheet)
let col = table.column(sheet, 2)
let cell = row.cell(row, col)
cell.set(cell, "OK")`,{retain:"reuse"});
  const stale=plan(e);
  plan(e).commit();assert.throws(stale.commit,/预演/);
  const sheet=e.doc.objects.handover.interaction!.outputs!.sheet.id;
  plan(e).commit();
  const table=e.doc.objects[sheet];
  assert.ok(table.kind==="table");
  assert.equal(table.cells.length,4);
  assert.equal(table.cells[3][1].text,"OK");
});
test("range calculations and stable rows compose with insert, move and sort",()=>{
  const e=demo();
  configure(e,`let r = table.append(grid)
let first = table.cell(grid, 2, 1)
let last = table.cell(grid, 2, 2)
let area = range.between(first, last)
range.fill(area, "17")
range.format(area, "fill", "#AADDEE")
let total = range.sum(area)
let c = table.column(grid, 2)
table.insert(grid, 2)
row.move(r, -1)
table.sort(c, "desc")
let found = table.find(c, "17")
let hit = row.cell(found, c)
cell.set(hit, total)`);
  const before=e.doc;plan(e).commit();
  const table=e.doc.objects.report;
  assert.ok(table.kind==="table");
  assert.deepEqual(table.cells.map(row=>row.map(c=>c.text)),[["验收记录","尚未签收"],["17","34"],["",""]]);
  e.undo();assert.equal(e.doc,before);
});
test("mindmap and group creation and field operations share one plan",()=>{
  const e=demo();
  configure(e,`let root = map.create("发布", 0, 80)
let a = topic.create(root, "启动")
let b = topic.create(root, "复查")
topic.move(b, a)
task.complete(b)
let one = shape.create("审批", 100, 100, "diamond")
let two = element.duplicate(one, 240, 0)
let team = group.create(one, two)
group.move(team, 32, 64)
view.gantt(b)`);
  const before=e.doc;const run=plan(e);run.commit();
  const {id,topicId}=run.views[0].ref,m=e.doc.objects[id];
  assert.ok(m.kind==="mindmap"&&m.topics[topicId!].completed);
  assert.equal(Object.keys(m.topics).length,3);
  e.undo();assert.equal(e.doc,before);
});
test("bad operations fail closed in a private draft",()=>{
  for(const script of ['table.cell(grid, 3, 2)','let r = table.row(grid, 1)\nrow.remove(r)',
    'table.create(200, 200, 0, 0)','let r = table.create(100, 100, 0, 0)\nrange.fill(r, "X")',
    'let x = table.column(grid, 1)\ntable.find(x, "未知")','element.remove(source)\nview.locate(source)',
    'element.move("result", 0, 0)','element.remove(task)','let x = element.remove(source)']){
    const e=demo();configure(e,script);const before=e.doc;
    assert.throws(()=>plan(e),script);
    assert.equal(e.doc,before);
  }
});

test("automatic scripts create once under explicit activation, and only reuse their named result",()=>{
  const e=demo();
  configure(e,'let badge = shape.create("状态", 40, 20)\ncontent.set(badge, event.value)',{
    command:"set",trigger:"change",kind:"display",field:"status",target:task,retain:"reuse"});
  const c=e.doc.objects.handover.interaction!;
  const program=compileScript(c.script!,contextFor(c,lookup(e.doc)),true);
  const programs=new Map([["handover",activateProgram(c,program)]]);
  const rule=watchRules(e.doc,programs)!;
  e.prepareInteraction=tx=>rule(e.doc,tx,id=>!!e.doc.objects[id]);
  const fire=(value:string)=>e.commitEdit(transactionFor(lookup(e.doc),[{target:task,field:"status",value}]),e.generation);
  const before=e.doc;
  assert.ok(fire("done"));
  const id=e.doc.objects.handover.interaction!.outputs!.badge.id;
  const result=()=>e.doc.objects[id] as {label:string};
  assert.equal(result().label,"done");
  assert.ok(fire("blocked"));
  assert.equal(result().label,"blocked");
  assert.equal(e.doc.order.length,before.order.length+1);
  e.undo();e.undo();assert.equal(e.doc,before);
  assert.throws(()=>activateProgram({...c,retain:undefined},program),/复用/);
  const removed=compileScript("element.remove(source)",contextFor(c,lookup(e.doc)),true);
  assert.throws(()=>activateProgram(c,removed),/命名/);
});
test("script records, column mappings and field writes remain in the same document transaction",()=>{
  const e=demo();
  configure(e,`let first = table.cell(grid, 1, 1)
table.records(first, root)
let status = table.cell(grid, 2, 2)
table.map(status, 1, "status", true)`,{aliases:{grid,root:{id:"project",topicId:"root"}}});
  const before=e.doc;
  plan(e).commit();
  const report=e.doc.objects.report;
  assert.ok(report.kind==="table");
  assert.equal(report.interaction?.links?.length,(report.cells.length-1)*2);
  e.undo();assert.equal(e.doc,before);
});

test("bounded row operations cover current click, selected block, fixed membership, filtered rows and cross-table copy",()=>{
  const e=demo();
  configure(e,`let clicked = table.clicked(grid)
let selected = table.selection(grid)
let fixed = range.fixed(selected)
let r = table.row(grid, 1)
let copy = row.duplicate(r)
let c = table.column(grid, 2)
let full = table.column(grid, 1)
let first = table.cell(grid, 2, 2)
range.fill(first, "完成")
let filtered = range.filter(full, c, "完成")
range.format(filtered, "fill", "#AABBCC")
let dest = table.create(2, 2, 100, 300)
let start = table.cell(dest, 1, 1)
range.copy(filtered, start)
let n = range.count(fixed)
cell.set(clicked, n)`,{retain:"reuse"});
  assert.throws(()=>plan(e),/点击/);
  const run=plan(e,undefined,{clicked:record,selection:()=>({anchor:{row:0,col:0},focus:{row:0,col:1}})});
  run.commit();
  const t=e.doc.objects.report,copy=e.doc.objects[e.doc.objects.handover.interaction!.outputs!.dest.id];
  assert.ok(t.kind==="table"&&copy.kind==="table");
  assert.equal(t.cells[0][1].text,"2");assert.equal(t.cells[1][1].text,"完成");
  assert.equal(t.cells[0][0].style,undefined);assert.equal(copy.cells[0][0].style?.background,"#AABBCC");
  assert.equal(copy.cells[0][0].text,"验收记录");
});
test("scripts can create, bind and edit a Gantt chart independently of the component library",()=>{
  const e=demo();
  configure(e,`let chart = control.create("gantt", "计划", 40, 20)
control.bind(chart, task, "date")
content.set(chart, "交付计划")`,{retain:"reuse"});
  const before=e.doc;
  const run=plan(e);
  assert.equal(e.doc,before);run.commit();
  const id=e.doc.objects.handover.interaction!.outputs!.chart.id;
  const item=e.doc.objects[id];
  assert(item.kind==="shape"&&item.label==="交付计划"&&item.width>=260&&item.height>=120);
  assert.equal(item.interaction?.kind,"gantt");
  assert.deepEqual(item.interaction?.target,task);
  e.undo();assert.equal(e.doc,before);e.redo();assert.deepEqual(e.doc.objects[id],item);
});
test("control, path and ink generation use typed commands and can be undone together",()=>{
  const e=demo();
  configure(e,`let check = control.create("checkbox", "已验收", 0, 160, task, "completed")
let list = control.create("select", "已选", 200, 160, record, "text", "尚未签收|已签收")
control.options(list, grid)
let independent = task.create("核对", 50, 50)
task.after(independent, task, 2)
let points = table.create(3, 2, 230, 100)
let a = table.row(points, 1)
let b = table.row(points, 2)
let c = table.row(points, 3)
range.fill(a, 0)
range.fill(b, 20)
range.fill(c, 80)
let line = path.create(points)
let ink = ink.create(points, 3, "#1144AA")`,{retain:"reuse"});
  const before=e.doc;plan(e).commit();
  const outputs=e.doc.objects.handover.interaction!.outputs!,ref=(name:string)=>e.doc.objects[outputs[name].id];
  assert.equal(ref("check").interaction?.field,"completed");
  assert.deepEqual(ref("list").interaction?.options,["验收记录","尚未签收"]);
  assert.equal(ref("independent").interaction?.task?.gap,2);
  assert.equal(ref("line").kind,"path");
  assert.equal(ref("ink").kind,"ink");e.undo();assert.equal(e.doc,before);
});
test("lock commands use their own history entry and cannot hide edits",()=>{
  const e=demo();
  configure(e,'element.lock(source)');
  plan(e).commit();assert.ok(e.isLocked(source.id));e.undo();
  configure(e,'element.move(source, 0, 10)\nelement.lock(source)');
  assert.throws(()=>plan(e),/单独/);
});
test("branch scheduling respects weekdays, and predecessor cycles fail without edits",()=>{
  const e=demo(),aliases={root:{id:"project",topicId:"root"},task,cable:{id:"project",topicId:"cable"}};
  configure(e,'gantt.schedule(root, "2027-05-01", 0, true)',{aliases});
  const before=e.doc;plan(e).commit();
  const map=e.doc.objects.project;
  assert.ok(map.kind==="mindmap");assert.equal(map.topics.cable.date,"2027-05-03");
  assert.equal(map.topics.acceptance.date,"2027-05-10");
  e.undo();assert.equal(e.doc,before);
  configure(e,'task.after(cable, task)',{aliases});
  assert.throws(()=>plan(e),/循环/);
});
test("workflow generation connects rows exactly once",()=>{
  const e=demo();
  configure(e,`let row = table.row(grid, 1)
row.duplicate(row)
let first = table.cell(grid, 1, 1)
table.nodes(first, 500, 100)
table.connect(first)
table.connect(first)`);
  const before=e.doc;plan(e).commit();
  const edges=Object.values(e.doc.objects).filter(o=>o.kind==="connector");
  assert.equal(edges.length,1);
  e.undo();assert.equal(e.doc,before);
});
test("external operations are explicit, allowlisted, isolated intents without a document patch",()=>{
  const e=demo();
  configure(e,'board.request("export.png")');
  const p=plan(e);assert.equal(p.request?.action,"project-export-png");assert.equal(p.tx.patches.length,0);
  for(const script of ['board.request("export.png")\nelement.remove(source)','board.request("window-close")','board.request("attachment.save")']){
    configure(e,script);const before=e.doc;assert.throws(()=>plan(e));assert.equal(e.doc,before);
  }
});

test("manual range example sums numeric text and keeps the result in one entry",()=>{
  const e=demo();
  configure(e,`table.append(grid)
table.append(grid)
table.append(grid)
let amounts = table.column(grid, 2)
range.fill(amounts, 15)
`+example("示例六"));
  const before=e.doc;plan(e).commit();
  const t=e.doc.objects.report;assert.ok(t.kind==="table");
  assert.equal(t.cells[0][1].text,"45");
  assert.equal(t.cells[3][1].style?.background,"#D8EFE9");
  e.undo();assert.equal(e.doc,before);
});
test("clicked cells can address the task of their row, after stable row assignment",()=>{
  const e=demo();
  configure(e,`table.bind(record, task, "status")
let action = table.clicked(grid)
let column = table.column(grid, 2)
let targetCell = row.cell(action, column)
let job = table.linked(targetCell)
task.complete(job)`);
  const result=plan(e,undefined,{clicked:{...record,col:0}});result.commit();
  const m=e.doc.objects.project;assert.ok(m.kind==="mindmap");
  assert.equal(m.topics.acceptance.completed,true);
  const t=e.doc.objects.report;assert.ok(t.kind==="table");assert.equal(t.cells[0][1].text,"已完成");
});

test("template generation copies only appearance and layout uses the ordinary flow engine",()=>{
  const e=demo();
  configure(e,`let row = table.row(grid, 1)
row.duplicate(row)
let first = table.cell(grid, 1, 1)
table.generate(first, sample, 1500, 1300)
table.connect(first)
let second = table.cell(grid, 2, 1)
let one = table.linked(first)
let two = table.linked(second)
layout.flow(one, two)`,{aliases:{grid,sample:{id:"accept"}}});
  const before=e.doc;
  const run=plan(e);run.commit();
  const table=e.doc.objects.report,links=table.interaction!.links!;
  assert.equal(links.length,2);
  const nodes=links.map(l=>e.doc.objects[l.task.id]);
  assert.ok(nodes.every(n=>n.kind==="shape"&&!n.interaction&&n.label==="验收记录"));
  e.undo();assert.equal(e.doc,before);
});
test("deleting a branch rejects later uses, and control rebinding keeps task identity",()=>{
  const e=demo();
  configure(e,'topic.remove(task)\ntask.complete(task)');
  assert.throws(()=>plan(e),/失效/);
  configure(e,'control.bind(check, other, "progress")',{aliases:{check:{id:"slider"},other:{id:"project",topicId:"cable"}}});
  const before=e.doc;
  plan(e).commit();assert.equal(e.doc.objects.slider.interaction?.target?.topicId,"cable");
  e.undo();assert.equal(e.doc,before);
});

test("table structural commands require the right axis and never infer row 1 from the table",()=>{
  for(const script of ["column.remove(grid)","let c = table.column(grid, 1)\nrow.remove(c)",
    "let r = table.row(grid, 1)\ncolumn.move(r, 1)","row.duplicate(record)","column.remove(record)"]){
    const e=demo();configure(e,script);const before=e.doc;
    assert.throws(()=>plan(e),/行引用|列引用/);
    assert.equal(e.doc,before);
  }
  for(const [axis,other] of [["row","column"],["column","row"]]){
    const e=demo();configure(e,`let t = table.create(2, 2, 0, 0)
let keep = table.${axis}(t, 2)
let drop = table.${other}(t, 1)
${other}.remove(drop)
range.fill(keep, "原轴")`);
    const prepared=plan(e);
    assert.ok(prepared.details.some(d=>d.includes("删除第 1")&&d.includes("格")));
    prepared.commit();
    const t=e.doc.objects[e.doc.order.at(-1)!];assert.ok(t.kind==="table");
    assert.deepEqual(t.cells.flat().map(c=>c.text),["","原轴"]);
  }
});
test("record generation, mapping and connections use exactly the filtered members",()=>{
  for(const tasks of [true,false]){
    const e=demo();
    configure(e,`let t = table.create(3, 3, 0, 0)
let a = table.column(t, 1)
let b = table.column(t, 2)
let c = table.column(t, 3)
range.fill(a, "复核")
range.fill(b, "保留")
let skip = table.cell(t, 2, 2)
range.fill(skip, "跳过")
let list = range.filter(a, b, "保留")
${tasks?'table.tasks(list, root)\nlet dest = range.filter(c, b, "保留")\ntable.map(dest, 1, "status", true)':'table.nodes(list, 60, 40)\ntable.nodes(list, 60, 40)\ntable.connect(list)'}`,{aliases:{root:{id:"project",topicId:"root"}}});
    const before=e.doc,prepared=plan(e);prepared.commit();
    const t=e.doc.objects[prepared.change.added[0]];assert.ok(t.kind==="table");
    const links=t.interaction!.links!;
    assert.deepEqual(links.map(l=>l.cell.row),tasks?[0,2,0,2]:[0,2]);
    if(!tasks)assert.equal(prepared.change.added.length,4);
    e.undo();assert.equal(e.doc,before);e.redo();
    assert.equal(e.doc.objects[t.id].interaction!.links!.length,links.length);
  }
});

test("a layer-only change validates a complete immutable permutation, undo and stale selection boundaries",()=>{
  const e=demo();
  configure(e,'element.order(source, "front")');
  const before=e.doc;
  const result=plan(e);
  assert.equal(result.after.order.at(-1),"result");
  assert.equal(result.after.objects,before.objects);
  assert.ok(Object.isFrozen(result.after.order));
  result.commit();
  const unchanged=e.doc;
  plan(e).commit();assert.equal(e.doc,unchanged);
  e.undo();assert.equal(e.doc,before);
  for(const ids of [[...before.order.slice(1),before.order[1]],before.order.slice(1),[...before.order.slice(1),"not_here"]]){
    assert.throws(()=>e.prepareConfirmation({label:"bad order",patches:[{op:"setOrder",ids}]}));
    assert.equal(e.doc,before);
  }
});

test("overlapping snapshot writes identify the winning field at its stable address",()=>{
  const e=demo();configure(e,'cell.set(record,"甲")\nrange.fill(record,"乙")');
  const result=plan(e);
  assert.ok(result.details.some(line=>line.includes("重叠写入")&&line.includes("B1")&&line.includes("甲")&&line.includes("第 1 行")&&line.includes("第 2 行")));
  assert.equal(result.rangeWrites[0].value,"甲");
  result.commit();const t=e.doc.objects.report;assert.ok(t.kind==="table");assert.equal(t.cells[0][1].text,"甲");
});

test("persistent named members, column checks and single-axis sizing use the ordinary table model",()=>{
  const e=demo();
  configure(e,`let t = table.create(3, 3, 200, 100)
let first = table.cell(t, 1, 1)
let last = table.cell(t, 3, 1)
range.fill(first, "0012")
range.fill(last, "0013")
let keys = range.pick(first, last)
range.check(keys, "unique")
range.check(keys, "integer")
range.check(keys, "enum", "0012|0013")
row.height(t, 50)
column.width(t, 120)
row.fit(t)
column.fit(t)
row.even(t)
column.even(t)
range.right(t)
let c = table.column(t, 3)
range.down(c)`);
  plan(e).commit();
  const t=e.doc.objects[e.doc.order.at(-1)!];assert.ok(t.kind==="table");
  assert.deepEqual(t.cells.map(r=>r.map(c=>c.text)),[["0012","0012","0012"],["","","0012"],["0013","0013","0012"]]);
  for(const [value,type] of [["","required"],["101%","progress"],["2027-02-29","date"],["no","boolean"],["Infinity","number"]]){
    configure(e,`range.fill(record, "${value}")\nrange.check(record, "${type}")`);
    const before=e.doc;assert.throws(()=>plan(e),/第 1 行第 2 列/);assert.equal(e.doc,before);
  }
});
test("strict task matching checks duplicates in the input, and saves stable topic references",()=>{
  const e=demo(),aliases={grid,root:{id:"project",topicId:"root"}};
  const match=`let first = table.cell(grid, 1, 1)
let status = table.cell(grid, 1, 2)
range.fill(first, "acceptance")
table.matchBy(status, root, 1, "id", "status", true)`;
  configure(e,match.replace("table.matchBy","let r = table.row(grid, 1)\nrow.duplicate(r)\ntable.matchBy"),{aliases});
  assert.throws(()=>plan(e),/键重复/);
  configure(e,match,{aliases});plan(e).commit();
  const t=e.doc.objects.report;assert.ok(t.kind==="table");assert.equal(t.cells[0][1].text,"进行中");
  assert.deepEqual(t.interaction!.links![0].task,task);
});
test("a dropdown resolves the current column on demand after appending rows and reopening",()=>{
  const e=demo();configure(e,`let first = table.cell(grid, 1, 1)
let list = control.create("select","负责人",0,0,task,"owner","初始")
control.source(list,first)
let r = table.append(grid)
let col = table.column(grid, 1)
let second = row.cell(r,col)
cell.set(second,"陈宁")`,{retain:"reuse"});
  const map=e.doc.objects.project;assert.ok(map.kind==="mindmap");
  const owner=map.topics.acceptance.work?.owner;
  if(owner)e.commitEdit(transactionFor(lookup(e.doc),[{target:task,field:"owner",value:""}]),e.generation);
  plan(e).commit();
  const doc=decodeProject(encodeProject(e.doc,new AssetVault())).document,get=lookup(doc);
  const list=doc.objects.handover.interaction!.outputs!.list.id;
  assert.deepEqual(choices(get,doc.objects[list].interaction!),["验收记录","陈宁"]);
  assert.equal(controlWrites(get,list,"陈宁")[0].value,"陈宁");
  assert.throws(()=>controlWrites(get,list,"初始"),/选项/);
});

test("manual drawing recipe arranges, connects and groups as one reversible edit",()=>{
  const e=demo();configure(e,example("示例七"),{retain:"reuse"});
  const before=e.doc,result=plan(e);assert.equal(e.doc,before);result.commit();
  const after=e.doc,out=after.objects.handover.interaction!.outputs!,obj=(name:string)=>after.objects[out[name].id];
  const b=obj("b"),edge=obj("edge");
  assert.ok(b.kind==="shape"&&b.at.x===300);
  assert.ok(edge.kind==="connector"&&edge.routing==="curve"&&edge.arrowhead==="open"&&edge.linePattern==="dashed");
  assert.deepEqual(edge.from,{kind:"anchor",objectId:out.a.id,portId:"east"});
  assert.deepEqual(edge.waypoints,[{x:200,y:96}]);
  assert.equal(obj("area").kind,"section");
  assert.ok(Object.values(after.flowGroups!.members).some(ids=>ids.length===3));
  e.undo();assert.equal(e.doc,before);e.redo();assert.equal(e.doc,after);
});

test("ports resolve against draft objects and branch edits respect topic scope",()=>{
  const e=demo();configure(e,`let root = map.create("里程碑", 0, 0)
let a = topic.create(root, "记录")
let b = topic.create(a, "准备", "before")
let first = topic.child(root, 1)
let home = topic.parent(first)
let found = topic.find(home, "准备")
topic.align(found, "center")
map.theme(home, "mint")
map.skin(home, "capsule")
map.spacing(home, 24, 1)
branch.layout(first, "right")
let x = shape.create("对账", 420, 150)
let edge = line.create(0, 0, 500, 400, "end")
link.bind(edge, "from", x, "south")
link.detach(edge, "from")
link.free(edge, "to", 600, 150)
link.bind(edge, "to", found, "east")
link.waypoint(edge, 1, 200, 300)
link.unpin(edge, 1)`,{retain:"reuse"});
  plan(e).commit();
  const out=e.doc.objects.handover.interaction!.outputs!,m=e.doc.objects[out.root.id],l=e.doc.objects[out.edge.id];
  assert.ok(m.kind==="mindmap"&&m.theme==="mint"&&m.skin==="capsule"&&m.spacing===24);
  const topic=m.topics[out.b.topicId!];
  assert.equal(topic.appearance?.align,"center");assert.equal(topic.branchStructure?.layout,"right");
  assert.ok(l.kind==="connector"&&l.to.kind==="anchor"&&l.to.topicId===topic.id&&l.from.kind==="free"&&l.from.point.y>150&&!l.waypoints.length);
});

test("vector and ink edits, image reuse and explicit basic control copies preserve references",()=>{
  const e=demo();
  assert.ok(e.commitEdit({label:"图片",patches:[
    {op:"putAsset",value:{id:"photo",mime:"image/png",pixelWidth:200,pixelHeight:100}},
    {op:"putObject",value:{id:"pic",kind:"image",assetId:"photo",at:{x:0,y:0},width:30,height:50,rotation:0}}
  ]},e.generation));
  configure(e,`let points = table.create(3, 2, 100, 100)
let a = table.row(points, 1)
let b = table.row(points, 2)
let c = table.row(points, 3)
range.fill(a, 0)
range.fill(b, 20)
range.fill(c, 80)
let p = path.create(points)
path.vertex(p, 1, 0, 32)
path.curve(p, 1, true)
path.insert(p, 1)
path.close(p, true)
let stroke = ink.create(points)
ink.style(stroke, 3, "#1144AA")
image.restore(pic, 0.5)
image.ratio(pic, false)
image.shadow(pic, false)
let node = shape.create("图片", 500, 600)
node.image(node, pic)
let check = control.create("checkbox", "已验收", 0, 160, task, "completed")
let copy = element.duplicate(check, 0, 60, true)
let plain = element.duplicate(check, 0, 120)`,{aliases:{pic:{id:"pic"},task},retain:"reuse"});
  const before=e.doc;
  assert.throws(()=>plan(e,id=>id!=="pic"),/锁定/);
  plan(e).commit();
  const out=e.doc.objects.handover.interaction!.outputs!,obj=(name:string)=>e.doc.objects[out[name].id];
  const p=obj("p"),ink=obj("stroke"),pic=e.doc.objects.pic,node=obj("node");
  assert.ok(p.kind==="path"&&p.closed&&p.vertices.length===4&&p.curves);
  assert.ok(ink.kind==="ink"&&ink.baseWidth===3&&ink.color==="#1144AA");
  assert.ok(pic.kind==="image"&&pic.width===100&&pic.height===50&&pic.shadow===false&&pic.lockAspect===false);
  assert.ok(node.kind==="shape"&&node.assetId==="photo");
  assert.deepEqual(obj("copy").interaction?.target,task);
  assert.equal(obj("plain").interaction,undefined);
  e.undo();assert.equal(e.doc,before);
});

test("Markdown conversion examples preserve source, format local ranges and reopen",()=>{
  const e=demo();configure(e,example("示例八")+`
let label = text.create("甲乙丙丁", 10, 20)
text.style(label, "fontSize", 24)
text.style(label, "fontDelta", 2)
let paper = card.fromText(label, 40, 40)
text.style(paper, "fontDelta", -2)
card.paper(paper, "transparent")
text.style(paper, "underline", true)
let note = document.create("甲乙丙丁", 0, 240)
document.link(note, "https://example.org", 3, 4)
document.format(note, "bold", 1, 2)`,{retain:"reuse"});
  const before=e.doc;plan(e).commit();
  const after=e.doc,out=after.objects.handover.interaction!.outputs!,obj=(name:string)=>after.objects[out[name].id];
  const doc=obj("doc"),map=obj("root"),report=obj("report"),paper=obj("paper"),note=obj("note");
  assert.ok(doc.kind==="shape"&&doc.label==="# 交付计划\n- 设计\n- 开发");
  assert.ok(map.kind==="mindmap"&&Object.keys(map.topics).length===5);
  assert.ok(report.kind==="shape"&&report.label.includes("核对记录"));
  assert.ok(paper.kind==="shape"&&paper.fill==="transparent"&&paper.content?.fontSize===24&&paper.content.underline);
  assert.ok(note.kind==="shape"&&note.label==="**甲乙**[丙丁](https://example.org)");
  assert.deepEqual(decodeProject(encodeProject(after,new AssetVault())).document.objects[note.id],note);
  e.undo();assert.equal(e.doc,before);e.redo();assert.equal(e.doc,after);
});
test("invalid document edits, oversized outlines and mixed host calls cannot publish",()=>{
  for(const script of ['let doc = document.create("甲😀乙", 0, 0)\ndocument.format(doc, "italic", 2, 2)',
    'let doc = document.create("标题", 0, 0)\ndocument.link(doc, "file:///")',
    'topic.import(task, "'+"节点\\n".repeat(65)+'")','board.request("file.save")\ntask.complete(task)',
    'board.request("export.pdf")\nboard.request("export.svg")']){
    const e=demo();configure(e,script);const before=e.doc;
    assert.throws(()=>plan(e));assert.equal(e.doc,before);
  }
  for(const name of ["file.save","export.pdf","desktop.open","clipboard.cut","view.showAll","layout.downstream","timeline.add"]){
    const e=demo();configure(e,'board.request("'+name+'")');const preview=plan(e);
    assert.ok(preview.request?.caption);assert.equal(preview.tx.patches.length,0);
  }
});
test("table selection follows a stable row through inserts and rejects disjoint picks",()=>{
  const e=demo();configure(e,`let t = table.create(3, 2, 0, 0)
let r = table.row(t, 2)
view.range(r)
table.insert(t, 1)`);
  const result=plan(e);assert.deepEqual(result.views[0].range,{anchor:{row:2,col:1},focus:{row:2,col:0}});
  configure(e,`let t = table.create(3, 2, 0, 0)
let a = table.cell(t, 1, 2)
let b = table.cell(t, 3, 2)
let pick = range.pick(a, b)
view.range(pick)`);
  assert.throws(()=>plan(e),/连续/);
});

test("cleanup only owns unchanged local creations, never a saved or imported ID",()=>{
  for(const nodes of [true,false]){
    const e=demo();
    configure(e,"table.append(grid)\n"+(nodes?"table.nodes(record, 600, 40, 1)":"table.tasks(record, root, 1)"),
      {aliases:{record,grid,root:{id:"project",topicId:"root"}}});
    const initial=e.doc,created=plan(e);created.commit();
    assert.equal(created.generated.length,1);
    rememberGenerated(initial,e.doc,created.generated);
    const original=created.generated[0].task;
    configure(e,'let r = table.row(grid, 1)\nrow.remove(r)');
    plan(e).commit();
    const before=e.doc,links=before.objects.report.interaction!.links!;
    assert.ok(staleMapping(before,links[0]));
    const review=cleanup(before,links,()=>true);
    assert.equal(review.eligible.length,1);
    assert.throws(()=>cleanup(before,links,()=>false),/锁定/);
    const restored=decodeProject(encodeProject(before,new AssetVault())).document;
    assert.equal(cleanup(restored,restored.objects.report.interaction!.links!,()=>true).eligible.length,0);
    const native=(tx:Parameters<typeof planBoardOperations>[1],ops:readonly unknown[])=>planBoardOperations(e,tx,ops);
    const only=e.prepareConfirmation(review.plan(native,new Set()));
    assert.ok(only.after.objects[original.id]);assert.equal(only.after.objects.report.interaction?.links,undefined);
    const run=e.prepareConfirmation(review.plan(native,new Set(review.eligible)));
    assert.equal(e.doc,before);assert.equal(run.losses,undefined);
    run.commit();
    if(nodes)assert.equal(e.doc.objects[original.id],undefined);
    else{
      const map=e.doc.objects.project;
      assert.ok(map.kind==="mindmap"&&!map.topics[original.topicId!]);
    }
    e.undo();assert.equal(e.doc,before);
    const changed=transactionFor(lookup(before),[{target:original,field:"text",value:"手动修改"}]);
    assert.ok(e.commitEdit(changed,e.generation));
    assert.equal(cleanup(e.doc,e.doc.objects.report.interaction!.links!,()=>true).eligible.length,0);
  }
});

test("bound range pull and push are explicit, reject read-only input, and preserve untouched cells",()=>{
  const e=demo();
  configure(e,'table.bind(record, task, "status", true)');plan(e).commit();
  configure(e,'range.fill(record, "阻塞")\ntable.push(record)');
  const before=e.doc,push=plan(e);assert.equal(e.doc,before);push.commit();
  assert.equal(scriptInputs(lookup(e.doc),{task}).task.status,"blocked");
  e.undo();assert.equal(e.doc,before);
  configure(e,'table.bind(record, task, "status", false)');plan(e).commit();
  configure(e,'range.fill(record, "已完成")\ntable.push(record)');
  assert.throws(()=>plan(e),/只读/);
  configure(e,'range.fill(grid, "离线")\ntable.pull(record)');plan(e).commit();
  const sheet=e.doc.objects.report;
  assert.ok(sheet.kind==="table"&&sheet.cells[0][1].text==="进行中"&&sheet.cells[0][0].text==="离线");
});

test("batch generation distinguishes reusable titles and rejects unrelated bindings",()=>{
  const e=demo();
  configure(e,'table.nodes(record, 400, 200)');plan(e).commit();
  const preview=plan(e);
  assert.ok(preview.details.some(line=>line.includes("复用 1")));
  assert.equal(preview.generated.length,0);
  configure(e,'table.bind(record, task, "status", true)');plan(e).commit();
  configure(e,'table.nodes(record, 400, 200)');
  assert.throws(()=>plan(e),/其他用途/);
});

test("relative shifts move pinned routes once on both new and reused edges, then select the objects",()=>{
  const e=demo();
  configure(e,`let a = shape.create("左", 0, 0)
let b = shape.create("右", 320, 0)
let edge = link.create(a, b)
link.waypoint(edge, 1, 160, 60)
element.shift(a, 20, 40, b)
view.select(a, b)`,{retain:"reuse"});
  const before=e.doc,result=plan(e);result.commit();
  const after=e.doc,out=after.objects.handover.interaction!.outputs!;
  const a=after.objects[out.a.id],b=after.objects[out.b.id],edge=after.objects[out.edge.id];
  assert.ok(a.kind==="shape"&&a.at.x===20&&b.kind==="shape"&&b.at.x===340);
  assert.ok(edge.kind==="connector");assert.deepEqual(edge.waypoints,[{x:180,y:100}]);
  assert.deepEqual(result.views[0].ids,[a.id,b.id]);
  e.undo();assert.equal(e.doc,before);e.redo();assert.equal(e.doc,after);
  configure(e,"element.shift(left, -20, -40, right)",{aliases:{left:out.a,right:out.b}});
  assert.throws(()=>plan(e,id=>id!==edge.id),/锁定/);
  plan(e).commit();
  const moved=e.doc.objects[edge.id];assert.ok(moved.kind==="connector");
  assert.deepEqual(moved.waypoints,[{x:160,y:60}]);
  configure(e,"view.select(source, grid)\nelement.remove(grid)");
  assert.throws(()=>plan(e),/删除/);
});

test("topic.sibling respects draft ordering and fails outside the same parent",()=>{
  const e=demo();
  configure(e,`let root = map.create("计划", 0, 0)
let a = topic.create(root, "准备")
let b = topic.create(root, "交付")
let first = topic.sibling(b, -1)
let next = topic.sibling(first, 1)
task.complete(next)`,{retain:"reuse"});
  plan(e).commit();
  const out=e.doc.objects.handover.interaction!.outputs!,map=e.doc.objects[out.root.id];
  assert.ok(map.kind==="mindmap"&&map.topics[out.b.topicId!].completed&&!map.topics[out.a.topicId!].completed);
  configure(e,"let prev = topic.sibling(first, -1)",{aliases:{first:out.a}});
  assert.throws(()=>plan(e),/没有匹配/);
});

test("a native selection request stays isolated and outline search is a deferred view",()=>{
  const e=demo();
  configure(e,'board.request("selection.convertMarkdown")');
  const request=plan(e);assert.equal(request.request?.action,"convert-markdown");assert.equal(request.tx.patches.length,0);
  configure(e,'view.outline(task, "交付")');
  const search=plan(e);
  assert.equal(search.views[0].query,"交付");assert.equal(search.tx.patches.length,0);
  configure(e,'board.request("selection.duplicate")\nview.select(grid)');
  assert.throws(()=>plan(e),/单独运行/);
});

import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {EditorSession} from "../session/editor.ts";
import {AssetVault} from "../features/image-assets.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {encodeProjectArchive,readProjectInput} from "../platform/project-archive.ts";
import {planBoardOperations} from "../features/board-commands.ts";
import {compileScript} from "../features/interaction-script.ts";
import {activateProgram,contextFor} from "../features/interaction-programs.ts";
import {transactionFor,watchRules,lookup} from "../features/interaction-edits.ts";
import {planCommands} from "../features/interaction-planner.ts";
import type {Interaction} from "../core/interactions.ts";

const demo=()=>new EditorSession(decodeProject(readFileSync("docs/fixtures/Interaction-Tasks.mgcanvas","utf8")).document,{zoom:1,offset:{x:0,y:0}});
const source={id:"result"},record={id:"report",row:0,col:1},placeholder={id:"again"},grid={id:"report"};
const task={id:"project",topicId:"acceptance"};
function configure(e:EditorSession,script:string,options:Partial<Interaction>={}){
  const interaction:Interaction={version:2,kind:"button",command:"script",script,aliases:{source,record,grid,task},...options};
  assert.ok(e.commitEdit({label:"配置",patches:[{op:"putObject",value:{...e.doc.objects.handover,interaction}}]},e.generation));
  assert.equal(e.doc.schemaVersion,10);
}
function plan(e:EditorSession,available=(id:string)=>!e.isLocked(id)&&!e.isHidden(id)){
  const c=e.doc.objects.handover.interaction!;
  const inputs=contextFor(c,lookup(e.doc)),program=compileScript(c.script!,inputs,true);
  const result=planCommands(e.doc,"handover",c,program,available,(prior,ops)=>planBoardOperations(e,prior,ops));
  return {...result,...e.prepareConfirmation(result.tx)};
}
test("script creates, connects, edits and removes in one confirmed history entry",async()=>{
  const e=demo();
  configure(e,`let review = shape.create("复核", source.x + source.width + 80, source.y)
style.set(review, "fill", "#99BBFF")
link.create(source, review, "送审")
content.set(source, "已送审")
cell.set(record, "复核中")
element.remove(placeholder)
view.locate(review)`,{aliases:{source,record,placeholder},retain:"reuse"});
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
    assert.throws(()=>plan(e),undefined,script);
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

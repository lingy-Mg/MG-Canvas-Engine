import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {compileScript,runScript} from "../features/interaction-script.ts";
import {activateProgram,bindingsOf,contextFor,resolveWrites} from "../features/interaction-programs.ts";
import {controlWrites,lookup,transactionFor} from "../features/interaction-edits.ts";
import {watchRules} from "../features/interaction-rules.ts";
import {readField} from "../features/interaction-values.ts";
import type {Interaction} from "../core/interactions.ts";
import {decodeProject} from "../platform/project.ts";
import {EditorSession} from "../session/editor.ts";
const input={acceptance:{status:"active",progress:60,completed:false,date:"2028-02-28",endDate:"",doneCount:1,leafCount:2},
  badge:{fill:"#eee",text:""},note:{text:"未验收"}};
test("bounded language returns declarative commands, with branching, aliases, arithmetic and no host writes",()=>{
  const source=[
    'require(acceptance.status != "blocked", "请先解除阻塞")',
    'let next = clamp(acceptance.progress + 5 * 2, 0, 100)',
    'if acceptance.completed { task.reopen(acceptance) }',
    'else if next >= 70 && !acceptance.completed {',
    '  task.complete(acceptance)',
    '  style.set(badge, "fill", "#D8EFE9")',
    '  content.set(note, concat("进度 ", acceptance.doneCount, "/", acceptance.leafCount))',
    '} else { task.progress(acceptance, next) }',
    'task.shift(acceptance, 1)'
  ].join("\n");
  assert.deepEqual(runScript(source,input),[
    {alias:"acceptance",field:"completed",value:"true"},{alias:"badge",field:"fill",value:"#D8EFE9"},
    {alias:"note",field:"text",value:"进度 1/2"},{alias:"acceptance",field:"date",value:"2028-02-29"}]);
  assert.equal(input.acceptance.completed,false);
  assert.throws(()=>runScript(source,{...input,acceptance:{...input.acceptance,status:"blocked"}}),/解除阻塞/);
  assert.deepEqual(runScript('if true || 1 / 0 == 0 { task.toggle(acceptance) }',input,true),[]);
  assert.equal(runScript('if true || 1 / 0 == 0 { task.toggle(acceptance) }',input).length,1);
});
test("invalid and oversized programs fail closed even in dead branches",()=>{
  for(const source of ['window.alert("x")','fetch("x")','if false { task.complete(unknown) }',
    'while true {}','eval("x")','let x = acceptance.constructor','let x = note.text.length',
    'let x = 4 / 0','let x = 1 + "3"','if "false" {}','field.set(note, "script", "x")',
    "a".repeat(16385),"task.complete(acceptance)\n".repeat(65),"let n = "+"(".repeat(50)+"0"+")".repeat(50),
    'let n = concat("'+ "x".repeat(8000)+'","'+"y".repeat(4500)+'")']){
    assert.throws(()=>runScript(source,input),source.slice(0,32));
  }
});

const guide=readFileSync(new URL("../docs/Scripting.md",import.meta.url),"utf8");
function example(title:string){
  const section=guide.split(/^### /m).find(part=>part.startsWith(title));
  const code=section?.match(/^```text\r?\n([\s\S]*?)\r?\n```/m)?.[1];
  assert.ok(code,"Missing script example: "+title);
  return code;
}
function openDemo(name:"Tasks"|"Launch"){
  const file=new URL("../docs/fixtures/Interaction-"+name+".mgcanvas",import.meta.url);
  return new EditorSession(decodeProject(readFileSync(file,"utf8")).document,{zoom:1,offset:{x:0,y:0}});
}

test("the manual's three button scripts run against the shipped task board, with one undo each",()=>{
  const e=openDemo("Tasks"),before=e.doc,c=before.objects.handover.interaction!;
  const task=c.target!,record=c.aliases!.cell,badge={id:"result"};
  const read=(id:typeof task,field:"text"|"fill"|"progress"|"date"|"endDate")=>readField(lookup(e.doc),id,field);
  function confirm(source:string,config:Interaction){
    const get=lookup(e.doc),inputs=contextFor(config,get);
    const writes=resolveWrites(runScript(source,inputs),bindingsOf(config),inputs);
    const tx=transactionFor(get,writes);
    const previous=e.history.past.length;
    assert(e.commitEdit(tx,e.generation));
    assert.equal(e.history.past.length,previous+1);
  }
  const receipt=example("示例一");
  assert.equal(receipt.replaceAll("\r",""),c.script);
  confirm(receipt,c);
  assert.equal(read(task,"progress"),"100");assert.equal(read(record,"text"),"已签收");
  e.undo();assert.deepEqual(e.doc,before);

  const progress=example("示例二"),update={...c,aliases:{record,badge},parameters:{step:10}};
  for(const n of [70,80,90,100]){
    confirm(progress,update);
    assert.equal(read(task,"progress"),String(n));assert.equal(read(record,"text"),"进度 "+n+"%");
    assert.equal(read(badge,"fill"),n===100?"#D8EFE9":"#FFF0D5");
  }
  for(let i=0;i<4;i++)e.undo();
  assert.deepEqual(e.doc,before);

  confirm(example("示例三"),{...c,aliases:{record}});
  assert.equal(read(task,"date"),"2026-12-20");assert.equal(read(task,"endDate"),"2026-12-22");
  assert.equal(read(record,"text"),"新开始日 2026-12-20");
  e.undo();assert.deepEqual(e.doc,before);
});

test("the automatic example in the manual updates both ways after explicit activation",()=>{
  const e=openDemo("Launch"),c=e.doc.objects.complete.interaction!;
  const program=compileScript(example("示例四"),contextFor(c,lookup(e.doc)));
  const plan=watchRules(e.doc,new Map([["complete",activateProgram(c,program)]]))!;
  e.prepareInteraction=tx=>plan(e.doc,tx);
  for(const text of ["已培训，可以上岗","等待培训"]){
    const get=lookup(e.doc);
    assert(e.commitEdit(transactionFor(get,controlWrites(get,"complete")),e.generation));
    assert.equal(readField(lookup(e.doc),c.aliases!.memo,"text"),text);
  }
  e.undo();
  assert.equal(readField(lookup(e.doc),c.aliases!.memo,"text"),"已培训，可以上岗");
});

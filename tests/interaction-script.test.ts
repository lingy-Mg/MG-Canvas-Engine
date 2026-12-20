import {test} from "node:test";
import assert from "node:assert/strict";
import {runScript} from "../features/interaction-script.ts";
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

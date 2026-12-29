import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runDiskTool} from "../app/desktop-disk-tools.ts";
import {readProjectInput} from "../platform/project-archive.ts";
import {initJSEngine} from "../features/js-engine.ts";
import {automationCommand} from "../features/automation-commands.ts";
import {automationNode} from "../core/automation.ts";
import {EditorSession} from "../session/editor.ts";
import {objectFields} from "../core/automation-fields.ts";
import {createBoardGantt,createGantt} from "../features/gantt-chart.ts";
import {record} from "./fixtures/tool-result.ts";

await initJSEngine();
const operations=JSON.parse(await readFile(new URL("../skills/mg-canvas-diagrams/examples/scope-orders.json",import.meta.url),"utf8"));
const file=await runDiskTool("new",{arguments:{operations}},new Uint8Array());
const {document:doc}=await readProjectInput(await file.output!.bytes());
function setup(){
  const session=new EditorSession(doc,{offset:{x:0,y:0},zoom:1});
  function apply(op:string,settings:Record<string,unknown>={}){
    const {changes,report}=automationCommand(session.doc,{op,...settings},()=>true);
    if(changes.length)assert.ok(session.commitEdit({label:op,patches:changes},session.generation));
    return report;
  }
  return {session,apply};
}

test("the skill order runs in isolation, and preview and rejected edits leave the document intact",()=>{
  const {session,apply}=setup(),before=session.doc;
  const trial=apply("previewAutomation",{id:"add",watch:["amount","order"]});
  assert.equal(record(trial.watch,"amount").value,"¥36.00");
  assert.equal(record(trial.watch,"order","data").count,3);
  assert.equal(session.doc,before);
  apply("runAutomation",{id:"add"});
  assert.equal(objectFields(session.doc.objects.amount).value,"¥36.00");
  const after=session.doc;
  assert.throws(()=>apply("setJSModule",{name:"price.ts",source:""}));
  assert.equal(session.doc,after);
  apply("setJSModule",{name:"price.ts",source:"export const amount = (n: number) => n * 2"});
  assert.equal(record(apply("previewAutomation",{id:"add",watch:["amount"]}).watch,"amount").value,"¥12");
});

test("literal references follow their saved identity, dynamic lookups stay dynamic and comments are never rewritten",()=>{
  const {session,apply}=setup();
  const target=automationNode(doc,"addB").program!.refs!.amount!;
  const source=`// canvas.get("absent")
    const key = "amount"
    canvas.get(key).value = "dynamic"
    canvas.get((("amount"))).value = "bound"`;
  apply("setProgram",{id:"add",source,refs:{amount:target}});
  assert.equal(automationNode(session.doc,"add").program!.source,source);
  const {watch}=apply("previewAutomation",{id:"add",watch:["amount",target]});
  assert.equal(record(watch,"amount").value,"dynamic");
  assert.equal(record(watch,target).value,"bound");
});

test("script-created bindings can be removed and reset with a new set of defaults",()=>{
  const {session,apply}=setup();
  const run=(source:string)=>{
    apply("setProgram",{id:"add",source});
    apply("runAutomation",{id:"add"});
  };
  run("canvas.get('amount').bind('value',parent,'step',{twoWay:true})");
  assert.equal(objectFields(session.doc.objects.amount).value,"3");
  assert.equal(automationNode(session.doc,"amount").bindings!.value.twoWay,true);
  apply("setVariables",{id:"order",data:{step:4}});
  assert.equal(objectFields(session.doc.objects.amount).value,"4");
  const before=session.doc;
  assert.throws(()=>apply("runAutomation",{id:"amount",event:"change",value:""}),/数字/);
  assert.throws(()=>apply("setVariables",{id:"order",reset:true,defaults:{qty:2}}));
  assert.equal(session.doc,before);
  run("canvas.get('amount').unbind('value')");
  apply("setVariables",{id:"order",reset:true,defaults:{qty:2}});
  assert.deepEqual({...automationNode(session.doc,"order").defaults},{qty:2});
  assert.deepEqual({...automationNode(session.doc,"order").data},{qty:2});
  assert.equal(objectFields(session.doc.objects.amount).value,"4");
});

  for(const chart of [{...createGantt({x:25,y:40}),id:"chart"},createBoardGantt({x:25,y:40},"chart")])
test(`JavaScript reads and edits a Gantt ${chart.kind} without changing its tasks`,()=>{
  const {session,apply}=setup();
  assert(session.commitEdit({label:"排期",patches:[{op:"putObject",value:chart}]},session.generation));
  apply("setProgram",{source:`const chart=canvas.get("chart")
    if (chart.kind !== "gantt" || chart.control) throw Error("wrong kind")
    chart.text="项目排期"
    chart.width+=22
    chart.move(10,0)`});
  const before=session.doc;
  const sample=apply("previewAutomation",{event:"frame",time:.25,watch:["chart"]});
  const watched=record(sample.watch,"chart");
  assert.equal(watched.kind,"gantt");assert.equal(watched.x,35);
  assert.equal(session.doc,before);
  apply("runAutomation");
  const updated=objectFields(session.doc.objects.chart);
  assert.equal(updated.text,"项目排期");assert.equal(updated.width,chart.width+22);
  const result=session.doc.objects.chart;
  assert.equal(result.kind,chart.kind);
  if(chart.kind==="gantt"&&result.kind==="gantt")assert.deepEqual(result.tasks,chart.tasks);
  if(chart.kind==="shape"&&result.kind==="shape")assert.deepEqual(result.interaction,chart.interaction);
  session.undo();assert.equal(session.doc,before);
});

test("fractional geometry remains transient and frame programs cannot be committed",()=>{
  const {session,apply}=setup();
  apply("setProgram",{source:"canvas.create('tile',{x:52,y:5,width:32,height:48})"});
  apply("runAutomation");
  apply("setProgram",{source:"canvas.get('tile').move(event.time, 0)"});
  const before=session.doc;
  const sample={event:"frame",time:0.375,watch:["tile"]};
  assert.equal(record(apply("previewAutomation",sample).watch,"tile").x,52.375);
  assert.throws(()=>apply("runAutomation",sample));
  assert.equal(session.doc,before);
  apply("setProgram",{source:"globals.count=42"});
  assert.throws(()=>apply("previewAutomation",sample),/临时画面/);
});

import assert from "node:assert/strict";
import {test} from "node:test";
import type {BoardDocument} from "../core/document.ts";
import type {Interaction} from "../core/interactions.ts";
import {appendHistory,traceMetadata,type History} from "../app/runtime-history.ts";
import {prepareTimeline} from "../features/interaction-animation.ts";
import {lookup} from "../features/interaction-edits.ts";
import {compileComponentScript} from "../features/interaction-modules.ts";
import {contextFor} from "../features/interaction-programs.ts";
import {privateRuntime} from "../features/interaction-runtime.ts";
import {mixed} from "./fixtures/mixed.ts";

function app(script:string,variant?:"otp"){
  const config:Interaction={version:2,kind:"button",command:"script",script,
    aliases:{entry:{id:"entry"},targetText:{id:"note"}}};
  const entry={...mixed.objects["shape-start"],label:"输入",id:"entry",
    interaction:{version:2,kind:"text",value:"初始值",...(variant&&{settings:{variant}})} as Interaction};
  const doc:BoardDocument={...mixed,objects:{...mixed.objects,entry},order:[...mixed.order,"entry"]};
  const get=lookup(doc),program=compileComponentScript(config,contextFor(config,get),get);
  return {doc,config,program,player:prepareTimeline(doc,config,program,()=>true)};
}

test("event diagnostics retain ordered assignments and source rows without copying the write payload",()=>{
  const {doc,config,program,player}=app('app()\nstate label=""\non entry {set label=event.value}\non press {\n set label="中间值"\n set label="最终值"\n save(targetText.text,"不应进入历史")\n}');
  const input=player.dispatch("entry","用户输入");
  assert.deepEqual(input.input,{from:"初始值",to:"用户输入"});
  const row=player.dispatch("press");
  assert.equal(row.writes[0].value,"不应进入历史");
  assert.deepEqual(row.saveLines,[7]);
  assert.deepEqual(row.assignments,[
    {name:"label",from:"用户输入",to:"中间值",line:5},
    {name:"label",from:"中间值",to:"最终值",line:6}]);
  assert.equal(player.trace[1].writes[0].value,"");
  assert.equal(JSON.stringify(player.trace).includes("不应进入历史"),false);
  const log=appendHistory([],{doc,config,program,state:player.state,sourceId:"entry",
    event:"press",time:0,receipt:player.trace[1]});
  assert.equal(log[0].saved[0].jump?.line,7);
  const trace=traceMetadata(log);
  assert.equal(trace[0].source,"输入");
  assert.deepEqual(trace[0].saved,[{id:"note",field:"text"}]);
  assert.equal(JSON.stringify(trace).includes("最终值"),false);
  assert.equal(JSON.stringify(trace).includes("用户输入"),false);
});

test("history length and UTF-8 byte limits bound the UI, while live state keeps full text",()=>{
  const {doc,config,program,player}=app('app() state word="" on entry { set word=event.value }');
  const details={doc,config,program,sourceId:"entry",event:"entry",time:0};
  let log:History=[];
  for(let i=0;i<32;i++)log=appendHistory(log,{...details,state:{i}});
  assert.equal(log.length,20);
  assert.equal(log[0].state.i,12);
  assert.equal(traceMetadata(log).length,8);
  const value="演".repeat(1800);
  player.dispatch("entry",value);
  assert.equal(player.state.word,value);
  assert.equal(player.trace[0].input?.to.length,128);
  const large=Object.fromEntries(Array.from({length:16},(_,n)=>["word"+n,value]));
  for(let i=0;i<32;i++)log=appendHistory(log,{...details,state:{...large,i},receipt:player.trace[0]});
  assert.ok(log.length>1&&log.length<20);
  assert.ok(Buffer.byteLength(JSON.stringify(log))<=65536);
  const last=log.at(-1)!;
  assert.equal(last.state.i,31);
  assert.equal(String(last.state.word0).length,128);
  assert.equal(String(last.changes[0].to).length,128);
});

test("sensitive source values, parameters and state cannot enter session diagnostics",()=>{
  const {player,config,doc}=app('app() state value="" on entry{set value=event.value}',"otp");
  assert.ok(privateRuntime({...config,aliases:{},parameters:{apiKey:"private"}},lookup(doc)));
  player.dispatch("entry","123456");
  assert.equal(player.state.value,"123456");
  assert.ok(player.redacted);
  assert.deepEqual(player.trace,[]);
  const named=app('app() state secret="" on press {set secret="masked"}').player;
  named.dispatch("press");
  assert.ok(named.redacted);
  assert.deepEqual(named.trace,[]);
});

test("failures retain local context but never forward dynamic error messages to MCP",()=>{
  const {doc,config,program,player}=app('app()\non entry{ require(false,event.value) }');
  let cause:unknown;
  try{player.dispatch("entry","用户的错误文本");}catch(err){cause=err;}
  assert.ok(cause instanceof Error);
  const log=appendHistory([],{doc,config,program,state:player.state,sourceId:"entry",
    event:"entry",time:3.25,error:cause});
  assert.match(log[0].failure!.message,/用户的错误文本/);
  const trace=traceMetadata(log);
  assert.equal(trace[0].time,3.25);
  assert.equal(trace[0].failure?.line,2);
  assert.ok(!JSON.stringify(trace).includes("用户的错误文本"));
  assert.deepEqual(player.trace,[]);
});

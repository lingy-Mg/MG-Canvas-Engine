import {test} from "node:test";
import {readFileSync} from "node:fs";
import {expectObject} from "./fixtures/board-object.ts";
import assert from "node:assert/strict";
import type {BoardDocument,BoardObject} from "../core/document.ts";
import type {Interaction,Reference} from "../core/interactions.ts";
import {componentCode,componentSource,pruneModuleAliases} from "../features/component-code.ts";
import {lookup} from "../features/interaction-edits.ts";
import {prepareTimeline,timelineRoutes,timelineScript} from "../features/interaction-animation.ts";
import {contextFor} from "../features/interaction-programs.ts";
import {compileComponentScript,moduleLinks,programOrigin,resolveAppSource} from "../features/interaction-modules.ts";
import {renameScriptReference} from "../features/interaction-script.ts";
import {compileExtended} from "../app/interaction-runner.ts";
import {mixed} from "./fixtures/mixed.ts";

const yes=()=>true;
const ref=(id:string)=>({id});
const control=(id:string,interaction:Interaction):BoardObject=>({...mixed.objects["shape-start"],id,label:id,interaction});
const app=(script:string,aliases:Record<string,Reference>={},factor=3):Interaction=>({
  version:2,kind:"button",command:"script",script,aliases,parameters:{factor}
});
const original=app("app(reset=clear)\nuse common\nstate count=base(2)\non press {inc(1) save(label.text,count)}\n"+
    "on qty {inc(number(event.value))}\nframe.text(label,amount(count))",{
  clear:ref("clear"),common:ref("logic"),qty:ref("qty"),label:ref("text")
});
const copy=app("// 副本\ninstance(root);",{root:ref("master"),qty:ref("qty2"),label:ref("text2"),clear:ref("clear2")},5);
const common=app("app()\nuse price\nstate count=99\nfn amount(x)=base(x)+number(qty.value)\n"+
  "action inc(n) {\n  set count=count+n\n}\non press {save(private.text,count)}\nframe.text(private,count)",
  {price:ref("unit"),qty:ref("qty"),private:ref("text")},9);
const unit=app("app()\nfn base(n) = n*param.factor");
function board(replace:Record<string,Interaction>={}):BoardDocument{
  const config:Record<string,Interaction>={unit,logic:common,master:original,copy,
    qty:{kind:"number",version:2,value:"1"},qty2:{kind:"number",version:2,value:"2"},
    clear:{kind:"button",version:2},clear2:{kind:"button",version:2},...replace};
  const objects={...Object.fromEntries(Object.entries(config).map(([id,c])=>[id,control(id,c)])),
    text:{...mixed.objects.note,id:"text",text:"原文"},text2:{...mixed.objects.note,id:"text2",text:"副本"}};
  return {schemaVersion:10,id:"modules",theme:"paper",objects,order:Object.keys(objects),assets:{}};
}
function plan(c:Interaction,doc=board(),available:(id:string)=>boolean=yes){
  const get=lookup(doc);
  return compileComponentScript(c,contextFor(c,get),get,available);
}
function run(c:Interaction,doc=board()){
  return prepareTimeline(doc,c,structuredClone(plan(c,doc)),yes);
}

test("the two shop scripts from the in-app manual share the price but keep separate counters",()=>{
  const manual=readFileSync(new URL("../docs/Scripting.md",import.meta.url),"utf8");
  const examples=manual.split("## 两个不同应用共用函数")[1].split("## 排查一次操作")[0].split("```");
  const base=board({unit:app(""),copy:app("")});
  const objects={...base.objects,
    unit:{...expectObject(base.objects.unit,"shape"),label:"计价"},
    text:{...expectObject(base.objects.text,"text"),text:"甲店"},
    text2:{...expectObject(base.objects.text2,"text"),text:"乙店"}
  };
  const doc={...base,objects};
  const first=componentCode(doc,"unit",doc.objects.unit.interaction!,examples[1].trim());
  doc.objects.unit={...doc.objects.unit,interaction:first};
  const second=componentCode(doc,"copy",base.objects.copy.interaction!,examples[3].trim());
  const a=run(first,doc),b=run(second,doc);
  a.dispatch("press");b.dispatch("press");
  assert.equal(expectObject(a.sample(0).objects.get("text"),"text").text,"12 元");
  assert.equal(expectObject(b.sample(0).objects.get("text2"),"text").text,"24 元");
});

test("instance resolves transitive modules and uses only local state, events, parameters and targets",()=>{
  const doc=board(),get=lookup(doc),before=JSON.stringify(doc);
  assert.ok(timelineScript(copy));
  assert.deepEqual(moduleLinks(copy),{instance:"root",uses:[]});
  assert.deepEqual(moduleLinks(original),{uses:["common"]});
  assert.deepEqual(moduleLinks(app('app() on press{let s="use common"} // instance(x)')),{uses:[]});
  const linked=resolveAppSource(copy,get);
  assert.deepEqual(linked.dependencies,["master","logic","unit"]);
  assert.doesNotMatch(linked.source,/instance|use|private|99/);
  assert.match(linked.source,/fn base/);
  const originalTrack=run(original,doc),track=run(copy,doc);
  assert.deepEqual(timelineRoutes(copy,get),{seek:undefined,reset:"clear2",events:new Map([["qty2","qty"]])});
  assert.equal(track.state.count,10);
  assert.equal(originalTrack.state.count,6);
  const receipt=track.dispatch("qty","4");
  assert.equal(receipt.writes.length,0);
  assert.equal(track.state.count,14);
  const compiled=plan(copy,doc);
  const position=programOrigin(compiled,receipt.changes[0].line);
  assert.equal(position.id,"logic");assert.equal(position.line,6);
  const observed=track.sample(0).objects.get("text2");
  assert.ok(observed?.kind==="text"&&observed.text==="74");
  assert.deepEqual(track.dispatch("press").writes,[{alias:"label",field:"text",value:"15"}]);
  assert.equal(originalTrack.state.count,6);
  const detached=run(app(linked.source,{qty:ref("qty2"),label:ref("text2"),clear:ref("clear2")},5));
  detached.dispatch("qty","4");detached.dispatch("press");
  assert.deepEqual(detached.sample(0),track.sample(0));
  assert.equal(JSON.stringify(doc),before);
});

test("multiple module declarations accept one-line syntax, ignore provider events and preserve comments and strings",()=>{
  const lib=app('app() state n=-1 fn sign(x)= -x+(-x) action update(n){if n>0 {set count=count+n}} '+
    'on press{ save(label.text,0) } frame.text(label,0)');
  const doc=board({lib});
  const c=app('app();use unit; use lib // state ignored\nstate count=base(1) on press{update(4)} frame.text(label,sign(count))',
    {unit:ref("unit"),lib:ref("lib"),label:ref("text")});
  const track=run(c,doc);
  assert.equal(track.dispatch("press").writes.length,0);
  assert.deepEqual(track.state,{count:7});
  const text=track.sample(0).objects.get("text");
  assert.ok(text?.kind==="text"&&text.text==="-14");
  assert.equal(renameScriptReference("app() use lib; // lib","lib","kit"),"app() use kit; // lib");
  assert.equal(renameScriptReference("instance(root)","root","base"),"instance(base)");
});

test("unavailable, cyclic, duplicate, non-app and stale dependencies fail closed",()=>{
  const doc=board(),p=plan(copy,doc);
  for(const id of ["master","logic","unit"]){
    const allowed=(key:string)=>key!==id;
    assert.throws(()=>plan(copy,doc,allowed),/共享来源/);
    assert.throws(()=>timelineRoutes(copy,lookup(doc),allowed),/共享来源/);
    assert.throws(()=>prepareTimeline(doc,copy,p,allowed),/共享来源/);
  }
  const next=board({unit:app("app() fn base(n)=n*10")});
  assert.throws(()=>prepareTimeline(next,copy,p,yes),/已更改/);
  assert.equal(run(copy,next).state.count,20);
  assert.throws(()=>plan(copy,board({unit:{...unit,disabled:true}})),/共享来源/);
  assert.throws(()=>plan(copy,board({unit:app("timeline(1) frame.text(label,0)")})),/开头/);
  assert.throws(()=>plan(copy,board({unit:app("app() use other fn x()=1",{other:ref("logic")})})),/循环/);
  assert.throws(()=>componentCode(doc,"master",original,'instance(object("master"))'),/循环/);
  assert.throws(()=>componentCode(doc,"unit",unit,'app() use object("master") fn base(n)=n'),/循环/);
  assert.throws(()=>plan(copy,board({unit:app("app() on press{}")})),/未声明/);
  assert.throws(()=>plan(app("instance(a)",{a:ref("copy")})),/嵌套/);
  assert.throws(()=>plan(app("instance(a) on press{}",{a:ref("master")})),/只允许/);
  assert.throws(()=>plan(app("app() use a use b",{a:ref("unit"),b:ref("unit")})),/重复/);
  assert.throws(()=>plan(app("app() use a fn base(n)=n",{a:ref("unit")})),/名称重复/);
  assert.throws(()=>plan(app("app() use a on press{save(a.text,1)}",{a:ref("unit")})),/未知输入/);
  const bad=board({unit:app("app() action write(){if false {save(label.text,1)}}")});
  assert.throws(()=>plan(copy,bad),/共享动作不能保存/);
});

test("import depth, fan-out and expanded source are bounded even when every individual source fits",()=>{
  const chain:Record<string,Interaction>={},many:Record<string,Reference>={};
  for(let i=0;i<17;i++){
    const id="module"+i;
    chain[id]=app("app() fn f"+i+"(x)=x");
    many[id]=ref(id);
  }
  const uses=Object.keys(many).map(name=>"use "+name+" ");
  assert.throws(()=>plan(app("app() "+uses.join(""),many),board(chain)),/16 个/);
  for(let i=0;i<8;i++)chain["module"+i]=app("app() use next fn f"+i+"(x)=x",{next:ref("module"+(i+1))});
  assert.throws(()=>plan(app("app() use module0",many),board(chain)),/8 层/);
  for(let i=0;i<3;i++)chain["module"+i]=app("app() action a"+i+"(){"+'require(true,"ok") '.repeat(125)+"}");
  assert.throws(()=>plan(app("app() "+uses.slice(0,3).join(""),many),board(chain)),/2048/);
  const routes=moduleLinks(original);routes.uses.length=0;
  assert.deepEqual(moduleLinks(original).uses,["common"]);
});

test("errors navigate to the imported source and nested action failures cannot mutate the caller",()=>{
  const missing=board({unit:app("app()\nfn base(n)=n+param.unknown")});
  const checkOrigin=(error:unknown)=>error instanceof Error&&/来源 unit/.test(error.message)&&
    Reflect.get(error,"scriptOrigin")?.id==="unit"&&Reflect.get(error,"scriptOrigin")?.line===2;
  assert.throws(()=>plan(copy,missing),checkOrigin);
  const doc=board({unit:app("app()\nfn base(n)=n / (n-3)")});
  const c=app("app() use price state n=1 on press {set n=2 set n=base(3)}",{price:ref("unit")});
  const p=run(c,doc);
  assert.throws(()=>p.dispatch("press"),checkOrigin);
  assert.equal(p.state.n,1);assert.equal(p.trace.length,0);
});

test("object editor preserves numbered input slots and never numbers a newly selected source as a data object",()=>{
  const source=app("app() on press{} frame.text(boardRef1,param.factor)",{boardRef1:ref("text")});
  const doc=board({master:source});
  const c=componentCode(doc,"copy",app("app() on press{}",{boardRef1:ref("text2")},8),'instance(object("master"))');
  assert.equal(c.aliases!.boardRef1.id,"text2");
  assert.equal(c.aliases![moduleLinks(c).instance!].id,"master");
  const next=componentCode(doc,"copy",c,componentSource(doc,c));
  assert.deepEqual({...next.aliases},{...c.aliases});
  const item=run(next,doc).sample(0).objects.get("text2");
  assert.ok(item?.kind==="text"&&item.text==="8");
  const use=componentCode(doc,"copy",next,'app() use object("unit") frame.text(object("副本"),base(2))');
  assert.equal(use.aliases!.boardRef1.id,"text2");
  assert.equal(use.aliases![moduleLinks(use).uses[0]].id,"unit");
  assert.deepEqual(Object.values(use.aliases!).map(r=>r.id).sort(),["text2","unit"]);
  const shown=run(use,doc).sample(0).objects.get("text2");
  assert.ok(shown?.kind==="text"&&shown.text==="16");
});

test("removing a named use or instance also releases lost or locked code links, preserving deliberate data aliases",()=>{
  const doc=board(),source='app() on press{save(label.text,event.source)} // source';
  for(const script of ["instance(source)","app() use source on press{}"]){
    const c=app(script,{source:{id:"gone",lost:true},label:ref("text")});
    const edited=componentCode(doc,"copy",c,source),cli=pruneModuleAliases(c,{...c,script:source});
    for(const next of [edited,cli]){
      assert.deepEqual(Object.keys(next.aliases!),["label"]);
      assert.equal(run(next,doc).dispatch("press").writes[0].value,"press");
    }
    const keep=app(script,{source:ref("master"),label:ref("text")});
    const read=componentCode(doc,"copy",keep,"app() frame.text(label,source.text)");
    assert.equal(read.aliases!.source.id,"master");
    assert.equal(pruneModuleAliases(keep,{...keep,script:"app() frame.text(label,source.text)"}).aliases!.source.id,"master");
  }
  const raw=app('instance(object("master"))',{qty:ref("qty2"),label:ref("text2"),clear:ref("clear2")});
  const fresh=componentCode(doc,"copy",raw,raw.script!);
  assert.equal(run(fresh,doc).state.count,6);
});

test("worker plans cache field names, recompile changed transitive code and report its location",async t=>{
  // Exercise the actual worker message handler, with structuredClone at both
  // ends. A worker in the browser is created from a build-time bundle constant.
  let respond:(data:unknown)=>void,jobs=0;
  const scope={postMessage(data:unknown){respond(structuredClone(data));},onmessage:undefined as undefined|((msg:{data:unknown})=>void)};
  class InlineWorker{
    onmessage?:(msg:{data:unknown})=>void;
    postMessage(payload:{programs:{inputs:Record<string,Record<string,unknown>>}[]}){
      jobs++;
      for(const {inputs} of payload.programs)for(const row of Object.values(inputs))
        assert.ok(Object.values(row).every(value=>value===null));
      respond=data=>this.onmessage!({data});
      scope.onmessage!({data:structuredClone(payload)});
    }
    terminate(){}
  }
  for(const [key,value] of Object.entries({self:scope,window:globalThis,Worker:InlineWorker,__INTERACTION_WORKER__:""})){
    const previous=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value,configurable:true});
    t.after(()=>{if(previous)Object.defineProperty(globalThis,key,previous);else Reflect.deleteProperty(globalThis,key);});
  }
  await import("../app/interaction-worker.ts");
  const signal=new AbortController().signal;
  const before=await compileExtended(copy,lookup(board()),signal);
  assert.equal(await compileExtended(copy,lookup(board()),signal),before);
  assert.equal(jobs,1);
  await assert.rejects(compileExtended(copy,lookup(board()),signal,id=>id!=="unit"),/共享来源/);
  assert.equal(jobs,1);
  const doc=board({unit:app("app() fn base(n)=n*4")});
  const next=await compileExtended(copy,lookup(doc),signal);
  assert.notEqual(next,before);assert.equal(jobs,2);
  assert.equal(prepareTimeline(doc,copy,next,yes).state.count,8);
  const broken=board({unit:app("app()\nfn base(n)=n*notDeclared")});
  await assert.rejects(compileExtended(copy,lookup(broken),signal),error=>error instanceof Error&&
    Reflect.get(error,"scriptOrigin")?.id==="unit"&&Reflect.get(error,"scriptOrigin")?.line===2);
});

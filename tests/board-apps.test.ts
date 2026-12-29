import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {readProjectInput,writeProjectArchive} from "../platform/project-archive.ts";
import {createHistory,dispatch,undo} from "../core/history.ts";
import type {BoardDocument} from "../core/document.ts";
import {prepareTimeline} from "../features/interaction-animation.ts";
import {compileScript} from "../features/interaction-script.ts";
import {lookup} from "../features/interaction-edits.ts";
import {contextFor} from "../features/interaction-programs.ts";
import {runtimeCommit} from "../features/runtime-commit.ts";
import {componentCode,componentSource} from "../features/component-code.ts";
import {completions} from "../features/interaction-completion.ts";
import {expectObject} from "./fixtures/board-object.ts";

const load=async(name:string)=>readProjectInput(await readFile(new URL("../docs/fixtures/"+name+".mgcanvas",import.meta.url)));
const flight=await load("Launch-Console"),orders=await load("Order-Workbench");
const available=(id:string)=>!!id;
function open(doc:BoardDocument,id:string){
  const owner=doc.objects[id].interaction!;
  return prepareTimeline(doc,owner,compileScript(owner.script!,contextFor(owner,lookup(doc)),true),available);
}

test("editable app sources stay in sync with both asset-free example projects and the component editor",async()=>{
  for(const [project,ids,name] of [[flight,["run"],"launch"],[orders,["aplus","bplus"],"order"]] as const){
    const {document:doc,assets}=project;
    assert.equal(assets.length,0);
    const code=(await readFile(new URL("../scripts/aurora-demo/"+name+".mgs",import.meta.url),"utf8")).replaceAll("\r\n","\n").trim();
    for(const id of ids){
      const config=doc.objects[id].interaction!;
      assert.equal(config.script?.replaceAll("\r\n","\n"),code);
      assert.equal(componentCode(doc,id,config,componentSource(doc,config)).script,config.script);
      assert.ok(open(doc,id).app);
    }
  }
});

test("all launch scenarios scrub deterministically, one marked reading survives explicit commit, rewind and reopen",async()=>{
  const {document:doc}=flight,before=JSON.stringify(doc),owner=doc.objects.run.interaction!;
  const player=open(doc,"run");
  assert.equal(doc.order.filter(id=>doc.objects[id].interaction).length,11);
  assert.equal(player.duration,48);
  for(const mission of ["标准任务","低燃料返航","遥测中断","手动开伞"]){
    player.dispatch("reset");
    player.dispatch("scenario",mission);
    player.dispatch("press");
    const split=player.sample(22);
    assert.equal(expectObject(split.objects.get("phase"),"text").text,mission==="遥测中断"?"信号中断":"两级分离");
    for(let i=0;i<=480;i++){
      const frame=player.sample(i/10,true);
      for(const key of ["fuelA","fuelB"]){
        const percent=frame.values.get(key)!;
        assert.ok(percent>=0&&percent<=100);
      }
      assert.equal(!frame.disabled.has("deploy"),mission==="手动开伞"&&i>=300&&i<360);
    }
    assert.deepEqual(player.sample(22),split);
    assert.equal(player.sample(48).values.get("fuelA"),mission==="低燃料返航"?2:12);
    assert.equal(expectObject(player.sample(48).objects.get("phase"),"text").text,"回收完成");
  }
  assert.equal(expectObject(player.sample(36).objects.get("phase"),"text").text,"自动保护");
  assert.throws(()=>player.dispatch("deploy","",29.9),/不可用/);
  player.dispatch("deploy","",31);
  assert.throws(()=>player.dispatch("deploy","",32),/不可用/);
  player.dispatch("mark","",36);
  assert.match(String(player.state.marked),/T\+00:30\.0/);
  assert.match(expectObject(player.sample(36).objects.get("note"),"text").text,/T\+00:25\.0/);
  const receipt=player.dispatch("logbook","",36);
  assert.equal(receipt.writes.length,1);
  assert.throws(()=>runtimeCommit(doc,owner,receipt.writes,id=>id!=="archive"),/锁定/);
  const tx=runtimeCommit(doc,owner,receipt.writes,available)!;
  const saved=dispatch(createHistory(doc),tx).state;
  assert.equal(expectObject(saved.doc.objects.archive,"text").text,player.state.marked);
  assert.equal(expectObject(undo(saved).state.doc.objects.archive,"text").text,expectObject(doc.objects.archive,"text").text);
  assert.equal(JSON.stringify(doc),before);
  const reopened=await readProjectInput(await writeProjectArchive(saved.doc,new Map()));
  assert.equal(expectObject(reopened.document.objects.archive,"text").text,player.state.marked);
  assert.deepEqual(open(reopened.document,"run").state,{mission:"标准任务",opened:-1,marked:"",saved:false});
});

test("two workbenches share the program and independently save three stable cells as one reversible table edit",()=>{
  const {document:doc}=orders;
  const a=open(doc,"aplus"),b=open(doc,"bplus"),owner=doc.objects.aplus.interaction!;
  a.dispatch("press");a.dispatch("member","true");
  b.dispatch("product","书架");b.dispatch("press");b.dispatch("press");
  assert.equal(expectObject(a.sample(0).objects.get("aamount"),"text").text,"¥ 216.00");
  assert.equal(expectObject(b.sample(0).objects.get("bamount"),"text").text,"¥ 780.00");
  const result=a.dispatch("submit");
  assert.equal(result.writes.length,3);
  assert.throws(()=>runtimeCommit(doc,owner,result.writes,id=>id!=="atable"),/锁定/);
  const tx=runtimeCommit(doc,owner,result.writes,available)!;
  assert.equal(tx.patches.length,1);
  const saved=dispatch(createHistory(doc),tx).state;
  assert.equal(saved.past.length,1);
  assert.equal(doc.objects.btable,saved.doc.objects.btable);
  const current=open(saved.doc,"aplus");
  current.restore(a.state,a.trace,a.inputs);
  assert.ok(current.sample(0).disabled.has("asubmit"));
  assert.throws(()=>current.dispatch("submit"),/不可用/);
  assert.deepEqual(undo(saved).state.doc.objects.atable,doc.objects.atable);
  current.dispatch("reset");
  assert.equal(current.state.units,1);
  assert.equal(b.state.units,3);
});

test("app completion knows functions, actions, state and events and leaves comments and quoted text alone",()=>{
  const suggest=(tail:string)=>{
    const code='app()\nstate total = 1\nfn bucket(n) = n\naction grow(n) { set total = n }\non press { '+tail;
    return completions(code,code.length,()=>({}),true)?.results.map(s=>s.label)??[];
  };
  assert.ok(suggest("gro").includes("grow"));
  assert.ok(suggest("buc").includes("bucket"));
  assert.ok(suggest("tot").includes("total"));
  assert.ok(suggest("event.").includes("event.source"));
  assert.deepEqual(suggest("// sav"),[]);
  assert.deepEqual(suggest('concat("gro'),[]);
});

import assert from "node:assert/strict";
import {test} from "node:test";
import {expectObject} from "./fixtures/board-object.ts";
import {readFile} from "node:fs/promises";
import {readProjectInput} from "../platform/project-archive.ts";
import {lookup} from "../features/interaction-edits.ts";
import {contextFor} from "../features/interaction-programs.ts";
import {compileComponentScript} from "../features/interaction-modules.ts";
import {prepareTimeline} from "../features/interaction-animation.ts";
import {libraryUsers} from "../features/code-library.ts";
import {inspectApp} from "../features/app-inspection.ts";
import {groupUnit} from "../core/flow-groups.ts";

const {document:doc,assets}=await readProjectInput(await readFile(new URL("../docs/fixtures/Stella-07.mgcanvas",import.meta.url)));
const get=lookup(doc),available=(id:string)=>!!get(id);
function track(id:string){
  const c=doc.objects[id].interaction!;
  return prepareTimeline(doc,c,compileComponentScript(c,contextFor(c,get),get,available),available);
}

test("WebMCP export runs on its own, retains shared code, aliases and all independent app inputs",async()=>{
  assert.equal(assets.length,0);
  assert.equal(doc.order.length,452);
  assert.deepEqual(libraryUsers(doc,"逐星读数").sort(),["lift","sampleFast","sampleStep"]);
  for(const [file,source] of [["coast-flight",doc.objects.lift.interaction!.script],["coast-library",doc.scriptLibrary!["逐星读数"]]]){
    const code=await readFile(new URL("../scripts/aurora-demo/"+file+".mgs",import.meta.url),"utf8");
    assert.equal(source,code.replaceAll("\r\n","\n").trim());
  }
  const small=inspectApp(doc,"sampleFast",{limit:0},available);
  assert.deepEqual(small.libraries,["逐星读数"]);
  assert.equal(small.memberCount,6);
  const full=inspectApp(doc,"lift",{query:"fuelOne"},available);
  assert.equal(full.memberCount,440);
  assert.equal(full.matches,1);
  assert.equal(full.members[0].id,"fuelOne");
  const fast=track("sampleFast"),slow=track("sampleStep");
  fast.dispatch("press");slow.dispatch("press");fast.dispatch("press");
  assert.deepEqual([slow.state.cursor,fast.state.cursor],[5,20]);
});

test("every tenth of a second keeps nozzles and chute attached, clears overhead instruments and recovers both stages",()=>{
  const aliases=doc.objects.lift.interaction!.aliases!,strings=groupUnit(doc,"lay-silk");
  assert.ok(strings.length>=5);
  for(const mode of ["标准任务","手动开伞","信号丢失","低余量"]){
    const f=track("lift");f.dispatch("mission",mode);f.dispatch("press");
    for(let tick=0;tick<=500;tick++){
      const time=tick/10;
      if(mode==="手动开伞"&&time===31)f.dispatch("canopy","",time);
      const frame=f.sample(time);
      function anchor(name:string){
        const item=frame.objects.get(aliases[name].id);
        assert.ok(item?.kind==="path");return item.at;
      }
      for(const [part,parent,radius] of [["burnA","stageA",56],["burnB","stageB",44],["gear","stageA",12],["silk","stageB",68]] as const){
        const a=anchor(part),b=anchor(parent);
        assert.ok(Math.abs(Math.hypot(a.x-b.x,a.y-b.y)-radius)<1e-5,part+" at "+time);
      }
      for(const id of strings)if(!frame.hidden.has(id)){
        const o=frame.objects.get(id);assert.ok(o?.kind==="path");
        for(const v of o.vertices)assert.ok(o.at.y+v.y>=139.99,"canopy at "+time);
      }
      if(tick===500){
        assert.equal(expectObject(frame.objects.get("status"),"text").text,"回收完成");
        assert.equal(anchor("stageA").x,603);
        assert.equal(anchor("stageB").x,1281);
        assert.ok(frame.hidden.has(aliases.silk.id));
      }
    }
  }
});

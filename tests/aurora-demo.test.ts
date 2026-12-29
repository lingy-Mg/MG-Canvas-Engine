import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {readProjectInput,writeProjectArchive} from "../platform/project-archive.ts";
import {prepareTimeline} from "../features/interaction-animation.ts";
import {compileScript,runProgram} from "../features/interaction-script.ts";
import {lookup} from "../features/interaction-edits.ts";
import {activateProgram,contextFor} from "../features/interaction-programs.ts";
import {componentCode,componentSource} from "../features/component-code.ts";
import {scriptHelp} from "../features/interaction-ai.ts";
import {scriptTrials} from "../features/board-commands.ts";
import {expectObject} from "./fixtures/board-object.ts";

const {document:doc,assets}=await readProjectInput(await readFile(new URL("../docs/fixtures/Native-Launch.mgcanvas",import.meta.url)));
const button=doc.objects.run.interaction!,get=lookup(doc),inputs=contextFor(button,get);
const compile=(source=button.script!)=>compileScript(source,inputs,true);
function player(source=button.script!,available=(id:string)=>!!get(id)){
  return prepareTimeline(doc,{...button,script:source},compile(source),available);
}

test("native launch is editable, self-contained and deterministic across seek, reset and save",async()=>{
  assert.equal(assets.length,0);
  assert.equal(doc.order.filter(id=>doc.objects[id].interaction).length,8);
  assert.ok(doc.order.every(id=>["text","path","shape"].includes(doc.objects[id].kind)));
  const before=JSON.stringify(doc),track=player(),first=track.sample(3),split=track.sample(23),last=track.sample(48);
  assert.equal(expectObject(first.objects.get("counter"),"text").text,"3");
  assert.ok(!first.hidden.has("counter")&&split.hidden.has("counter"));
  assert.equal(expectObject(split.objects.get("phase"),"text").text,"两级分离");
  assert.equal(expectObject(last.objects.get("phase"),"text").text,"回收完成");
  assert.equal(last.values.get("fuelA"),12);
  assert.equal(last.values.get("fuelB"),15);
  assert.equal(last.objects.get("fuelA")?.interaction?.value,"12");
  assert.equal(last.objects.get("seek")?.interaction?.value,"48");
  assert.equal(expectObject(last.objects.get(button.aliases!.booster.id),"path").at.x,632);
  assert.equal(expectObject(last.objects.get(button.aliases!.orbiter.id),"path").at.x,1195);
  assert.deepEqual(track.sample(23),split);
  assert.equal(JSON.stringify(doc),before);
  const restored=await readProjectInput(await writeProjectArchive(doc,new Map()));
  assert.equal(restored.document.objects.fuelA.interaction?.value,"100");
  const c=restored.document.objects.run.interaction!;
  assert.equal(c.script,button.script);
  assert.equal(componentCode(doc,"run",c,componentSource(doc,c)).script,c.script);
});

test("every stage stays inside the scene, shares the launch clock and consumes fuel monotonically",()=>{
  for(const scenario of ["标准任务","低燃料返航","遥测中断"]){
    const item=doc.objects.scenario;
    const board={...doc,objects:{...doc.objects,scenario:{...item,interaction:{...item.interaction!,value:scenario}}}};
    const track=prepareTimeline(board,button,compile(),()=>true);
    let a=100,b=100;
    for(let i=0;i<=480;i++){
      const s=track.sample(i/10,true);
      const next=s.values.get("fuelA")!,upper=s.values.get("fuelB")!;
      assert.ok(next<=a+.0001&&upper<=b+.0001&&next>=0&&upper>=0);
      a=next;b=upper;
      if(i<=150)assert.equal(expectObject(s.objects.get("baseData"),"text").text,expectObject(s.objects.get("upperData"),"text").text);
      if(i===220)assert.equal(expectObject(s.objects.get("phase"),"text").text==="信号中断",scenario==="遥测中断");
      if(i===240)assert.equal(expectObject(s.objects.get("phase"),"text").text,"两级分离");
      for(const [id,o] of s.objects)if(o.kind==="path"&&!s.hidden.has(id)){
        assert.ok(o.vertices.every(p=>p.y+o.at.y>=78&&p.y+o.at.y<624&&p.x+o.at.x>=400&&p.x+o.at.x<=1408),id+" at "+i);
      }
    }
    assert.equal(a,scenario==="低燃料返航"?2:12);
  }
});

test("timeline helpers respect permissions, use named controls, and never dispatch writes",()=>{
  assert.equal(player("timeline(1, loop=loop) frame.move(timer,0,0)").seek,undefined);
  assert.throws(()=>compile("timeline(1, seek=seek, seek=seek) frame.move(timer,0,0)"),/重复/);
  assert.throws(()=>compile("timeline(1) content.set(timer, 1)"),/不.*写入/);
  assert.throws(()=>compile('timeline(1) board.request("save")'),/画面命令/);
  assert.throws(()=>runProgram(compile(),inputs),/时间轴按钮/);
  assert.throws(()=>activateProgram(button,compile()),/时间轴/);
  assert.throws(()=>player(undefined,id=>id!==button.aliases!.booster.id).sample(0),/不可用/);
  assert.throws(()=>player("timeline(1) frame.follow(legs, booster)").sample(0),/先变换/);
  assert.throws(()=>player("timeline(1) frame.move(timer,0,0) frame.move(timer,0,0)").sample(0),/一次/);
  assert.throws(()=>player("timeline(1) frame.value(fuelA,keys(0,2,1,2,1))").sample(0),/递增/);
  assert.throws(()=>player("timeline(1) frame.move(timer, ease(2,2,0),0)").sample(0),/相同/);
  const code=componentCode(doc,"run",{version:2,kind:"button"},'timeline(5) frame.text(object("任务时钟"),clock(event.time))');
  assert.ok(compileScript(code.script!,contextFor(code,get),true).timeline);
  const frame=scriptHelp("frame");
  assert.ok("frame.follow" in frame&&frame["frame.follow"]);
  assert.ok("frame.attach" in frame&&frame["frame.attach"]);
  const mounted=player("timeline(1) frame.group(booster,20,30,2,90) frame.attach(legs,booster,0,12)").sample(0);
  const base=mounted.objects.get(button.aliases!.booster.id)!,gear=mounted.objects.get(button.aliases!.legs.id)!;
  assert.ok(base.kind==="path"&&gear.kind==="path");
  assert.equal(gear.at.x,base.at.x-24);
  assert.equal(gear.at.y,base.at.y);
  assert.throws(()=>compile("timeline(1) frame.attach(legs,booster)"),/参数数量/);
  const frames=[{time:0,values:{fuelA:100}}];
  assert.deepEqual(scriptTrials([{op:"previewScript",index:0,id:"run",frames}]).scriptTrials![0].frames,frames);
});

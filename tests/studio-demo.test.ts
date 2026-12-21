import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import type {BoardDocument} from "../core/document.ts";
import {groupUnit} from "../core/flow-groups.ts";
import {createHistory,dispatch} from "../core/history.ts";
import {appMembers} from "../features/app-members.ts";
import {componentPatches,insertComponent,updateComponent} from "../features/component-definitions.ts";
import {prepareTimeline} from "../features/interaction-animation.ts";
import {lookup} from "../features/interaction-edits.ts";
import {compileComponentScript,moduleLinks} from "../features/interaction-modules.ts";
import {contextFor} from "../features/interaction-programs.ts";
import {sampleAppSheet} from "../features/interaction-snapshot.ts";
import {editProgram,inspectProgram} from "../features/program-inspection.ts";
import {readProjectInput} from "../platform/project-archive.ts";

async function load(name:string){
  const bytes=await readFile(new URL("../docs/fixtures/"+name+".mgcanvas",import.meta.url));
  const {document,assets}=await readProjectInput(bytes);
  assert.equal(document.id,name.toLowerCase());
  assert.equal(assets.length,0);
  return document;
}
function play(doc:BoardDocument,id:string){
  const config=doc.objects[id].interaction!,get=lookup(doc),available=(key:string)=>!!get(key);
  return prepareTimeline(doc,config,compileComponentScript(config,contextFor(config,get),get,available),available);
}

test("counter placements show their own event code and bill two orders independently",async()=>{
  const doc=await load("Counter-09"),available=(id:string)=>!!doc.objects[id];
  const definition=doc.componentDefinitions!.计价器;
  assert.deepEqual(definition.labels,{step:"每次增加数量",price:"单价"});
  assert.deepEqual(definition.members.objects[definition.owner].interaction!.parameters,{step:1,price:12});
  const left=appMembers(doc,"counter",available),right=appMembers(doc,"counterB",available);
  assert.ok(!left.some(id=>right.includes(id)));
  assert.equal(left.length,definition.members.order.length);
  assert.equal(right.length,left.length);
  for(const owner of ["counter","counterB"]){
    const c=doc.objects[owner].interaction!;
    assert.equal(c.definition,"计价器");
    assert.equal(c.script,definition.members.objects[definition.owner].interaction!.script);
    assert.ok(!moduleLinks(c).instance);
    assert.deepEqual(moduleLinks(c).libraries,["计价规则"]);
    const events=inspectProgram(doc,c.aliases!.less.id,{},available).owners;
    assert.deepEqual(events.map(link=>[link.id,link.event]),[[owner,"less"]]);
  }
  const a=play(doc,"counter"),b=play(doc,"counterB");
  a.dispatch("price","18");a.dispatch("press");
  b.dispatch("press");b.dispatch("press");b.dispatch("member","true");
  assert.deepEqual(a.state,{count:1,unit:18,vip:false});
  assert.deepEqual(b.state,{count:6,unit:12,vip:true});
  const due=doc.objects.counterB.interaction!.aliases!.due.id;
  const amount=b.sample(0).objects.get(due);
  assert.ok(amount?.kind==="text"&&amount.text==="¥ 64.80");
  b.dispatch("reset");
  assert.equal(b.state.count,0);
  assert.equal(a.state.count,1);
});

test("a new standalone order keeps its code and step when the two linked orders update",async()=>{
  const doc=await load("Counter-09"),available=(id:string)=>!!doc.objects[id];
  const copy=insertComponent(doc,{name:"计价器",newId:"testOrder",parameters:{step:2,price:20}},available);
  const added=dispatch(createHistory(doc),{label:"独立添单",patches:componentPatches(doc,copy)}).state;
  const script=doc.objects.counter.interaction!.script!;
  const patches=updateComponent(added.doc,"计价器",script.replace("count + param.step","count + param.step * 2"),
    id=>!!added.doc.objects[id]);
  const edited=dispatch(added,{label:"同步计数规则",patches}).state.doc;
  assert.equal(edited.objects.testOrder.interaction!.definition,undefined);
  assert.deepEqual(edited.objects.testOrder.interaction!.parameterLabels,doc.componentDefinitions!.计价器.labels);
  assert.deepEqual(edited.componentDefinitions!.计价器.labels,doc.componentDefinitions!.计价器.labels);
  const order=play(edited,"testOrder"),due=edited.objects.testOrder.interaction!.aliases!.due.id;
  const amount=()=>{
    const output=order.sample(0).objects.get(due);
    assert.ok(output?.kind==="text");
    return output.text;
  };
  order.dispatch("press");
  assert.equal(amount(),"¥ 40.00");
  order.dispatch("price","18");
  assert.equal(amount(),"¥ 36.00");
  order.dispatch("price","default");
  assert.equal(amount(),"¥ 40.00");
  order.dispatch("price","24");
  order.dispatch("reset");
  order.dispatch("press");
  assert.equal(amount(),"¥ 40.00");
  assert.deepEqual(["counter","counterB","testOrder"].map(id=>{
    const player=play(edited,id);
    player.dispatch("press");
    return player.state.count;
  }),[2,6,2]);
});

test("editing either parameter stays local to the selected placement and preserves all template links",async()=>{
  const doc=await load("Counter-09");
  const copy=insertComponent(doc,{name:"计价器",newId:"counterC",linked:true},id=>!!doc.objects[id]);
  let h=dispatch(createHistory(doc),{label:"放置",patches:componentPatches(doc,copy)}).state;
  const cases=[["counter",2,15,"¥ 30.00"],["counterB",4,10,"¥ 40.00"],["counterC",5,20,"¥ 100.00"]] as const;
  for(const [id,step,price] of cases){
    const patches=editProgram(h.doc,id,{op:"setParameters",parameters:{step,price}},key=>!!h.doc.objects[key]);
    h=dispatch(h,{label:"调整参数",patches}).state;
  }
  assert.deepEqual(h.doc.componentDefinitions,doc.componentDefinitions);
  for(const [id,step,price,total] of cases){
    const c=h.doc.objects[id].interaction!;
    assert.equal(c.definition,"计价器");
    const order=play(h.doc,id);
    order.dispatch("press");
    assert.deepEqual(order.state,{count:step,unit:price,vip:false});
    const amount=order.sample(0).objects.get(c.aliases!.due.id);
    assert.ok(amount?.kind==="text"&&amount.text===total);
  }
});

test("mistyped order parameters are rejected without changing the total",async()=>{
  const doc=await load("Counter-09"),available=(id:string)=>!!doc.objects[id];
  for(const parameters of [{step:0},{step:-1},{step:.5},{price:-1}]){
    const copy=insertComponent(doc,{name:"计价器",newId:"mistake",parameters},available);
    const {state}=dispatch(createHistory(doc),{label:"试算",patches:componentPatches(doc,copy)});
    const player=play(state.doc,"mistake");
    assert.throws(()=>player.dispatch("press"),parameters.price===undefined?/件数应为正整数/:/单价不能为负数/);
    assert.equal(player.state.count,0);
  }
});

test("Dawn telemetry, controls and four attachments stay within the native scene throughout five flights",async()=>{
  const doc=await load("Dawn-09");
  assert.deepEqual(new Set(appMembers(doc,"launch",id=>!!doc.objects[id])),new Set(doc.order));
  assert.deepEqual(moduleLinks(doc.objects.launch.interaction!).libraries,["晨星遥测","回收提示"]);
  const read=async (name:string)=>(await readFile(new URL("../scripts/studio-demo/"+name+".mgs",import.meta.url),"utf8"))
    .replaceAll("\r\n","\n").trim();
  assert.equal(doc.objects.launch.interaction!.script,await read("mission"));
  assert.equal(doc.scriptLibrary!.回收提示,await read("messages"));
  const chute=groupUnit(doc,"group-chute");
  assert.ok(chute.length>=8);
  for(const [scenario,deploy] of [["标准任务",40],["低燃料",40],["信号中断",40],["手动回收",38],["手动回收",46]] as const){
    const p=play(doc,"launch");
    p.dispatch("scenario",scenario);p.dispatch("press");
    for(let i=0;i<=600;i++){
      const t=i/10;
      if(i===380&&deploy===38)p.dispatch("deploy","",t);
      const frame=p.sample(t,true);
      const path=(id:string)=>{
        const o=frame.objects.get(id);
        assert.ok(o?.kind==="path");
        return o;
      };
      const top=(id:string)=>{
        const o=path(id);
        return o.at.y+Math.min(...o.vertices.map(v=>v.y));
      };
      assert.ok(top("pod-2")>=108,"nose "+scenario+" at "+t);
      assert.equal(frame.hidden.has("chute"),t<=deploy||t>=58);
      if(!frame.hidden.has("chute"))for(const id of chute)assert.ok(top(id)>=108,"canopy "+scenario+" at "+t);
      if(t>=49){
        const foot=path("feet-1");
        assert.ok(Math.abs(foot.at.y+foot.vertices[0].y+foot.strokeWidth/2-618)<.6);
      }
      if(t>=58)assert.equal(path("pod").at.y,560);
      // The graph and the visible readings follow the same telemetry even in low-fuel mode.
      for(const suffix of ["A","B"]){
        const readout=frame.objects.get("height"+suffix);
        assert.ok(readout?.kind==="text");
        if(scenario==="信号中断"&&t>=22&&t<27)assert.equal(readout.text,"—");
        else assert.ok(Math.abs(parseFloat(readout.text)-(872-path("marker"+suffix).at.y)*240)<=.501);
      }
    }
  }
  const original=structuredClone(doc);
  const sheet=sampleAppSheet(doc,{owner:"launch",times:[60,38,41],events:[
    {event:"scenario",value:"手动回收"},{event:"deploy",time:38},{event:"record",time:41}
  ]});
  assert.deepEqual(sheet.samples.map(frame=>frame.hidden.has("chute")),[true,true,false]);
  assert.equal(sheet.plannedWrites,1);
  assert.deepEqual(doc,original);
});

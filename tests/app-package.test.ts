import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {readProjectInput,writeProjectArchive} from "../platform/project-archive.ts";
import {createHistory,dispatch,undo,type Patch} from "../core/history.ts";
import {assertDocument,type BoardDocument} from "../core/document.ts";
import {appMembers,instantiateApp,portableApp,detachApp,withAppParameters,changeParameter} from "../features/app-package.ts";
import {compileComponentScript,moduleLinks} from "../features/interaction-modules.ts";
import {resolveWrites,contextFor} from "../features/interaction-programs.ts";
import {prepareTimeline} from "../features/interaction-animation.ts";
import {lookup} from "../features/interaction-edits.ts";
import {parameterLabel} from "../features/interaction-values.ts";
import {runtimeCommit} from "../features/runtime-commit.ts";
import {AssetVault} from "../features/image-assets.ts";
import {decodeClipboard,encodeClipboard,pasteClipboard} from "../features/clipboard.ts";
import {EditorSession} from "../session/editor.ts";
import {interactionSummary} from "../features/board-commands.ts";
import {expectObject} from "./fixtures/board-object.ts";

const load=async(name:string)=>(await readProjectInput(await readFile(new URL("../docs/fixtures/"+name+".mgcanvas",import.meta.url)))).document;
const doc=await load("Launch-Modules"),original=await load("Launch-Console");
const available=(id:string)=>!!doc.objects[id];
const app=(d:BoardDocument,key:string)=>{
  const c=d.objects[key].interaction!,get=lookup(d);
  return prepareTimeline(d,c,compileComponentScript(c,contextFor(c,get),get),id=>!!get(id));
};
function insert(d:BoardDocument,copy:ReturnType<typeof instantiateApp>){
  const patches:Patch[]=copy.objects.map(value=>({op:"putObject",value}));
  if(Object.keys(copy.groups).length)patches.push({op:"setFlowGroups",members:{...d.flowGroups?.members,...copy.groups}});
  return dispatch(createHistory(d),{label:"复用",patches}).state;
}
test("three native apps share one set of readings, new flight matches every legacy sample",async()=>{
  assert.equal(doc.order.length,631);
  assert.equal(Object.keys(doc.assets).length,0);
  for(const [key,name] of [["run","console"],["probe","telemetry"]]){
    const source=await readFile(new URL("../scripts/aurora-demo/"+name+".mgs",import.meta.url),"utf8");
    assert.equal(doc.objects[key].interaction?.script,source.trim().replaceAll("\r\n","\n"));
  }
  const a=app(doc,"probe"),b=app(doc,"probeB");
  assert.equal(doc.objects.probeB.interaction?.script,"instance(appSource)");
  a.dispatch("press");b.dispatch("press");b.dispatch("press");
  assert.deepEqual([a.state.cursor,b.state.cursor],[5,20]);
  const prior=app(original,"run"),flight=app(doc,"run");
  for(const mission of ["标准任务","低燃料返航","遥测中断","手动开伞"]){
    for(const track of [prior,flight]){track.dispatch("scenario",mission);track.dispatch("press");}
    for(let i=0;i<=480;i++){
      const t=i/10;
      if(mission==="手动开伞"&&t===31){
        flight.dispatch("deploy","",t);prior.dispatch("deploy","",t);
      }
      const before=prior.sample(t),after=flight.sample(t);
      assert.deepEqual(after.values,before.values);
      for(const id of ["timer","baseData","upperData","phase","note","marker","temperature"])
        assert.deepEqual(after.objects.get(id),before.objects.get(id));
      assert.deepEqual(after.disabled,before.disabled);
    }
  }
  assert.deepEqual([a.state.cursor,b.state.cursor],[5,20]);
});

test("independent copies are deterministic, move complete groups, keep inputs local, write only to new targets",async()=>{
  const op={id:"run",newId:"second",x:1650,y:900};
  const copy=instantiateApp(doc,op,available);
  assert.equal(copy.objects.length,619);
  const result={index:0,op:"instantiateApp" as const,...op,mapping:copy.mapping,groupIds:Object.keys(copy.groups)};
  const brief=interactionSummary([result]);
  assert.ok("appCopies" in brief);
  const [receipt]=brief.appCopies;
  assert.equal(receipt.memberCount,619);
  assert.equal(receipt.mappingTruncated,true);
  assert.deepEqual(receipt.mapping,{run:"second"});
  assert.ok(JSON.stringify(brief).length<2048);
  assert.equal(Object.keys(result.mapping).length,619);
  assert.deepEqual(copy,instantiateApp(doc,op,available));
  assert.ok(!copy.mapping.probe);
  const pasted=insert(doc,copy);
  const d=pasted.doc,c=d.objects.second.interaction!;
  assertDocument(d);
  assert.deepEqual(expectObject(d.objects.second,"shape").at,{x:1650,y:900});
  const p=app(d,"second");
  assert.equal(p.seek,copy.mapping.seek);
  p.dispatch("scenario","手动开伞");p.dispatch("deploy","",33);
  assert.equal(expectObject(p.sample(37).objects.get(copy.mapping.phase),"text").text,"手动开伞");
  const saved=p.dispatch("logbook","",37);
  assert.equal(resolveWrites([...saved.writes],c.aliases!)[0].target.id,copy.mapping.archive);
  const after=dispatch(pasted,runtimeCommit(d,c,saved.writes,id=>!!d.objects[id])!).state;
  assert.equal(expectObject(after.doc.objects.archive,"text").text,expectObject(doc.objects.archive,"text").text);
  assert.match(expectObject(after.doc.objects[copy.mapping.archive],"text").text,/T\+00:27/);
  assert.deepEqual(undo(undo(after).state).state.doc.order,doc.order);
  const reopened=(await readProjectInput(await writeProjectArchive(after.doc,new Map()))).document;
  assert.equal(app(reopened,"second").state.mission,"标准任务");
  assert.equal(expectObject(reopened.objects[copy.mapping.archive],"text").text,p.state.marked);
});

test("portable app crosses boards as standalone logic, including grouped graphics and instance parameters",()=>{
  for(const id of ["probeB","run"]){
    const pack=portableApp(doc,id,available);
    assertDocument(pack);
    assert.equal(pack.order.length,id==="probeB"?6:619);
    const fragment=decodeClipboard(encodeClipboard({document:pack,assets:[]}))!;
    const vault=new AssetVault(),e=new EditorSession(original,{zoom:1,offset:{x:0,y:0}});
    assert.ok(pasteClipboard(e,vault,fragment));
    const newId=e.selectedIds.find(key=>e.doc.objects[key].interaction?.script)!;
    const c=e.doc.objects[newId].interaction!;
    assert.deepEqual(moduleLinks(c),{uses:[]});
    for(const ref of Object.values(c.aliases!))assert.ok(!ref.lost&&e.selectedIds.includes(ref.id));
    const instance=app(e.doc,newId);instance.dispatch("press");
    if(id==="probeB")assert.equal(instance.state.cursor,10);
    else assert.equal(instance.sample(48).values.get(c.aliases!.fuelA.id),12);
  }
});

test("repeated copies materialize the original provider, detached code and type-checked overrides are independent",()=>{
  const op={id:"probeB",x:1500,y:400,newId:"third",parameters:{step:8}};
  const copy=instantiateApp(doc,op,available);
  const d=insert(doc,copy).doc;
  const c=d.objects.third.interaction!;
  assert.equal(moduleLinks(c).instance,undefined);
  assert.ok(!Object.values(c.aliases!).some(r=>r.id==="probe"));
  assert.equal(parameterLabel(expectObject(d.objects.third,"shape").label,c),"推进 8 秒");
  assert.equal(parameterLabel("{param.step} / {param.unknown}",c),"8 / {param.unknown}");
  assert.equal(parameterLabel(expectObject(d.objects.probeB,"shape").label,d.objects.probeB.interaction),"推进 10 秒");
  const local=detachApp(d,"third",key=>!!d.objects[key]);
  assert.ok(!Object.values(local.aliases!).some(r=>r.id==="probe"));
  const independent=instantiateApp(doc,{...op,linked:false},available);
  assert.deepEqual(independent.objects.find(o=>o.id==="third")?.interaction,local);
  assert.throws(()=>withAppParameters(doc,"probeB",{step:"5"},available),/类型/);
  assert.throws(()=>instantiateApp(doc,{...op,parameters:{unknown:true}},available),/参数/);
  assert.throws(()=>instantiateApp(doc,{...op,newId:"probe"},available),/newId/);
  assert.throws(()=>instantiateApp(doc,op,key=>key!=="probe"),/来源/);
  assert.throws(()=>appMembers(doc,"probe",key=>key!=="probeLegend"),/锁定/);
  assert.throws(()=>instantiateApp(doc,{...op,members:["run","run"]},available),/members/);
});

test("declarations are local to the owner, typed, and cannot drop active code or title inputs",()=>{
  assert.throws(()=>changeParameter(doc,"probeB","extra",10,available),/独立/);
  assert.throws(()=>changeParameter(doc,"probe","step",undefined,available),/标题/);
  assert.throws(()=>changeParameter(doc,"run","lift",undefined,available),/lift|字段/);
  assert.throws(()=>changeParameter(doc,"run","constructor","",available),/参数名/);
  const interaction=changeParameter(doc,"run","extra",true,available);
  const changed={...doc,objects:{...doc.objects,run:{...doc.objects.run,interaction}}};
  assert.equal(interaction.parameters!.extra,true);
  assert.throws(()=>changeParameter(changed,"run","extra",0,available),/同名/);
  assert.deepEqual(changeParameter(changed,"run","extra",undefined,available),doc.objects.run.interaction);
});

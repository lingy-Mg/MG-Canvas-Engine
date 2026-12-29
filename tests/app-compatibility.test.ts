import assert from "node:assert/strict";
import {test} from "node:test";
import type {BoardDocument,BoardObject} from "../core/document.ts";
import type {Interaction} from "../core/interactions.ts";
import {createHistory,dispatch,undo,redo} from "../core/history.ts";
import {compatibilityReport,syncAppParameters,appUpdatePatches,completeAppParameters,repairParameterTypes,verifyLibraryUpdate} from "../features/app-compatibility.ts";
import {changeParameter,detachApp,instantiateApp} from "../features/app-package.ts";
import {mixed} from "./fixtures/mixed.ts";

const component=(id:string,config:Partial<Interaction>,label=id):BoardObject=>({
  ...mixed.objects["shape-start"],id,label,interaction:{kind:"button",version:2,...config}
});
const shared={version:2,kind:"button",command:"script"} as const;
const module=component("math",{...shared,script:"app() fn step(x)=x+1"});
const original=component("original",{...shared,script:"app() use math state n=step(param.amount) on press {set n=n+1} frame.value(out,n)",
  aliases:{math:{id:"math"},out:{id:"a"}},parameters:{amount:5}});
const copy=component("copy",{...shared,script:"instance(base)",aliases:{base:{id:"original"},out:{id:"b"}},
  parameters:{amount:10,privateLabel:"本地备注"}},"第 {param.amount} 组");
const objects=[module,original,copy,component("a",{kind:"display",value:"0"}),component("b",{kind:"display",value:"0"})];
const doc:BoardDocument={id:"unit",schemaVersion:10,theme:"paper",assets:{},order:objects.map(o=>o.id),
  objects:Object.fromEntries(objects.map(o=>[o.id,o]))};
const usable=(id:string)=>!!doc.objects[id];
function replace(id:string,config:Partial<Interaction>){
  const item=doc.objects[id];
  return {...doc,objects:{...doc.objects,[id]:{...item,interaction:{...item.interaction!,...config}}}};
}

test("new defaults are applied in the owner's transaction without replacing local overrides, including after undo/redo",()=>{
  const config=changeParameter(doc,"original","urgent",false,usable);
  const next={...config,script:config.script!.replace("step(param.amount)","step(param.amount) + pick(param.urgent,1,0)")};
  const patches=appUpdatePatches(doc,"original",next,usable);
  assert.deepEqual(patches.map(p=>p.value.id),["original","copy"]);
  const history=dispatch(createHistory(doc),{label:"新增参数",patches}).state;
  assert.deepEqual(history.doc.objects.copy.interaction?.parameters,{amount:10,privateLabel:"本地备注",urgent:false});
  const before=undo(history).state;
  assert.deepEqual(before.doc.objects.copy.interaction,copy.interaction);
  assert.deepEqual(before.doc.objects.original.interaction,original.interaction);
  assert.deepEqual(redo(before).state.doc.objects.copy.interaction,history.doc.objects.copy.interaction);
  const removed=appUpdatePatches(history.doc,"original",original.interaction!,usable);
  assert.deepEqual(removed.map(p=>p.value.id),["original"]);
  const after=dispatch(history,{label:"删除声明",patches:removed}).state.doc;
  const report=compatibilityReport(after,"original",usable);
  assert.equal(report.valid,true);
  assert.deepEqual(report.members[1].extra.sort(),["privateLabel","urgent"]);
  assert.equal(after.objects.copy.interaction!.parameters!.urgent,false);
  assert.deepEqual(syncAppParameters(after,"original",usable),[]);
});

test("legacy instances missing defaults can be repaired or detached without touching custom data",()=>{
  const old=replace("copy",{parameters:{own:"保留"}});
  const report=compatibilityReport(old,"math",usable);
  assert.deepEqual(report.members.map(m=>m.id),["math","original","copy"]);
  assert.ok(!report.valid&&report.repairable);
  assert.deepEqual(report.members[2].missing,["amount"]);
  const synced=syncAppParameters(old,"copy",usable);
  assert.equal(synced.length,1);
  assert.deepEqual(synced[0].value.interaction!.parameters,{amount:5,own:"保留"});
  const detached=detachApp(old,"copy",usable);
  assert.equal(detached.parameters!.own,"保留");
  const local=instantiateApp(old,{id:"copy",newId:"local",x:200,y:300,linked:false},usable);
  assert.deepEqual(local.objects.find(o=>o.id==="local")?.interaction?.parameters,detached.parameters);
  assert.equal(old.objects.copy.interaction!.parameters!.amount,undefined);
  const next=completeAppParameters(doc,{...copy.interaction!,parameters:{}},usable,copy.interaction);
  assert.deepEqual(next.parameters,copy.interaction!.parameters);
});

test("parameter type conflicts, excess declarations and broken event contracts abort the whole edit",()=>{
  const bad=replace("copy",{parameters:{amount:"10"}});
  const report=compatibilityReport(bad,"original",usable);
  assert.ok(!report.valid&&!report.repairable);
  assert.deepEqual(report.members[1].incompatible,["amount"]);
  assert.throws(()=>syncAppParameters(bad,"original",usable),/参数类型不符/);
  const overflow=replace("copy",{parameters:Object.fromEntries(Array.from({length:32},(_,i)=>["x"+i,""]))});
  assert.throws(()=>syncAppParameters(overflow,"copy",usable),/上限/);
  assert.throws(()=>appUpdatePatches(doc,"math",{...module.interaction!,script:"app() fn step(x,y)=x+y"},usable),/参数数量/);
  assert.throws(()=>appUpdatePatches(doc,"original",{...original.interaction!,script:"app() on input {}",
    aliases:{input:{id:"a"}}},usable),/事件需要|事件源/);
  assert.throws(()=>appUpdatePatches(doc,"math",{version:2,kind:"button"},usable),/解除关联/);
  assert.throws(()=>appUpdatePatches(doc,"original",{...original.interaction!,parameters:{amount:4,added:2}},id=>id!=="copy"),/锁定/);
  assert.throws(()=>appUpdatePatches(doc,"original",{...original.interaction!,parameters:{amount:"四"}},usable),/类型/);
  assert.equal(doc.objects.copy.interaction!.parameters!.amount,10);
});

test("a shared library edit validates transitive consumers without executing press handlers",()=>{
  const linked=replace("original",{script:'app() use library("numbers") state n=step(param.amount) on press { require(false,"不能运行") }'});
  const before={...linked,scriptLibrary:{numbers:"fn step(x)=x+1"}};
  verifyLibraryUpdate(before,before,"numbers",usable,["original","copy"]);
  const after={...before,scriptLibrary:{numbers:"fn step(x,y)=x+y"}};
  assert.throws(()=>verifyLibraryUpdate(before,after,"numbers",usable,["original","copy"]),/参数数量/);
  assert.throws(()=>verifyLibraryUpdate(before,before,"numbers",id=>id!=="copy",["copy"]),/锁定/);
});

test("a detached instance may retain an incompatible local value when its own code accepts it",()=>{
  const d=replace("original",{script:"app() state n=number(param.amount) frame.value(out,n)"});
  const legacy=replace("copy",{parameters:{amount:"10",custom:true}}).objects.copy;
  const before={...d,objects:{...d.objects,copy:legacy}};
  assert.throws(()=>syncAppParameters(before,"copy",usable),/类型/);
  const detached=detachApp(before,"copy",usable);
  assert.deepEqual(detached.parameters,{amount:"10",custom:true});
  assert.ok(!detached.script!.includes("instance("));
  assert.deepEqual(detached.aliases,{out:{id:"b"}});
  const standalone=instantiateApp(before,{id:"copy",newId:"free",x:200,y:300,linked:false},usable);
  assert.deepEqual(standalone.objects.find(o=>o.id==="free")?.interaction?.parameters,detached.parameters);
  assert.throws(()=>instantiateApp(before,{id:"copy",newId:"linked",x:200,y:300,linked:true},usable),/defineComponent/);
  assert.deepEqual(instantiateApp(before,{id:"copy",newId:"free",x:200,y:300},usable),standalone);
});

test("explicit type repair preserves every old value, avoids name collisions and is one undo",()=>{
  const d=replace("original",{script:"app() state n=param.amount*2 frame.value(out,n)",
    parameters:{amount:3,urgent:false,initial:"default"}});
  const legacy=replace("copy",{parameters:{amount:"十",amountLocal:"已有",urgent:1,custom:true}}).objects.copy;
  const before={...d,objects:{...d.objects,copy:legacy}};
  assert.throws(()=>detachApp(before,"copy",usable),/检查参数与关联脚本.*amount/);
  assert.throws(()=>syncAppParameters(before,"copy",usable),/类型/);
  const {patches,backups}=repairParameterTypes(before,"copy",usable);
  assert.deepEqual(backups.map(b=>b.backup),["amountLocal2","urgentLocal"]);
  const history=dispatch(createHistory(before),{label:"修复",patches}).state;
  assert.deepEqual(history.doc.objects.copy.interaction!.parameters,{
    amount:3,urgent:false,initial:"default",amountLocal:"已有",amountLocal2:"十",urgentLocal:1,custom:true
  });
  assert.equal(compatibilityReport(history.doc,"copy",usable).valid,true);
  assert.deepEqual(undo(history).state.doc.objects.copy,legacy);
  assert.throws(()=>repairParameterTypes(before,"copy",k=>k!=="original"),/锁定/);
  const full=replace("copy",{parameters:{amount:"10",...Object.fromEntries(Array.from({length:31},(_,n)=>["p"+n,n]))}});
  assert.throws(()=>repairParameterTypes(full,"copy",usable),/32 个参数/);
});

test("a shared plan never caches instance permissions, source field shape or initial values",()=>{
  const d=replace("original",{script:"app() state n=10 / param.amount frame.value(out,n)"});
  const bad={...copy,id:"broken",interaction:{...copy.interaction!,parameters:{amount:0}}};
  const more:BoardDocument=Object.freeze({...d,order:[...d.order,"broken"],objects:{...d.objects,broken:bad}});
  const report=compatibilityReport(more,"original",usableId=>!!more.objects[usableId]);
  assert.equal(report.valid,false);
  assert.equal(report.members.find(r=>r.id==="copy")?.issues.length,0);
  assert.ok(report.members.find(r=>r.id==="broken")?.issues.length);
  const locked=compatibilityReport(more,"original",key=>key!=="broken");
  assert.ok(locked.issues.some(m=>m.includes("锁定")));
  assert.ok(!locked.members.some(m=>m.id==="broken"));
});

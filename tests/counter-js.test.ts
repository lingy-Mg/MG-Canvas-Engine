import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import type {BoardDocument} from "../core/document.ts";
import {objectFields} from "../core/automation-fields.ts";
import {automationNode} from "../core/automation.ts";
import {dissolvedMembers} from "../core/flow-groups.ts";
import {initJSEngine} from "../features/js-engine.ts";
import {automationCommand} from "../features/automation-commands.ts";
import {parentScope,scopeResolve,scopeMembers} from "../features/automation-scopes.ts";
import {componentPatches,insertComponent} from "../features/component-definitions.ts";
import {captureClipboard,decodeClipboard,encodeClipboard,pasteClipboard} from "../features/clipboard.ts";
import {AssetVault} from "../features/image-assets.ts";
import {EditorSession} from "../session/editor.ts";
import {readProjectInput,writeProjectArchive} from "../platform/project-archive.ts";
import {checkout,counter} from "../scripts/studio-js/counter.mjs";

const {document:doc}=await readProjectInput(await readFile(new URL("../docs/fixtures/Counter-10.mgcanvas",import.meta.url)));
await initJSEngine();
const available=()=>true,camera={offset:{x:0,y:0},zoom:1};
const node=automationNode;
const fields=(d:BoardDocument,id:string)=>objectFields(d.objects[id]);
const cartB=scopeMembers(doc,"orderB")[0],addB=scopeResolve(doc,cartB,"加 3 件");
const dueB=node(doc,addB).program!.refs!.due!;
const change=(e:EditorSession,id:string,value?:string)=>{
  const event=value===undefined?"press":"change";
  const {changes}=automationCommand(e.doc,{op:"runAutomation",id,event,value},available);
  if(changes.length)assert.ok(e.commitEdit({label:"操作",patches:changes},e.generation));
};

test("Counter 10 is a native reusable section with one TypeScript module and two isolated orders",()=>{
  assert.equal(doc.componentDefinitions?.["打包计价器"].kind,"fragment");
  assert.equal(doc.scriptLibrary,undefined);
  assert.ok(doc.order.every(id=>!doc.objects[id].interaction?.script));
  assert.deepEqual(doc.automation?.modules,{checkout});
  assert.deepEqual(node(doc,null).data,{currency:"¥"});
  for(const {id,event,source} of counter().filter(op=>op.op==="setProgram")){
    const p=node(doc,id).program!;
    assert.equal(p.language,"ts");
    assert.equal(p.event,event);
    assert.equal(p.source,source);
    assert.deepEqual(p.moduleNames,["checkout"]);
  }
  for(const [section,cart,step] of [["orderA","cart",1],["orderB",cartB,3]] as const){
    assert.equal(fields(doc,section).transparent,true);
    assert.equal(parentScope(doc,cart),section);
    assert.deepEqual(node(doc,cart).defaults,{count:0,vip:false});
    assert.equal(node(doc,section).defaults!.step,step);
    assert.equal(node(doc,scopeResolve(doc,cart,"每次")).bindings!.value.owner,section);
    assert.equal(node(doc,scopeResolve(doc,cart,"会员九折")).bindings!.value.owner,cart);
  }
  assert.notEqual(dueB,"due");
  assert.equal(parentScope(doc,dueB),cartB);
  assert.equal(node(doc,addB).program!.source,node(doc,"counter").program!.source);
});

test("Counter 10 number and switch changes write back, validate and undo atomically",()=>{
  const e=new EditorSession(doc,camera);
  change(e,"step","2");
  assert.equal(fields(e.doc,"counter").text,"加 2 件");
  assert.equal(node(e.doc,"orderA").data!.step,2);
  change(e,"price","3.25");
  change(e,"counter");
  assert.equal(fields(e.doc,"less").disabled,false);
  assert.equal(fields(e.doc,"due").text,"¥ 6.50");
  assert.equal(fields(e.doc,dueB).text,"¥ 0.00");
  const before=e.doc;
  change(e,"member","true");
  assert.equal(fields(e.doc,"due").text,"¥ 5.85");
  assert.deepEqual(node(e.doc,"cart").data,{count:2,vip:true});
  e.undo();
  assert.deepEqual(e.doc,before);
  e.redo();
  change(e,"less");
  assert.equal(fields(e.doc,"due").text,"¥ 2.93");
  change(e,"clear");
  assert.equal(fields(e.doc,"less").disabled,true);
  assert.equal(fields(e.doc,"member").value,"false");
  assert.deepEqual(node(e.doc,"cart").data,{count:0,vip:false});
  const valid=e.doc;
  assert.throws(()=>change(e,"step","0"),/每次增加数量/);
  assert.throws(()=>change(e,"price","-1"),/单价/);
  assert.equal(e.doc,valid);
});

test("Counter 10 can keep filling three separate orders after ungroup and project reopen",async()=>{
  const e=new EditorSession(doc,camera);
  change(e,addB);
  change(e,scopeResolve(e.doc,cartB,"会员九折"),"true");
  const copy=insertComponent(e.doc,{name:"打包计价器",newId:"orderC",x:1120,y:126},available);
  assert.ok(e.commitEdit({label:"放置",patches:componentPatches(e.doc,copy)},e.generation));
  const c=copy.mapping;
  const set=automationCommand(e.doc,{op:"setVariables",id:"orderC",data:{step:4,price:15,caption:"加 4 件"}},available);
  assert.ok(e.commitEdit({label:"调整",patches:set.changes},e.generation));
  assert.equal(fields(e.doc,c.counter).text,"加 4 件");
  assert.equal(fields(e.doc,c.price).value,"15");
  change(e,c.counter);
  assert.equal(fields(e.doc,c.due).text,"¥ 60.00");
  assert.ok(e.commitEdit({label:"解组",patches:[{op:"setFlowGroups",members:dissolvedMembers(e.doc,[cartB])}]},e.generation));
  const saved=(await readProjectInput(await writeProjectArchive(e.doc,new Map()))).document;
  assert.equal(saved.flowGroups?.members[cartB],undefined);
  assert.equal(parentScope(saved,addB),cartB);
  assert.equal(parentScope(saved,cartB),"orderB");
  const restored=new EditorSession(saved,camera);
  change(restored,addB);
  assert.equal(fields(restored.doc,dueB).text,"¥ 64.80");
  assert.equal(fields(restored.doc,"due").text,"¥ 0.00");
  assert.equal(fields(restored.doc,c.due).text,"¥ 60.00");
});

test("Counter 10 cross-board paste keeps the old module and order but uses the destination currency",()=>{
  const e=new EditorSession(doc,camera),vault=new AssetVault();
  change(e,"counter");
  const payload=decodeClipboard(encodeClipboard(captureClipboard(e.doc,["orderA"],vault)!))!;
  const remote=new EditorSession({schemaVersion:1,id:"another",theme:"paper",assets:{},objects:{},order:[],
    automation:{globals:{currency:"€"},modules:{checkout:"export const wrong = 1"}}},camera);
  assert.ok(pasteClipboard(remote,vault,payload));
  const button=remote.doc.order.find(key=>fields(remote.doc,key).text==="加 1 件")!;
  const program=node(remote.doc,button).program!;
  assert.equal(program.modules!.checkout,checkout);
  assert.equal(remote.doc.automation?.modules?.checkout,"export const wrong = 1");
  assert.equal(program.source,node(doc,"counter").program!.source);
  assert.notEqual(program.refs!.due,"due");
  change(remote,button);
  assert.equal(fields(remote.doc,program.refs!.due!).text,"€ 24.00");
  assert.equal(fields(e.doc,"due").text,"¥ 12.00");
});

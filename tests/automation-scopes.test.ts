import {test} from "node:test";
import assert from "node:assert/strict";
import {assertDocument,organization,type BoardDocument} from "../core/document.ts";
import {automationNode,automationPatches} from "../core/automation.ts";
import {applyRevision,revisionBetween,revisionKeys} from "../core/revision.ts";
import {createHistory,dispatch,undo,redo,type Patch} from "../core/history.ts";
import {dissolvedMembers} from "../core/flow-groups.ts";
import {scopeResolve,scopeMembers,scopeContents,parentScope} from "../features/automation-scopes.ts";
import {scriptObjects} from "../features/script-objects.ts";
import {captureClipboard,decodeClipboard,duplicateClipboardSelection,encodeClipboard,pasteClipboard,prepareDragCopies,
  cloneFragment,selectionDocument} from "../features/clipboard.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {readProjectInput,writeProjectArchive} from "../platform/project-archive.ts";
import {AssetVault} from "../features/image-assets.ts";
import {createSection} from "../features/sections.ts";
import {EditorSession,type DragSetup} from "../session/editor.ts";
import {SceneProjection} from "../scene/projector.ts";
import {projectSection} from "../scene/section-layout.ts";
import {mixed} from "./fixtures/mixed.ts";

const vault=new AssetVault(),camera={offset:{x:0,y:0},zoom:1};
const shape=(id:string,x:number,y:number,label:string)=>({...mixed.objects["shape-start"],id,at:{x,y},label});
const a=shape("a",100,120,"加购"),b=shape("b",250,120,"金额"),c=shape("c",790,130,"金额");
const outer={...createSection({at:{x:0,y:0},width:700,height:520}),id:"outer",transparent:true};
const inner={...createSection({at:{x:30,y:40},width:440,height:300}),id:"inner"};
const objects={outer,inner,a,b,c};
const base:BoardDocument={...organization(7,objects,{cart:["a","b"]}),id:"origin",
  theme:"paper",order:Object.keys(objects),assets:{},objects};
const program={language:"ts" as const,source:'const title="b"; canvas.get("金额").text = parent.data.count',
  refs:{"金额":"b",out:"c",group:"cart"},moduleNames:["tax"],event:"press"};
const initial=createHistory(base);
const seed=dispatch(initial,{label:"配置",patches:[
  ...automationPatches(base,null,{data:{currency:"CNY"},modules:{tax:"export const rate=0.9",private:"export const other=2"}}),
  ...automationPatches(base,"cart",{defaults:{count:0,step:2},data:{count:9,selected:{$ref:"b"}}}),
  ...automationPatches(base,"a",{program,bindings:{text:{owner:"cart",key:"count",twoWay:true}}}),
  ...automationPatches(base,"b",{bindings:{text:{owner:"cart",key:"count"},fill:{owner:"c",key:"color"}}}),
  {op:"setScriptName",key:"b",name:"应付"}
]});
const doc=seed.state.doc;
const node=(d:BoardDocument,id:string)=>automationNode(d,id);

test("programs and per-owner persistent values survive history, revision, editable JSON and native archive",async()=>{
  const revision=revisionBetween(initial.doc,doc,seed.changeSet);
  assert.ok(revisionKeys(revision).includes("automation"));
  assert.deepEqual(revision.put,[]);
  assert.deepEqual(structuredClone(applyRevision(initial.doc,structuredClone(revision))),doc);
  assert.deepEqual(undo(seed.state).state.doc,base);
  assert.deepEqual(redo(undo(seed.state).state).state.doc,doc);
  assert.deepEqual(node(doc,"cart").data,{count:9,step:2,selected:{$ref:"b"}});
  assert.equal(automationNode(doc,null).data?.currency,"CNY");
  for(const format of [undefined,"editable"] as const)
    assert.deepEqual(decodeProject(encodeProject(doc,vault,{},format)).document,doc);
  const reopened=(await readProjectInput(await writeProjectArchive(doc,new Map()))).document;
  assert.deepEqual(reopened.automation,doc.automation);
  const next=dispatch(seed.state,{label:"重置",patches:automationPatches(doc,"cart",{reset:true})}).state.doc;
  assert.deepEqual(node(next,"cart").data,{count:0,step:2});
  assert.ok(Object.isFrozen(node(doc,"a").program?.refs));
  assert.throws(()=>automationPatches(doc,"cart",{data:{n:NaN}}));
  assert.throws(()=>automationPatches(doc,"cart",{data:JSON.parse('{"constructor":[]}')}));
  assert.throws(()=>assertDocument({...doc,automation:{nodes:{cart:{members:["cart"]}}}}));
  assert.throws(()=>assertDocument({...doc,automation:{nodes:{ghost:{members:["cart"],scope:"cart"}}}}));
});

test("transparent section retains its frame and nested areas isolate complete groups by geometry",()=>{
  const frame=projectSection(outer).items[0];
  assert.ok(frame.kind==="box"&&frame.fill==="transparent"&&frame.darkFill==="transparent"&&frame.stroke);
  assert.throws(()=>assertDocument({...doc,objects:{...objects,outer:{...outer,transparent:"no"}}}));
  assert.deepEqual(scopeMembers(doc,null),["outer","c"]);
  assert.equal(parentScope(doc,"a"),"cart");
  assert.equal(parentScope(doc,"cart"),"inner");
  assert.equal(parentScope(doc,"inner"),"outer");
  assert.deepEqual(scopeContents(doc,"outer"),["inner","a","b"]);
  assert.equal(scopeResolve(doc,"cart","应付"),"b");
  assert.equal(scopeResolve(doc,null,"金额"),"c");
  assert.throws(()=>scopeResolve(doc,"inner","金额"),/未找到/);
  const moved=dispatch(seed.state,{label:"跨框",patches:[{op:"putObject",value:{...b,at:{x:480,y:220}}}]}).state.doc;
  assert.equal(parentScope(moved,"cart"),"outer");
  assert.equal(parentScope(moved,"a"),"cart");
  const packet=captureClipboard(doc,["inner"],vault)!;
  assert.deepEqual(packet.document.order,["inner","a","b"]);
});

function checkCopy(d:BoardDocument,ids:readonly string[],same:boolean){
  const [first,second]=ids;
  const owner=parentScope(d,first)!;
  assert.ok(owner&&owner!=="cart");
  assert.equal(parentScope(d,second),owner);
  assert.deepEqual(node(d,owner).data,{count:9,step:2,selected:{$ref:second}});
  assert.deepEqual(node(d,owner).defaults,{count:0,step:2});
  assert.equal(node(d,first).program!.source,program.source);
  assert.deepEqual(node(d,first).program!.refs,{金额:second,out:same?"c":null,group:owner});
  assert.equal(node(d,second).bindings!.text.owner,owner);
  assert.equal(node(d,second).bindings!.fill.owner,same?"c":"");
  assert.equal(scopeResolve(d,owner,"应付"),second);
  assert.equal(scriptObjects(d).identify({id:second})?.customName,"应付");
  return owner;
}
test("duplicate, drag-copy and paste preserve names, local data and static refs without editing source",()=>{
  const panel=new SceneProjection(doc);
  const editor=new EditorSession(doc,camera,(ids,cam,copy):DragSetup|undefined=>{
    const area={min:{x:-1000,y:-1000},max:{x:2000,y:2000}};
    if(!copy)return panel.prepareDrag(ids,area,cam.zoom);
    const copies=prepareDragCopies(editor,ids,vault);
    return copies&&panel.prepareCopyDrag(copies,area,cam.zoom);
  });
  editor.listen(change=>{if(change)panel.update(editor.doc,change);});
  editor.select("a");assert.ok(duplicateClipboardSelection(editor,vault));
  checkCopy(editor.doc,editor.selectedIds,true);
  const newId=editor.selectedIds[1];
  assert.notEqual(scriptObjects(editor.doc).identify({id:newId})!.id,scriptObjects(editor.doc).identify({id:"b"})!.id);
  editor.undo();editor.select("a");editor.down(1,"mouse",{x:100,y:120},"a",false,false,"copy");
  editor.move(1,{x:180,y:280});editor.up(1,{x:180,y:280});
  checkCopy(editor.doc,editor.selectedIds,true);
  editor.undo();
  const packet=decodeClipboard(encodeClipboard(captureClipboard(doc,["a","b"],vault)!))!;
  assert.equal(packet.document.automation!.globals,undefined);
  assert.deepEqual(Object.keys(packet.document.automation!.modules!),["tax"]);
  assert.ok(pasteClipboard(editor,vault,packet));checkCopy(editor.doc,editor.selectedIds,true);
  assert.equal(node(editor.doc,editor.selectedIds[0]).program?.modules,undefined);
  const remote=new EditorSession({...base,id:"remote",automation:{modules:{tax:"export const rate=1"}}},camera);
  assert.ok(pasteClipboard(remote,vault,packet));
  checkCopy(remote.doc,remote.selectedIds,false);
  assert.equal(node(remote.doc,remote.selectedIds[0]).program!.modules?.tax,"export const rate=0.9");
  assert.equal(remote.doc.automation?.modules?.tax,"export const rate=1");
  assert.equal(remote.doc.automation?.globals,undefined);
  const again=captureClipboard(remote.doc,remote.selectedIds,vault)!.document;
  assert.equal(again.automation?.modules,undefined);
  assert.equal(node(again,remote.selectedIds[0]).program!.modules?.tax,"export const rate=0.9");
  const fragment=selectionDocument(doc,["a","b"])!;
  const copy=cloneFragment(base,fragment,new Map(),{x:520,y:20},undefined,{defaults:true})!;
  const patches:Patch[]=[...copy.objects.values()].map(value=>({op:"putObject",value}));
  patches.push(copy.groupPatch!,...copy.automationPatches!);
  const fresh=dispatch(createHistory(base),{label:"素材",patches}).state.doc;
  const owner=parentScope(fresh,copy.ids[0])!;
  assert.deepEqual(node(fresh,owner).data,{count:0,step:2,selected:{$ref:copy.ids[1]}});
  for(const id of copy.ids)assert.equal((fresh.objects[id] as typeof a).label,"0");
  assert.equal((fresh.objects[copy.ids[1]] as typeof b).fill,b.fill);
});

test("library placement applies only explicit binding defaults before translation, ordinary copies preserve state",()=>{
  const current=dispatch(seed.state,{label:"初始化",patches:[
    ...automationPatches(doc,"cart",{defaults:{left:65},data:{left:a.at.x,count:18,caption:"进行中"}}),
    ...automationPatches(doc,"a",{bindings:{x:{owner:"cart",key:"left"},text:{owner:"cart",key:"count"}}}),
    ...automationPatches(doc,"b",{bindings:{text:{owner:"cart",key:"caption"}}}),
    {op:"putObject",value:{...a,label:"18"}},
    {op:"putObject",value:{...b,label:"进行中"}}
  ]}).state.doc;
  const fragment=selectionDocument(current,["a","b"])!;
  for(const defaults of [true,false]){
    const copy=cloneFragment(base,fragment,new Map(),{x:200,y:10},undefined,{defaults})!;
    const first=copy.objects.get(copy.ids[0]) as typeof a;
    assert.equal(first.at.x,200+(defaults?65:a.at.x));
    assert.equal(first.label,defaults?"0":"18");
    assert.equal((copy.objects.get(copy.ids[1]) as typeof b).label,"进行中");
    const ownerPatch=copy.automationPatches!.find(p=>p.op==="setAutomation"&&p.value?.data?.caption);
    assert.ok(ownerPatch?.op==="setAutomation");
    assert.equal(ownerPatch.value!.data!.caption,"进行中");
  }
  assert.equal((fragment.objects.a as typeof a).label,"18");
});

test("ungroup retains only the logical scope, even after copy, reopen, repeated ungroup and deletion",()=>{
  const e=new EditorSession(doc,camera);
  e.select("a");assert.ok(e.ungroupSelection());
  assert.equal(e.doc.flowGroups,undefined);
  assert.equal(parentScope(e.doc,"b"),"cart");
  assert.deepEqual(node(e.doc,"cart").members,["a","b"]);
  assert.equal(parentScope(e.doc,"cart"),"inner");
  const archive=decodeProject(encodeProject(e.doc,vault)).document;
  const packet=decodeClipboard(encodeClipboard(captureClipboard(archive,["a","b"],vault)!))!;
  assert.ok(pasteClipboard(e,vault,packet));
  const scope=checkCopy(e.doc,e.selectedIds,true);
  assert.deepEqual(node(e.doc,scope).members,e.selectedIds);
  const deleted=dispatch(e.history,{label:"删完",patches:e.selectedIds.map(id=>({op:"removeObject",id}))});
  assert.equal(deleted.state.doc.automation?.nodes?.[scope],undefined);
  const grouped=dispatch(seed.state,{label:"再编组",patches:[{op:"setFlowGroups",members:{cart:["a","b"],root:["cart","c"]}}]}).state;
  const open=dispatch(grouped,{label:"解散内部",patches:[{op:"setFlowGroups",members:dissolvedMembers(grouped.doc,["cart"])}]}).state;
  assert.equal(parentScope(open.doc,"cart"),"root");
  const last=dispatch(open,{label:"解散全部",patches:[{op:"setFlowGroups",members:{}}]}).state;
  assert.equal(parentScope(last.doc,"cart"),"root");
  assert.deepEqual(scopeMembers(last.doc,"cart"),["a","b"]);
});

test("a two-way manual edit updates its group and all mirrors in one undo step, with locks checked",()=>{
  const e=new EditorSession(doc,camera);
  const tx={label:"修改金额",patches:[{op:"putObject" as const,value:{...a,label:"18"}}]};
  assert.ok(e.commitEdit(tx,e.generation));
  assert.equal(node(e.doc,"cart").data?.count,18);
  assert.equal((e.doc.objects.b as typeof b).label,"18");
  e.undo();assert.deepEqual(e.doc,doc);
  assert.ok(e.commitEdit({label:"锁定",patches:[{op:"setLocks",ids:["b"]}]},e.generation));
  assert.equal(e.commitEdit(tx,e.generation),false);
  assert.equal(node(e.doc,"cart").data?.count,9);
  assert.equal(e.commitEdit({label:"无效",patches:[{op:"putObject",value:{...a,label:"oops"}}]},e.generation),false);
});

test("the local programming switch pauses two-way propagation without altering the board's saved data",()=>{
  const e=new EditorSession(doc,camera);
  const update=(label:string)=>e.commitEdit({label:"手工修改",patches:[{op:"putObject",value:{...a,label}}]},e.generation);
  e.programmingEnabled=false;
  assert.equal(e.forkForPlan().programmingEnabled,false);
  assert.ok(update("18"));
  assert.equal(node(e.doc,"cart").data?.count,9);
  assert.equal((e.doc.objects.b as typeof b).label,b.label);
  assert.deepEqual(e.doc.automation,doc.automation);
  e.programmingEnabled=true;
  assert.ok(update("21"));
  assert.equal(node(e.doc,"cart").data?.count,21);
  assert.equal((e.doc.objects.b as typeof b).label,"21");
  e.undo();
  assert.equal(node(e.doc,"cart").data?.count,9);
  assert.equal((e.doc.objects.a as typeof a).label,"18");
});

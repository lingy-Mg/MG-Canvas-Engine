import {test} from "node:test";
import assert from "node:assert/strict";
import {assertDocument,type BoardDocument} from "../core/document.ts";
import {createHistory,dispatch,undo,redo} from "../core/history.ts";
import {applyRevision,revisionBetween,revisionKeys} from "../core/revision.ts";
import {lookup} from "../features/interaction-edits.ts";
import {libraryPlan,libraryUsers,libraryIssues,libraryDependents} from "../features/code-library.ts";
import {contextFor} from "../features/interaction-programs.ts";
import {renameScriptReference} from "../features/interaction-script.ts";
import {pruneModuleAliases} from "../features/component-code.ts";
import {compileComponentScript,moduleLinks,programOrigin} from "../features/interaction-modules.ts";
import {prepareTimeline} from "../features/interaction-animation.ts";
import {captureClipboard,decodeClipboard,encodeClipboard,pasteClipboard} from "../features/clipboard.ts";
import {AssetVault} from "../features/image-assets.ts";
import {EditorSession} from "../session/editor.ts";
import {encodeProject,decodeProject} from "../platform/project.ts";
import {encodeProjectArchive,readProjectInput} from "../platform/project-archive.ts";
import {mixed} from "./fixtures/mixed.ts";

const empty:BoardDocument={id:"library",theme:"paper",schemaVersion:1,objects:{},assets:{},order:[]};
const seed={...mixed.objects["shape-start"]};
const scriptLibrary={numbers:"fn twice(x) = x*2",logic:'use library("numbers")\naction bump(n){set count=count+twice(n)}',spare:"fn extra()=0"};
const board:BoardDocument={...empty,schemaVersion:10,scriptLibrary,objects:{
  main:{...seed,id:"main",interaction:{kind:"button",version:2,command:"script",parameters:{step:2},
    script:'app() use library("logic") state count=0 on press{bump(param.step)}'}},
  copy:{...seed,id:"copy",interaction:{kind:"button",version:2,command:"script",parameters:{step:3},
    script:"instance(base)",aliases:{base:{id:"main"}}}}
},order:["main","copy"]};
function compile(doc:BoardDocument,key:string){
  const c=doc.objects[key].interaction!,get=lookup(doc);
  return compileComponentScript(c,contextFor(c,get),get);
}
function run(doc:BoardDocument,key:string){
  return prepareTimeline(doc,doc.objects[key].interaction!,compile(doc,key),()=>true);
}

test("a code-only edit survives editable project, revision, undo and redo without changing old board versions",()=>{
  const grouped:BoardDocument={...empty,schemaVersion:5,flowGroups:{baseVersion:1,members:{pair:["a","b"]}},
    order:["a","b"],objects:{a:{...seed,id:"a"},b:{...seed,id:"b"}}};
  for(const doc of [empty,grouped]){
    const h=createHistory(doc);
    const {state,changeSet}=dispatch(h,libraryPlan(h.doc,"统计","fn twice(x)=x*2"));
    assert.deepEqual(changeSet.updated,[]);assert.ok(changeSet.libraryChanged);
    assert.equal(state.doc.schemaVersion,doc.schemaVersion);
    assert.equal(state.doc.objects,h.doc.objects);
    assert.ok(Object.isFrozen(state.doc.scriptLibrary));
    const wire=revisionBetween(h.doc,state.doc,changeSet);
    assert.deepEqual(revisionKeys(wire),["scriptLibrary"]);
    assert.deepEqual(applyRevision(h.doc,structuredClone(wire)).scriptLibrary,state.doc.scriptLibrary);
    const saved=decodeProject(encodeProject(state.doc,new AssetVault())).document;
    assert.deepEqual(saved.scriptLibrary,state.doc.scriptLibrary);
    assert.equal(saved.schemaVersion,doc.schemaVersion);
    const prior=undo(state).state;
    assert.equal(prior.doc.scriptLibrary,undefined);
    assert.deepEqual(redo(prior).state.doc.scriptLibrary,state.doc.scriptLibrary);
    const dropped=dispatch(state,libraryPlan(state.doc,"统计",null));
    assert.ok(!Object.hasOwn(dropped.state.doc,"scriptLibrary"));
    const deletion=revisionBetween(state.doc,dropped.state.doc,dropped.changeSet);
    assert.equal(applyRevision(state.doc,deletion).scriptLibrary,undefined);
  }
});

test("libraries resolve transitively for linked copies, map source lines and block unsafe changes atomically",()=>{
  const h=createHistory(board),doc=h.doc;
  assert.deepEqual(libraryUsers(doc,"numbers"),["main","copy"]);
  assert.deepEqual(libraryDependents(doc,"numbers"),["logic"]);
  assert.deepEqual(libraryIssues(doc,"numbers"),[]);
  const program=compile(doc,"copy"),track=run(doc,"copy");
  assert.deepEqual(program.libraries,["logic","numbers"]);
  const event=track.dispatch("press");
  assert.equal(track.state.count,6);
  const location=programOrigin(program,event.changes[0].line);
  assert.equal(location.library,"logic");assert.equal(location.line,2);
  assert.throws(()=>libraryPlan(doc,"numbers",null),/引用/);
  assert.throws(()=>libraryPlan(doc,"logic","action renamed(n){set count=n}"),/bump/);
  assert.throws(()=>libraryPlan(doc,"numbers","fn missing(n)=n"),/twice/);
  assert.throws(()=>libraryPlan(doc,"numbers","fn twice(n)=n",id=>id!=="copy"),/锁定/);
  assert.throws(()=>libraryPlan(doc,"numbers",'use library("logic") fn twice(x)=x'),/循环/);
  const updated=dispatch(h,libraryPlan(doc,"numbers","fn twice(x)=x*3")).state.doc;
  assert.throws(()=>prepareTimeline(updated,doc.objects.copy.interaction!,program,()=>true),/已更改/);
  const next=run(decodeProject(encodeProject(updated,new AssetVault())).document,"copy");
  next.dispatch("press");assert.equal(next.state.count,9);
  assert.equal(h.doc.scriptLibrary!.numbers,scriptLibrary.numbers);
  assert.equal(libraryPlan(doc,"numbers",scriptLibrary.numbers).patches.length,0);
});

test("a ZIP project reopens with its library and fresh local state",async()=>{
  const doc=createHistory(board).doc;
  const before=run(doc,"main");
  before.dispatch("press");assert.equal(before.state.count,4);
  const reopened=await readProjectInput(await encodeProjectArchive(doc,new AssetVault()));
  assert.deepEqual(reopened.document.scriptLibrary,scriptLibrary);
  const restored=run(reopened.document,"main");
  assert.equal(restored.state.count,0);
  restored.dispatch("press");assert.equal(restored.state.count,4);
});

test("libraries are inert, bounded, cannot save or import a button and preserve old use library aliases",()=>{
  for(const value of [{"1bad":"fn a()=1"},{"constructor":"fn a()=1"},{a:"一".repeat(6000)},{a:42},{}])
    assert.throws(()=>assertDocument({...empty,scriptLibrary:value}));
  for(const source of ['action x(){save(a.text,1)}','use btn fn double(n)=n','fn x()=eval("1")','state n=1 fn x()=n',
    'on press{}','app() fn x()=1','fn f(n)=f(n)','fn a()=1 fn a()=2','use library("missing") fn x()=1']){
    assert.throws(()=>libraryPlan(empty,"utils",source),source);
  }
  assert.throws(()=>libraryPlan(empty,"__proto__","fn f()=0"),/名称/);
  assert.deepEqual(moduleLinks({...board.objects.main.interaction!,script:"app() use library on press{}"}),{uses:["library"]});
  const old={...board.objects.main.interaction!,aliases:{library:{id:"removed",lost:true as const}},script:"app() use library on press{}"};
  const next={...old,script:'app() use library("logic") on press{}'};
  assert.deepEqual(pruneModuleAliases(old,next).aliases,{});
  assert.equal(renameScriptReference(next.script,"library","kit"),next.script);
  const invalid={...board,scriptLibrary:{numbers:"fn twice(n)=n/0",logic:"state bad=1"}};
  assertDocument(invalid);
  assert.match(libraryIssues(invalid,"logic")[0],/代码库/);
});

test("clipboard includes only used modules, keeps same-board links and isolates name collisions across boards",()=>{
  const vault=new AssetVault(),camera={offset:{x:0,y:0},zoom:1};
  const packet=decodeClipboard(encodeClipboard(captureClipboard(board,board.order,vault)!))!;
  assert.deepEqual(Object.keys(packet.document.scriptLibrary!).sort(),["logic","numbers"]);
  for(const doc of [board,empty,{...empty,scriptLibrary:{numbers:"fn twice(x)=0"}}]){
    const e=new EditorSession(doc,camera);
    assert.ok(pasteClipboard(e,vault,packet));
    const key=e.selectedIds.find(id=>e.doc.objects[id].interaction?.script?.startsWith("app("))!;
    assert.equal(e.doc.objects[key].interaction!.script!.includes("use library"),doc===board);
    const instance=e.selectedIds.find(id=>id!==key)!;
    const track=run(e.doc,instance);
    track.dispatch("press");assert.equal(track.state.count,6);
    assert.deepEqual(e.doc.scriptLibrary,doc.scriptLibrary);
  }
});

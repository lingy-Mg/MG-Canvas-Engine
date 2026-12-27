import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {changeTreeTableColumn} from "../features/mindmap-table-data.ts";
import {Dependencies} from "../features/interaction-dependencies.ts";
import {createTable,cellRange,editTableAxis,pasteCells,formatCells,cellAppearance} from "../features/table.ts";
import {moveTableBands,sortTableRows} from "../features/table-arrange.ts";
import {bindCell} from "../core/binding-keys.ts";
import type {TableObject} from "../core/table.ts";
import {activateProgram,contextFor} from "../features/interaction-programs.ts";
import {compileScript,runScript} from "../features/interaction-script.ts";
import {scriptInputs} from "../app/interaction-runner.ts";
import {mergeTask,detachTask} from "../features/task-merge.ts";
import {entries,entry,replaceEntry,patchesFor} from "../features/interaction-entries.ts";
import {scheduleRows,scopeOf,taskWindow} from "../features/task-view.ts";
import {createBoardGantt} from "../features/gantt-chart.ts";
import {isComponent} from "../features/components.ts";
import {componentSelection} from "../app/component-selection.ts";
import {isNodeBox} from "../session/node-handles.ts";
import {previewDependencies,setPredecessor,scheduleEntry} from "../features/task-dependencies.ts";
import {encodeProjectArchive,readProjectInput,readValidatedProjectInput} from "../platform/project-archive.ts";
import {applyRevision,revisionBetween} from "../core/revision.ts";
import {diffDocuments,isValidatedHistoryDocument} from "../core/history.ts";
import type {BoardDocument,BoardObject,MindMap,Topic} from "../core/document.ts";
import {isGantt,validateDocument} from "../core/document.ts";
import {worldToLocal} from "../core/geometry.ts";
import {center} from "../core/similarity.ts";
import type {Field,Interaction,Reference} from "../core/interactions.ts";
import {captureClipboard,decodeClipboard,encodeClipboard,pasteClipboard} from "../features/clipboard.ts";
import {AssetVault} from "../features/image-assets.ts";
import {setTopicCompletion} from "../features/mindmap.ts";
import {impacts,applyWrites,effectWrite,choices,controlWrites,lookup,shiftDates,transactionFor,watchRules} from "../features/interaction-edits.ts";
import {cellLocation,readField} from "../features/interaction-values.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {buildScene,hitTest} from "../scene/board.ts";
import {SceneProjection} from "../scene/projector.ts";
import {EditorSession} from "../session/editor.ts";
import {mixed} from "./fixtures/mixed.ts";

const target={id:"map-a",topicId:"child-a"},parent={id:"map-a",topicId:"root-a"},note={id:"note"};
const interaction:Interaction={version:1,kind:"checkbox",target,field:"completed",command:"toggle",
  aliases:{task:target},effects:[{target:note,field:"text",equals:"true",value:"交付",otherwise:"等待"}]};
const objects:Record<string,BoardObject>={"map-a":mixed.objects["map-a"],note:mixed.objects.note,
  box:{...mixed.objects["shape-start"],id:"box",interaction}};
const board:BoardDocument={...mixed,order:Object.keys(objects),objects,assets:{},schemaVersion:9};
const editor=(doc=board)=>new EditorSession(doc,{offset:{x:0,y:0},zoom:1});
const write=(field:Field,value:string,ref:Reference=target)=>({target:ref,field,value});
const read=(e:EditorSession,field:Field,ref:Reference=target)=>readField(lookup(e.doc),ref,field);
const send=(e:EditorSession,...writes:ReturnType<typeof write>[])=>e.commitEdit(transactionFor(lookup(e.doc),writes),e.generation);

test("static todo frames preserve the full count, checked rows and rotation without exporting a control",()=>{
  const item={...mixed.objects["shape-start"],width:320,height:220,rotation:Math.PI/2,label:"交付前",
    interaction:{version:1,kind:"textarea",settings:{variant:"todo"},
      value:"- [x] 发布预览\n- [ ] 查错字\n检查链接\n打印\n封存\n- [x] 归档"} as const};
  const doc={...board,objects:{[item.id]:item},order:[item.id]};
  assert.deepEqual(validateDocument(doc),[]);
  const [group]=buildScene(doc);
  const labels=group.items.filter(p=>p.kind==="textBlock");
  assert.deepEqual(labels.map(p=>p.lines[0]),["交付前","2/6","发布预览","查错字","检查链接","打印","+2"]);
  assert.deepEqual(labels.filter(p=>p.strike).map(p=>p.lines[0]),["发布预览"]);
  assert(labels.every(p=>p.box.rotation===item.rotation));
  assert.equal(group.items.filter(p=>p.kind==="path").length,1);
  assert.equal(group.picks.length,1);
  assert.doesNotMatch(JSON.stringify(group),/interaction|归档/);
});

test("static todo rows wrap within rotated frames and leave space for an overflow count",()=>{
  function draw(value:string,width=320,height=220){
    const item={...mixed.objects["shape-start"],width,height,rotation:Math.PI/3,label:"出发前",
      interaction:{version:1,kind:"textarea",settings:{variant:"todo"},value} as const};
    const [group]=buildScene({...board,objects:{[item.id]:item},order:[item.id]});
    const tasks=group.items.filter(p=>p.kind==="textBlock").slice(2);
    const checks=group.items.filter(p=>p.kind==="box").slice(1);
    let bottom=0;
    for(const [i,{box,lines}] of tasks.entries()){
      const {x,y}=worldToLocal(center(box),item);
      const top=y-box.height/2;
      assert(top>bottom&&x>=box.width/2&&x+box.width/2<=width);
      bottom=top+box.height;
      assert(bottom<=height);
      if(checks[i]){
        const check=worldToLocal(center(checks[i].box),item);
        assert(Math.abs(check.y-(top+box.height/lines.length/2))<1e-6);
      }
    }
    return tasks;
  }
  const long="确认集合时间和地点，最后一班车十七点整发车，请准时到达。";
  const [first,next]=draw("- [x] "+long+"\n查天气");
  assert(first.strike&&first.lines.length>1);
  assert.equal(first.lines.join(""),long);
  assert.deepEqual(next.lines,["查天气"]);
  assert.deepEqual(draw("查天气\n"+long,320,130).map(p=>p.lines),[["查天气"],["+1"]]);
  const large="👩‍💻".repeat(2300)+"\n购票\n带证件";
  for(const [width,height] of [[320,220],[80,56]]){
    const [visible,more]=draw(large,width,height);
    assert.match(visible.lines.join(""),/^(?:👩‍💻)+…$/u);
    assert.deepEqual(more.lines,["+2"]);
  }
});

test("change scripts need local consent, run with old and new values, and share native undo without replay",()=>{
  const config:Interaction={...interaction,trigger:"change",effects:[],aliases:{note},parameters:{message:"盖章"},
    script:'if event.value && !event.old { content.set(note, param.message) } else { content.set(note,"等待") }'};
  const e=editor({...board,objects:{...objects,box:{...objects.box,interaction:config}}});
  const c=e.doc.objects.box.interaction!;
  const permit=(value:Interaction)=>activateProgram(value,compileScript(value.script!,contextFor(value,lookup(e.doc))));
  assert.equal(watchRules(e.doc),undefined);
  const plan=watchRules(e.doc,new Map([["box",permit(c)]]))!;
  let count=0;
  e.prepareInteraction=tx=>plan(e.doc,tx,()=>true,info=>{count++;assert.equal(info.count,1);});
  assert(setTopicCompletion(e,{mapId:target.id,topicId:target.topicId},true));
  assert.equal(read(e,"text",note),"盖章");
  e.undo();assert.equal(read(e,"text",note),"独立文字");e.redo();assert.equal(count,1);
  assert(send(e,write("completed","false")));assert.equal(read(e,"text",note),"等待");
  const before=e.doc;
  assert.throws(()=>plan(before,transactionFor(lookup(before),[write("completed","true")]),id=>id!=="note"),/锁定/);
  const updated={...c,parameters:{message:"已修改"}};
  assert(e.commitEdit({label:"修改定义",patches:[{op:"putObject",value:{...e.doc.objects.box,interaction:updated}}]},e.generation));
  assert(send(e,write("completed","true")));assert.equal(read(e,"text",note),"等待");
  assert.throws(()=>watchRules(e.doc,new Map([["box",permit(c)]])),/已更新/);
  const circular={...config,script:"if false { task.reopen(target) }"};
  assert.throws(()=>watchRules({...board,objects:{...objects,box:{...objects.box,interaction:circular}}},
    new Map([["box",permit(circular)]])),/回路/);
  assert.equal(validateDocument({...board,objects:{...objects,box:{...objects.box,interaction:{...config,parameters:{bad:Infinity}}}}}).length,1);
});

test("ordered click actions, conditional transitions, typed fields and date ranges commit as one draft",()=>{
  const controls:Record<string,Interaction>={
    text:{version:1,kind:"text",target:note,field:"text",settings:{required:true,limit:3},effects:[
      {click:true,from:"next",field:"owner",target,value:""}]},
    dates:{version:1,kind:"dates",target,field:"date"},
    gate:{version:1,kind:"variable",value:"sales"},
    region:{version:1,kind:"multi",options:["n","s"],settings:{labels:["北","南"],match:["sales","tech"]},aliases:{gate:{id:"gate"}}},
    display:{version:1,kind:"display",target,field:"text",settings:{format:"{target.owner} {memo.text}"},aliases:{memo:note}},
    form:{version:1,kind:"form",settings:{group:"F"},effects:[
      {target,field:"tags",click:true,equals:"true",value:"已提交"}]}};
  const extra=Object.fromEntries(Object.entries(controls).map(([id,interaction])=>[id,{...objects.box,id,interaction}]));
  const e=editor({...board,objects:{...objects,...extra},order:[...board.order,...Object.keys(extra)]}),get=lookup(e.doc);
  assert.throws(()=>controlWrites(get,"text",""),/必填/);
  assert.throws(()=>controlWrites(get,"text","超出三字"),/最大字数/);
  assert.throws(()=>controlWrites(get,"dates","2026-02-29","2026-02-28"),/起止/);
  assert.deepEqual(choices(get,controls.region),["n"]);
  assert.throws(()=>controlWrites(get,"region","n、s"),/选项/);
  const scene=new SceneProjection(e.doc);e.listen(change=>{if(change)scene.update(e.doc,change);});
  const edits=[...controlWrites(get,"text","王宇"),...controlWrites(get,"dates","2028-02-28","2028-02-29"),...controlWrites(get,"form")];
  assert(e.commitEdit(transactionFor(get,edits),e.generation));
  assert.equal(read(e,"tags"),"已提交");assert.equal(read(e,"text",note),"王宇");assert.equal(read(e,"owner"),"王宇");assert.equal(read(e,"duration"),"2");
  assert.match(JSON.stringify(scene.group("display")),/王宇 王宇/);
  assert(send(e,write("text","变更",note)));
  assert.match(JSON.stringify(scene.group("display")),/王宇 变更/);
  e.undo();e.undo();assert.equal(read(e,"text",note),"独立文字");
  const effect={field:"text" as const,target:note,value:"触发",otherwise:"未触发",equals:"10"};
  assert.equal(effectWrite({...effect,op:"gt"},"5","9")?.value,"未触发");
  assert.equal(effectWrite({...effect,op:"left",from:"old"},"10","20")?.value,"10");
  assert.equal(effectWrite({...effect,op:"entered"},"9","10")?.value,"触发");
});
test("an interactive destructive edit can be declined before a broken binding reaches history",()=>{
  const e=editor(),start=e.history;
  const tx={label:"删除",patches:[{op:"removeObject" as const,id:note.id}]};
  e.confirmLostBindings=keys=>{assert.deepEqual(keys,["box"]);return false;};
  assert(!e.commitEdit(tx,e.generation));assert.equal(e.history,start);
  e.confirmLostBindings=()=>true;
  assert(e.commitEdit(tx,e.generation));assert(e.doc.objects.box.interaction?.effects?.[0].target.lost);
  e.undo();assert.equal(e.doc,start.doc);
});
test("tree-table bindings follow stable columns and remap the owning root and row on copy",async()=>{
  const original=board.objects[target.id] as MindMap;
  const map=changeTreeTableColumn(changeTreeTableColumn(original,parent.topicId,"add"),parent.topicId,"add");
  const columnId=map.topics[parent.topicId].structureData!.columns![0].id;
  const ref={...target,treeRoot:parent.topicId,columnId},display:Interaction={version:1,kind:"display",field:"text",target:ref};
  const e=editor({...board,objects:{...objects,[map.id]:map,box:{...objects.box,interaction:display}}});
  const move=(action:"right"|"remove")=>e.commitEdit({label:"改列",patches:[{op:"putObject",
    value:changeTreeTableColumn(e.doc.objects[map.id] as MindMap,parent.topicId,action,columnId)}]},e.generation);
  const before=read(e,"text");
  assert.deepEqual(taskWindow(lookup(e.doc),[ref],[],5),[]);
  assert.equal(scheduleEntry(lookup(e.doc),ref),undefined);
  assert.throws(()=>setPredecessor(lookup(e.doc),ref,target),/失效/);
  assert.throws(()=>send(e,write("completed","true",ref)));
  assert(send(e,write("text","跟进",ref)));assert.equal(read(e,"text"),before);
  assert(move("right"));assert.equal(read(e,"text",ref),"跟进");
  assert.throws(()=>send(e,write("text","x".repeat(401),ref)),/400/);
  const vault=new AssetVault(),copy=captureClipboard(e.doc,[target.id,"box"],vault)!;
  for(const encoded of [encodeProject(e.doc,vault),encodeProject(e.doc,vault,{encoding:"editable"}),await encodeProjectArchive(e.doc,vault)]){
    const {document}=await readProjectInput(encoded),linked=document.objects.box.interaction!.target!;
    assert.deepEqual(linked,ref);assert.equal(readField(lookup(document),linked,"text"),"跟进");
  }
  const edited=JSON.parse(encodeProject(e.doc,vault,{encoding:"editable"}));
  const row=edited.objects.find((item:BoardObject)=>item.id==="box");
  row.interaction.target.columnId="removed";
  const {document}=await readValidatedProjectInput(JSON.stringify(edited));
  assert.equal(document.objects.box.interaction?.target?.lost,true);
  assert(Object.isFrozen(document.objects.box.interaction?.target));
  row.interaction.target.columnId=42;
  await assert.rejects(()=>readValidatedProjectInput(JSON.stringify(edited)));
  assert(pasteClipboard(e,vault,copy));
  const clone=e.selectedIds.map(id=>e.doc.objects[id]).find(item=>item.interaction)!.interaction!.target!;
  assert.notEqual(clone.treeRoot,ref.treeRoot);assert.equal(read(e,"text",clone),"跟进");
  assert(move("remove"));assert(e.doc.objects.box.interaction?.target?.lost);
  e.undo();assert.equal(read(e,"text",ref),"跟进");
});
test("linked cells survive sort, move, paste, insert, save, undo, copying and deleting then recreating a row",()=>{
  const grid={...createTable({x:100,y:100}),id:"grid",cells:[[{text:"z"},{text:"first"}],[{text:"a"},{text:"second"}]]};
  const ref={id:"grid",row:0,col:1};
  const box={...objects.box,interaction:{...interaction,kind:"display" as const,field:"text" as const,target:ref,
    aliases:{cell:ref},effects:[{target:ref,field:"text" as const,value:"abc"}]}};
  const e=editor({...board,order:["box","grid"],objects:{box,grid}});
  const table=()=>e.doc.objects.grid as TableObject;
  const update=(value:TableObject)=>assert(e.commitEdit({label:"整理表格",patches:[{op:"putObject",value}]},e.generation));
  assert.ok(table().bindingKeys);
  update(sortTableRows(table(),0,"asc",false));
  update(moveTableBands(table(),"col",cellRange({row:0,col:1}),-1));
  update(editTableAxis(table(),"row",0)!);
  assert.deepEqual(bindCell(table(),2,0),ref);
  assert.equal(read(e,"text",ref),"first");
  update(pasteCells(table(),{row:2,col:0},"内容\t另一格\t更多\n下一行")!);
  assert.equal(read(e,"text",ref),"内容");
  assert(send(e,write("text","更新",ref)));assert.equal(table().cells[2][0].text,"更新");
  const vault=new AssetVault();
  for(const encoding of ["legacy","editable"] as const){
    const doc=decodeProject(encodeProject(e.doc,vault,{encoding})).document;
    assert.equal(readField(lookup(doc),ref,"text"),"更新");
  }
  update(editTableAxis(table(),"row",2,true)!);
  assert.equal(e.doc.objects.box.interaction?.aliases?.cell.lost,true);
  update(editTableAxis(table(),"row",2)!);
  assert.equal(read(e,"text",ref),undefined);
  assert.throws(()=>send(e,write("text","不应写入",ref)));
  e.undo();e.undo();assert.equal(read(e,"text",ref),"更新");
  const copy=captureClipboard(e.doc,["grid","box"],vault)!;
  assert(pasteClipboard(e,vault,copy));
  const copied=e.selectedIds.map(id=>e.doc.objects[id]).find(item=>item.interaction)!;
  assert.equal(read(e,"text",copied.interaction!.target!),"更新");
  assert(e.commitEdit({label:"删除",patches:[{op:"removeObject",id:grid.id}]},e.generation));
  assert(e.commitEdit({label:"重建",patches:[{op:"putObject",value:grid}]},e.generation));
  assert.equal(e.doc.objects.box.interaction?.target?.lost,true);
  assert.equal(e.doc.objects.box.interaction?.effects?.[0].target.lost,true);
});

test("shared task state keeps partial progress, native completion and projections in sync",()=>{
  const e=editor(),scene=new SceneProjection(e.doc);
  const unchanged=scene.group("note");
  e.listen(change=>{if(change)scene.update(e.doc,change);});
  assert(send(e,write("progress","60")));
  assert.equal(read(e,"status"),"active");assert.equal(read(e,"progress",parent),"30");
  assert(send(e,...controlWrites(lookup(e.doc),"box")));
  assert.equal(read(e,"progress"),"100");assert.equal(read(e,"count",parent),"1/2");
  assert.equal(read(e,"text",note),"独立文字");
  assert.deepEqual(scene.group("box"),buildScene(e.doc).find(g=>g.id==="box"));
  assert.match(JSON.stringify(scene.group("box")),/☑/);
  assert.equal(scene.group("note"),unchanged);
  assert(setTopicCompletion(e,{mapId:target.id,topicId:target.topicId},false));
  assert.equal(read(e,"progress"),"60");
  assert.match(JSON.stringify(scene.group("box")),/☐/);
  e.undo();assert.match(JSON.stringify(scene.group("box")),/☑/);
  e.redo();assert.equal(read(e,"status"),"active");
  assert(send(e,write("completed","false",parent))===false);
  assert.throws(()=>send(e,write("completed","true",parent),write("status","blocked")));
  assert.throws(()=>send(e,write("progress","33",parent)));
});

test("dates are validated together, leap days and inclusive durations, stages and conflicting writes",()=>{
  const e=editor();
  assert(send(e,write("date","2028-02-28"),write("duration","3"),write("progress","35"),write("status","blocked")));
  assert.equal(read(e,"endDate"),"2028-03-01");
  assert(send(e,...shiftDates(lookup(e.doc),target,10)));
  assert.equal(read(e,"date"),"2028-03-09");
  assert.equal(read(e,"duration"),"3");assert.equal(read(e,"status"),"blocked");
  assert.throws(()=>send(e,write("date","2029-02-29")));
  assert.throws(()=>send(e,write("status","todo"),write("progress","70")));
  assert.throws(()=>send(e,write("owner","A"),write("owner","B")));
  assert(send(e,write("date","")));assert.equal(read(e,"endDate"),"");
  assert.deepEqual(validateDocument(e.doc),[]);
});

test("one session commit includes native changes and enabled rules, with no replay or partial writes",()=>{
  const e=editor(),hook=watchRules(e.doc)!;
  let calls=0;
  e.prepareInteraction=tx=>{calls++;return hook(e.doc,tx);};
  assert(setTopicCompletion(e,{mapId:target.id,topicId:target.topicId},true));
  assert.equal(read(e,"text",note),"交付");assert.equal(e.history.past.length,1);
  e.undo();assert.equal(read(e,"text",note),"独立文字");e.redo();assert.equal(calls,1);
  e.setLayerVisibility(["note"],false);
  const before=e.doc;
  assert.equal(send(e,write("completed","false")),false);assert.equal(e.doc,before);
  assert.equal(read(e,"completed"),"true");
});

test("bounded change rules reject cycles and conflicting destinations",()=>{
  const make=(id:string,other:string,value:string):BoardObject=>({...objects.box,id,interaction:{version:1,kind:"text",value:"0",
    effects:[{target:{id:other},field:"value",value}]}});
  const doc={...board,objects:{a:make("a","b","1"),b:make("b","a","2")},order:["a","b"]};
  assert.throws(()=>watchRules(doc),/回路/);
  const loop={...board,objects:{...objects,box:{...objects.box,interaction:{...interaction,target:parent,
    effects:[{target,field:"completed" as const,value:"false"}]}}}};
  const guarded=watchRules(loop)!;
  assert.throws(()=>guarded(loop,transactionFor(lookup(loop),[write("completed","true",parent)])),/回路|冲突/);
  assert.throws(()=>applyWrites(lookup(doc),Array(257).fill(write("text","a",{id:"b"}))));
});

test("enabled rules ignore invalidated definitions and cannot hang on cyclic native drafts",()=>{
  const hook=watchRules(board)!;
  const next={...board,objects:{...objects,box:{...objects.box,interaction:{...interaction,effects:[]}}}};
  const tx=transactionFor(lookup(next),[write("completed","true")]);
  assert.equal(hook(next,tx),tx);
  const map=board.objects["map-a"] as MindMap;
  const bad={...map,topics:{...map.topics,[target.topicId]:{...map.topics[target.topicId],childIds:[target.topicId]}}};
  assert.throws(()=>hook(board,{label:"无效草稿",patches:[{op:"putObject",value:bad}]}),/循环/);
});

test("v9 is sparse, both project encodings, locked copies and clipboard retain explicit references",()=>{
  const e=editor(),vault=new AssetVault();
  assert.deepEqual(validateDocument(board),[]);
  assert.ok(validateDocument({...board,schemaVersion:1}).length);
  assert.equal(watchRules(mixed),undefined);
  for(const encoding of ["editable","legacy"] as const){
    const saved=decodeProject(encodeProject(e.doc,vault,{encoding})).document;
    assert.deepEqual(saved.objects.box.interaction,interaction);
  }
  const duplicate=(ids:string[])=>pasteClipboard(e,vault,decodeClipboard(encodeClipboard(captureClipboard(e.doc,ids,vault)!))!);
  assert(duplicate(["box"]));
  assert.equal(e.doc.objects[e.selection!].interaction!.target!.lost,true);
  assert(duplicate(["box","map-a","note"]));
  const items=e.selectedIds.map(id=>e.doc.objects[id]),copy=items.find(item=>item.interaction)!.interaction!;
  const map=items.find(item=>item.kind==="mindmap") as MindMap;
  assert.equal(copy.target!.id,map.id);assert.equal(copy.aliases!.task.topicId,copy.target!.topicId);
  assert.ok(map.topics[copy.target!.topicId!]);assert.notEqual(copy.target!.topicId,target.topicId);
  assert.equal(copy.effects![0].target.id,items.find(item=>item.kind==="text")!.id);
  assert(e.commitEdit({label:"锁定",patches:[{op:"setLocks",ids:["box"]}]},e.generation));
  assert.equal(e.doc.layerLocks?.baseVersion,9);
  assert.deepEqual(validateDocument(e.doc),[]);
});

test("work-only maps upgrade once, validate metadata and keep the normal schema otherwise",()=>{
  const e=editor({...board,objects:{"map-a":objects["map-a"]},order:["map-a"],schemaVersion:1});
  assert(send(e,write("completed","true")));assert.equal(e.doc.schemaVersion,1);
  assert(send(e,write("progress","42")));assert.equal(e.doc.schemaVersion,9);
  assert.deepEqual(validateDocument(e.doc),[]);
  assert(send(e,write("progress","46")));
  assert(Object.isFrozen((e.doc.objects["map-a"] as MindMap).topics["child-a"].work));
  assert.ok(validateDocument({...e.doc,schemaVersion:1}).length);
  assert.ok(validateDocument({...board,objects:{...objects,box:{...objects.box,interaction:{...interaction,script:"x".repeat(16385)}}}}).length);
  e.undo();e.undo();assert.equal(e.doc.schemaVersion,1);
});

test("only published snapshots may reuse validation when saving, including ordinary and linked boards",async()=>{
  const plain:BoardDocument={...board,order:["note"],objects:{note:objects.note},schemaVersion:1};
  assert(validateDocument({...board,schemaVersion:1}).length);
  for(const doc of [plain,board]){
    const e=editor(doc),vault=new AssetVault();
    const bad={...e.doc,order:[]};
    assert.throws(()=>encodeProject(bad,vault));
    assert.throws(()=>encodeProjectArchive(bad,vault));
    assert.deepEqual(decodeProject(encodeProject(e.doc,vault)).document.order,e.doc.order);
    assert.deepEqual((await readProjectInput(await encodeProjectArchive(e.doc,vault))).document.order,e.doc.order);
  }
});
test("launch example can reopen and the automatic script is inert until approved",()=>{
  const doc=decodeProject(readFileSync(new URL("../docs/fixtures/Interaction-Launch.mgcanvas",import.meta.url),"utf8")).document;
  const e=editor(doc),get=lookup(e.doc),c=e.doc.objects.complete.interaction!;
  assert.equal(watchRules(e.doc),undefined);
  const activation=activateProgram(c,compileScript(c.script!,contextFor(c,get)));
  const hook=watchRules(e.doc,new Map([["complete",activation]]))!;
  e.prepareInteraction=tx=>hook(e.doc,tx);
  assert(send(e,...controlWrites(get,"complete")));
  assert.equal(read(e,"text",{id:"memo"}),"已培训，可以上岗");
  assert(!JSON.stringify(buildScene(e.doc)).includes("param.ready"));
  const copy=decodeProject(encodeProject(e.doc,new AssetVault())).document;
  assert.deepEqual(copy.objects.complete.interaction,c);assert.equal(watchRules(copy),undefined);
});
test("the shipped demo completes a task, updates its badge and table in one revision and round-trips ZIP",async()=>{
  const doc=decodeProject(readFileSync(new URL("../docs/fixtures/Interaction-Tasks.mgcanvas",import.meta.url),"utf8")).document;
  const e=editor(doc),base=e.doc,c=doc.objects.handover.interaction!;
  const bindings:Record<string,Reference>={target:c.target!,...c.aliases};
  const intents=runScript(c.script!,scriptInputs(lookup(doc),bindings));
  const hook=watchRules(doc)!;
  e.prepareInteraction=tx=>hook(e.doc,tx);
  assert(send(e,...intents.map(({alias,field,value})=>write(field,value,bindings[alias]))));
  assert.equal(e.history.past.length,1);
  assert.equal(read(e,"text",bindings.cell),"已签收");
  assert.equal(read(e,"text",{id:"result"}),"可以交付");
  assert.equal(read(e,"fill",{id:"result"}),"#D8EFE9");
  assert.equal(read(e,"progress",bindings.target),"100");
  assert(!JSON.stringify(buildScene(e.doc)).includes("task.complete"));
  const next=applyRevision(base,revisionBetween(base,e.doc,diffDocuments(base,e.doc)));
  assert.deepEqual(next.objects,e.doc.objects);
  const blob=await encodeProjectArchive(e.doc,new AssetVault()),copy=await readProjectInput(blob);
  assert.deepEqual(copy.document.objects.handover.interaction,c);
  e.undo();assert.equal(e.doc,base);
  assert.equal(read(e,"text",bindings.cell),"尚未签收");
  assert.equal(read(e,"progress",bindings.target),"60");
  assert(send(e,...controlWrites(lookup(e.doc),"status","blocked")));
  assert.throws(()=>runScript(c.script!,scriptInputs(lookup(e.doc),bindings)),/解除阻塞/);
});

test("unrelated leaf bindings preserve draw groups, local variables and narrow transactions reject invalid input",()=>{
  const e=editor();
  const other={...objects.box,id:"other",interaction:{...interaction,target:{...target,topicId:"child-b"}}};
  const variable={...objects.box,id:"flag",interaction:{version:1 as const,kind:"switch" as const}};
  assert(e.commitEdit({label:"添加",patches:[{op:"putObject",value:other},{op:"putObject",value:variable}]},e.generation));
  const scene=new SceneProjection(e.doc),group=scene.group(other.id);
  e.listen(change=>{if(change)scene.update(e.doc,change);});
  const hook=watchRules(e.doc)!;e.prepareInteraction=tx=>hook(e.doc,tx);
  assert(send(e,...controlWrites(lookup(e.doc),"box")));
  assert.equal(scene.group(other.id),group);
  assert(send(e,...controlWrites(lookup(e.doc),"flag")));
  assert.equal(read(e,"value",{id:"flag"}),"true");
  const before=e.doc;
  assert.equal(e.commitEdit({label:"非法",patches:[{op:"putObject",value:{...before.objects.box,interaction:{...interaction,options:["a","a"]}}}]},e.generation),false);
  assert.equal(e.doc,before);
});

test("seeded mixed task edits, folded trees, links, undo and reload match a fresh projection",()=>{
  let seed=703;
  const pick=(n:number)=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed%n;};
  const base=mixed.objects["map-a"],topics:Record<string,Topic>={...base.topics},keys=Object.keys(topics);
  for(let i=0;i<36;i++){
    const id="task-"+i,ancestor=keys[pick(keys.length)],row=topics[ancestor];
    topics[ancestor]={...row,childIds:[...row.childIds,id],collapsed:ancestor!==parent.topicId&&pick(4)===0};
    topics[id]={id,text:"准备 "+i,childIds:[],collapsed:false};
    keys.push(id);
  }
  const members:Record<string,BoardObject>={...objects,[target.id]:{...base,topics},
    chart:{...mixed.objects["shape-start"],id:"chart",at:{x:-460,y:60},width:320,height:155,
      interaction:{kind:"gantt",version:1,target:parent,field:"date"}},
    display:{...mixed.objects["shape-start"],id:"display",at:{x:-180,y:320},
      interaction:{kind:"display",version:1,target:parent,field:"count"}},
    line:{...mixed.objects["free-line"],id:"line",from:{kind:"anchor",objectId:target.id,topicId:target.topicId,portId:"east"}}};
  const e=editor({...board,objects:members,order:Object.keys(members)}),vault=new AssetVault();
  const scene=new SceneProjection(e.doc),watch=watchRules(e.doc)!;
  e.prepareInteraction=tx=>watch(e.doc,tx);
  e.listen(change=>{if(change)scene.update(e.doc,change);});
  const check=(doc:BoardDocument)=>{
    const map=doc.objects[target.id] as MindMap;
    const leaves=Object.values(map.topics).filter(t=>!t.childIds.length);
    assert.equal(read(e,"count",parent),leaves.filter(t=>t.completed).length+"/"+leaves.length);
    const fresh=buildScene(doc),actual=scene.all();
    // Each projection owns a lazy renderer. Compare its output, not function identity.
    const drawn=(groups:typeof fresh)=>groups.map(({gantt,...group})=>({...group,...(gantt?{items:gantt()}:{})}));
    assert.deepEqual(drawn(actual),drawn(fresh));
    const point={x:pick(1300)-420,y:pick(650)-320};
    assert.equal(hitTest(actual,point,3),hitTest(fresh,point,3));
  };
  for(let i=0;i<64;i++){
    const topicId=keys[pick(keys.length)],ref={id:target.id,topicId};
    const leaf=!topics[topicId].childIds.length;
    if(i%5===0)send(e,...controlWrites(lookup(e.doc),"box"));
    else if(i%4===0)send(e,write("date","2028-02-"+String(1+pick(28)).padStart(2,"0"),ref));
    else if(leaf&&i%3===0)send(e,write("progress",String(pick(101)),ref));
    else send(e,write("completed",String(read(e,"completed",ref)!=="true"),ref));
    if(i%7===0){const after=e.doc;e.undo();check(structuredClone(e.doc));e.redo();assert.deepEqual(e.doc,after);}
    if(i%8===0){
      const saved=decodeProject(encodeProject(e.doc,vault,{encoding:i%16?"legacy":"editable"})).document;
      assert.deepEqual(structuredClone(saved),structuredClone(e.doc));check(saved);
    }else check(structuredClone(e.doc));
  }
});

test("Gantt charts keep one dated axis and remain canvas objects across reload and programming modes",()=>{
  const chart=createBoardGantt({x:40,y:40},"chart"),e=editor();
  const task=(id:string,date:string,endDate?:string)=>({op:"putObject" as const,value:{
    ...mixed.objects["shape-start"],id,label:id,interaction:{kind:"task" as const,version:1 as const,task:{date,...(endDate?{endDate}:{})}}
  }});
  assert(e.commitEdit({label:"排期",patches:[task("a","2028-02-28","2028-02-29"),task("b","2028-03-01"),
    {op:"putObject",value:{...chart,interaction:{...chart.interaction,aliases:{a:{id:"a"},b:{id:"b"}}}}}]},e.generation,["chart"]));
  const doc=decodeProject(encodeProject(e.doc,new AssetVault())).document,item=doc.objects.chart;
  assert(isGantt(item));assert(!isComponent(item));assert(!isNodeBox(item));
  for(const enabled of [false,true]){
    e.programmingEnabled=enabled;
    assert.equal(componentSelection(e),undefined);
    assert.equal(read(e,"text",{id:"chart"}),"全板任务");
    const [group]=buildScene(doc,undefined,["chart"]);
    const labels=group.items.flatMap(p=>p.kind==="text"?p.text:[]);
    assert(labels.includes("2028-02-28  —  2028-03-01"));
    assert(labels.includes("29")&&labels.includes("负责人")&&labels.includes("展开  ↗"));
    assert(group.items.some(p=>p.kind==="box"&&p.shape==="diamond"));
    assert(!JSON.stringify(group).includes("interaction"));
  }
});

test("unbound Gantt windows follow visible board tasks, respect explicit scopes and stop at the preview limit",()=>{
  const e=editor({schemaVersion:1,id:"board-rows",theme:"paper",objects:{},order:[],assets:{}});
  const add=(id:string,interaction:Interaction)=>({op:"putObject" as const,value:{...mixed.objects["shape-start"],label:id,
    width:420,height:160,rotation:0,id,interaction}});
  const c:Interaction={kind:"gantt",version:1};
  assert(e.commitEdit({label:"放置甘特图",patches:[add("chart",c)]},e.generation));
  const scene=new SceneProjection(e.doc);
  const rows=()=>JSON.stringify(scene.group("chart"));
  e.listen(change=>{if(change)scene.update(e.doc,change);});
  assert.match(rows(),/暂无任务/);
  const task:Interaction={kind:"task",version:1,task:{}};
  assert(e.commitEdit({label:"新增任务",patches:[add("firstTask",task),add("nextTask",task)]},e.generation));
  assert.match(rows(),/firstTask/);
  assert.match(rows(),/nextTask/);
  const get=lookup(e.doc);
  const first=scheduleRows(id=>{assert.notEqual(id,"nextTask");return get(id);},e.doc.order,c,1);
  assert.deepEqual(first.map(t=>t.name),["firstTask"]);
  scene.setHidden(new Set(["firstTask"]));
  assert.doesNotMatch(rows(),/firstTask/);
  assert.match(rows(),/nextTask/);
  scene.setHidden(new Set());
  assert.match(rows(),/firstTask/);
  const scoped={...c,target:{id:"firstTask"},field:"date" as const};
  assert(e.commitEdit({label:"限定范围",patches:[add("chart",scoped)]},e.generation));
  assert.doesNotMatch(rows(),/nextTask/);
  scene.setHidden(new Set(["firstTask"]));
  assert.doesNotMatch(rows(),/firstTask|nextTask/);
  scene.setHidden(new Set());
  assert.match(rows(),/firstTask/);
  e.undo();
  assert.match(rows(),/nextTask/);
  e.undo();
  assert.match(rows(),/暂无任务/);
});

test("embedded task ranges are bounded, reproject with referenced leaves and follow a reversible merge",()=>{
  const e=editor(),solo={id:"solo"},after={id:"after"},get=()=>lookup(e.doc);
  const add=(id:string,interaction:Interaction)=>({op:"putObject" as const,value:{...mixed.objects["shape-start"],
    width:420,height:160,rotation:0,id,interaction}});
  assert(e.commitEdit({label:"新增",patches:[
    add(solo.id,{kind:"task",version:1,task:{date:"2028-02-29",completed:true,stage:"active",progress:40,owner:"杨"}}),
    add(after.id,{kind:"task",version:1,task:{after:solo}}),
    add("reader",{kind:"display",version:1,field:"owner",target:solo,aliases:{current:solo}}),
    add("chart",{kind:"gantt",version:1,field:"date",target:parent,aliases:{current:solo,a:target}})
  ]},e.generation));
  const scene=new SceneProjection(e.doc);
  e.listen(change=>{if(change)scene.update(e.doc,change);});
  const before=e.doc;
  assert.equal(taskWindow(get(),[parent],[target,solo],1).length,1);
  const rows=taskWindow(get(),[parent],[target,solo],8);
  assert.equal(rows.filter(r=>r.ref.topicId===target.topicId).length,1);
  assert.match(JSON.stringify(scene.group("chart")),/100%/);
  assert.throws(()=>mergeTask(e.doc,solo.id,parent,new Set()),/末级/);
  assert(e.commitEdit(mergeTask(e.doc,solo.id,target,new Set(["date","owner","completed","stage"])),e.generation));
  assert.deepEqual(e.doc.objects.reader.interaction?.aliases?.current,target);
  assert.deepEqual(e.doc.objects.reader.interaction?.target,target);
  assert.deepEqual(e.doc.objects.after.interaction?.task?.after,target);
  assert.equal(read(e,"date"),"2028-02-29");assert.equal(read(e,"owner"),"杨");
  assert.equal(e.doc.objects.solo.interaction?.kind,"checkbox");
  assert(send(e,...controlWrites(get(),solo.id)));assert.equal(read(e,"progress"),"40");
  assert.match(JSON.stringify(scene.group("chart")),/40%/);
  assert(e.commitEdit(detachTask(e.doc,solo.id),e.generation));
  assert.equal(e.doc.objects.solo.interaction?.task?.progress,40);
  e.undo();e.undo();e.undo();assert.equal(e.doc,before);
  assert(e.commitEdit({label:"依赖",patches:[{op:"putObject",value:setPredecessor(get(),target,after)}]},e.generation));
  assert.throws(()=>mergeTask(e.doc,solo.id,target,new Set()),/循环/);
});

test("Gantt dependencies cross maps, detect cycles and only shift on approval, preserving duration and history",()=>{
  const e=editor(),second={id:"map-b",topicId:"root-b"},third={id:"solo"};
  const task={...objects.box,id:third.id,interaction:{version:1 as const,kind:"task" as const,task:{}}};
  assert(e.commitEdit({label:"新增任务",patches:[{op:"putObject",value:mixed.objects["map-b"]},{op:"putObject",value:task}]},e.generation));
  assert(send(e,write("date","2028-02-27"),write("endDate","2028-02-29"),
    write("date","2028-02-28",second),write("duration","2",second),write("date","2028-03-01",third)));
  const link=(item:Reference,previous:Reference,gap=0)=>e.commitEdit({label:"设置前置",
    patches:[{op:"putObject",value:setPredecessor(lookup(e.doc),item,previous,gap)}]},e.generation);
  assert(link(second,target,1));assert(link(third,second));
  assert.throws(()=>link(target,third),/循环/);
  assert.throws(()=>link(target,target),/循环/);
  assert.throws(()=>link(third,second,-2),/间隔/);
  assert(Object.isFrozen(scheduleEntry(lookup(e.doc),second)!.after));
  const before=e.doc,plan=previewDependencies(lookup(e.doc),[third,target,second]);
  assert.equal(plan.changes.length,2);assert.equal(e.doc,before);
  assert.equal(previewDependencies(lookup(e.doc),[second]).missing,1);
  assert(send(e,...plan.writes));
  assert.equal(read(e,"date",second),"2028-03-02");
  assert.equal(read(e,"endDate",second),"2028-03-03");
  assert.equal(read(e,"date",third),"2028-03-04");assert.equal(read(e,"endDate",third),"");
  assert.equal(previewDependencies(lookup(e.doc),[target,second,third]).changes.length,0);
  e.undo();assert.equal(e.doc,before);
  const vault=new AssetVault(),copy=captureClipboard(e.doc,[second.id,third.id],vault)!;
  assert(pasteClipboard(e,vault,copy));
  const rows=e.selectedIds.map(id=>e.doc.objects[id]),map=rows.find(row=>row.kind==="mindmap") as MindMap;
  assert.equal(map.topics[map.rootId].work?.after?.lost,true);
  const after=rows.find(row=>row.kind==="shape")!.interaction!.task!.after;
  assert.deepEqual(after,{id:map.id,topicId:map.rootId});
});

test("dates subscribe to the field, including thousands of readers watching the same leaf",()=>{
  const readers=Array.from({length:2049},(_,i)=>({...objects.box,id:"read"+i,interaction:{
    version:1 as const,kind:"display" as const,field:"date" as const,target,
    effects:[{target:note,field:"text" as const,value:"日期变化"}]}}));
  const all={...objects,...Object.fromEntries(readers.map(o=>[o.id,o]))};
  const e=editor({...board,objects:all,order:Object.keys(all)}),plan=watchRules(e.doc)!,scene=new SceneProjection(e.doc);
  e.prepareInteraction=tx=>plan(e.doc,tx);
  let projected=0;
  e.listen(ch=>{if(ch)projected=scene.update(e.doc,ch).projected;});
  for(const change of [write("progress","40"),write("text","新标题"),write("text","改名",{id:target.id,topicId:"child-b"})]){
    assert(send(e,change));assert.equal(projected,1);assert.equal(read(e,"text",note),"独立文字");
  }
  e.prepareInteraction=undefined;
  assert(send(e,write("date","2029-05-09")));
  assert.match(JSON.stringify(scene.group("read0")),/2029-05-09/);
  e.undo();assert.doesNotMatch(JSON.stringify(scene.group("read0")),/2029-05-09/);
});

test("explicit automatic reopening also clears half-selected branches, in one revision",()=>{
  const flag={...objects.box,id:"flag",interaction:{version:1 as const,kind:"switch" as const,value:"false",effects:[write("completed","false",parent)]}};
  const e=editor({...board,objects:{...objects,flag},order:[...board.order,"flag"]});
  assert(send(e,write("completed","true")));assert.equal(read(e,"count",parent),"1/2");
  const prior=e.doc,plan=watchRules(prior)!;e.prepareInteraction=tx=>plan(e.doc,tx);
  const changes:ReturnType<typeof write>[]=[];
  const tx=plan(prior,transactionFor(lookup(prior),[write("value","true",{id:"flag"})]),()=>true,
    (info,writes)=>{if(info.count)changes.push(...writes.slice(-info.count));});
  assert.deepEqual(impacts(lookup(prior),tx,changes).find(v=>v.field==="completed"),
    {target:parent,field:"completed",from:"1/2",to:"0/2",leaves:1});
  assert(send(e,write("value","true",{id:"flag"})));
  assert.equal(read(e,"count",parent),"0/2");
  e.undo();assert.equal(e.doc,prior);
});

test("transaction budgets count the initiating writes and every wave before publication",()=>{
  for(const size of [255,256,257,301]){
    const all:Record<string,BoardObject>={note:objects.note};
    for(let i=0;i<size-1;i++){
      const id="out"+i;all[id]={...objects.note,id};
    }
    for(let i=0;i<size-1;i+=30){
      const id="trigger"+i;
      all[id]={...objects.box,id,interaction:{version:1,kind:"display",target:i<180?note:{id:"out0"},field:"text",
        effects:Array.from({length:Math.min(30,size-1-i)},(_,j)=>write("text","改动",{id:"out"+(j+i)}))}};
    }
    const e=editor({...board,objects:all,order:Object.keys(all)}),before=e.doc,plan=watchRules(before)!;
    e.prepareInteraction=tx=>plan(e.doc,tx);
    if(size<=256){assert(send(e,write("text","开始",note)));assert.equal(read(e,"text",{id:"out"+(size-2)}),"改动");e.undo();}
    else assert.throws(()=>send(e,write("text","开始",note)),/上限|256/);
    assert.equal(e.doc,before);
  }
});

test("a choice uses its final parent value and indirect writes cannot bypass its domain",()=>{
  const region={id:"region"},city={id:"city"};
  const data={...objects,
    region:{...objects.box,id:"region",interaction:{version:1 as const,kind:"select" as const,value:"A",options:["A","B"]}},
    city:{...objects.box,id:"city",interaction:{version:1 as const,kind:"select" as const,value:"A1",options:["A1","B1"],settings:{match:["A","B"]},aliases:{gate:region}}},
    cycle:{...objects.box,id:"cycle",interaction:{version:1 as const,kind:"button" as const,target:city,command:"cycle" as const,field:"value" as const}}};
  const e=editor({...board,objects:data,order:Object.keys(data)}),before=e.doc;
  assert.equal(controlWrites(lookup(e.doc),"cycle")[0].value,"A1");
  assert.throws(()=>send(e,write("value","C",region)),/选项/);
  assert.throws(()=>send(e,write("value","B",region),write("value","A1",city)),/选项/);
  assert.equal(e.doc,before);
  assert(send(e,write("value","B1",city),write("value","B",region)));
  assert.equal(read(e,"value",city),"B1");
  e.undo();assert.equal(e.doc,before);
});

test("removing a task on a retained shape breaks task references, including aliases and dependencies, but not text",()=>{
  const task={id:"task"},work:BoardObject={...objects.box,...task,interaction:{kind:"task",version:1,task:{date:"2026-01-01"}}};
  const live:Record<string,BoardObject>={...objects,task:work,
    box:{...objects.box,interaction:{...interaction,field:"text",target:task,aliases:{old:task},effects:[write("date","",task)]}},
    follow:{...objects.box,id:"follow",interaction:{kind:"task",version:1,task:{after:task}}},
    caption:{...objects.box,id:"caption",interaction:{kind:"display",version:1,aliases:{title:task},settings:{format:"{title.text}"}}},
    summary:{...objects.box,id:"summary",interaction:{kind:"display",version:1,target:task,field:"text",settings:{format:"{target.text} {target.progress}"}}},
    condition:{...objects.box,id:"condition",interaction:{kind:"button",version:1,target:task,field:"text",
      effects:[{...write("text","ok",note),conditions:[{alias:"target",field:"completed",op:"eq",equals:"true"}]}]}},
    plainName:{...objects.box,id:"plainName",interaction:{kind:"display",version:1,target:task,field:"text",settings:{format:"{target.text}"}}},
    dates:{...objects.box,id:"dates",interaction:{kind:"display",version:1,field:"date",target:task}}};
  const e=editor({...board,objects:live,order:Object.keys(live)}),before=e.doc;
  const {interaction:_,...plain}=work;
  const put=(value:BoardObject)=>e.commitEdit({label:"任务",patches:[{op:"putObject",value}]},e.generation);
  assert(put(plain));
  assert(put(work));
  const c=e.doc.objects.box.interaction!;
  assert(!e.doc.objects.caption.interaction?.aliases?.title.lost);
  assert(!e.doc.objects.plainName.interaction?.target?.lost);
  assert(e.doc.objects.summary.interaction?.target?.lost);
  assert(e.doc.objects.condition.interaction?.target?.lost);
  assert(!c.target?.lost);assert(c.aliases?.old.lost);assert(c.effects?.[0].target.lost);
  assert(e.doc.objects.dates.interaction?.target?.lost);assert(e.doc.objects.follow.interaction?.task?.after?.lost);
  assert.deepEqual(applyRevision(before,revisionBetween(before,e.doc,diffDocuments(before,e.doc))),e.doc);
  e.undo();e.undo();assert.equal(e.doc,before);
});

test("Gantt combines dynamic roots on several maps, deduplicates fixed members and suggests dates without writing them",()=>{
  const other=mixed.objects["map-b"] as MindMap,primary=objects[parent.id] as MindMap;
  const c:Interaction={version:1,kind:"gantt",target:parent,aliases:{part:target,b:{id:other.id,topicId:other.rootId},also:target},
    settings:{branches:["part","b"],columns:["tags","owner"],statusLabels:["准备","进行","暂停","完成"]}};
  const e=editor({...board,order:[...board.order,other.id],objects:{...objects,box:{...objects.box,interaction:c},[other.id]:other}});
  assert(send(e,write("date","2028-02-28",parent)));
  const {roots,fixed}=scopeOf(c),rows=taskWindow(lookup(e.doc),roots,fixed,999);
  assert.equal(rows.length,Object.keys(primary.topics).length+Object.keys(other.topics).length);
  assert.equal(rows.find(t=>t.ref.topicId===target.topicId)?.hint,"2028-02-28");
  assert.equal(read(e,"date",target),"");
  assert.deepEqual(scopeOf(decodeProject(encodeProject(e.doc,new AssetVault())).document.objects.box.interaction),{roots,fixed});
});

test("legacy topic actions remap on copy and removal without registering live rules",()=>{
  const make=(sourceTopic:string):Interaction=>({kind:"hotspot",version:1,sourceTopic,field:"completed",target:{id:parent.id,topicId:sourceTopic},
    command:"toggle",effects:[write("text",sourceTopic,note)]});
  let map=objects[parent.id];
  for(const key of ["root-a","child-a","child-b"])map=replaceEntry(map,key,make(key));
  const doc={...board,objects:{...objects,[parent.id]:map}};
  const e=editor(decodeProject(encodeProject(doc,new AssetVault())).document);
  const list=Array.from(entries(e.doc)).filter(([key])=>key.startsWith("map-a/"));
  assert.equal(list.length,3);
  const before=read(e,"text",note);
  const plan=watchRules(e.doc);
  if(plan)e.prepareInteraction=tx=>plan(e.doc,tx);
  assert(send(e,write("completed","true",{id:parent.id,topicId:"child-b"})));
  assert.equal(read(e,"text",note),before);
  e.prepareInteraction=undefined;
  const vault=new AssetVault(),copy=captureClipboard(e.doc,[parent.id,note.id],vault)!;
  assert(pasteClipboard(e,vault,decodeClipboard(encodeClipboard(copy))!));
  const clone=e.selectedIds.map(id=>e.doc.objects[id]).find(x=>x.kind==="mindmap") as MindMap;
  for(const c of [clone.interaction!,...clone.interaction!.hotspots!]){
    assert(clone.topics[c.sourceTopic!]);assert.equal(c.target?.topicId,c.sourceTopic);assert.equal(c.target?.id,clone.id);
  }
  e.undo();
  const patches=patchesFor(e.doc,new Map([["map-a/root-a",undefined],["map-a/child-b",undefined]]));
  assert.equal(patches.length,1);
  assert(e.commitEdit({label:"移除",patches},e.generation));
  assert.equal(e.doc.objects[parent.id].interaction?.sourceTopic,"child-a");
  assert(send(e,write("completed","true",{id:parent.id,topicId:"child-a"})));assert.equal(read(e,"completed"),"true");
  assert(validateDocument({...doc,objects:{...doc.objects,[parent.id]:{...map,interaction:{...make("root-a"),hotspots:[make("root-a")]}}}}).length);
});

test("conditional groups compare aliases and constants, preserve explicit empty writes and guard new automatic rules",()=>{
  const action={...write("text","签收",note),otherwise:"",conditions:[
    {alias:"target",field:"completed" as const,op:"eq" as const,equals:"true"},
    {alias:"target",field:"owner" as const,op:"ne" as const,equals:""},
    {alias:"target",field:"progress" as const,op:"ge" as const,other:"task",otherField:"progress" as const}]};
  const c:Interaction={...interaction,effects:[action],settings:{when:"false",guardAuto:true}};
  const e=editor({...board,objects:{...objects,box:{...objects.box,interaction:c}}});
  const original=read(e,"text",note);
  e.prepareInteraction=tx=>watchRules(e.doc)!(e.doc,tx);
  assert(send(e,write("completed","true")));assert.equal(read(e,"text",note),original);
  assert.equal(effectWrite(action,"false","true",lookup(e.doc),c)?.value,"");
  assert.equal(effectWrite({...action,any:true},"false","true",lookup(e.doc),c)?.value,"签收");
  assert(send(e,write("owner","乙")));
  assert.equal(effectWrite(action,"false","true",lookup(e.doc),c)?.value,"签收");
  assert.throws(()=>effectWrite(action,"false","true",lookup(e.doc),c,()=>false),/引用不可用/);
  const legacy=editor({...board,objects:{...objects,box:{...objects.box,interaction:{...c,settings:{when:"false"}}}}});
  legacy.prepareInteraction=tx=>watchRules(legacy.doc)!(legacy.doc,tx);
  assert(send(legacy,write("completed","true")));assert.equal(read(legacy,"text",note),"");
});

test("removing the last cell reader releases its scene index but keeps the stable axes across reopen and undo",()=>{
  const grid={...createTable({x:40,y:40}),id:"grid"};
  const box={...objects.box,interaction:{version:1 as const,kind:"display" as const,field:"text" as const,target:{id:"grid",row:0,col:0}}};
  const e=editor({...board,order:["grid","box"],objects:{grid,box}});
  const scene=new SceneProjection(e.doc);
  e.listen(ch=>scene.update(e.doc,ch));
  assert.ok(Reflect.get(scene,"controls"));
  const {interaction:_,...plain}=box;
  assert(e.commitEdit({label:"移除绑定",patches:[{op:"putObject",value:plain}]},e.generation));
  assert.equal(e.doc.schemaVersion,9);
  assert.equal(Reflect.get(scene,"controls"),undefined);
  const reopened=decodeProject(encodeProject(e.doc,new AssetVault())).document;
  assert((reopened.objects.grid as TableObject).bindingKeys);
  assert.equal(Reflect.get(new SceneProjection(reopened),"controls"),undefined);
  assert(!watchRules(reopened));
  e.undo();assert.ok(Reflect.get(scene,"controls"));
  e.redo();assert.equal(Reflect.get(scene,"controls"),undefined);
});

test("independent tasks and topics expose the same gate value to dependent selectors",()=>{
  const raw={...objects.box,id:"work",interaction:{version:1 as const,kind:"task" as const,task:{}}};
  const e=editor({...board,objects:{...objects,work:raw},order:[...board.order,"work"]});
  const visible=(ref:Reference)=>choices(lookup(e.doc),{version:1,kind:"select",options:["待验收","已交付"],
    aliases:{gate:ref},settings:{match:["todo","done"]}});
  const work={id:"work"};
  assert.deepEqual(visible(work),["待验收"]);assert.deepEqual(visible(work),visible(target));
  assert(send(e,write("completed","true",work),write("completed","true",target)));
  assert.deepEqual(visible(work),["已交付"]);assert.deepEqual(visible(work),visible(target));
});

test("only the first history can consume a checked decoder snapshot without a second deep copy",()=>{
  const raw=encodeProject(board,new AssetVault()),snapshot=decodeProject(raw).document;
  assert(!isValidatedHistoryDocument(snapshot));
  const first=editor(snapshot),second=editor(snapshot);
  assert.equal(first.doc,snapshot);assert.notEqual(second.doc,snapshot);
  assert.deepEqual(second.doc,snapshot);assert.notEqual(second.doc.objects.box,first.doc.objects.box);
  assert(isValidatedHistoryDocument(snapshot));
  assert(send(first,write("completed","true")));
  assert.equal(read(second,"completed"),"false");
  assert(!second.history.past.length);
  const copied=structuredClone(snapshot);
  assert.notEqual(editor(copied).doc,copied);
  assert.throws(()=>editor(Object.freeze({...snapshot,order:[]})));
  assert.throws(()=>editor({...snapshot,objects:{...snapshot.objects,box:{...snapshot.objects.box,width:-1} as BoardObject}}));
});

test("table readers skip geometry and untouched cells, preserve overrides and follow row identities",()=>{
  const keys=Array.from({length:30},(_,i)=>i);
  const grid={...createTable({x:0,y:0}),id:"g",bindingKeys:{rows:keys,cols:keys,next:30},
    cells:keys.map(()=>keys.map(()=>({text:""})))};
  const before=formatCells(grid,undefined,{strike:true,color:"#123456",background:"#AABBCC"});
  const get=()=>before,ref=bindCell(before,0,27),last=bindCell(before,0,29);
  assert.equal(cellLocation(get,ref),"g · AB1");
  assert.deepEqual({...scriptInputs(get,{source:ref}).source},{text:"",color:"#123456",fill:"#AABBCC",strike:true});
  const deps=new Dependencies<string>();
  for(const field of ["text","color","fill","strike"] as const)deps.track(field,ref,field);
  deps.track("last",last,"text");
  const changes=(after:TableObject)=>{
    const seen:string[]=[];
    deps.changes("g",get,()=>after,x=>seen.push(x));return seen;
  };
  assert.deepEqual(changes({...before,width:900}),[]);
  assert.deepEqual(changes(moveTableBands(before,"row",cellRange({row:0,col:0}),1)),[]);
  assert.deepEqual(changes(moveTableBands(before,"col",cellRange({row:0,col:27}),1)),[]);
  assert.deepEqual(changes(formatCells(before,undefined,{color:"#888888"})),["color"]);
  const after=applyWrites(get,[write("strike","false",ref),write("text","ok",last)]).get("g") as TableObject;
  assert.deepEqual(changes(after),["strike","last"]);
  assert.equal(cellAppearance(after,after.cells[0][27]).strike,false);
  assert.equal(cellAppearance(before,before.cells[0][27]).strike,true);
  assert.equal(after.cells[1],before.cells[1]);assert.equal(after.cells[0][29].text,"ok");
  assert.equal(applyWrites(()=>after,[write("strike","false",ref)]).size,0);
  assert.deepEqual(changes(editTableAxis(before,"col",27,true)!),["text","color","fill","strike"]);
  for(const field of ["text","color","fill","strike"] as const)deps.track(field,ref,field,true);
  deps.track("last",last,"text",true);assert.equal(deps.size,0);
});

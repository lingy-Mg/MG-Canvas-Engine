import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {EditorSession} from "../session/editor.ts";
import {captureClipboard,pasteClipboard} from "../features/clipboard.ts";
import {AssetVault} from "../features/image-assets.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {TaskLinks} from "../features/interaction-links.ts";
import {planRecords,differences,reconcile} from "../features/interaction-records.ts";
import type {RecordRequest} from "../features/interaction-records.ts";
import {lookup,transactionFor,watchRules} from "../features/interaction-edits.ts";
import type {Write} from "../features/interaction-edits.ts";
import {readField} from "../features/interaction-values.ts";
import {bindCell,address} from "../core/binding-keys.ts";
import {editTableAxis} from "../features/table.ts";
import {changeTreeTableColumn} from "../features/mindmap-table-data.ts";
import {sortTableRows} from "../features/table-arrange.ts";
import type {Transaction} from "../core/history.ts";
import type {BoardObject} from "../core/document.ts";

const task={id:"project",topicId:"acceptance"},root={id:"project",topicId:"root"},cell={id:"report",row:0,col:1};
const open=()=>new EditorSession(decodeProject(readFileSync("docs/fixtures/Interaction-Tasks.mgcanvas","utf8")).document,{zoom:1,offset:{x:0,y:0}});
function put(e:EditorSession,...items:BoardObject[]){
  assert.ok(e.commitEdit({label:"配置",patches:items.map(value=>({op:"putObject",value}))},e.generation));
}
function bind(e:EditorSession,opts:Partial<RecordRequest>={}){
  const plan=planRecords(lookup(e.doc),()=>true,{action:"bind",cell,task,mode:"both",field:"status",...opts});
  if(plan.staged.size)put(e,...plan.staged.values());
  return plan;
}
function run(e:EditorSession,...writes:Write[]){
  return e.commitEdit(transactionFor(lookup(e.doc),writes),e.generation);
}
const grid=(e:EditorSession)=>{
  const t=e.doc.objects.report;assert.ok(t.kind==="table");return t;
};
const read=(e:EditorSession,target=cell as Write["target"],field:Write["field"]="text")=>readField(lookup(e.doc),target,field);
test("one canonical task across a status cell, a progress cell, the checkbox and Gantt with atomic undo and reload",()=>{
  const e=open(),progress={...cell,col:0};
  bind(e,{labels:["未做","在办","卡住","结束"]});
  bind(e,{cell:progress,field:"progress"});
  const before=e.doc;
  assert.equal(read(e),"在办");
  assert.equal(read(e,progress),"60");
  const rules=watchRules(e.doc)!;
  e.prepareInteraction=tx=>rules(e.doc,tx);
  assert.ok(run(e,{target:cell,field:"text",value:"结束"}));
  assert.equal(read(e,task,"completed"),"true");assert.equal(read(e,progress),"100");
  e.undo();assert.equal(e.doc,before);
  e.redo();
  assert.ok(run(e,{target:task,field:"status",value:"blocked"}));
  assert.equal(read(e),"卡住");
  assert.ok(run(e,{target:progress,field:"text",value:"85%"}));
  assert.equal(read(e,progress),"85");assert.equal(read(e,task,"progress"),"85");
  const doc=decodeProject(encodeProject(e.doc,new AssetVault())).document;
  assert.equal(doc.schemaVersion,10);assert.ok(watchRules(doc));
  assert.equal(doc.objects.report.interaction?.links?.length,2);
});
test("invalid values, competing edits and locked targets fail before commit, leaving disarmed boards inert",()=>{
  const e=open();bind(e);
  const before=e.doc,plan=watchRules(e.doc)!;
  const edit:Write={target:cell,field:"text",value:"已完成"};
  const tx=(...w:Write[])=>transactionFor(lookup(e.doc),w);
  assert.throws(()=>plan(e.doc,tx(edit),id=>id!==task.id),/锁定/);
  assert.throws(()=>plan(e.doc,tx({...edit,value:"错误"})),/无效/);
  assert.throws(()=>plan(e.doc,tx(edit,{target:task,field:"status",value:"blocked"})),/冲突/);
  assert.equal(e.doc,before);
  assert.ok(run(e,edit));assert.equal(read(e,task,"status"),"active");
  e.undo();
  bind(e,{mode:"read"});
  const armed=watchRules(e.doc)!;
  assert.throws(()=>armed(e.doc,tx(edit)),/只读/);
  bind(e,{action:"restore"});assert.equal(read(e),"尚未签收");
  assert.equal(e.doc.objects.report.interaction,undefined);
});
test("records generated from a branch are idempotent, survive sorting and never rebind a deleted row",()=>{
  const e=open();
  const plan=bind(e,{action:"records",task:root,field:"text",cell:{...cell,col:0}});
  assert.ok(plan.changes.length>0);
  assert.equal(bind(e,{action:"records",task:root,field:"text",cell:{...cell,col:0}}).units,0);
  const start=bindCell(grid(e),1,1);
  const cols=bind(e,{action:"column",cell:start,keyCol:0,field:"completed"});
  assert.equal(cols.changes.length,plan.changes.length);
  const rule=watchRules(e.doc)!;
  e.prepareInteraction=(tx:Transaction)=>rule(e.doc,tx);
  const t=grid(e),sorted=sortTableRows(t,0,"desc",true);
  if(sorted!==t)put(e,sorted);
  const {cell:ref,task:r}=cols.changes[0];
  assert.ok(run(e,{target:r,field:"completed",value:read(e,r,"completed")==="true"?"false":"true"}));
  assert.equal(read(e,ref),read(e,r,"completed")==="true"?"已完成":"未完成");
  const row=address(grid(e),ref)!.row;
  put(e,editTableAxis(grid(e),"row",row,true)!);
  assert.ok(grid(e).interaction?.links?.find(l=>l.cell.row===ref.row)?.cell.lost);
  put(e,editTableAxis(grid(e),"row",row)!);
  assert.equal(read(e,ref),undefined);
});
test("task and flow generation use stable cells and do not duplicate results",()=>{
  for(const action of ["tasks","nodes"] as const){
    const e=open(),before=e.doc;
    const opts={action,task:root,field:"text" as const};
    const plan=bind(e,opts);assert.equal(plan.created.length,1);
    assert.equal(bind(e,opts).created.length,0);
    const link=plan.changes[0],rules=watchRules(e.doc)!;
    e.prepareInteraction=tx=>rules(e.doc,tx);
    assert.ok(run(e,{target:cell,field:"text",value:"已建"}));
    assert.equal(read(e,link.task),"已建");
    e.undo();e.undo();assert.equal(e.doc,before);
  }
});

test("tree-table cells share stable task fields on the same map and detach on column removal",()=>{
  const e=open(),map=e.doc.objects.project;assert.ok(map.kind==="mindmap");
  const tree=changeTreeTableColumn(map,root.topicId,"add");
  put(e,tree);
  const columnId=tree.topics.root.structureData!.columns![0].id;
  const ref={...task,treeRoot:root.topicId,columnId};
  bind(e,{action:"tree",cell:ref,field:"owner"});
  const plan=watchRules(e.doc)!;
  e.prepareInteraction=tx=>plan(e.doc,tx);
  assert.ok(run(e,{target:ref,field:"text",value:"林工"}));
  assert.equal(read(e,task,"owner"),"林工");
  assert.ok(run(e,{target:task,field:"owner",value:"周工"}));
  assert.equal(read(e,ref),"周工");
  const before=e.doc,m=e.doc.objects.project;assert.ok(m.kind==="mindmap");
  put(e,changeTreeTableColumn(m,root.topicId,"remove",columnId));
  assert.ok(e.doc.objects.project.interaction?.links?.[0].cell.lost);
  e.undo();assert.equal(e.doc,before);
});

test("v10 clipboard rewires row scripts, task mappings and dangling cells without reviving anything",()=>{
  const doc=decodeProject(readFileSync("docs/fixtures/Interaction-Table.mgcanvas","utf8")).document;
  const e=new EditorSession(doc,{zoom:1,offset:{x:0,y:0}}),vault=new AssetVault();
  const copy=(ids:string[])=>{
    assert.ok(pasteClipboard(e,vault,captureClipboard(e.doc,ids,vault)!));
    const table=e.selectedIds.map(id=>e.doc.objects[id]).find(v=>v.kind==="table");
    assert.ok(table?.interaction?.links);
    assert.equal(table.interaction.aliases?.grid.id,table.id);
    assert.ok(table.interaction.links.every(l=>l.cell.id===table.id));
    return table.interaction.links;
  };
  const together=copy(["release","checklist"]);
  assert.ok(together.every(l=>!l.task.lost&&l.task.id!=="release"&&e.selectedIds.includes(l.task.id)));
  assert.ok(copy(["checklist"]).every(l=>l.task.lost));
  const original=e.doc.objects.checklist;assert.ok(original.kind==="table");
  put(e,editTableAxis(original,"row",1,true)!);
  const lost=copy(["release","checklist"]);
  assert.equal(lost.filter(l=>l.cell.lost).length,5);
});
test("editing a bound row shares immutable metadata but never trusts caller-owned cells",()=>{
  const e=open();bind(e);const before=grid(e);
  const input={text:"拷贝前"},row=[input,before.cells[0][1]];
  put(e,{...before,cells:[row]});
  input.text="拷贝后";
  assert.equal(grid(e).cells[0][0].text,"拷贝前");
  assert.equal(grid(e).interaction,before.interaction);
  assert.equal(grid(e).bindingKeys,before.bindingKeys);
  const old=e.doc;
  assert.equal(e.commitEdit({label:"非法格",patches:[{op:"putObject",value:{...grid(e),cells:[[{text:"a"},{text:"b",style:{fontSize:0}}]]}}]},e.generation),false);
  assert.equal(e.doc,old);
});

test("session mapping refresh restores only approved links and drops readers on last removal",()=>{
  const e=open();bind(e);
  const config=grid(e).interaction!,reader=new TaskLinks();
  reader.add(config);
  const prior=config.links![0],unexpected={...prior,task:{id:"project",topicId:"device"}};
  const changed={...config,links:[unexpected]};
  reader.refresh("report",changed);
  assert.equal(reader.size,0);assert.equal(reader.has("project"),false);
  reader.refresh("report",config);
  assert.equal(reader.lookup(cell,config.links!),prior);
  reader.refresh("report");assert.equal(reader.size,0);assert.equal(reader.has("report"),false);
  reader.approve("report",changed);reader.refresh("report",changed);
  assert.equal(reader.lookup(cell,changed.links),unexpected);
});

test("offline conflicts can be resolved in either direction, one undo, no implicit writes to skipped cells",()=>{
  const e=open(),progress={...cell,col:0};
  bind(e);bind(e,{cell:progress,field:"progress"});
  run(e,{target:cell,field:"text",value:"阻塞"},{target:progress,field:"text",value:"33%"});
  const before=e.doc,get=lookup(e.doc),links=differences(get,grid(e).interaction!.links!);
  assert.equal(links.length,2);
  const selected=new Map(links.map(l=>[l,"cell" as const]));
  assert.throws(()=>reconcile(get,id=>id!=="project",selected),/锁定/);
  const staged=reconcile(get,()=>true,selected).staged;
  assert.equal(e.doc,before);put(e,...staged.values());
  assert.equal(read(e,task,"status"),"blocked");assert.equal(read(e,task,"progress"),"33");
  assert.equal(read(e,progress),"33");
  e.undo();assert.equal(e.doc,before);
  const refresh=reconcile(get,()=>true,new Map([[links[0],"task"],[links[1],"skip"]]));
  put(e,...refresh.staged.values());assert.equal(read(e),"进行中");assert.equal(read(e,progress),"33%");
  bind(e,{mode:"read"});const l=grid(e).interaction!.links![0];
  assert.throws(()=>reconcile(lookup(e.doc),()=>true,new Map([[l,"cell"]])),/只读/);
});
test("conflicting completion and progress show both cell addresses without publishing partial writes",()=>{
  const e=open(),progress={...cell,col:0};bind(e);bind(e,{cell:progress,field:"progress"});
  run(e,{target:cell,field:"text",value:"已完成"},{target:progress,field:"text",value:"30"});
  const before=e.doc;
  assert.throws(()=>reconcile(lookup(e.doc),()=>true,new Map(grid(e).interaction!.links!.map(l=>[l,"cell"]))),/冲突.*B1.*A1.*现场验收/);
  assert.equal(e.doc,before);
});

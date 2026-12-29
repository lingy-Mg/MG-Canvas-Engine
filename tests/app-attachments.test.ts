import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";
import type {BoardDocument,ShapeObject} from "../core/document.ts";
import {createHistory,dispatch,redo,undo} from "../core/history.ts";
import {shapePreset} from "../features/flow.ts";
import {inspectAttachments,editAttachment,attachmentPreview} from "../features/app-attachments.ts";
import {readProjectInput,writeProjectArchive} from "../platform/project-archive.ts";

const all=()=>true;
const item=(id:string,x:number,y:number):ShapeObject=>
  ({...shapePreset("process",{x,y},id),at:{x,y},width:80,height:40,label:id});
const board=(script="app(8)\nframe.pose(body, 10, 20, 2, 90)"):BoardDocument=>{
  const run={...item("run",5,5),interaction:{version:2,kind:"button",command:"script",script,
    aliases:{body:{id:"body"},mark:{id:"mark"}}}} as const;
  return {schemaVersion:10,id:"attach",theme:"paper",assets:{},order:["run","body","mark","tag","tip"],
    objects:{run,body:item("body",100,200),mark:item("mark",250,100),tag:item("tag",800,310),tip:item("tip",130,190)}};
};
const request={id:"run",parent:"body",child:"mark",x:20,y:10,anchorX:40,anchorY:20};
function update(doc:BoardDocument,op:Record<string,unknown>){
  const {patches}=editAttachment(doc,op,all);
  return dispatch(createHistory(doc),{label:"编辑挂点",patches}).state;
}
function near(actual:number,expected:number){
  assert.ok(Math.abs(actual-expected)<1e-7,String(actual)+" != "+expected);
}

test("two anchors meet in parent space, projection does not mutate and saving is a single undo",async()=>{
  const doc=board(),initial=JSON.stringify(doc);
  const info=inspectAttachments(doc,"run",all);
  assert.deepEqual(info.members,["body","mark"]);
  const projection=attachmentPreview(doc,"run","mark",all,request).sample(4);
  assert.equal(JSON.stringify(doc),initial);
  const o=projection.frame.objects.get("mark") as ShapeObject;
  near(projection.point!.x,90);near(projection.point!.y,260);
  near(o.at.x+o.width/2,90);near(o.at.y+o.height/2,260);
  near(o.rotation,Math.PI/2);near(o.width,160);
  const state=update(doc,request),saved=state.doc;
  assert.deepEqual(saved.objects.mark,doc.objects.mark);
  assert.deepEqual(attachmentPreview(saved,"run","mark",all).sample(4),projection);
  const [row]=inspectAttachments(saved,"run",all).attachments;
  assert.deepEqual(row,{child:"mark",parent:"body",x:20,y:10,anchorX:40,anchorY:20,editable:true,scale:1,angle:0,line:3});
  assert.deepEqual(editAttachment(saved,request,all),{line:3,child:"mark",parent:"body",patches:[]});
  const prior=undo(state).state;
  assert.deepEqual(prior.doc,doc);assert.deepEqual(redo(prior).state.doc,saved);
  const restored=(await readProjectInput(await writeProjectArchive(saved,new Map()))).document;
  assert.deepEqual(attachmentPreview(restored,"run","mark",all).sample(4),projection);
  const deleted=update(saved,{id:"run",child:"mark",line:3,remove:true});
  assert.equal(inspectAttachments(deleted.doc,"run",all).attachments.length,0);
  assert.deepEqual(undo(deleted).state.doc.objects.run,saved.objects.run);
});

test("surgical edit preserves comments, aliases, nested expressions and variable child transforms",()=>{
  const expr="clamp(1 + event.time, 1, 3), 25 * event.time";
  const source='app(8)\n// frame.attach(fake, body, 0, 0)\nframe.pose(body,0,0,2,0)\nframe.attach(mark, body, -1, 4, '+expr+') // end';
  const edited=update(board(source),request).doc;
  assert.equal(edited.objects.run.interaction!.script,source.replace("-1, 4, "+expr,"20, 10, "+expr+", 40, 20"));
  const [row]=inspectAttachments(edited,"run",all).attachments;
  assert.equal(row.editable,true);assert.equal(row.scale,null);assert.equal(row.angle,null);
  for(const t of [0,0.1,1.4,3.6]){
    const {frame,point}=attachmentPreview(edited,"run","mark",all).sample(t);
    const child=frame.objects.get("mark") as ShapeObject;
    near(child.at.x+child.width/2,point!.x);near(child.at.y+child.height/2,point!.y);
  }
  const replacement=update(edited,{id:"run",child:"mark",parent:"tag",x:3.25}).doc;
  const next=replacement.objects.run.interaction!;
  assert.match(next.script!,/frame.move\(mount1,0,0\) \/\/ 挂点主体\nframe.attach\(mark, mount1, 3.25, 10,/);
  assert.equal(next.aliases!.mount1.id,"tag");
  assert.equal(inspectAttachments(replacement,"run",all).attachments[0].line,5);
});

test("standalone members receive aliases, untransformed parent moves by zero and removal keeps user code",()=>{
  const source="app(2)\nstate mount1 = 0\non press { set mount1 = 1 }";
  const doc=update(board(source),{...request,parent:"tag",child:"tip"}).doc;
  assert.equal(doc.objects.run.interaction!.aliases!.mount2.id,"tag");
  assert.equal(doc.objects.run.interaction!.aliases!.mount3.id,"tip");
  assert.equal(doc.objects.run.interaction!.aliases!.body.id,"body");
  const clean=update(doc,{id:"run",child:"tip",remove:true}).doc;
  assert.equal(clean.objects.run.interaction!.script!.trim(),source);
});

test("conditional or calculated coordinates are read-only and locked, conflicting or dangling references fail",()=>{
  for(const source of ["frame.attach(mark, body, 0, event.time)","if event.time > 0 { frame.attach(mark, body, 0, 1) }"]){
    const doc=board("app(8)\nframe.move(body,0,0)\n"+source);
    assert.equal(inspectAttachments(doc,"run",all).attachments[0].editable,false);
    assert.throws(()=>editAttachment(doc,request,all),/表达式|条件/);
    assert.throws(()=>editAttachment(doc,{id:"run",child:"mark",remove:true},all),/表达式|条件/);
  }
  assert.throws(()=>editAttachment(board(),request,key=>key!=="body"),/可编辑/);
  assert.throws(()=>editAttachment(board(),{...request,x:100001},all),/100000/);
  assert.throws(()=>editAttachment(board(),{...request,y:Infinity},all),/100000/);
  assert.throws(()=>editAttachment(board(),{...request,line:5},all),/行号/);
  assert.throws(()=>editAttachment(board(),{...request,parent:"mark"},all),/同一变换组/);
  assert.throws(()=>editAttachment(board("app()\nframe.move(mark,0,0)"),request,all),/已有变换/);
  assert.throws(()=>attachmentPreview(board("app()\nframe.move(body,0,0) frame.attach(mark,body,0,0,1,0,1)"),"run","mark",all),/锚点/);
  const attached=update(board(),request).doc;
  const chain=update(attached,{...request,parent:"mark",child:"tag"}).doc;
  assert.throws(()=>editAttachment(chain,{id:"run",child:"mark",remove:true},all),/跟随本组/);
  assert.throws(()=>editAttachment(chain,{...request,parent:"tag"},all),/之前/);
});

test("non-pivot group members preserve legacy coordinates on explicit anchoring",()=>{
  const base=board("app(4)\nframe.group(body,0,0,1,90)\nframe.attach(mark, side, 50, 10)");
  const c=base.objects.run.interaction!;
  const group={...base,objects:{...base.objects,run:{...base.objects.run,
    interaction:{...c,aliases:{...c.aliases,side:{id:"tip"}}}}},
    flowGroups:{baseVersion:10,members:{pair:["body","tip"]}}} as BoardDocument;
  const [row]=inspectAttachments(group,"run",all).attachments;
  assert.equal(row.x,20);assert.equal(row.y,20);
  const prior=attachmentPreview(group,"run","mark",all).sample(0);
  const after=update(group,{id:"run",child:"mark",anchorX:40,anchorY:20}).doc;
  const current=attachmentPreview(after,"run","mark",all).sample(0);
  near(current.point!.x,prior.point!.x);near(current.point!.y,prior.point!.y);
  assert.throws(()=>editAttachment(group,{...request,child:"tip"},all),/同一变换组/);
});

test("existing Stella flight keeps all dynamic scales and genuine object IDs",async()=>{
  const doc=(await readProjectInput(await readFile(new URL("../docs/fixtures/Stella-07.mgcanvas",import.meta.url)))).document;
  const rows=inspectAttachments(doc,"lift",all).attachments;
  assert.ok(rows.length>=4);
  const first=rows[0],next=update(doc,{id:"lift",child:first.child,line:first.line,anchorY:1.25}).doc;
  const current=inspectAttachments(next,"lift",all).attachments;
  assert.deepEqual(current,[{...first,anchorY:1.25},...rows.slice(1)]);
  const sample=attachmentPreview(next,"lift",first.child,all).sample(8);
  assert.ok(sample.point&&sample.frame.objects.has(first.child));
});

test("full alias lists reuse names or explain the limit without losing any reference",()=>{
  const doc=board(),run=doc.objects.run,c=run.interaction!;
  const extra=Object.fromEntries(Array.from({length:30},(_,i)=>["spare"+i,{id:"body"}]));
  const full={...doc,objects:{...doc.objects,run:{...run,interaction:{...c,aliases:{...c.aliases,...extra}}}}};
  const before=JSON.stringify(full);
  assert.equal(editAttachment(full,request,all).patches.length,1);
  assert.throws(()=>editAttachment(full,{...request,child:"tag"},all),/32 个别名.*tag/);
  assert.throws(()=>attachmentPreview(full,"run","tag",all,{...request,child:"tag"}),/32 个别名/);
  assert.equal(JSON.stringify(full),before);
});

test("linked copies show local members, protect source code and preflight all alias changes",()=>{
  const doc=update(board(),request).doc;
  const copy={...item("copy",600,10),interaction:{version:2,kind:"button",command:"script",
    script:"instance(source)",aliases:{source:{id:"run"},body:{id:"tip"},mark:{id:"tag"}}}};
  const linked={...doc,objects:{...doc.objects,copy},order:[...doc.order,"copy"]} as BoardDocument;
  const info=inspectAttachments(linked,"copy",all);
  assert.equal(info.sourceId,"run");assert.equal(info.attachments[0].child,"tag");
  assert.equal(info.attachments[0].parent,"tip");assert.equal(info.attachments[0].editable,false);
  assert.ok(attachmentPreview(linked,"copy","tag",all).sample(4).point);
  assert.throws(()=>editAttachment(linked,{id:"copy",child:"tag",x:11},all),/请编辑原件/);
  assert.throws(()=>editAttachment(linked,{...request,child:"tag"},all),/copy|mount|关联/);
  assert.throws(()=>editAttachment(linked,{...request,x:1},k=>k!=="copy"),/锁定/);
  assert.equal(editAttachment(linked,{...request,x:1},all).patches.length,1);
});

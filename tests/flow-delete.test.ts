import assert from "node:assert/strict";
import {test} from "node:test";
import type {BoardDocument, Connector, Endpoint} from "../core/document.ts";
import {assertDocument, resolveEndpoint} from "../core/document.ts";
import {captureClipboard, decodeClipboard, encodeClipboard, pasteClipboard} from "../features/clipboard.ts";
import {FlowInput} from "../features/flow-input.ts";
import {addDownstream} from "../features/flow-keyboard.ts";
import {resolveFlowEndpoint} from "../features/flow-ports.ts";
import {addWaypoint, connectFlow, deleteBoardSelection, deleteFlowSelection, detachConnectorEnd, free,
  removeWaypoint, setConnectorEnd, shapePreset, styleConnector} from "../features/flow.ts";
import {AssetVault} from "../features/image-assets.ts";
import {SelectionProperties} from "../features/selection-appearance.ts";
import {decodeProject, encodeProject} from "../platform/project.ts";
import {EditorSession} from "../session/editor.ts";

const camera={zoom:1,offset:{x:0,y:0}},vault=new AssetVault();
const anchor=(objectId:string,portId:"east"|"west"):Endpoint=>({kind:"anchor",objectId,portId});
const from=anchor("a","east"),to=anchor("b","west");
function fixture(decision=false){
  const a=shapePreset(decision?"decision":"process",{x:0,y:0},"a");
  const b=shapePreset("process",{x:400,y:0},"b"),c=shapePreset("process",{x:400,y:220},"c");
  const d=shapePreset("process",{x:-280,y:220},"d");
  return new EditorSession({id:"flow-delete",schemaVersion:1,theme:"paper",assets:{},order:["a","b","c","d"],objects:{a,b,c,d}},camera);
}
function lineAt(doc:BoardDocument,id:string):Connector{
  const line=doc.objects[id];assert(line?.kind==="connector",id);return line;
}

test("deleting either bound node removes its untouched unbent route in one undoable edit",()=>{
  for(const routing of ["orthogonal","straight","curve"] as const)for(const field of ["from","to"] as const){
    const e=fixture(),endId=routing==="straight"?"c":"b";
    const line=connectFlow(e,from,anchor(endId,"west"),routing)!;
    const before=e.doc,count=e.history.past.length,id=field==="from"?"a":endId,other=field==="from"?endId:"a";
    e.select(id);assert(deleteFlowSelection(e));const after=e.doc;
    assert(!after.objects[id]&&!after.objects[line.id]);assert.strictEqual(after.objects[other],before.objects[other]);
    assert.equal(e.history.past.length,count+1);
    e.undo();assert.strictEqual(e.doc,before);assert.deepEqual(lineAt(e.doc,line.id),line);
    e.redo();assert.strictEqual(e.doc,after);
  }
});

test("deleting a Tab parent or child removes just its incident links, even after manual edits and reopening",()=>{
  for(const removeParent of [true,false]){
    const e=fixture(),source=e.doc.objects.a;assert(source.kind==="shape");
    const edge=addDownstream(e,source,()=>false)!,child=e.doc.objects[e.selection!];assert(child.kind==="shape");
    const sibling=addDownstream(e,source,()=>false,{x:0,y:-200})!;
    const next=addDownstream(e,child,()=>false)!;
    assert(setConnectorEnd(e,edge.id,"from",{kind:"anchor",objectId:source.id,portId:"south"}));
    assert(setConnectorEnd(e,edge.id,"to",{kind:"anchor",objectId:child.id,portId:"north"}));
    assert(addWaypoint(e,edge.id,{x:90,y:85}));
    const note=connectFlow(e,{kind:"anchor",objectId:edge.id,along:.4},free({x:-40,y:130}))!;
    const opened=new EditorSession(decodeProject(encodeProject(e.doc,vault)).document,camera),before=opened.doc;
    const point=resolveFlowEndpoint(before,note.from)!;
    opened.select(removeParent?source.id:child.id);assert(deleteBoardSelection(opened));
    assert(!opened.doc.objects[edge.id]);assert(!opened.doc.objects[removeParent?sibling.id:next.id]);
    assert(opened.doc.objects[removeParent?next.id:sibling.id]);assert(opened.doc.objects[removeParent?child.id:source.id]);
    assert.deepEqual(lineAt(opened.doc,note.id).from,free(point));
    const after=opened.doc;assert.equal(opened.history.past.length,1);
    opened.undo();assert.strictEqual(opened.doc,before);opened.redo();assert.strictEqual(opened.doc,after);
  }
});

test("mixed deletion removes flow links regardless of bends and preserves unrelated annotations",()=>{
  const e=fixture(),straight=connectFlow(e,from,to,"orthogonal")!,loose=connectFlow(e,from,free({x:280,y:0}))!;
  const bent=connectFlow(e,from,anchor("c","west"))!,wrongSide=connectFlow(e,from,anchor("b","east"))!;
  const legacyCurve=(id:string,to:Endpoint):Connector=>{
    const line={...straight,id,to,routing:"curve" as const};
    assert(e.commitEdit({label:"旧工程曲线",patches:[{op:"putObject",value:line}]},e.generation));
    return line;
  };
  const curve=legacyCurve("old-curve",to),pinned=connectFlow(e,from,to)!;
  const start=resolveEndpoint(e.doc,from)!;
  const vertical=(dy:number)=>free({x:start.x,y:start.y+dy});
  const collinear=legacyCurve("old-collinear",vertical(400)),doublesBack=legacyCurve("old-doubles-back",vertical(12));
  assert(addWaypoint(e,pinned.id,{x:185,y:95}));
  const unrelated=connectFlow(e,anchor("b","east"),anchor("c","west"))!,before=e.doc;
  const point=resolveEndpoint(before,from)!;
  e.select("a");e.select("d",true);e.select(straight.id,true);assert(deleteBoardSelection(e));
  for(const id of ["a","d",straight.id,loose.id,collinear.id,bent.id,wrongSide.id,curve.id,pinned.id])assert(!e.doc.objects[id]);
  assert.deepEqual(lineAt(e.doc,doublesBack.id),{...lineAt(before,doublesBack.id),from:free(point)});
  assert.strictEqual(e.doc.objects[unrelated.id],before.objects[unrelated.id]);
  const after=e.doc;e.undo();assert.strictEqual(e.doc,before);e.redo();assert.strictEqual(e.doc,after);
  e.undo();e.select("a");e.select("b",true);assert(deleteBoardSelection(e));
  assert(!e.doc.objects[straight.id]);
  assert(!e.doc.objects[pinned.id]);
});

test("a small automatic jog cannot leave a dangling link",()=>{
  const e=fixture();e.select("b");assert(e.moveSelection({x:0,y:2}));
  const edge=connectFlow(e,from,to,"orthogonal")!,before=e.doc;
  e.select("a");assert(deleteBoardSelection(e));
  assert(!e.doc.objects[edge.id]);
  e.undo();assert.strictEqual(e.doc,before);
});

test("turning follow-delete off retains routes and labels, including when both ends disappear",()=>{
  const e=fixture(),wire=connectFlow(e,from,to,"orthogonal")!;
  const stub=connectFlow(e,from,free({x:210,y:0}),"straight")!;
  const explicit=connectFlow(e,from,anchor("c","west"))!;
  assert(addWaypoint(e,wire.id,{x:215,y:70}));
  assert(styleConnector(e,wire.id,{...wire,label:"保留"}));
  const before=e.doc,line=lineAt(before,wire.id),past=e.history.past.length;
  const start=free(resolveFlowEndpoint(before,from)!),end=free(resolveFlowEndpoint(before,to)!);
  e.deleteConnectedLines=false;
  e.select("a");e.select("b",true);e.select(explicit.id,true);assert(deleteBoardSelection(e));
  const after=e.doc;
  assert.equal(e.history.past.length,past+1);
  assert.deepEqual(lineAt(after,wire.id),{...line,from:start,to:end});
  assert.deepEqual(lineAt(after,stub.id),{...stub,from:start});
  assert(!after.objects[explicit.id]);
  assert.deepEqual(decodeProject(encodeProject(after,vault)).document,structuredClone(after));
  e.deleteConnectedLines=true;
  e.undo();assert.strictEqual(e.doc,before);
  e.redo();assert.strictEqual(e.doc,after);
  e.undo();e.select("b");assert(deleteFlowSelection(e));
  assert(!e.doc.objects[wire.id]);assert(e.doc.objects[stub.id]);
});

test("follow-delete walks line bindings once, keeping free annotations and respecting protected dependants",()=>{
  const e=fixture(),along=(objectId:string):Endpoint=>({kind:"anchor",objectId,along:.5});
  const main=connectFlow(e,from,to)!,branch=connectFlow(e,along(main.id),anchor("c","west"))!;
  const cross=connectFlow(e,along(branch.id),along(main.id))!;
  const note=connectFlow(e,along(cross.id),free({x:15,y:285}))!;
  const unrelated=connectFlow(e,free({x:20,y:30}),free({x:200,y:30}))!;
  const before=e.doc,past=e.history.past.length,position=free(resolveFlowEndpoint(before,note.from)!);
  e.select("a");
  e.setLayerLocks([cross.id],true);assert(!deleteBoardSelection(e));assert.strictEqual(e.doc,before);
  e.setLayerLocks([cross.id],false);
  e.setLayerVisibility([branch.id],false);assert(!deleteBoardSelection(e));assert.strictEqual(e.doc,before);
  e.setLayerVisibility([branch.id],true);
  assert(deleteBoardSelection(e));
  assert.equal(e.history.past.length,past+1);
  for(const id of ["a",main.id,branch.id,cross.id])assert(!e.doc.objects[id]);
  for(const id of ["b","c",unrelated.id])assert.strictEqual(e.doc.objects[id],before.objects[id]);
  assert.deepEqual(lineAt(e.doc,note.id),{...note,from:position});
  const after=e.doc;e.undo();assert.strictEqual(e.doc,before);e.redo();assert.strictEqual(e.doc,after);
});

test("restoring a pin, endpoint, route, label or paint still protects a one-ended annotation after reopening",()=>{
  const e=fixture(),origin=free({x:60,y:0}),make=()=>connectFlow(e,origin,to,"orthogonal")!;
  const pin=make(),end=make(),route=make(),label=make(),paint=make(),otherPaint=make();
  assert(addWaypoint(e,pin.id,{x:185,y:95}));assert(removeWaypoint(e,pin.id,0));
  assert(detachConnectorEnd(e,end.id,"to"));assert(setConnectorEnd(e,end.id,"to",to));
  assert(styleConnector(e,route.id,{...route,routing:"curve"}));assert(styleConnector(e,route.id,route));
  assert(styleConnector(e,label.id,{...label,label:"Yes"}));assert(styleConnector(e,label.id,label));
  e.select(paint.id);e.select(otherPaint.id,true);
  assert(new SelectionProperties(e).apply(new Map([["lineColor","#cc3344"]])));
  assert(new SelectionProperties(e).apply(new Map([["lineColor",paint.stroke]])));
  const fresh=make(),json=encodeProject(e.doc,vault),reopened=new EditorSession(decodeProject(json).document,camera);
  for(const line of [pin,end,route,label,paint,otherPaint]){
    assert.deepEqual({...lineAt(reopened.doc,line.id),unedited:true},line);
    assert.equal(lineAt(reopened.doc,line.id).unedited,undefined);
  }
  reopened.select("b");assert(deleteBoardSelection(reopened));assert(!reopened.doc.objects[fresh.id]);
  for(const line of [pin,end,route,label,paint,otherPaint]){
    const kept=lineAt(reopened.doc,line.id);assert.deepEqual(kept.from,origin);assert.equal(kept.to.kind,"free");
  }
});

test("both decision branches follow the parent even when a label has been edited",()=>{
  const e=fixture(true),source=e.doc.objects.a;assert(source.kind==="shape");
  const yes=addDownstream(e,source,()=>false)!,no=addDownstream(e,source,()=>false)!;
  assert.equal(yes.label,"Yes");assert.equal(no.label,"No");
  const both=e.doc;e.select("a");assert(deleteBoardSelection(e));
  assert(!e.doc.objects[yes.id]&&!e.doc.objects[no.id]);e.undo();assert.strictEqual(e.doc,both);
  assert(styleConnector(e,yes.id,{...yes,label:"是"}));assert(styleConnector(e,yes.id,yes));
  const before=e.doc;e.select("a");assert(deleteBoardSelection(e));
  assert(!e.doc.objects[no.id]&&!e.doc.objects[yes.id]);
  const after=e.doc;e.undo();assert.strictEqual(e.doc,before);e.redo();assert.strictEqual(e.doc,after);
});

test("moving nodes, cancelling an endpoint drag and applying no change leave creation history intact",()=>{
  const e=fixture(),line=connectFlow(e,from,to)!,original=e.doc;
  const flow=new FlowInput(e,()=>undefined),end=resolveEndpoint(e.doc,to)!;
  assert(flow.down(1,"mouse",end));flow.move(1,{x:end.x+50,y:end.y+30});assert(flow.decor().draft);
  flow.cancel();assert(!flow.up(1,end));assert(!styleConnector(e,line.id,line));
  const {unedited,...fields}=line;
  assert(!e.commitEdit({label:"原样应用",patches:[{op:"putObject",value:fields}]},e.generation));
  assert(!setConnectorEnd(e,line.id,"to",to));assert(!removeWaypoint(e,line.id,0));assert.strictEqual(e.doc,original);
  e.select("b");assert(e.moveSelection({x:0,y:100}));const bent=e.doc;
  e.select("a");assert(deleteBoardSelection(e));assert(!e.doc.objects[line.id]);
  e.undo();assert.strictEqual(e.doc,bent);
  e.select("b");assert(e.moveSelection({x:0,y:-100}));
  e.select("a");assert(deleteBoardSelection(e));assert(!e.doc.objects[line.id]);
});

test("v1 and grouped v5 files without edit history still distinguish flow links from free annotations",()=>{
  const e=fixture(),line=connectFlow(e,from,to)!;
  const annotation=connectFlow(e,from,free({x:200,y:0}),"straight")!;
  const file=JSON.parse(encodeProject(e.doc,vault));
  assert.deepEqual(file.uneditedConnectors,[line.id,annotation.id]);assert(!("unedited" in file.document.objects[line.id]));
  delete file.uneditedConnectors;
  for(const schemaVersion of [1,5]){
    const document={...file.document,schemaVersion,...(schemaVersion===5?{flowGroups:{baseVersion:1,members:{group:["b","c"]}}}:{})};
    const old=decodeProject(JSON.stringify({...file,document})).document;
    const opened=new EditorSession(decodeProject(encodeProject(old,vault)).document,camera);
    opened.select("a");assert(deleteBoardSelection(opened));assert(!opened.doc.objects[line.id]);
    assert.equal(lineAt(opened.doc,annotation.id).from.kind,"free");
    opened.undo();assert.deepEqual(opened.doc,old);
  }
  assert.throws(()=>decodeProject(JSON.stringify({...file,uneditedConnectors:["missing"]})));
  assert.throws(()=>decodeProject(JSON.stringify({...file,uneditedConnectors:[line.id,line.id]})));
  assert.throws(()=>assertDocument({...e.doc,objects:{...e.doc.objects,[line.id]:{...line,unedited:"yes"}}}));
});

test("clipboard remapping preserves an untouched line and protected edges prevent a partial deletion",()=>{
  const e=fixture(),line=connectFlow(e,from,to)!,before=e.doc;
  e.setLayerLocks([line.id],true);e.select("a");assert(!deleteBoardSelection(e));assert.strictEqual(e.doc,before);
  e.setLayerLocks([line.id],false);
  const fragment=decodeClipboard(encodeClipboard(captureClipboard(e.doc,["a","b",line.id],vault)!))!;
  assert(pasteClipboard(e,vault,fragment));
  const copy=lineAt(e.doc,e.doc.order.at(-1)!);assert(copy.from.kind==="anchor"&&copy.to.kind==="anchor");
  e.select(copy.to.objectId);assert(deleteBoardSelection(e));assert(!e.doc.objects[copy.id]);
  assert.deepEqual(lineAt(e.doc,line.id),line);
});

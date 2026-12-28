import {test} from "node:test";
import assert from "node:assert/strict";
import {assertDocument,resolveEndpoint,type VectorPath} from "../core/document.ts";
import {worldToScreen,type Point} from "../core/geometry.ts";
import {center,similarity} from "../core/similarity.ts";
import {insertWireframe,resizeWireframe,saveWireframeField,wireframeFieldAt,wireframeHeader,wireframeInfo,wireframes,type Wireframe} from "../features/wireframes.ts";
import {EditorSession} from "../session/editor.ts";
import {cornerPoint,hitResizeSide,rotationHandle,sideGrips,type ResizeHandle} from "../session/resize.ts";
import {movePatches} from "../session/transform.ts";

function setup(frame:Wireframe){
  const e=new EditorSession({id:"frames",schemaVersion:1,theme:"paper",objects:{},order:[],assets:{}},
    {zoom:1.5,offset:{x:127,y:-38}});
  assert(insertWireframe(e,frame,{x:-61,y:27},frame.label));
  const group=e.selectedGroup!;
  return {e,group,info:()=>wireframeInfo(e.doc,group)!};
}
function grab(e:EditorSession,corner:ResizeHandle,delta:Point){
  const id=e.transformableGroup!,groupBox=e.groupFrame(id,()=>undefined)!;
  const start=worldToScreen(cornerPoint(groupBox,corner),e.camera);
  const {x,y}=similarity(start,groupBox.rotation,e.camera.zoom).point(delta);
  e.down(1,"mouse",start,id,false,false,{id,groupBox,corner,lockRatio:false});
  assert(e.groupTransform?.resize);
  return {start,end:{x,y}};
}
for(const frame of wireframes){
  test(frame.label+" resizes only chrome spans, keeps fixed controls, cancels and replays in one step",()=>{
    const {e,group,info}=setup(frame);
    const original=info(),{box,ids}=original;
    const before=e.doc;
    assert.equal(original.variant,frame.variant);
    assert.equal(box.width,frame.width);assert.equal(box.height,frame.height);
    assert.equal(sideGrips({...box,kind:"group"},e.camera).length,0);
    const grips={...box,kind:"group",resizableGroup:true};
    assert.equal(sideGrips(grips,e.camera).length,4);
    const {start,end}=grab(e,"e",{x:100,y:26});
    assert.equal(hitResizeSide(grips,e.camera,start),"e");
    e.move(1,end);
    const preview=wireframeInfo(e.doc,group,e.preview?.objects)!;
    assert.equal(e.doc,before);
    assert.equal(preview.box.width,box.width+100);
    assert.equal(preview.box.height,box.height);
    assert.equal(preview.content.at.y,original.content.at.y);
    assert.equal(e.preview!.objects.size,ids.length);
    e.move(1,start);assert(!e.preview);
    e.move(1,end);e.pointerCancelled(1);assert.equal(e.doc,before);assert(!e.preview);
    const corner=grab(e,"nw",{x:-100,y:-60});
    const n=e.history.past.length;
    e.up(1,corner.end);assertDocument(e.doc);
    const after=e.doc,next=info();
    assert.equal(e.history.past.length,n+1);
    assert.equal(next.box.width,box.width+100);
    assert.equal(next.box.height,box.height+60);
    assert.deepEqual(cornerPoint(next.box,"se"),cornerPoint(box,"se"));
    assert.deepEqual(next.ids,ids);
    assert.equal(next.content.height,original.content.height+60);
    const path=(i:number)=>next.parts[i] as VectorPath;
    const old=(i:number)=>original.parts[i] as VectorPath;
    for(const [i,p] of next.parts.entries())if(p.kind==="path"){
      assert.equal(p.strokeWidth,old(i).strokeWidth);
      assert.deepEqual(p.curves,old(i).curves);
    }
    const moved=(i:number,x:number,y:number)=>assert.deepEqual(path(i).vertices,old(i).vertices.map(v=>({x:v.x+x,y:v.y+y})));
    if(frame.variant==="phone"){
      moved(1,50,0);moved(2,50,60);moved(7,100,0);
      assert.equal(wireframeHeader(e.doc,group),undefined);
    }else{
      const was=wireframeHeader(before,group)!.text!,now=wireframeHeader(after,group)!.text!;
      assert.equal(now.width,was.width+100);assert.equal(now.fontSize,was.fontSize);
      assert.equal(now.at.x,was.at.x-100);assert.equal(now.at.y,was.at.y-60);
      moved(2,0,0);moved(frame.variant==="browser"?7:4,100,0);
    }
    e.undo();assert.deepEqual(e.doc,before);e.redo();assert.deepEqual(e.doc,after);
    assert(e.setBoardLocks([ids[0]],true));assert(!e.transformableGroup);
  });

  test(frame.label+" toggles proportional resizing during a drag, enforces minima and keeps the opposite side fixed after rotation",()=>{
    const {e,group,info}=setup(frame);
    const {box,minWidth,minHeight}=info();
    assert(!resizeWireframe(info(),minWidth-1,minHeight));
    assert.equal(resizeWireframe(info(),box.width,box.height)?.size,0);
    const {end}=grab(e,"se",{x:120,y:0});
    e.move(1,end);
    assert.equal(e.groupTransform!.box.height,box.height);
    e.setRotationSnap(true);
    const fixed=e.groupTransform!.box;
    assert(Math.abs(fixed.width/fixed.height-box.width/box.height)<.005);
    e.setRotationSnap(false);
    assert.equal(e.groupTransform!.box.height,box.height);
    e.cancel();e.up(1,end);
    e.up(1,grab(e,"se",{x:-1000,y:-1000}).end);
    const small=info();
    assert.equal(small.box.width,minWidth);assert.equal(small.box.height,minHeight);
    const start=rotationHandle(small.box,e.camera).knob,pivot=worldToScreen(center(small.box),e.camera);
    e.down(1,"mouse",start,group,false,false,{id:group,groupBox:small.box,rotate:true});
    e.up(1,similarity(pivot,Math.PI/2,1,pivot).point(start));
    const rotated=info().box;
    assert.equal(rotated.rotation,Math.PI/2);
    e.up(1,grab(e,"w",{x:-84,y:10}).end);
    assert.equal(info().box.width,rotated.width+84);
    assert.deepEqual(cornerPoint(info().box,"e"),cornerPoint(rotated,"e"));
    assertDocument(e.doc);
  });
}

test("an old path-only frame gets a full-width address field after a numeric resize",()=>{
  const {e,info,group}=setup(wireframes[0]);
  const initial=wireframeHeader(e.doc,group)!.text!;
  assert(e.commitEdit({label:"old",patches:[{op:"removeObject",id:initial.id}]},e.generation));
  const resize=resizeWireframe(info(),920,200)!;
  assert(e.commitEdit({label:"size",patches:movePatches(resize)},e.generation));
  const bar=wireframeHeader(e.doc,group)!;
  const point={x:initial.at.x+initial.width+120,y:initial.at.y+11};
  const field=wireframeFieldAt(bar,point)!;
  assert.equal(field.width,initial.width+200);assert.equal(field.fontSize,initial.fontSize);
  assert(saveWireframeField(e,bar,field,"example.test",e.generation));
  assert.equal(wireframeHeader(e.doc,group)?.text?.text,"example.test");
});

test("a connector on a stretched frame follows its edge while its pins and free end stay put",()=>{
  const {e,group,info}=setup(wireframes[0]);
  const {outline,box}=info();
  const wire={kind:"connector",id:"wire",from:{kind:"anchor",objectId:outline.id,relative:{x:box.width,y:box.height/2}},
    to:{kind:"free",point:{x:1000,y:500}},waypoints:[{x:920,y:310}],routing:"orthogonal",arrow:"end",label:"",stroke:"#223344"} as const;
  assert(e.commitEdit({label:"link",patches:[{op:"putObject",value:wire}]},e.generation));
  e.select(outline.id);assert.equal(e.selectedGroup,group);
  const {end}=grab(e,"se",{x:120,y:60});
  e.up(1,end);
  const line=e.doc.objects[wire.id];assert(line.kind==="connector");
  assert.deepEqual(resolveEndpoint(e.doc,line.from),cornerPoint(info().box,"e"));
  assert.deepEqual(line.to,wire.to);assert.deepEqual(line.waypoints,wire.waypoints);
  e.undo();assert.deepEqual(e.doc.objects[wire.id],wire);
});

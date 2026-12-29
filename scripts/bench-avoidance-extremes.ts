import assert from "node:assert/strict";
import {box} from "../tests/fixtures/viewport-access.ts";
import type {BoardDocument,BoardObject} from "../core/document.ts";
import {SceneProjection} from "../scene/projector.ts";
import {ObjectAvoidance} from "../session/object-avoidance.ts";
import {avoidanceHost} from "../session/avoidance-host.ts";
import {EditorSession} from "../session/editor.ts";
import {separateOverlaps} from "../scene/avoidance.ts";

const p=(x:number,y=0)=>({x,y});
function make(items:BoardObject[]){
  const doc:BoardDocument={id:"extremes",schemaVersion:1,theme:"paper",order:items.map(o=>o.id),
    assets:{},objects:Object.fromEntries(items.map(o=>[o.id,o]))};
  const view={min:p(-200,-500),max:p(1200,500)};
  const editor:EditorSession=new EditorSession(doc,{zoom:1,offset:p(0)},(ids,c)=>scene.prepareDrag(ids,view,c.zoom));
  const scene:SceneProjection=new SceneProjection(editor.doc);
  const messages:string[]=[];
  const solver=new ObjectAvoidance(editor,scene,s=>messages.push(s),avoidanceHost());
  editor.prepareAvoidance=solver.plan;
  editor.prepareDrop=solver.prepareDrop;
  editor.setSnapping(false,"none");
  return {editor,scene,solver,view,messages};
}
const stats=(arr:number[])=>{
  arr.sort((a,b)=>a-b);
  const pct=(n:number)=>+arr[Math.ceil(n*arr.length)-1].toFixed(3);
  return {p50:pct(.50),p95:pct(.95),max:pct(1)};
};
async function drag(n:number,kind:"chain"|"sparse"|"selection"|"stack",frames=150,count=120100){
  const items=Array.from({length:count},(_,i)=>{
    const id="r"+i;
    if(i>=n)return box(id,3000+i%400*120,3000+Math.floor(i/400)*90);
    if(kind==="selection")return box(id,i%120*120,-Math.floor(i/120)*90);
    if(kind==="stack")return box(id,i?540:300,0);
    return box(id,i*(kind==="chain"?88:110),0);
  });
  const {editor,scene,solver,view,messages}=make(items);
  if(kind==="selection")editor.selectObjects(items.slice(0,n).map(o=>o.id));
  const start=kind==="stack"?310:10;
  editor.down(1,"mouse",p(start,10),"r0",false);
  const times:number[]=[],visible:number[]=[];
  for(let i=1;i<=frames;i++){
    editor.move(1,p(start+(kind==="stack"?180:40)+i%20,10));
    const t=performance.now();
    const preview=solver.preview(editor.preview!,i*8,true,view);
    times.push(performance.now()-t);
    visible.push(preview===editor.preview&&n>=120&&kind==="selection"?0:preview.objects.size);
  }
  let changed=0,projection=0;
  editor.listen(change=>{
    if(!change)return;
    const t=performance.now();
    changed=change.updated.length;
    scene.update(editor.doc,change);
    projection=performance.now()-t;
  });
  const t=performance.now();
  editor.up(1,p(start+(kind==="stack"?180:50),10));
  const release=performance.now()-t;
  await editor.finishingDrop;
  const total=performance.now()-t;
  console.log(JSON.stringify({kind,count,n,frames,previewMs:stats(times),previewItems:Math.max(...visible),changed,
    releaseMs:+release.toFixed(2),totalMs:+total.toFixed(2),projectionMs:+projection.toFixed(2),messages}));
  assert.equal(changed,kind==="stack"?0:kind==="sparse"?3:n);
  assert.equal(editor.history.past.length,changed?1:0);
  if(kind==="chain"||kind==="selection"){
    const last=editor.doc.objects["r"+(n-1)];
    assert(last.kind==="shape"&&last.at.x===items[n-1].at.x+50);
  }
  if(kind==="stack")assert.match(messages[0],/过密/);
}
function switchBoards(){
  let active=-1,queries=0;
  const boards=Array.from({length:50},(_,index)=>{
    const board=make(Array.from({length:2100},(_,i)=>box("r"+i,i%50*110,Math.floor(i/50)*90)));
    const nearby=board.scene.nearby.bind(board.scene);
    board.scene.nearby=(...args)=>{
      assert.equal(index,active,"query on a background session");
      queries++;
      return nearby(...args);
    };
    return board;
  });
  const times:number[]=[];
  for(let i=0;i<150;i++){
    active=i*17%boards.length;
    const {editor,solver,view}=boards[active];
    editor.down(1,"mouse",p(10,10),"r0",false);
    for(let frame=1;frame<=8;frame++){
      const t=performance.now();
      editor.move(1,p(55+frame,10));
      solver.preview(editor.preview!,frame*8,true,view);
      times.push(performance.now()-t);
    }
    editor.pointerCancelled(1);solver.reset();
    active=-1;
  }
  assert(queries>0&&boards.every(({editor,solver})=>!editor.busy&&!editor.canUndo&&!solver.animating&&!solver.displayed));
  console.log(JSON.stringify({kind:"switch",boards:boards.length,count:105000,queries,frames:times.length,inputAndPreviewMs:stats(times)}));
}
function stack(n:number){
  const {editor,scene}=make(Array.from({length:n},(_,i)=>box("r"+i,0,0)));
  const gen=separateOverlaps({doc:editor.doc,scene,geometry:avoidanceHost(),protected:()=>false},[]);
  const t=performance.now();
  let yields=0,r=gen.next();
  while(!r.done){yields++;r=gen.next();}
  console.log(JSON.stringify({kind:"separate",n,elapsedMs:+(performance.now()-t).toFixed(2),
    yields,moved:r.value==="blocked"?"blocked":r.value.length}));
  assert(r.value!=="blocked"&&r.value.length===n-1);
}
stack(10000);
await drag(40000,"stack");
await drag(10000,"selection");
await drag(10000,"chain");
await drag(150,"chain");
await drag(8,"sparse");
await drag(8,"sparse",1);
await drag(10000,"chain",300,300100);
switchBoards();

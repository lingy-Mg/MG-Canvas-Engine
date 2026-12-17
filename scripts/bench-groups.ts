import {performance} from "node:perf_hooks";
import {largeBoard} from "../tests/fixtures/large-board.ts";
import {SceneProjection} from "../scene/projector.ts";
import {EditorSession} from "../session/editor.ts";
import {cornerPoint,rotationHandle} from "../session/resize.ts";
import {center,similarity} from "../core/similarity.ts";
import {groupUnit} from "../core/flow-groups.ts";

// Run with node scripts/bench-groups.ts [board size] [members]. No DOM, raster or file IO.
const size=Number(process.argv[2]??30000),count=Number(process.argv[3]??100);
if(!Number.isSafeInteger(count)||count<2||count>size)throw new Error("Expected 2 <= members <= board size");
const {document}=largeBoard(size),camera={zoom:1,offset:{x:0,y:0}};
const viewport={min:{x:0,y:0},max:{x:1400,y:900}},scene=new SceneProjection(document);
const editor=new EditorSession(document,camera,ids=>scene.prepareDrag(ids,viewport,1));
scene.update(editor.doc);
const times=new Map<string,number[]>(),samples=30;
let projected=0;
editor.listen(change=>{
  if(change){
    const result=scene.update(editor.doc,change);
    if(change.groupsChanged||change.locksChanged)projected+=result.projected;
  }
});
function measure(name:string,f:()=>unknown,i:number){
  const t=performance.now(),result=f(),ms=performance.now()-t;
  if(result===false)throw new Error(name+" failed");
  if(i<0)return;
  const list=times.get(name)??[];list.push(ms);times.set(name,list);
}
const picked=document.order.slice(0,count);
for(let i=-5;i<samples;i++){
  editor.selectObjects(picked);
  measure("group",()=>editor.groupSelection(),i);
  const group=editor.selectedGroup!;
  if(!group)throw new Error("Missing group");
  const unit=groupUnit(editor.doc,group);
  editor.select();
  measure("select",()=>editor.select(picked[0]),i);
  measure("lock",()=>editor.setBoardLocks(editor.selectedIds,true),i);
  measure("unlock",()=>editor.unlockAll(),i);
  if(groupUnit(editor.doc,group)!==unit)throw new Error("Invalidated group index");
  for(const mode of ["scale","rotate"] as const){
    const frame=editor.groupFrame(group,()=>scene.selectedBounds(unit))!;
    const resize=mode==="scale",start=resize?cornerPoint(frame,"se"):rotationHandle(frame,camera).knob;
    const pivot=resize?cornerPoint(frame,"nw"):center(frame);
    editor.down(2,"mouse",start,group,false,false,resize?
      {id:group,groupBox:frame,corner:"se",lockRatio:true}:{id:group,groupBox:frame,rotate:true});
    let end=start;
    for(let j=1;j<=5;j++){
      end=similarity(pivot,resize?0:j*.05,resize?1-.05*j:1,pivot).point(start);
      measure(mode+"Preview",()=>{
        editor.move(2,end);
        return !!scene.overlay(editor.preview,viewport).size;
      },i);
    }
    measure(mode+"Commit",()=>editor.up(2,end),i);
    if(!editor.history.past.at(-1)?.forward.updated.length)throw new Error(mode+" was not committed");
    editor.undo();
  }
  editor.down(1,"mouse",{x:0,y:0},picked[0],false);
  editor.move(1,{x:10,y:10},false,true);
  for(let j=1;j<=5;j++)measure("preview",()=>{
    editor.move(1,{x:10+j,y:10+j},false,true);
    return !!scene.overlay(editor.preview).size;
  },i);
  measure("drop",()=>editor.up(1,{x:15,y:15},undefined,false,true),i);
  if(!editor.history.past.at(-1)?.forward.updated.length)throw new Error("Move was not committed");
  editor.undo();
  measure("ungroup",()=>editor.ungroupSelection(),i);
}
if(projected)throw new Error("Metadata edits reprojected "+projected+" objects");
const metrics=Object.fromEntries([...times].map(([name,ms])=>{
  ms.sort((a,b)=>a-b);
  const percentile=(n:number)=>Number(ms[Math.ceil(ms.length*n)-1].toFixed(3));
  return [name,{samples:ms.length,p50:percentile(.5),p95:percentile(.95)}];
}));
console.log(JSON.stringify({node:process.version,objects:size,selected:count,projected,unit:"ms",metrics},null,2));

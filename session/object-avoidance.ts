import type {BoardDocument,BoardObject,Id} from "../core/document.ts";
import {discardGeometryCopy,prepareGeometryCopy} from "../core/document.ts";
import {prepareConnections} from "../core/connection-index.ts";
import type {Transaction} from "../core/history.ts";
import {isValidatedHistoryDocument} from "../core/history.ts";
import type {Point} from "../core/geometry.ts";
import {displacement,geometryChanged,separateOverlaps,type Displacement,type Footprints} from "../scene/avoidance.ts";
import type {SceneProjection} from "../scene/projector.ts";
import type {EditorSession} from "./editor.ts";
import {moveObjects,movePatches,objectOrigin} from "./transform.ts";
import type {MovePreview} from "./transform.ts";

const origin={x:0,y:0};
type Poses=ReadonlyMap<Id,BoardObject>;
function translate(item:BoardObject,delta:Point):BoardObject{
  const p=objectOrigin(item);
  if(!p)return item;
  const at={x:p.x+delta.x,y:p.y+delta.y};
  return item.kind==="mindmap"?{...item,origin:at}:{...item,at};
}
function movement(doc:BoardDocument,objects:Poses){
  for(const [id,item] of objects){
    const old=doc.objects[id],a=old&&objectOrigin(old),b=objectOrigin(item);
    if(a&&b)return {x:b.x-a.x,y:b.y-a.y};
  }
  return origin;
}
function* prepare(doc:BoardDocument){
  if(!isValidatedHistoryDocument(doc))return;
  yield* prepareConnections(doc);
  yield* prepareGeometryCopy(doc);
}
function applyOffsets(doc:BoardDocument,next:Map<Id,BoardObject>,plan:Displacement[]){
  for(const {ids,delta} of plan)for(const id of ids){
    const item=doc.objects[id];
    if(item.kind!=="connector")next.set(id,translate(item,delta));
    else for(const [key,line] of moveObjects({movers:[],connectors:[item]},delta))next.set(key,line);
  }
  return next;
}
/** A single gesture owns its preview. All solver inputs come from the last
 * committed scene, never from a rounded sample of the animated pose. */
export class ObjectAvoidance{
  private editor:EditorSession;
  private scene:SceneProjection;
  private cache:Footprints=new WeakMap();
  private report:(message:string)=>void;
  private source?:BoardDocument;
  private raw?:MovePreview;
  private goal?:Poses;
  private shown?:Poses;
  private prep?:Generator;
  private time=0;
  private arranging=false;
  private rendered?:MovePreview;
  private constrained=false;
  rejected=false;
  animating=false;
  constructor(editor:EditorSession,scene:SceneProjection,report:(message:string)=>void){
    this.editor=editor;this.scene=scene;this.report=report;
  }
  get displayed(){return this.shown;}
  get constrainedDrop(){return this.constrained;}
  reset(){
    if(this.source)discardGeometryCopy(this.source);
    this.prep=undefined;
    this.source=undefined;this.goal=undefined;this.shown=undefined;this.raw=undefined;
    this.animating=false;this.constrained=false;this.time=0;this.rendered=undefined;
  }
  private solve(objects:Poses,removed?:ReadonlySet<Id>){
    const e=this.editor,doc=e.doc;
    const plan=displacement({doc,scene:this.scene,scope:e.editingGroup,cache:this.cache,
      protected:id=>e.isLocked(id)||e.isHidden(id)||!!removed?.has(id)},objects,movement(doc,objects),removed,!!e.dragTranslation);
    if(typeof plan==="string")return plan;
    if(!plan.length)return objects;
    return applyOffsets(doc,new Map(objects),plan);
  }
  async separate(confirm:(message:string)=>boolean,checkpoint:()=>Promise<void>){
    if(this.arranging)return;
    const e=this.editor,doc=e.doc,selected=e.selectedIds,locks=e.lockRevision,visibility=e.visibilityRevision;
    const current=()=>e.doc===doc&&e.selectedIds===selected&&e.lockRevision===locks&&e.visibilityRevision===visibility&&
      e.prepareAvoidance===this.plan&&!e.busy;
    this.arranging=true;
    try{
      const work=separateOverlaps({doc,scene:this.scene,scope:e.editingGroup,protected:id=>e.isHidden(id)||e.isLocked(id)},selected);
      let result=work.next();
      while(!result.done){
        const end=performance.now()+3;
        do{result=work.next();}while(!result.done&&performance.now()<end);
        if(!result.done){await checkpoint();if(!current())return;}
      }
      if(result.value==="blocked"){this.report("有无法分开的锁定或密集对象，请缩小选区后重试。");return;}
      const changes=applyOffsets(doc,new Map(),result.value);
      if(!changes.size){this.report("未发现需要分开的对象。");return;}
      if(current()&&confirm("将移动 "+changes.size+" 个对象，为"+(selected.length?"选区":"当前画板")+"留出间距。可一步撤销，继续吗？")&&current()){
        const ready=e.prepareConfirmation({label:"分开已有重叠",patches:movePatches(changes)});
        ready.commit();
      }
    }catch{this.report("此布局无法安全应用，画板保持原样。");}
    finally{this.arranging=false;}
  }
  /** A constrained drop stops at a legal position instead of moving a lock.
   * A pure translation can be shortened without changing sizes or bindings. */
  private resolve(objects:Poses,removed?:ReadonlySet<Id>){
    this.constrained=false;
    const result=this.solve(objects,removed);
    if(typeof result!=="string")return result;
    const drag=this.editor.dragTranslation;
    this.constrained=true;
    if(drag&&objects.size<128&&result==="blocked"){
      let lo=0,hi=1,best:Poses|undefined;
      for(let i=0;i<9;i++){
        const t=(lo+hi)/2;
        const step=moveObjects(drag.plan,{x:drag.delta.x*t,y:drag.delta.y*t});
        if(!step.size)break;
        const sample=this.solve(step);
        if(typeof sample==="string")hi=t;
        else {lo=t;best=sample;}
      }
      if(best)return best;
    }
    return result;
  }
  plan=(transaction:Transaction):Transaction|undefined=>{
    this.rejected=false;
    const objects=new Map<Id,BoardObject>(),removed=new Set<Id>();
    let needs=false;
    for(const patch of transaction.patches){
      if(patch.op==="removeObject")removed.add(patch.id);
      if(patch.op!=="putObject")continue;
      const item=patch.value;
      objects.set(item.id,item);
      if(geometryChanged(this.editor.doc.objects[item.id],item))needs=true;
    }
    if(!needs)return transaction;
    const positions=this.resolve(objects,removed);
    if(typeof positions==="string"){
      this.rejected=true;
      this.report(positions==="dense"?"附近对象过密，请移到空白处或先分开重叠。":"无法留出间距，请调整位置或解锁附近对象。");
      return;
    }
    if(positions===objects)return transaction;
    const extras=new Map(positions);
    const patches=transaction.patches.map(p=>{
      if(p.op!=="putObject")return p;
      const value=positions.get(p.value.id);
      extras.delete(p.value.id);
      return value?{...p,value}:p;
    });
    return {...transaction,patches:[...patches,...movePatches(extras)]};
  };
  /** Sample the entire chain with a shared time step. When pressure is
   * removed, old neighbors ease back to their original document positions. */
  preview(raw:MovePreview,now:number,animate:boolean):MovePreview{
    const {doc}=this.editor;
    if(this.source!==doc){
      this.reset();this.source=doc;
      if(doc.order.length>=10000)this.prep=prepare(doc);
    }
    if(raw===this.raw&&this.rendered&&now-this.time<2)return this.rendered;
    if(this.prep){
      const until=performance.now()+1;
      do{if(this.prep.next().done){this.prep=undefined;break;}}while(performance.now()<until);
    }
    const drag=this.editor.dragTranslation;
    // A whole-board translation has no external neighbors. Keep its lazy
    // layer intact instead of materializing the selection on each frame.
    if(drag&&raw.ids.length===doc.order.length)return raw;
    if(raw!==this.raw){
      this.raw=raw;
      const solved=this.resolve(raw.objects);
      this.goal=typeof solved==="string"?new Map():solved;
    }
    const goal=this.goal!;
    this.animating=false;
    const direct=goal===raw.objects&&(!this.shown||this.shown.size===goal.size);
    if(!animate||!drag&&!this.editor.resizingObject&&!this.editor.draggingCopies||direct){
      this.shown=goal;this.time=now;
      return this.rendered=goal===raw.objects?raw:{...raw,objects:goal};
    }
    const weight=1-Math.exp(-Math.min(80,Math.max(1,this.time?now-this.time:16))/26);
    this.time=now;
    const shown=new Map<Id,BoardObject>();
    const sample=(item:BoardObject,returning=false)=>{
      const old=this.shown?.get(item.id)??doc.objects[item.id];
      const a=old&&objectOrigin(old),b=objectOrigin(item);
      if(a&&b&&(returning||goal!==raw.objects||!raw.objects.has(item.id))){
        const x=(a.x-b.x)*(1-weight),y=(a.y-b.y)*(1-weight);
        const dx="width" in old&&"width" in item?(old.width-item.width)*(1-weight):0;
        const dy="height" in old&&"height" in item?(old.height-item.height)*(1-weight):0;
        if(Math.max(Math.abs(x),Math.abs(y),Math.abs(dx),Math.abs(dy))>.1){
          const pose=translate(item,{x,y});
          this.animating=true;
          shown.set(item.id,(dx||dy)&&"width" in pose?{...pose,width:pose.width+dx,height:pose.height+dy}:pose);
          return;
        }
      }
      if(!returning)shown.set(item.id,item);
    };
    for(const item of goal.values())sample(item);
    if(this.shown)for(const id of this.shown.keys())if(!goal.has(id)&&doc.objects[id])sample(doc.objects[id],true);
    this.shown=shown;
    return this.rendered={...raw,objects:shown};
  }
}

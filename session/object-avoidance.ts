import type {BoardDocument,BoardObject,Id} from "../core/document.ts";
import type {AvoidanceHost} from "./avoidance-host.ts";
import type {History,Transaction} from "../core/history.ts";
import type {Point,Rect} from "../core/geometry.ts";
import {touches} from "../features/avoidance.ts";
import {displacement,footprint,solid,geometryChanged,separateOverlaps,selectionCorridor,type Displacement,type Footprints} from "../scene/avoidance.ts";
import type {SceneProjection} from "../scene/projector.ts";
import {ContactRow} from "../scene/avoidance-row.ts";
import type {EditorSession} from "./editor.ts";
import type {MovePlan,MovePreview} from "./transform.ts";

const origin={x:0,y:0};
const denseMessage="附近对象过密，请移到空白处或先分开重叠。";
type Poses=ReadonlyMap<Id,BoardObject>;
function translate(item:BoardObject,delta:Point):BoardObject{
  if(item.kind==="connector")return item;
  const p=item.kind==="mindmap"?item.origin:item.at;
  const at={x:p.x+delta.x,y:p.y+delta.y};
  return item.kind==="mindmap"?{...item,origin:at}:{...item,at};
}
function movement(doc:BoardDocument,objects:Poses,{objectOrigin}:AvoidanceHost){
  for(const [id,item] of objects){
    const old=doc.objects[id],a=old&&objectOrigin(old),b=objectOrigin(item);
    if(a&&b)return {x:b.x-a.x,y:b.y-a.y};
  }
  return origin;
}
function applyOffsets(doc:BoardDocument,next:Map<Id,BoardObject>,plan:Displacement[],{moveObjects}:AvoidanceHost){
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
  private host:AvoidanceHost;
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
  private waiting?:MovePreview;
  private feedback?:{preview:MovePreview;guides:EditorSession["alignmentGuides"]};
  private constrained=false;
  private corridor?:{plan:MovePlan;check:ReturnType<typeof selectionCorridor>};
  private visibility?:EditorSession["visibilityRevision"];
  private locks?:EditorSession["lockRevision"];
  private preparedFor?:MovePreview;
  private row?:ContactRow;
  private viewport?:Rect;
  private checkpoint:()=>Promise<void>;
  rejected=false;
  animating=false;
  constructor(editor:EditorSession,scene:SceneProjection,report:(message:string)=>void,host:AvoidanceHost,
    checkpoint:()=>Promise<void>=()=>new Promise(resolve=>setTimeout(resolve,0))){
    this.editor=editor;this.scene=scene;this.report=report;this.host=host;
    this.checkpoint=checkpoint;
  }
  get displayed(){return this.shown;}
  get constrainedDrop(){return this.constrained;}
  get displayFeedback(){
    if(this.waiting&&this.waiting===this.editor.preview&&this.rendered)return {preview:this.rendered,guides:[]};
    if(!this.rendered||this.raw!==this.editor.preview||this.rendered===this.raw)return;
    if(this.feedback?.preview!==this.rendered)
      this.feedback={preview:this.rendered,guides:this.editor.guidesForPreview(this.rendered)};
    return this.feedback;
  }
  reset(){
    if(this.source)this.host.discardGeometryCopy(this.source);
    this.prep=undefined;
    this.corridor=undefined;this.preparedFor=undefined;this.row=undefined;this.viewport=undefined;
    this.source=undefined;this.goal=undefined;this.shown=undefined;this.raw=undefined;
    this.animating=false;this.constrained=false;this.time=0;this.rendered=undefined;this.feedback=undefined;this.waiting=undefined;
  }
  private prepareFrame(raw:MovePreview){
    const {doc,visibilityRevision,lockRevision}=this.editor;
    if(this.source!==doc||this.visibility!==visibilityRevision||this.locks!==lockRevision){
      this.reset();this.source=doc;this.visibility=visibilityRevision;this.locks=lockRevision;
      if(doc.order.length>=10000)this.prep=this.host.prepare(doc);
    }
    if(this.prep&&this.preparedFor!==raw){
      this.preparedFor=raw;
      const until=performance.now()+.65;
      do{if(this.prep.next().done){this.prep=undefined;break;}}while(performance.now()<until);
    }
  }
  canTranslate(raw:MovePreview,{plan,delta}:{plan:MovePlan;delta:Point}){
    if(plan.movers.length<120||plan.connectors.length)return false;
    this.prepareFrame(raw);
    if(this.corridor?.plan!==plan){
      const {doc}=this.editor;
      this.corridor={plan,check:plan.movers.length===doc.order.length&&plan.movers.every(o=>doc.objects[o.id]===o)?
        ()=>true:selectionCorridor(doc,this.scene,plan.movers)};
    }
    const free=this.corridor.check?.(delta)??false;
    if(free)this.constrained=false;
    return free;
  }
  private contactRow({plan,delta}:{plan:MovePlan;delta:Point}){
    const e=this.editor,doc=e.doc;
    if(plan.movers.length!==1||plan.connectors.length||doc.order.length<128||doc.flowGroups||
      !this.scene.canStageShapes||delta.x&&delta.y)return;
    const item=plan.movers[0];
    if(item.kind!=="shape"||item.rotation||item.content||item.shape!=="rect"||
       item.interaction||this.scene.hasBindings(item.id)||doc.objects[item.id]!==item||!this.scene.group(item.id))return;
    if(!this.row||this.row.root!==item||this.row.sign!==Math.sign(delta[this.row.axis]))
      this.row=new ContactRow(doc,this.scene,item,delta,id=>e.isLocked(id));
    return this.row;
  }
  private rowPreview(row:ContactRow,delta:Point,objects:Poses,view?:Rect){
    let moved:Map<Id,BoardObject>|undefined;
    for(const [id,x,y] of row.positions(delta,view)){
      const item=this.editor.doc.objects[id];
      if(item.kind==="shape")(moved??=new Map(objects)).set(id,{...item,at:{x,y}});
    }
    this.constrained=false;
    return moved??objects;
  }
  private *stageMoves(base:History,label:string,moves:Iterable<readonly [Id,number,number]>){
    const result=yield* this.host.prepareShapeMoves(base,label,moves);
    if(!result)return;
    const install=yield* this.scene.prepareShapeMoves(base.doc,result.state.doc,result.changeSet);
    return {result,install};
  }
  private *prepareBatch(plan:MovePlan,delta:Point,row?:ContactRow){
    const base=this.editor.history;
    if(row){
      while(!row.ready(performance.now()+1))yield;
      if(!row.accepts(delta)||row.members.length<512)return;
    }
    if(this.prep){yield* this.prep;this.prep=undefined;}
    if(base.doc.order.length<10000)yield* this.host.prepare(base.doc);
    function* moves():Generator<readonly [Id,number,number]>{
      for(const item of plan.movers){
        if(item.kind!=="shape")throw new Error("Unexpected object in shape translation");
        yield [item.id,item.at.x+delta.x,item.at.y+delta.y];
      }
      if(row)yield* row.positions(delta);
    }
    return yield* this.stageMoves(base,"移动对象",moves());
  }
  prepareDrop=(raw:MovePreview)=>{
    const e=this.editor,drag=e.dragTranslation;
    if(!drag)return;
    if(drag.plan.movers.length>4096&&drag.plan.movers.length!==e.doc.order.length&&
      !drag.plan.connectors.length&&!this.canTranslate(raw,drag)){
      this.rejected=true;this.report(denseMessage);return "blocked" as const;
    }
    if(e.doc.flowGroups||!this.scene.canStageShapes||drag.plan.connectors.length)return;
    this.prepareFrame(raw);
    const row=this.contactRow(drag);
    if(row){
      if(row.ready(performance.now()+.5)&&(!row.accepts(drag.delta)||row.members.length<512))return;
    }else if(drag.plan.movers.length<512||!this.canTranslate(raw,drag)||
      drag.plan.movers.some(item=>item.kind!=="shape"||item.content||item.interaction||
        this.scene.hasBindings(item.id)||item!==e.doc.objects[item.id]))return;
    const work=this.prepareBatch(drag.plan,drag.delta,row);
    const run=async()=>{
      try{
        do{
          await this.checkpoint();
          if(e.preview!==raw||e.doc!==this.source||e.prepareDrop!==this.prepareDrop)return;
          const end=performance.now()+2;
          do{
            const step=work.next();
            if(step.done)return step.value;
          }while(performance.now()<end);
        }while(true);
      }catch(error){
        this.report("移动准备失败，已取消本次操作。");
        throw error;
      }
    };
    return run();
  };
  private solve(objects:Poses,removed?:ReadonlySet<Id>){
    const e=this.editor,doc=e.doc;
    const plan=displacement({doc,scene:this.scene,geometry:this.host,scope:e.editingGroup,cache:this.cache,
      protected:id=>!e.isInEditingScope(id)||e.isLocked(id)||e.isHidden(id)||!!removed?.has(id)},objects,movement(doc,objects,this.host),removed,!!e.dragTranslation);
    if(typeof plan==="string")return plan;
    if(!plan.length)return objects;
    return applyOffsets(doc,new Map(objects),plan,this.host);
  }
  private *prepareArrangement(base:History,label:string,plan:Displacement[]){
    const {doc}=base;
    function* moves():Generator<readonly [Id,number,number]>{
      for(const {ids,delta} of plan)for(const id of ids){
        const item=doc.objects[id];
        if(item.kind!=="shape")throw new Error("Unexpected object in shape arrangement");
        yield [id,item.at.x+delta.x,item.at.y+delta.y];
      }
    }
    yield* this.host.prepare(doc);
    return yield* this.stageMoves(base,label,moves());
  }
  /** Menu availability uses actual intersections, without the solver's extra clearance. */
  hasOverlap(){
    const e=this.editor,{doc,selectedIds,editingGroup}=e;
    const owner=(id:Id)=>this.host.selectionGroupOf(doc,id,editingGroup)??id;
    const fixed=new Map<Id,boolean>();
    for(const id of selectedIds.length?selectedIds:doc.order){
      const item=doc.objects[id],group=this.scene.group(id);
      if(!group||!solid(item)||!e.isInEditingScope(id)||e.isHidden(id)||e.isLocked(id))continue;
      const unit=owner(id);
      if(unit!==id){
        if(!fixed.has(unit))fixed.set(unit,this.host.groupUnit(doc,unit).some(key=>e.isHidden(key)||e.isLocked(key)));
        if(fixed.get(unit))continue;
      }
      for(const other of this.scene.query(group.bounds)){
        const peer=doc.objects[other.id];
        if(id===other.id||!solid(peer)||owner(other.id)===unit)continue;
        const a=footprint(item,group,this.host,this.cache),b=footprint(peer,other,this.host,this.cache);
        if(a.some(left=>b.some(right=>touches(left,origin,right,origin,0))))return true;
      }
    }
    return false;
  }
  async separate(confirm:(message:string)=>boolean,checkpoint=this.checkpoint){
    if(this.arranging)return;
    const e=this.editor,base=e.history,doc=e.doc,selected=e.selectedIds,locks=e.lockRevision,visibility=e.visibilityRevision;
    const current=()=>e.history===base&&e.selectedIds===selected&&e.lockRevision===locks&&e.visibilityRevision===visibility&&
      e.prepareAvoidance===this.plan&&!e.busy;
    this.arranging=true;
    try{
      const work=separateOverlaps({doc,scene:this.scene,geometry:this.host,scope:e.editingGroup,protected:id=>!e.isInEditingScope(id)||e.isHidden(id)||e.isLocked(id)},selected);
      let result=work.next();
      while(!result.done){
        const end=performance.now()+3;
        do{result=work.next();}while(!result.done&&performance.now()<end);
        if(!result.done){await checkpoint();if(!current())return;}
      }
      if(result.value==="blocked"){this.report("有无法分开的锁定或密集对象，请缩小选区后重试。");return;}
      const plan=result.value,count=plan.reduce((sum,move)=>sum+move.ids.length,0),label="分开已有重叠";
      if(!count){this.report("未发现需要分开的对象。");return;}
      if(!current()||!confirm("将移动 "+count+" 个对象，为"+(selected.length?"选区":"当前画板")+"留出间距。可一步撤销，继续吗？")||!current())return;
      if(count>=512&&!doc.flowGroups&&this.scene.canStageShapes&&
        plan.every(({ids})=>doc.objects[ids[0]].kind==="shape")){
        const stage=this.prepareArrangement(base,label,plan);
        try{
          let next=stage.next();
          while(!next.done){
            const end=performance.now()+2;
            do{next=stage.next();}while(!next.done&&performance.now()<end);
            if(!next.done){await checkpoint();if(!current())return;}
          }
          if(next.value){e.commitPreparedMoves(base,next.value);return;}
        }finally{this.host.discardGeometryCopy(doc);}
      }
      if(!current())return;
      const changes=applyOffsets(doc,new Map(),plan,this.host);
      e.prepareConfirmation({label,patches:this.host.movePatches(changes)}).commit();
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
        const step=this.host.moveObjects(drag.plan,{x:drag.delta.x*t,y:drag.delta.y*t});
        if(!step.size)break;
        const sample=this.solve(step);
        if(typeof sample==="string")hi=t;
        else {lo=t;best=sample;}
      }
      if(best)return best;
    }
    return result;
  }
  plan=(transaction:Transaction,mode?:"check"):Transaction|undefined=>{
    if(!mode)this.rejected=false;
    const drag=this.editor.dragTranslation,raw=this.editor.preview;
    if(drag&&raw&&this.canTranslate(raw,drag)&&transaction.patches.length===drag.plan.movers.length&&
      transaction.patches.every(p=>p.op==="putObject"&&raw.objects.get(p.value.id)===p.value))return transaction;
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
    // A suggested position must be free without pushing anything or showing
    // a warning. The caller still has its normal placement to fall back to.
    if(mode==="check")return this.solve(objects,removed)===objects?transaction:undefined;
    const row=drag&&objects.size===1&&raw?.objects.get(drag.plan.movers[0]?.id)===objects.values().next().value?
      this.contactRow(drag):undefined;
    const positions=drag&&row&&row.ready()&&row.accepts(drag.delta)?
      this.rowPreview(row,drag.delta,objects):this.resolve(objects,removed);
    if(typeof positions==="string"){
      this.rejected=true;
      this.report(positions==="dense"?denseMessage:"无法留出间距，请调整位置或解锁附近对象。");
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
    return {...transaction,patches:[...patches,...this.host.movePatches(extras)]};
  };
  private animatePreview(raw:MovePreview,now:number,doc:BoardDocument,goal:MovePreview["objects"]):MovePreview{
    const weight=1-Math.exp(-Math.min(80,Math.max(1,this.time?now-this.time:16))/26);
    this.time=now;
    const shown=new Map<Id,BoardObject>();
    const {objectOrigin}=this.host;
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
  private viewMoved(viewport?:Rect){
    return this.viewport?.min.x!==viewport?.min.x||this.viewport?.min.y!==viewport?.min.y||
      this.viewport?.max.x!==viewport?.max.x||this.viewport?.max.y!==viewport?.max.y;
  }
  private updateGoal(raw:MovePreview,drag:EditorSession["dragTranslation"],viewport?:Rect){
    const row=drag&&this.contactRow(drag);
    // Leave the previous input and goal paired until the contact row is ready.
    if(row&&!row.ready(performance.now()+1))return false;
    this.raw=raw;this.viewport=viewport;
    const solved=row&&drag&&row.accepts(drag.delta)?this.rowPreview(row,drag.delta,raw.objects,viewport):this.resolve(raw.objects);
    this.goal=typeof solved==="string"?new Map():solved;
    return true;
  }
  /** Sample the entire chain with a shared time step. When pressure is
   * removed, old neighbors ease back to their original document positions. */
  preview(raw:MovePreview,now:number,animate:boolean,viewport?:Rect):MovePreview{
    const {doc}=this.editor;
    this.prepareFrame(raw);
    this.waiting=undefined;
    const movedView=this.viewMoved(viewport);
    if(!movedView&&raw===this.raw&&this.rendered&&(!this.animating||animate&&now-this.time<2))return this.rendered;
    const drag=this.editor.dragTranslation;
    if(drag&&this.canTranslate(raw,drag)&&!this.shown?.size){
      this.shown=undefined;this.animating=false;this.raw=undefined;
      return raw;
    }
    if(drag&&drag.plan.movers.length>4096&&!drag.plan.connectors.length){
      this.raw=raw;this.viewport=viewport;this.constrained=true;this.animating=false;
      this.shown=new Map();
      return this.rendered={ids:raw.ids,objects:this.shown};
    }
    if((raw!==this.raw||movedView)&&!this.updateGoal(raw,drag,viewport)){
      this.animating=true;this.waiting=raw;
      return this.rendered??={ids:raw.ids,objects:new Map()};
    }
    const goal=this.goal!;
    this.animating=false;
    const direct=goal===raw.objects&&(!this.shown||this.shown.size===goal.size);
    if(!animate||!drag&&!this.editor.resizingObject&&!this.editor.draggingCopies||direct){
      this.shown=goal;this.time=now;
      return this.rendered=goal===raw.objects?raw:{...raw,objects:goal};
    }
    return this.animatePreview(raw,now,doc,goal);
  }
}

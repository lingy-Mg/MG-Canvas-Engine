import type {BoardDocument,Id,ShapeObject} from "../core/document.ts";
import type {Point,Rect} from "../core/geometry.ts";
import type {SceneProjection} from "./projector.ts";
import {objectGap} from "../features/avoidance.ts";

type Axis="x"|"y";
type Member={item:ShapeObject;lo:number;hi:number;slack:number};
const other=(axis:Axis)=>axis==="x"?"y":"x";
const begin=(r:Rect,k:Axis,sign:number)=>sign>0?r.min[k]:-r.max[k];
const end=(r:Rect,k:Axis,sign:number)=>sign>0?r.max[k]:-r.min[k];

/** A row is usable only while every body has identical cross-axis bounds.
 * The cumulative empty space up to each body is its activation threshold.
 * This gives exactly the same translations as propagating every contact. */
export class ContactRow{
  readonly axis:Axis;
  readonly sign:number;
  readonly root:ShapeObject;
  readonly members:Member[]=[];
  private work:Generator<void,number>;
  private capacity?:number;
  constructor(doc:BoardDocument,scene:SceneProjection,root:ShapeObject,delta:Point,locked:(id:Id)=>boolean){
    this.axis=delta.x?"x":"y";this.sign=Math.sign(delta[this.axis]);this.root=root;
    this.work=this.scan(doc,scene,locked);
  }
  private *scan(doc:BoardDocument,scene:SceneProjection,locked:(id:Id)=>boolean){
    const {axis,sign,root}=this,cross=other(axis),source=scene.group(root.id)!.bounds;
    const low=source.min[cross],high=source.max[cross];
    let tip=end(source,axis,sign),slack=0,cursor=begin(source,axis,sign)-objectGap;
    const seen=new Set<Id>([root.id]);
    // Scan narrow strips and stop as soon as there is enough slack.
    // Keep a margin so jitter at the end of a long row never rebuilds it.
    for(let step=0;step<4096;step++){
      const next=cursor+8192;
      const min={x:0,y:0},max={x:0,y:0};
      min[cross]=low-objectGap;max[cross]=high+objectGap;
      min[axis]=sign>0?cursor:-next;max[axis]=sign>0?next:-cursor;
      const ids=new Set<Id>();
      if(!scene.nearby({min,max},ids,{probes:256,memberships:2048}))return -1;
      const candidates:{id:Id;r:Rect;lo:number;hi:number}[]=[];
      for(const id of ids){
        if(seen.has(id))continue;
        const r=scene.group(id)?.bounds;
        if(!r||r.min[cross]>=high+objectGap||r.max[cross]<=low-objectGap)continue;
        const lo=begin(r,axis,sign),hi=end(r,axis,sign);
        if(lo>=next||hi<=cursor)continue;
        candidates.push({id,r,lo,hi});
      }
      candidates.sort((a,b)=>a.lo-b.lo);
      for(const {id,r,lo,hi} of candidates){
        const space=lo-tip-objectGap,item=doc.objects[id];
        if(space<0||!Number.isInteger(space))return -1;
        slack+=space;
        if(slack>=4096||item.kind!=="shape"||item.content||item.rotation||item.shape!=="rect"||
          item.interaction||scene.hasBindings(id)||locked(id)||
          r.min[cross]!==low||r.max[cross]!==high||!Number.isInteger(hi))return slack;
        this.members.push({item,lo,hi,slack});seen.add(id);tip=hi;
      }
      const free=next-tip-objectGap+slack;
      if(free>=4096)return free;
      cursor=next;
      yield;
    }
    return -1;
  }
  ready(deadline=Infinity){
    while(this.capacity===undefined){
      const next=this.work.next();
      if(next.done)this.capacity=next.value;
      else if(performance.now()>=deadline)return false;
    }
    return true;
  }
  accepts(delta:Point){return this.capacity!==undefined&&this.sign*delta[this.axis]<=this.capacity;}
  *positions(delta:Point,viewport?:Rect):Generator<readonly [Id,number,number]>{
    const {axis,sign,members}=this,travel=sign*delta[axis];
    const left=viewport?begin(viewport,axis,sign)-travel-128:-Infinity;
    const right=viewport?end(viewport,axis,sign)+128:Infinity;
    let lo=0,hi=members.length;
    while(lo<hi){
      const mid=(lo+hi)>>>1;
      if(members[mid].hi<left)lo=mid+1;else hi=mid;
    }
    for(let i=lo;i<members.length;i++){
      const m=members[i],offset=sign*(travel-m.slack);
      if(m.lo>right||m.slack>=travel)break;
      const {id,at}=m.item;
      yield [id,at.x+(axis==="x"?offset:0),at.y+(axis==="y"?offset:0)];
    }
  }
}

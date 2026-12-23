import type {ShapeObject,Id} from "../core/document.ts";
import type {Interaction} from "../core/interactions.ts";
import type {Point} from "../core/geometry.ts";
import {localToWorld} from "../core/geometry.ts";
import type {Lookup} from "../features/interaction-values.ts";
import {controlField,controlLabel,controlSource,readField} from "../features/interaction-values.ts";

const point=(x:number,y:number)=>({x,y});
type Line=(p:Point[],color:string,width:number,arrow?:undefined,curved?:boolean,pick?:boolean)=>void;
export function controlLayout(id:Id,object:ShapeObject,action:Interaction,lookup:Lookup,line:Line){
  const caption=controlLabel(id,object.label,action,lookup);
  if(action.kind==="progress"&&object.shape==="rect"&&object.width>=44&&object.height>=26){
    const value=Number(readField(lookup,controlSource(id,action),controlField(action)));
    if(Number.isFinite(value)){
      const at=(x:number)=>localToWorld(point(x,object.height-7),object);
      line([at(12),at(object.width-12)],"#C1CDDC",3,undefined,false,false);
      if(value>0)line([at(12),at(12+(object.width-24)*Math.min(100,value)/100)],"#238566",3,undefined,false,false);
    }
  }
  return caption;
}

import type {ShapeObject,Id} from "../core/document.ts";
import type {Interaction} from "../core/interactions.ts";
import type {Point} from "../core/geometry.ts";
import {localToWorld} from "../core/geometry.ts";
import type {Lookup} from "../features/interaction-values.ts";
import {controlField,controlLabel,controlSource,readField} from "../features/interaction-values.ts";
import {textRows} from "../features/text-layout.ts";
import {isTodo,parseTodos} from "../features/todo.ts";
import {canvasThemes,diagramInk} from "../platform/theme.ts";
import type {Primitive} from "./board.ts";

const point=(x:number,y:number)=>({x,y});
type Line=(p:Point[],color:string,width:number,role:"track"|"value")=>void;
export function controlLayout(id:Id,object:ShapeObject,action:Interaction,lookup:Lookup,items:Primitive[],line:Line){
  if(isTodo(action)&&object.shape==="rect"&&!object.assetId){
    const value=readField(lookup,controlSource(id,action),controlField(action));
    if(value!==undefined){
      todoLayout(object,action,value,items);
      return "";
    }
  }
  const caption=controlLabel(id,object.label,action,lookup);
  if(action.kind==="progress"&&object.shape==="rect"&&object.width>=44&&object.height>=26){
    const value=Number(readField(lookup,controlSource(id,action),controlField(action)));
    if(Number.isFinite(value)){
      const at=(x:number)=>localToWorld(point(x,object.height-7),object);
      line([at(12),at(object.width-12)],"#C1CDDC",3,"track");
      if(value>0)line([at(12),at(12+(object.width-24)*Math.min(100,value)/100)],"#238566",3,"value");
    }
  }
  return caption;
}

/** A static scene has no scroll position. Keep the first rows, the full count
 * and an overflow marker inside the original (possibly rotated) frame. */
function todoLayout(object:ShapeObject,action:Interaction,value:string,items:Primitive[]){
  const rows=parseTodos(value),count=rows.filter(row=>row.done).length+"/"+rows.length;
  const scale=Math.min(1,object.width/160,object.height/112);
  const width=object.width/scale,height=object.height/scale;
  const at=(x:number,y:number)=>localToWorld(point(x*scale,y*scale),object);
  const box=(x:number,y:number,w:number,h:number)=>{
    const center=at(x+w/2,y);
    return {at:point(center.x-w*scale/2,center.y-h*scale/2),width:w*scale,height:h*scale,rotation:object.rotation};
  };
  const color=diagramInk(object.fill,"light");
  const colorMode=object.nodeStyle?.keepFill||color!==canvasThemes.light.ink?"custom":"auto";
  function label(text:string,x:number,y:number,w:number,size:number,weight:400|600=400,strike=false,right=false){
    items.push({kind:"textBlock",box:box(x,y,w,size*1.4),fontFamily:object.fontFamily,fontWeight:weight,
      lines:textRows(text,w,size,{maxLines:1}),fontSize:size*scale,color,colorMode,
      textAlign:right?"right":"left",strike,clip:true});
  }
  const showTitle=!action.settings?.hideLabel&&object.label.trim();
  const header=showTitle?48:10;
  if(showTitle){
    label(object.label,18,24,width-118,16,600);
    label(count,width-92,24,74,12,600,false,true);
  }
  const room=height-header;
  const shown=rows.length*36<=room?rows.length:Math.floor((room-24)/36);
  for(let i=0;i<shown;i++){
    const {done,text}=rows[i],y=header+18+i*36;
    items.push({kind:"box",box:box(18,y,17,17),decoration:true,shape:"rect",radius:5*scale,
      fill:done?"#ff6000":"transparent",stroke:done?"transparent":"#928e8a",strokeWidth:1.4*scale});
    if(done)items.push({kind:"path",points:[at(22,y),at(25,y+3),at(31,y-3)],color:"#ffffff",width:2*scale});
    label(text,46,y,width-64,14,400,done);
  }
  if(rows.length>shown)label("+"+(rows.length-shown),18,header+12+shown*36,width-36,12,600);
}

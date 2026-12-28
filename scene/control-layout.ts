import type {ShapeObject,Id} from "../core/document.ts";
import type {Interaction} from "../core/interactions.ts";
import type {Point} from "../core/geometry.ts";
import {localToWorld} from "../core/geometry.ts";
import type {Lookup} from "../features/interaction-values.ts";
import {controlField,controlLabel,controlSource,readField} from "../features/interaction-values.ts";
import {graphemePrefix,textRows} from "../features/text-layout.ts";
import {isTodo,parseTodos} from "../features/todo.ts";
import {canvasThemes,diagramInk} from "../platform/theme.ts";
import {standaloneFont,topicMeasureContext} from "../platform/text-metrics.ts";
import type {Primitive} from "./board.ts";

const point=(x:number,y:number)=>({x,y});
type Line=(p:Point[],color:string,width:number,role:"track"|"value")=>void;
export function controlLayout(id:Id,object:ShapeObject,action:Interaction,lookup:Lookup,items:Primitive[],line:Line){
  if(isTodo(action)&&object.shape==="rect"&&!object.assetId){
    const value=readField(lookup,controlSource(id,action),controlField(action));
    if(value!==undefined){
      todoLayout(object,value,items,!!action.settings?.hideLabel);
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
export function todoLayout(object:ShapeObject,value:string,items:Primitive[],hideLabel=false){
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
  function label(lines:readonly string[],x:number,y:number,w:number,size:number,weight:400|600=400,strike=false,right=false){
    // y stays at the first line's center, aligned with its checkbox.
    const step=size*1.4,frame=box(x,y+(lines.length-1)*step/2,w,lines.length*step);
    items.push({kind:"textBlock",box:frame,fontFamily:object.fontFamily,fontWeight:weight,
      lines,fontSize:size*scale,color,colorMode,
      textAlign:right?"right":"left",strike,clip:true});
  }
  const showTitle=!hideLabel&&object.label.trim();
  const header=showTitle?48:10;
  if(showTitle){
    const titleWidth=width-118;
    label(textRows(object.label,titleWidth,16,{maxLines:1}),18,24,titleWidth,16,600);
    label([count],width-92,24,74,12,600,false,true);
  }
  const size=14,step=size*1.4,rowWidth=width-64;
  const context=topicMeasureContext();
  if(context)context.font=standaloneFont(size,{fontFamily:object.fontFamily,fontWeight:400});
  const measure=context?(s:string)=>context.measureText(s).width:undefined;
  let top=header,shown=0;
  for(const {done,text} of rows){
    // Keep space for +N unless this is the last task. Bound segmentation
    // of long pasted text by the visible area and keep graphemes intact.
    const room=height-top-(shown+1<rows.length?24:0);
    if(room<36)break;
    const maxLines=1+Math.floor((room-36)/step);
    const prefix=graphemePrefix(text,Math.ceil(rowWidth*maxLines));
    const lines=textRows(prefix,rowWidth,size,{maxLines,measure,wordWrap:true,truncated:prefix.length<text.length});
    if(shown&&maxLines===1&&lines[0]!==text)break;
    const y=top+18;
    items.push({kind:"box",box:box(18,y,17,17),decoration:true,shape:"rect",radius:5*scale,
      fill:done?"#ff6000":"transparent",stroke:done?"transparent":"#928e8a",strokeWidth:1.4*scale});
    if(done)items.push({kind:"path",points:[at(22,y),at(25,y+3),at(31,y-3)],color:"#ffffff",width:2*scale});
    label(lines,46,y,rowWidth,size,400,done);
    top+=36+(lines.length-1)*step;
    shown++;
  }
  if(rows.length>shown)label(["+"+(rows.length-shown)],18,top+12,width-36,12,600);
}

import type {CubicHandles,VectorPath} from "../core/document.ts";
import {groupedMembers} from "../core/flow-groups.ts";
import type {Point} from "../core/geometry.ts";
import {allocateId} from "../core/id.ts";
import type {EditorSession} from "../session/editor.ts";

export const wireframes=[
  {kind:"frame",variant:"browser",label:"浏览器外框",category:"原型外框",width:720,height:480,keywords:"browser 网页 web"},
  {kind:"frame",variant:"phone",label:"手机外框",category:"原型外框",width:360,height:720,keywords:"phone mobile 移动端"},
  {kind:"frame",variant:"windows",label:"Windows 窗口",category:"原型外框",width:720,height:480,keywords:"windows 电脑 桌面"}
] as const;
export type Wireframe=typeof wireframes[number];

// Only the strokes take part in picking. The open space stays available for
// text, drawing and other controls, even if the frame was placed last.
export function insertWireframe(editor:EditorSession,frame:Wireframe,at:Point,label:string){
  const paths:VectorPath[]=[],{width:w,height:h}=frame;
  const stroke="#808894";
  const p=(x:number,y:number)=>({x,y});
  function path(vertices:Point[],strokeWidth=2,closed=false,curves?:Record<string,CubicHandles>){
    paths.push({kind:"path",id:allocateId("path"),at,vertices,stroke,strokeWidth,closed,...(curves&&{curves})});
  }
  function line(x:number,y:number,x2:number,y2:number,width=2){
    path([p(x,y),p(x2,y2)],width);
  }
  function box(x:number,y:number,width:number,height:number,r:number,weight=2){
    const right=x+width,bottom=y+height,k=Math.round(.55228475*r);
    path([p(x+r,y),p(right-r,y),p(right,y+r),p(right,bottom-r),
      p(right-r,bottom),p(x+r,bottom),p(x,bottom-r),p(x,y+r)],weight,true,{
      1:{out:p(k,0),in:p(0,-k)},3:{out:p(0,k),in:p(k,0)},
      5:{out:p(-k,0),in:p(0,k)},7:{out:p(0,-k),in:p(-k,0)}
    });
  }
  if(frame.variant==="phone"){
    box(0,0,w,h,38,4);
    line(w/2-28,19,w/2+28,19,10);
    line(w/2-52,h-14,w/2+52,h-14,5);
    for(let i=0;i<4;i++)line(w-80+i*5,24,w-80+i*5,21-i*3,3);
    box(w-54,13,21,11,3);
    line(w-30,17,w-30,20);
  }else if(frame.variant==="browser"){
    box(0,0,w,h,12,2.5);
    line(0,54,w,54);
    path([p(28,20),p(20,27),p(28,34)]);
    line(20,27,37,27);
    path([p(55,20),p(63,27),p(55,34)]);
    line(46,27,63,27);
    box(82,12,w-138,30,14);
    for(let i=0;i<3;i++)line(w-37+i*8,27,w-36+i*8,27,3);
  }else{
    box(0,0,w,h,8,2.5);
    line(0,40,w,40);
    box(15,12,17,16,2);
    line(15,17,32,17);
    line(w-120,20,w-108,20);
    box(w-74,14,12,12,1);
    line(w-28,14,w-16,26);
    line(w-28,26,w-16,14);
  }
  const ids=paths.map(path=>path.id);
  const members=groupedMembers(editor.doc,allocateId("group"),ids);
  return editor.commitEdit({label,patches:[
    ...paths.map(value=>({op:"putObject" as const,value})),{op:"setFlowGroups",members}
  ]},editor.generation,ids);
}

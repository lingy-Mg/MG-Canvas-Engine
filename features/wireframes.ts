import type {BoardDocument,CubicHandles,Id,TextObject,VectorPath} from "../core/document.ts";
import {flowGroupOf,groupedMembers} from "../core/flow-groups.ts";
import {gridBox,worldToLocal,type Point} from "../core/geometry.ts";
import {allocateId} from "../core/id.ts";
import {similarity} from "../core/similarity.ts";
import {DEFAULT_TEXT_COLOR} from "../core/text-style.ts";
import type {EditorSession} from "../session/editor.ts";

export const wireframes=[
  {kind:"frame",variant:"browser",label:"浏览器外框",category:"原型外框",width:720,height:480,keywords:"browser 网页 web"},
  {kind:"frame",variant:"phone",label:"手机外框",category:"原型外框",width:360,height:720,keywords:"phone mobile 移动端"},
  {kind:"frame",variant:"windows",label:"Windows 窗口",category:"原型外框",width:720,height:480,keywords:"windows 电脑 桌面"}
] as const;
export type Wireframe=typeof wireframes[number];

const bars={
  browser:{divider:54,x:96,width:554,paths:10},
  windows:{divider:40,x:44,width:540,paths:8}
} as const;
type Variant=keyof typeof bars;
function field(variant:Variant,transform:ReturnType<typeof similarity>):TextObject{
  const {x,width,divider}=bars[variant];
  const box=transform.box({at:{x,y:divider/2-11},width,height:22,rotation:0});
  return {...gridBox(box),kind:"text",id:allocateId("text"),text:"",align:"left",
    heightMode:"fixed",fontSize:16*transform.scale,color:DEFAULT_TEXT_COLOR};
}

// The body stays open for text, drawing and controls, even when placed last.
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
    line(0,bars.browser.divider,w,bars.browser.divider);
    path([p(28,20),p(20,27),p(28,34)]);
    line(20,27,37,27);
    path([p(55,20),p(63,27),p(55,34)]);
    line(46,27,63,27);
    box(82,12,w-138,30,14);
    for(let i=0;i<3;i++)line(w-37+i*8,27,w-36+i*8,27,3);
  }else{
    box(0,0,w,h,8,2.5);
    line(0,bars.windows.divider,w,bars.windows.divider);
    box(15,12,17,16,2);
    line(15,17,32,17);
    line(w-120,20,w-108,20);
    box(w-74,14,12,12,1);
    line(w-28,14,w-16,26);
    line(w-28,26,w-16,14);
  }
  const objects=frame.variant==="phone"?paths:[...paths,field(frame.variant,similarity(at))];
  const ids=objects.map(item=>item.id);
  const members=groupedMembers(editor.doc,allocateId("group"),ids);
  return editor.commitEdit({label,patches:[
    ...objects.map(value=>({op:"putObject" as const,value})),{op:"setFlowGroups",members}
  ]},editor.generation,ids);
}

// Groups keep their member order through copies and transforms, even when IDs
// change. Older frames have the same outline, divider and icons but no text.
export function wireframeHeader(doc:BoardDocument,group?:Id){
  const ids=group&&doc.flowGroups?.members[group];
  if(!group||!ids||ids.length<8||ids.length>11)return;
  const last=doc.objects[ids.at(-1)!],text=last?.kind==="text"?last:undefined;
  const count=ids.length-(text?1:0);
  const variant:Variant|undefined=count===bars.browser.paths?"browser":count===bars.windows.paths?"windows":undefined;
  if(!variant||text&&text.heightMode!=="fixed")return;
  const outline=doc.objects[ids[0]],divider=doc.objects[ids[1]],detail=doc.objects[ids[variant==="browser"?6:2]];
  if(outline?.kind!=="path"||!outline.closed||outline.vertices.length!==8||!outline.curves||
    divider?.kind!=="path"||divider.closed||divider.vertices.length!==2||
    detail?.kind!=="path"||!detail.closed||detail.vertices.length!==8||!detail.curves||
    ids.slice(2,count).some(id=>doc.objects[id]?.kind!=="path"))return;
  return {group,ids,variant,outline,divider,text};
}
export type WireframeHeader=NonNullable<ReturnType<typeof wireframeHeader>>;

export function wireframeText(doc:BoardDocument,id:Id){
  const item=doc.objects[id];
  if(item?.kind!=="text"||item.heightMode!=="fixed")return;
  const bar=wireframeHeader(doc,flowGroupOf(doc,id));
  if(bar?.text===item)return {...bar,text:item};
}

export function wireframeFieldAt(bar:WireframeHeader,point:Point){
  const {divider,variant,outline,text}=bar;
  // Include the padding around the text, leaving the controls free for dragging.
  const pad=variant==="browser"?12:5;
  if(text){
    const {x,y}=worldToLocal(point,text),scale=text.fontSize/16;
    if(x>=-pad*scale&&x<=text.width+pad*scale&&Math.abs(y-text.height/2)<=15*scale)return text;
    return;
  }
  // Older projects only have paths. Infer their transform from the full-width
  // separator and add the missing text only after a nonempty edit.
  const [a,b]=divider.vertices,dx=b.x-a.x,dy=b.y-a.y;
  const transform=similarity({x:divider.at.x+a.x,y:divider.at.y+a.y},Math.atan2(dy,dx),
    Math.hypot(dx,dy)/wireframes[0].width,{x:0,y:bars[variant].divider});
  const origin=transform.point({x:0,y:0});
  if(Math.hypot(origin.x-outline.at.x,origin.y-outline.at.y)>3)return;
  const {x,y}=transform.local(point),spec=bars[variant];
  if(x<spec.x-pad||x>spec.x+spec.width+pad||Math.abs(y-spec.divider/2)>15)return;
  return field(variant,transform);
}

export function saveWireframeField(editor:EditorSession,bar:WireframeHeader,item:TextObject,input:string,generation:symbol){
  if(bar.text?item!==bar.text:editor.doc.objects[item.id])return false;
  const current=wireframeHeader(editor.doc,bar.group);
  if(!current||current.ids!==bar.ids||current.text!==bar.text||current.divider!==bar.divider||
    current.outline!==bar.outline||editor.anyLocked(bar.ids)||bar.ids.some(id=>editor.isHidden(id)||!editor.isInEditingScope(id)))return false;
  const text=input.replace(/[\r\n]+/g," ");
  if(text===item.text||!bar.text&&!text.trim())return false;
  const put={op:"putObject" as const,value:{...item,text}};
  const label=bar.variant==="browser"?"编辑地址栏":"编辑窗口标题";
  return editor.commitEdit({label,patches:bar.text?[put]:[put,{op:"setFlowGroups",
    members:{...editor.doc.flowGroups!.members,[bar.group]:[...bar.ids,item.id]}}]},generation,[item.id]);
}

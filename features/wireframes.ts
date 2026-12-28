import {incidentConnectorIds} from "../core/connection-index.ts";
import {isBox,validPathGeometry,type BoardDocument,type BoardObject,type CubicHandles,type Endpoint,type Id,type TextObject,type VectorPath} from "../core/document.ts";
import {flowGroupOf,groupedMembers} from "../core/flow-groups.ts";
import {gridBox,gridPoint,localToWorld,worldToLocal,type Box,type Point} from "../core/geometry.ts";
import {allocateId} from "../core/id.ts";
import {closestSegment,nearestParameter,pathSegments,segmentPoint} from "../core/path-geometry.ts";
import {orientChild,similarity} from "../core/similarity.ts";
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
function field(variant:Variant,transform:ReturnType<typeof similarity>,extraWidth=0):TextObject{
  const {x,width,divider}=bars[variant];
  const box=transform.box({at:{x,y:divider/2-11},width:width+extraWidth,height:22,rotation:0});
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

// The midpoints of the four straight sides survive a group rotation. Recover
// their axes from the actual outline rather than its axis-aligned paint bounds.
function outlineBox(path:VectorPath):Box{
  const v=path.vertices;
  const dx=(v[2].x+v[3].x-v[6].x-v[7].x)/2,dy=(v[2].y+v[3].y-v[6].y-v[7].y)/2;
  const width=Math.round(Math.hypot(dx,dy));
  const height=Math.round(Math.hypot(v[4].x+v[5].x-v[0].x-v[1].x,v[4].y+v[5].y-v[0].y-v[1].y)/2);
  const at={x:path.at.x+(v[6].x+v[7].x+dx-width)/2,y:path.at.y+(v[6].y+v[7].y+dy-height)/2};
  return {at,width,height,rotation:Math.atan2(dy,dx)};
}
function headerHeight(box:Box,divider:VectorPath){
  const [a,b]=divider.vertices;
  return Math.round(worldToLocal({x:divider.at.x+(a.x+b.x)/2,y:divider.at.y+(a.y+b.y)/2},box).y);
}
export function wireframeInfo(doc:BoardDocument,group?:Id,preview?:ReadonlyMap<Id,BoardObject>){
  const ids=group&&doc.flowGroups?.members[group];
  if(!group||!ids||ids.length<8||ids.length>11)return;
  const header=wireframeHeader(doc,group);
  const variant=header?.variant??"phone";
  if(!header&&ids.length!==9)return;
  const parts=ids.map(id=>preview?.get(id)??doc.objects[id]);
  const outline=parts[0],second=parts[1];
  if(outline?.kind!=="path"||!outline.closed||!outline.curves||outline.vertices.length!==8||
    second?.kind!=="path"||second.closed||second.vertices.length!==2)return;
  const box=outlineBox(outline);
  let top:number,bottom=0,scale:number;
  if(variant==="phone"){
    const home=parts[2],battery=parts[7];
    if(home?.kind!=="path"||battery?.kind!=="path"||!battery.closed||!battery.curves||battery.vertices.length!==8||
      parts.some((part,i)=>i!==0&&i!==7&&(part?.kind!=="path"||part.closed||part.vertices.length!==2)))return;
    const [a,b]=home.vertices;
    scale=Math.hypot(b.x-a.x,b.y-a.y)/104;
    top=Math.round(36*scale);bottom=Math.round(28*scale);
  }else{
    top=headerHeight(box,second);
    scale=top/bars[variant].divider;
  }
  if(!box.width||top<=0||top+bottom>=box.height)return;
  const content=orientChild(box,{at:{x:box.at.x,y:box.at.y+top},width:box.width,height:box.height-top-bottom,rotation:0});
  const minWidth=Math.ceil((variant==="phone"?240:224)*scale),minHeight=Math.ceil((variant==="phone"?128:104)*scale);
  return {doc,group,ids,variant,outline,box,content,minWidth,minHeight,parts};
}
export type WireframeInfo=NonNullable<ReturnType<typeof wireframeInfo>>;

// Path anchors store offsets. Keep their position on the same segment even
// when only one end of the divider (or one side of a rounded box) moves.
function reanchor(end:Endpoint,before:VectorPath,after:VectorPath):Endpoint{
  if(end.kind!=="anchor"||end.objectId!==before.id||!end.relative)return end;
  const point={x:before.at.x+end.relative.x,y:before.at.y+end.relative.y};
  const segments=pathSegments(before),index=closestSegment(segments,point,1);
  if(index===undefined)return end;
  const t=nearestParameter(segments[index],point);
  const a=segmentPoint(segments[index],t),b=segmentPoint(pathSegments(after)[index],t);
  const x=end.relative.x+(b.x-a.x)-(after.at.x-before.at.x),y=end.relative.y+(b.y-a.y)-(after.at.y-before.at.y);
  return x===end.relative.x&&y===end.relative.y?end:{...end,relative:{x,y}};
}

/** Keep fixed-size controls attached to their edge. Only the outline, divider,
 * address field and text span stretch. Original IDs, paints and curves survive. */
export function resizeWireframe(info:WireframeInfo,width:number,height:number,at?:Point){
  const {box,variant,parts}=info;
  width=Math.round(width);height=Math.round(height);
  if(!Number.isFinite(width+height)||width<info.minWidth||height<info.minHeight||width>1e6||height>1e6)return;
  const result=new Map<Id,BoardObject>();
  const dx=width-box.width,dy=height-box.height;
  if(!dx&&!dy)return result;
  const origin=localToWorld({x:0,y:0},box);
  const target=at?localToWorld({x:0,y:0},{at,width,height,rotation:box.rotation}):origin;
  const change=similarity({x:target.x-origin.x,y:target.y-origin.y},box.rotation);
  for(const [i,item] of parts.entries()){
    if(item.kind==="text"){
      const p=change.point({x:dx/2,y:0});
      const next={...item,width:item.width+dx,at:gridPoint({x:item.at.x+p.x-dx/2,y:item.at.y+p.y})};
      if(!isBox(next))return;
      result.set(item.id,next);
      continue;
    }
    if(item.kind!=="path")return;
    const start=gridPoint({x:item.at.x+target.x-origin.x,y:item.at.y+target.y-origin.y});
    const vertices=item.vertices.map((v,j)=>{
      let x=0,y=0;
      if(!i||variant==="browser"&&i===6){
        if(j>=1&&j<=4)x=dx;
        if(!i&&j>=3&&j<=6)y=dy;
      }else if(variant==="phone"){
        x=i<=2?Math.round(width/2)-Math.round(box.width/2):dx;
        if(i===2)y=dy;
      }else if(i===1?j===1:i>=(variant==="browser"?7:4))x=dx;
      const shift=change.vector({x,y});
      return gridPoint({x:v.x+shift.x,y:v.y+shift.y});
    });
    const next={...item,at:start,vertices};
    if(!validPathGeometry(next))return;
    result.set(item.id,next);
    for(const id of incidentConnectorIds(info.doc,item.id)){
      const line=result.get(id)??info.doc.objects[id];
      if(line.kind!=="connector")continue;
      const from=reanchor(line.from,item,next),to=reanchor(line.to,item,next);
      if(from!==line.from||to!==line.to)result.set(id,{...line,from,to});
    }
  }
  return result;
}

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
  const box=outlineBox(outline),scale=headerHeight(box,divider)/bars[variant].divider;
  if(scale<=0)return;
  const origin=localToWorld({x:0,y:0},box),transform=similarity(origin,box.rotation,scale);
  if(Math.hypot(origin.x-outline.at.x,origin.y-outline.at.y)>3)return;
  const {x,y}=transform.local(point),spec=bars[variant];
  const extra=box.width/scale-wireframes[0].width;
  if(x<spec.x-pad||x>spec.x+spec.width+extra+pad||Math.abs(y-spec.divider/2)>15)return;
  return field(variant,transform,extra);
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

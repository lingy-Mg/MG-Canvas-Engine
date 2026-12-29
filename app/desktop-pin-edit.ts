import {isCard,type BoardObject} from "../core/document.ts";
import {expandGroupSelection} from "../core/flow-groups.ts";
import {gridPoint,worldToLocal,type Point} from "../core/geometry.ts";
import {fittedCard,newCard} from "../features/card-content.ts";
import {cardPatches} from "../features/card-resources.ts";
import {free,newConnector,placementStyle,removedEndpointPatches,shapePreset,withFlowNodeLabel} from "../features/flow.ts";
import {allocateId} from "../core/id.ts";
import {InkAccumulator,eraserHitsInk,inkPoints,MAX_INK_SAMPLES,type InkBrush} from "../features/ink.ts";
import type {AssetVault} from "../features/image-assets.ts";
import {withTopicInput} from "../features/mindmap.ts";
import {plainText,textFrame} from "../features/plain-text.ts";
import {formatTodos,parseTodos} from "../features/todo.ts";
import {hitDetail,type Scene} from "../scene/board.ts";
import {planBoardMove} from "../scene/section-move.ts";
import type {EditorSession} from "../session/editor.ts";
import {moveObjects,movePatches} from "../session/transform.ts";
import type {PinRegion,PinRequest} from "./desktop-pin-types.ts";
import {tr} from "./i18n.ts";

export function pinBounds(r:PinRegion){
  return {min:{x:r.x,y:r.y},max:{x:r.x+r.width,y:r.y+r.height}};
}
export function pinPoint(r:PinRegion,p:Point){
  if(!(p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1))throw new Error(tr("超出固定区域。"));
  return {x:r.x+p.x*r.width,y:r.y+p.y*r.height};
}
export function samePinScene(a:Scene|undefined,b:Scene){
  return !!a&&a.length===b.length&&a.every((g,i)=>g===b[i]);
}
export function pinSize(region:PinRegion,width:number,height:number,ratio:number){
  const {width:w,height:h}=region;
  const z=Math.min(width/w,height/h);
  // Bound the longest side and total backing pixels independently (ultrawide selections).
  const scale=Math.min(z*Math.min(2,ratio),Math.sqrt(1_500_000/(w*h)),2560/w,2560/h);
  return {width:Math.max(1,Math.floor(w*scale)),height:Math.max(1,Math.floor(h*scale)),zoom:z,scale};
}

function guard(editor:EditorSession,item?:BoardObject){
  if(editor.busy||editor.readOnly||item&&(editor.doc.objects[item.id]!==item||editor.isHidden(item.id)||
      editor.isLocked(item.id)||!editor.isInEditingScope(item.id)))throw new Error(tr("原画板已变化或对象不可编辑，请重新打开编辑。"));
}
function committed(ok:boolean){
  if(!ok)throw new Error(tr("修改未生效，请检查原画板和图层锁定状态。"));
}
export type PinDraft={text:string;save:(value:string)=>void};
export function pinDraft(editor:EditorSession,vault:AssetVault,scene:Scene,r:PinRegion,point:Point,zoom:number):PinDraft{
  const {generation}=editor,hit=hitDetail(scene,point,3/zoom,zoom),item=hit&&editor.doc.objects[hit.group.id];
  const topic=hit?.topicId;
  guard(editor,item);
  const text=!item?"":item.kind==="text"?item.text:item.kind==="mindmap"&&topic?item.topics[topic]?.text:
    item.kind==="shape"&&!item.interaction&&!item.content?.readOnly&&item.content?.kind!=="tier"?item.label:undefined;
  if(text===undefined)throw new Error(tr("请点「回到画板」编辑此对象。"));
  return {text,save(value){
    if(editor.generation!==generation)throw new Error(tr("画板已切换。"));
    guard(editor,item);
    if(value===text||!item&&!value.trim())return;
    const label=tr("编辑固定区域");
    if(!item){
      const width=Math.max(84,Math.min(240,Math.floor(r.width*.8)));
      const at=gridPoint({x:Math.max(r.x,Math.min(point.x,r.x+r.width-width)),y:Math.max(r.y,Math.min(point.y,r.y+r.height-96))});
      const card=newCard("sticky",at,value,undefined,width);
      committed(editor.commitEdit({label,patches:[{op:"putObject",value:card}]},generation));
      return;
    }
    if(isCard(item)){
      const card=item.content.kind==="todo"?{...item,label:formatTodos(parseTodos(value))}:fittedCard({...item,label:value});
      if(card.label!==item.label)committed(editor.commitEdit({label,patches:cardPatches(editor,card,vault)},generation));
      return;
    }
    const changed=item.kind==="shape"?withFlowNodeLabel(item,value):item.kind==="mindmap"&&topic?
      withTopicInput(item,topic,value,false):item.kind==="text"?{...item,text:plainText(value)}:undefined;
    if(!changed||changed===item)return;
    if(changed.kind==="text")Object.assign(changed,textFrame(changed));
    committed(editor.commitEdit({label,patches:[{op:"putObject",value:changed}]},generation));
  }};
}

// Reuse the projected row boxes so wrapping, rotation and hidden overflow rows
// agree with the renderer at any pin zoom.
export function pinTap(editor:EditorSession,scene:Scene,point:Point,zoom:number){
  const hit=hitDetail(scene,point,0,zoom);
  if(!hit)return;
  const item=editor.doc.objects[hit.group.id];
  if(!isCard(item)||item.content.kind!=="todo"||item.content.readOnly)return;
  guard(editor,item);
  let index=0;
  for(const p of hit.group.items){
    if(p.kind!=="box"||!p.decoration)continue;
    const local=worldToLocal(point,p.box),margin=p.box.width*.4;
    if(local.x>=-margin&&local.x<=p.box.width+margin&&local.y>=-margin&&local.y<=p.box.height+margin){
      const rows=parseTodos(item.label),row=rows[index];
      if(!row)return;
      rows[index]={...row,done:!row.done};
      committed(editor.commitEdit({label:tr("编辑固定区域"),patches:[
        {op:"putObject",value:{...item,label:formatTodos(rows)}}]},editor.generation));
      return;
    }
    index++;
  }
}
export function pinMove(editor:EditorSession,scene:Scene,from:Point,to:Point,zoom:number){
  const hit=hitDetail(scene,from,3/zoom,zoom);
  if(!hit)return;
  const delta=gridPoint({x:to.x-from.x,y:to.y-from.y});
  if(!delta.x&&!delta.y)return;
  const ids=expandGroupSelection(editor.doc,[hit.group.id],editor.editingGroup);
  for(const id of ids)guard(editor,editor.doc.objects[id]);
  const plan=planBoardMove(editor.doc,ids,editor.hiddenIds);
  const patches=movePatches(moveObjects(plan,delta));
  if(patches.length)committed(editor.commitEdit({label:tr("移动固定区域内的对象"),patches},editor.generation));
}

export function pinDraw(editor:EditorSession,scene:Scene,r:PinRegion,zoom:number,brush:InkBrush,
    input:Extract<PinRequest,{action:"draw"}>){
  guard(editor);
  const {samples,tool,device}=input;
  if(!samples.length||samples.length>MAX_INK_SAMPLES)throw new Error(tr("这笔太长，未保存。请分几笔写。"));
  const points=samples.map(s=>pinPoint(r,s)),first=points[0],last=points[points.length-1];
  const label=tr("编辑固定区域"),generation=editor.generation;
  const put=(value:BoardObject)=>committed(editor.commitEdit({label,patches:[{op:"putObject",value}]},generation));
  if(tool==="ink"){
    const ink=new InkAccumulator(device,first,brush,samples[0].pressure,MAX_INK_SAMPLES,{zoom,timeStamp:samples[0].time});
    for(let i=1;i<points.length;i++)ink.append(points[i],samples[i].pressure,samples[i].time);
    const stroke=ink.finish();
    if(stroke)put({kind:"ink",id:allocateId("ink"),...stroke});
  }else if(tool==="erase"){
    const ids=new Set<string>(),radius=7/zoom;
    for(const {id,bounds} of scene){
      const item=editor.doc.objects[id];
      if(item?.kind!=="ink"||editor.isLocked(id)||editor.isHidden(id)||!editor.isInEditingScope(id))continue;
      let line:ReturnType<typeof inkPoints>|undefined;
      if(points.some((p,i)=>{
        const q=points[Math.max(0,i-1)];
        return Math.min(p.x,q.x)<=bounds.max.x+radius&&Math.max(p.x,q.x)>=bounds.min.x-radius&&
          Math.min(p.y,q.y)<=bounds.max.y+radius&&Math.max(p.y,q.y)>=bounds.min.y-radius&&eraserHitsInk(line??=inkPoints(item),p,q,radius);
      }))ids.add(id);
    }
    if(ids.size)committed(editor.commitEdit({label,patches:[...[...ids].map(id=>({op:"removeObject" as const,id})),
      ...removedEndpointPatches(editor.doc,ids,editor.deleteConnectedLines)]},generation));
  }else{
    const a=gridPoint(first),b=gridPoint(last),width=Math.abs(a.x-b.x),height=Math.abs(a.y-b.y);
    if(!width&&!height)return;
    if(tool==="line")put(newConnector(free(a),free(b),"straight"));
    else if(width&&height)put({...shapePreset("rectangle",first),...placementStyle("rectangle",editor.creationStyles),
      at:{x:Math.min(a.x,b.x),y:Math.min(a.y,b.y)},width,height});
  }
}

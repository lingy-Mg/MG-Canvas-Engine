import type {BoardDocument,BoardObject,Connector,Endpoint} from "../core/document.ts";
import {connectorHeads,connectorPatterns,isImageAsset,isTextAlign} from "../core/document.ts";
import {boxBounds,PORT_IDS} from "../core/geometry.ts";
import type {Reference} from "../core/interactions.ts";
import {incidentConnectorIds} from "../core/history.ts";
import {moveObjects,planMove} from "../session/transform.ts";
import {free} from "./flow.ts";
import {endpointPoint} from "./flow-ports.ts";
import {withBranchLayout,withMindStyle,withTopicAppearance} from "./mindmap.ts";
import {withFlowPicture,withoutPictureFrame} from "./node-picture.ts";
import {createSection,sectionAround} from "./sections.ts";
import {withPathVertex,withInsertedVertex,withSegmentKind,interiorSplit} from "./vector-path.ts";
import type {Operation} from "./interaction-catalog.ts";
import type {ScriptArgs} from "./interaction-table.ts";
import {flag} from "./interaction-tools.ts";

type Access=(r:Reference)=>BoardObject;
const invalid=(message:string):never=>{throw new Error(message);};
export function port(item:BoardObject,ref:Reference,key:string):Endpoint{
  const portId=PORT_IDS.find(p=>p===key)??invalid("请选择 north、east、south 或 west 端口");
  if(item.kind==="mindmap"&&ref.topicId&&(portId==="east"||portId==="west"))
    return {kind:"anchor",objectId:item.id,topicId:ref.topicId,portId};
  if(item.kind!=="shape"||item.content)invalid("请选择流程节点或使用 east、west 的脑图主题");
  return {kind:"anchor",objectId:item.id,portId};
}
/** Use the drag planner on the draft and its incident edges only. */
export function shiftDrawing(doc:BoardDocument,a:ScriptArgs,access:Access,get:(id:string)=>BoardObject|undefined,
  draft:Iterable<BoardObject>,touch:(n:number)=>void){
  const objects:Record<string,BoardObject>=Object.create(null),related=new Set<Connector>();
  function* incident(id:string){
    for(const key of incidentConnectorIds(doc,id)){
      touch(1);
      const edge=get(key);
      if(edge?.kind==="connector"){objects[key]=edge;yield key;}
    }
  }
  const selected=Array.from({length:a.size-2},(_,i)=>{
    const ref=a.handle(i?i+2:0).ref,item=access(ref);
    if(ref.topicId&&(item.kind!=="mindmap"||item.rootId!==ref.topicId))invalid("请对元素本身操作");
    objects[item.id]=item;
    if(item.kind==="connector")related.add(item);
    for(const key of incident(item.id))related.add(objects[key] as Connector);
    return item.id;
  });
  for(const item of draft)if(item.kind==="connector")related.add(item);
  const plan=planMove({...doc,objects},selected,related,undefined,[],incident);
  return moveObjects(plan,{x:a.coord(1),y:a.coord(2)});
}
export function wrapSection(a:ScriptArgs,access:Access){
  const boxes=Array.from({length:a.size-1},(_,i)=>{
    const item=access(a.handle(i+1).ref);
    if(!("width" in item)||item.kind==="section")throw new Error("请选择有尺寸的非区域元素");
    return boxBounds(item);
  });
  const min={x:Math.min(...boxes.map(b=>b.min.x)),y:Math.min(...boxes.map(b=>b.min.y))};
  const max={x:Math.max(...boxes.map(b=>b.max.x)),y:Math.max(...boxes.map(b=>b.max.y))};
  const bounds=sectionAround({min,max})??invalid("超出区域框尺寸限制");
  return {...createSection(bounds),title:a.str(0)};
}
function connector(name:Operation,line:Connector,a:ScriptArgs,access:Access):Connector|undefined{
  const {unedited,...base}=line;
  switch(name){
    case "link.head":return {...base,arrowhead:connectorHeads.find(v=>v===a.str(1))??invalid("无效的箭头外形")};
    case "link.pattern":return {...base,linePattern:connectorPatterns.find(v=>v===a.str(1))??invalid("无效线型")};
    case "link.bind":case "link.free":case "link.detach":{
      const field=a.str(1);
      if(field!=="from"&&field!=="to")throw new Error("端点为 from 或 to");
      let end:Endpoint;
      if(name==="link.free")end=free({x:a.coord(2),y:a.coord(3)});
      else if(name==="link.bind"){
        const ref=a.handle(2).ref;
        end=port(access(ref),ref,a.str(3));
      }else{
        const before=line[field];
        if(before.kind==="free")return line;
        const target=access({id:before.objectId,topicId:before.topicId});
        end=free(endpointPoint(before,()=>target)??invalid("无法计算端点坐标"));
      }
      const {autoPorts,...rest}=base,other=field==="from"?"to":"from";
      return {...rest,[field]:end,...(autoPorts==="both"||autoPorts===other?{autoPorts:other as "from"|"to"}:{})};
    }
    case "link.waypoint":case "link.unpin":{
      if(name==="link.unpin"&&a.size===1)return {...base,waypoints:[]};
      const i=a.num(1)-1,waypoints=[...line.waypoints];
      if(i<0||i>=waypoints.length+Number(name==="link.waypoint"))invalid("拐点编号超出范围");
      if(name==="link.waypoint")waypoints[i]={x:a.num(2),y:a.num(3)};
      else waypoints.splice(i,1);
      return {...base,waypoints};
    }
  }
}

/** A drawing edit returns a draft. The caller owns access checks, budgets and publication. */
export function drawingEdit(name:Operation,item:BoardObject,a:ScriptArgs,access:Access,doc:BoardDocument):BoardObject|undefined{
  if(item.kind==="connector")return connector(name,item,a,access);
  if(item.kind==="mindmap")return editMap(name,item,a);
  if(name==="node.image"&&item.kind==="shape"&&!item.content){
    if(a.size===1){
      const {assetId,imageSettings,...rest}=withoutPictureFrame(item);
      return rest;
    }
    const target=access(a.handle(1).ref);
    if(target.kind!=="image"&&target.kind!=="shape"||!target.assetId)throw new Error("请选择已有图片");
    if(item.assetId===target.assetId)return item;
    const asset=doc.assets[target.assetId];
    if(!isImageAsset(asset))throw new Error("请选择已有图片");
    return item.imageSettings?withFlowPicture(item,asset,item.imageSettings):{...item,assetId:target.assetId};
  }
  if(item.kind==="image"){
    if(name==="image.restore"){
      const asset=doc.assets[item.assetId],ratio=a.size>1?a.coord(1):1;
      if(!isImageAsset(asset)||ratio<=0)throw new Error("请检查原图与缩放比例");
      return {...item,width:Math.max(1,Math.round(asset.pixelWidth*ratio)),height:Math.max(1,Math.round(asset.pixelHeight*ratio))};
    }
    if(name==="image.ratio"||name==="image.shadow"){
      const key=name==="image.ratio"?"lockAspect":"shadow";
      const {[key]:prior,...rest}=item;
      return flag(a,1)?rest:{...rest,[key]:false};
    }
  }
  if(name==="ink.style"&&item.kind==="ink")return {...item,baseWidth:a.coord(1),color:a.str(2)};
  if(item.kind==="path"&&name.startsWith("path."))return editPath(name,item,a);
}

function editMap(name:Operation,item:Extract<BoardObject,{kind:"mindmap"}>,a:ScriptArgs):BoardObject|undefined{
  const {topicId:id}=a.handle(0).ref;
  if(!id)return;
  switch(name){
    case "branch.layout":return withBranchLayout(item,id,a.str(1)==="inherit"?undefined:a.str(1))??invalid("需要非根主题和有效布局");
    case "map.theme":return withMindStyle(item,item.layout,a.str(1))??invalid("无效配色");
    case "map.skin":{
      const skin=a.str(1);
      if(skin!=="square"&&skin!=="capsule"&&skin!=="rounded")throw new Error("无效节点外形");
      return withMindStyle(item,item.layout,item.theme,{skin});
    }
    case "map.spacing":return withMindStyle(item,item.layout,item.theme,{spacing:a.coord(1),...(a.size>2?{scale:a.coord(2)}:{})})??invalid("间距或缩放超出范围");
    case "topic.align":{
      const align=a.str(1);
      if(!isTextAlign(align))throw new Error("无效的文字对齐方式");
      return withTopicAppearance(item,id,{...item.topics[id].appearance,align})??invalid("主题样式无效");
    }
  }
}

function editPath(name:Operation,item:Extract<BoardObject,{kind:"path"}>,a:ScriptArgs):BoardObject|undefined{
  if(name==="path.close"){
    const closed=flag(a,1);
    if(closed&&item.vertices.length<3)invalid("闭合至少需要三个点");
    if(closed===item.closed)return item;
    const {fill,...open}=withSegmentKind(item,item.vertices.length-1,false);
    return closed?{...item,closed}:{...open,closed};
  }
  const index=a.num(1)-1;
  if(index<0||index>=item.vertices.length-Number(name!=="path.vertex"&&!item.closed))invalid("顶点或段号越界");
  if(name==="path.vertex")return withPathVertex(item,index,{x:a.num(2),y:a.num(3)});
  if(name==="path.curve")return withSegmentKind(item,index,flag(a,2));
  if(name==="path.insert"){
    const fraction=a.size>2?a.coord(2):.5;
    if(!interiorSplit(fraction))invalid("分割比例必须在 0 和 1 之间");
    const result=withInsertedVertex(item,index,fraction);
    if(result===item)invalid("无法拆分该线段");
    return result;
  }
}

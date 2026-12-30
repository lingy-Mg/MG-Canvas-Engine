// Worker-only, data-only projection between JSON Canvas 1.0 and native boards.
// The source file is never a destination. No vault, fetch or script APIs here.
import {contentVersion,isHexPaint,isRecord,objectAnchorPoint,type Anchor,type BoardObject,type Endpoint} from "../core/document.ts";
import {allocateId,isId} from "../core/id.ts";
import {samePoint,type Box} from "../core/geometry.ts";
import {MAX_CARD_TEXT} from "../core/card.ts";
import {AssetVault} from "../features/image-assets.ts";
import {encodeProject} from "../platform/project.ts";
import {readValidatedProjectInput} from "../platform/project-archive.ts";
import {exportGroup,exportReference,fileReference,importGroup,webReference} from "./canvas-references.ts";
import {annotated,objectText,shapeText} from "./canvas-markdown.ts";
import {canvasTopics} from "./canvas-topics.ts";
import {planMedia,type CanvasBundle,type MediaPath} from "./canvas-media.ts";

const maxBytes=8*1024*1024,maxItems=10000;
const sides=["top","right","bottom","left"];
const ports=["north","east","south","west"] as const;
const midpoints=[{x:.5,y:0},{x:1,y:.5},{x:.5,y:1},{x:0,y:.5}];
const colors=["#64748b","#dc4444","#e68a22","#d4ae1b","#30a573","#18a3b8","#9257cb"];

function checkSize(json:string){
  if(json.length>maxBytes||new TextEncoder().encode(json).byteLength>maxBytes)
    throw new Error("JSON Canvas 最大支持 8 MiB。");
}
function checkCount(count:number){
  if(count>maxItems)throw new Error("转换最多支持 10000 个节点和连线。");
}
function rows(value:unknown=[]):Record<string,unknown>[]{
  if(!Array.isArray(value)||!value.every(isRecord))throw new Error("画布的节点或连线列表无效。");
  return value;
}
function text(value:unknown){
  if(typeof value!=="string")throw new Error("缺少有效的文字、文件路径或网址。");
  return value;
}
function integer(value:unknown,positive=false){
  if(typeof value!=="number"||!Number.isSafeInteger(value)||Math.abs(value)>1_000_000||positive&&value<=0)
    throw new Error("节点坐标或尺寸无效，支持范围为正负一百万像素，尺寸必须为正数。");
  return value;
}
function color(value:unknown){
  if(value===undefined)return colors[0];
  if(isHexPaint(value))return colors.includes(value)?value.toUpperCase():value;
  if(typeof value==="string"&&/^[1-6]$/.test(value))return colors[Number(value)];
  throw new Error("节点或连线颜色无效。");
}
function canvasColor(paint:string){
  const index=colors.indexOf(paint);
  if(index>=0)return index?String(index):undefined;
  return isHexPaint(paint)?paint:undefined;
}
function arrow(value:unknown){
  if(value!=="arrow"&&value!=="none")throw new Error("连线箭头无效。");
  return value==="arrow";
}

export async function importCanvas(json:string,title:string):Promise<ArrayBuffer>{
  checkSize(json);
  const canvas:unknown=JSON.parse(json.replace(/^\uFEFF/,""));
  if(!isRecord(canvas))throw new Error("无效的 JSON Canvas。");
  const nodes=rows(canvas.nodes),edges=rows(canvas.edges);
  checkCount(nodes.length+edges.length);
  const ids=new Map<string,string>(),objects:Record<string,BoardObject>=Object.create(null),order:string[]=[];
  function reserve(raw:unknown){
    if(typeof raw!=="string"||!raw.trim()||ids.has(raw))throw new Error("节点或连线 ID 缺失或重复。");
    const id=isId(raw)?raw:allocateId("item");
    ids.set(raw,id);
    order.push(id);
    return id;
  }
  for(const node of nodes){
    const id=reserve(node.id),at={x:integer(node.x),y:integer(node.y)};
    const width=integer(node.width,true),height=integer(node.height,true),stroke=color(node.color);
    if(node.type==="group"){
      objects[id]=importGroup(node,id,{at,rotation:0,width,height},text(node.label??""));
      continue;
    }
    let label:string;
    switch(node.type){
      case "text":label=text(node.text);break;
      case "file":label="[["+fileReference(node.file,node.subpath)+"]]";break;
      case "link":label=webReference(node.url);break;
      default:throw new Error("仅支持文字、文件、网址和分组节点。");
    }
    objects[id]={kind:"shape",shape:"rect",id,at,rotation:0,width,height,label,
      content:{kind:node.type==="text"?"markdown":"sticky",fontSize:16},cornerRadius:5,fill:"#ffffff",stroke};
  }
  function endpoint(raw:unknown,side:unknown):Anchor{
    const objectId=ids.get(text(raw)),index=sides.indexOf(text(side));
    if(!objectId||!objects[objectId]||objects[objectId].kind==="connector"||index<0)
      throw new Error("连线引用的节点不存在或连接方向无效。");
    return objects[objectId].kind==="section"?{kind:"anchor",objectId,relative:midpoints[index]}:
      {kind:"anchor",objectId,portId:ports[index]};
  }
  for(const edge of edges){
    const id=reserve(edge.id),start=arrow(edge.fromEnd??"none"),end=arrow(edge.toEnd??"arrow");
    const from=endpoint(edge.fromNode,edge.fromSide??"right"),to=endpoint(edge.toNode,edge.toSide??"left");
    const a=objectAnchorPoint(objects[from.objectId],from),b=objectAnchorPoint(objects[to.objectId],to);
    // Touching nodes and self-edges can have coincident ports. Keep both
    // bindings with a visible loop instead of producing a zero-length line.
    const loop=a&&b&&samePoint(a,b),waypoints=loop?[
      {x:Math.round(a.x)+32,y:Math.round(a.y)-32},{x:Math.round(a.x)+32,y:Math.round(a.y)+32}]:[];
    objects[id]={id,kind:"connector",routing:loop?"curve":"straight",waypoints,stroke:color(edge.color),label:text(edge.label??""),
      from,to,
      arrow:start?(end?"both":"start"):(end?"end":"none")};
  }
  const doc={schemaVersion:contentVersion(Object.values(objects)),id:allocateId("board"),theme:"paper",assets:{},order,objects};
  return new TextEncoder().encode(encodeProject(doc,new AssetVault(),{title},"editable")).buffer;
}

function projectEndpoint(end:Endpoint,topics:Map<string,Map<string,string>>){
  if(end.kind!=="anchor"||end.along!==undefined)throw new Error("JSON Canvas 要求连线的两端都绑定到节点。");
  const id=end.topicId?topics.get(end.objectId)?.get(end.topicId):end.objectId;
  if(!id)throw new Error("找不到连线对应的脑图主题。");
  if(end.portId)return {id,side:sides[ports.indexOf(end.portId)]};
  const {x,y}=end.relative;
  const distances=[y,1-x,1-y,x];
  return {id,side:sides[distances.indexOf(Math.min(...distances))]};
}

function nodeBox(id:string,box:Box){
  return {id,x:integer(Math.round(box.at.x)),y:integer(Math.round(box.at.y)),
    width:integer(Math.max(1,Math.round(box.width)),true),height:integer(Math.max(1,Math.round(box.height)),true)};
}

function canvasNode(item:Exclude<BoardObject,{kind:"mindmap"|"connector"}>,path:MediaPath){
  if(item.kind==="path"||item.kind==="ink")
    throw new Error("无法转换对象 "+item.id+"（"+item.kind+"）。请保留原画板。");
  const box=nodeBox(item.id,item);
  if(item.kind==="image")return {...box,type:"file",file:path(item.assetId)};
  if(item.kind==="attachment"){
    if(item.reference||item.web)throw new Error("不支持将本机文件引用或网页项目导出为库内文件。");
    return {...box,type:"file",file:path(item.assetId,item.name)};
  }
  if(item.kind==="section")return {...box,...exportGroup(item)};
  if(item.kind==="shape"){
    const reference=item.content?.kind==="sticky"?exportReference(item.label):undefined;
    return {...box,color:canvasColor(item.stroke),...reference??{type:"text",text:shapeText(item,path)}};
  }
  return {...box,type:"text",text:objectText(item)};
}

export async function exportCanvas(data:ArrayBuffer):Promise<string>{
  return (await exportCanvasBundle(data)).json;
}

export async function exportCanvasBundle(data:ArrayBuffer,mediaPrefix?:string):Promise<CanvasBundle>{
  const {document:doc,assets}=await readValidatedProjectInput(new Uint8Array(data));
  checkCount(doc.order.length);
  if(doc.automation||doc.scriptLibrary||doc.componentDefinitions)
    throw new Error("无法转换带有脚本或组件定义的画板。");
  const media=planMedia(assets,mediaPrefix);
  const nodes=[],edges=[],topics=new Map<string,Map<string,string>>();
  let serial=0,count=doc.order.length;
  function nextId(){
    let id:string;
    do{id="mg-topic-"+(++serial);}while(Object.hasOwn(doc.objects,id));
    return id;
  }
  for(const id of doc.order){
    const item=doc.objects[id];
    if(item.interaction)throw new Error("无法转换含交互控件的画板。");
    if(item.kind==="mindmap"){
      const list=Object.values(item.topics);
      count+=2*(list.length-1);
      for(const topic of list)count+=topic.task?.predecessors?.length??0;
      for(const summary of item.summaries??[])count+=1+summary.topicIds.length;
      checkCount(count);
      const tree=canvasTopics(item,nextId,media.path);
      topics.set(id,tree.ids);
      for(const node of tree.nodes)nodes.push({...nodeBox(node.id,node.box),type:"text",text:node.text,color:node.color});
      edges.push(...tree.edges);
    }else if(item.kind!=="connector")nodes.push(canvasNode(item,media.path));
  }
  // A connector may occur earlier in z-order than its destination map.
  for(const id of doc.order){
    const item=doc.objects[id];
    if(item.kind==="connector"){
      const from=projectEndpoint(item.from,topics),to=projectEndpoint(item.to,topics);
      edges.push({id,fromNode:from.id,fromSide:from.side,toNode:to.id,toSide:to.side,label:annotated(item.label,item.note),
        fromEnd:item.arrow==="start"||item.arrow==="both"?"arrow":"none",
        toEnd:item.arrow==="end"||item.arrow==="both"?"arrow":"none",color:canvasColor(item.stroke)});
    }
  }
  for(const node of nodes)if("text" in node&&node.text.length>MAX_CARD_TEXT)
    throw new Error("转换后的卡片 "+node.id+" 文字过长，无法重新导入，请拆分内容。");
  const result=JSON.stringify({nodes,edges},null,2);
  checkSize(result);
  return {json:result,media:media.finish()};
}

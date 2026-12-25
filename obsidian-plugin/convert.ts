// Worker-only, data-only projection between JSON Canvas 1.0 and native boards.
// The source file is never a destination. No vault, fetch or script APIs here.
import {contentVersion,isHexPaint,isRecord,type BoardObject,type Endpoint} from "../core/document.ts";
import {allocateId,isId} from "../core/id.ts";
import {SECTION_MIN} from "../core/section.ts";
import {AssetVault} from "../features/image-assets.ts";
import {encodeProject} from "../platform/project.ts";
import {readValidatedProjectInput} from "../platform/project-archive.ts";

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
  if(isHexPaint(value))return value;
  if(typeof value==="string"&&/^[1-6]$/.test(value))return colors[Number(value)];
  throw new Error("节点或连线颜色无效。");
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
      const title=text(node.label??"");
      objects[id]={kind:"section",id,at,rotation:0,title,description:"",
        width:Math.max(SECTION_MIN.width,width),height:Math.max(SECTION_MIN.height,height),
        color:node.color==="6"?"violet":node.color==="4"?"teal":node.color==="5"?"blue":node.color?"amber":"slate"};
      continue;
    }
    let label:string;
    switch(node.type){
      case "text":label=text(node.text);break;
      case "file":label=text(node.file)+text(node.subpath??"");break;
      case "link":label=text(node.url);break;
      default:throw new Error("仅支持文字、文件、网址和分组节点。");
    }
    objects[id]={kind:"shape",shape:"rect",id,at,rotation:0,width,height,label,
      content:{kind:node.type==="text"?"markdown":"sticky",fontSize:16},cornerRadius:5,fill:"#ffffff",stroke};
  }
  function endpoint(raw:unknown,side:unknown):Endpoint{
    const objectId=ids.get(text(raw)),index=sides.indexOf(text(side));
    if(!objectId||!objects[objectId]||objects[objectId].kind==="connector"||index<0)
      throw new Error("连线引用的节点不存在或连接方向无效。");
    return objects[objectId].kind==="section"?{kind:"anchor",objectId,relative:midpoints[index]}:
      {kind:"anchor",objectId,portId:ports[index]};
  }
  for(const edge of edges){
    const id=reserve(edge.id),start=arrow(edge.fromEnd??"none"),end=arrow(edge.toEnd??"arrow");
    objects[id]={id,kind:"connector",routing:"straight",waypoints:[],stroke:color(edge.color),label:text(edge.label??""),
      from:endpoint(edge.fromNode,edge.fromSide??"right"),to:endpoint(edge.toNode,edge.toSide??"left"),
      arrow:start?(end?"both":"start"):(end?"end":"none")};
  }
  const doc={schemaVersion:contentVersion(Object.values(objects)),id:allocateId("board"),theme:"paper",assets:{},order,objects};
  return new TextEncoder().encode(encodeProject(doc,new AssetVault(),{title},"editable")).buffer;
}

function projectEndpoint(end:Endpoint){
  if(end.kind!=="anchor"||end.topicId||end.along!==undefined)throw new Error("仅支持连接普通节点的连线。");
  if(end.portId)return {id:end.objectId,side:sides[ports.indexOf(end.portId)]};
  const {x,y}=end.relative;
  const distances=[y,1-x,1-y,x];
  return {id:end.objectId,side:sides[distances.indexOf(Math.min(...distances))]};
}

export async function exportCanvas(data:ArrayBuffer):Promise<string>{
  const {document:doc}=await readValidatedProjectInput(new Uint8Array(data));
  checkCount(doc.order.length);
  if(doc.automation||doc.scriptLibrary||doc.componentDefinitions||Object.keys(doc.assets).length)
    throw new Error("无法转换带有脚本、组件定义或内嵌资源的画板。");
  const nodes=[],edges=[];
  for(const id of doc.order){
    const item=doc.objects[id];
    if(item.interaction||item.taskLinks)throw new Error("无法转换含交互控件或任务关联的画板。");
    if(item.kind==="connector"){
      const from=projectEndpoint(item.from),to=projectEndpoint(item.to);
      edges.push({id,fromNode:from.id,fromSide:from.side,toNode:to.id,toSide:to.side,label:item.label,
        fromEnd:item.arrow==="start"||item.arrow==="both"?"arrow":"none",
        toEnd:item.arrow==="end"||item.arrow==="both"?"arrow":"none",color:isHexPaint(item.stroke)?item.stroke:undefined});
      continue;
    }
    if(item.kind!=="text"&&item.kind!=="shape"&&item.kind!=="section")
      throw new Error("仅支持文字、图形、区域框和普通连线，无法转换对象 "+id+"（"+item.kind+"）。");
    const box={id,x:integer(Math.round(item.at.x)),y:integer(Math.round(item.at.y)),
      width:integer(Math.max(1,Math.round(item.width)),true),height:integer(Math.max(1,Math.round(item.height)),true)};
    if(item.kind==="section")nodes.push({...box,type:"group",label:item.title});
    else nodes.push({...box,type:"text",text:item.kind==="text"?item.text:item.label,
      color:item.kind==="shape"&&isHexPaint(item.stroke)?item.stroke:undefined});
  }
  const result=JSON.stringify({nodes,edges},null,2);
  checkSize(result);
  return result;
}

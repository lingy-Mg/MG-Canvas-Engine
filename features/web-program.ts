import {isRecord} from "../core/document.ts";

export type WebStatus={ready:boolean;url:string;canGoBack:boolean};
export type WebAction={id:string}&(
  |{action:"send";name:string;data:unknown}
  |{action:"navigate";url:string}
  |{action:"reload"|"home"|"back"}
);
export type WebEvent={type:"load"|"message"|"click"|"change";name:string;data:unknown;value:unknown;url:string};
export type WebContext={
  status:(id:string)=>WebStatus|undefined;
  event?:WebEvent;
};

const validName=(name:unknown):name is string=>typeof name==="string"&&name.length<=128&&!!name.trim()&&!/[\u0000-\u001f\u007f]/.test(name);
// Ports carry bounded JSON only. Neither a guest nor a VM can supply host
// references, scripts to evaluate or an object ID to impersonate on receipt.
function bounded(value:unknown,depth=0):boolean{
  if(depth>16)return false;
  if(typeof value==="number")return Number.isFinite(value);
  if(value===null||typeof value==="boolean"||typeof value==="string")return true;
  return (Array.isArray(value)||isRecord(value))&&Object.values(value).every(v=>bounded(v,depth+1));
}
export function webEvent(packet:unknown,url:string):WebEvent|undefined{
  if(typeof packet!=="string"||packet.length>65536)return;
  let value:unknown;
  try{value=JSON.parse(packet);}catch{return;}
  if(!isRecord(value)||!validName(value.name)||!bounded(value.data))return;
  const {type,name,data}=value;
  if(type!=="message"&&type!=="click"&&type!=="change")return;
  return {type,name,data,value:data,url};
}

export function webActions(input:unknown,check:(id:string)=>void):WebAction[]{
  if(!Array.isArray(input)||input.length>32)throw Error("一次最多执行 32 个网页操作");
  const moving=new Set<string>();
  return input.map(row=>{
    if(!isRecord(row)||typeof row.id!=="string")throw Error("网页操作无效");
    const {id,action}=row;
    check(id);
    if(moving.has(id))throw Error("请等待网页加载后再操作");
    if(action==="send"&&validName(row.name)&&bounded(row.data)){
      const packet={name:row.name,data:row.data};
      if(JSON.stringify(packet).length>65536)throw Error("网页消息过大");
      return {id,action,...packet};
    }
    moving.add(id);
    if(action==="navigate"&&typeof row.url==="string"&&row.url.length<=8192&&row.url.trim())return {id,action,url:row.url};
    if(action==="reload"||action==="back"||action==="home")return {id,action};
    throw Error("网页操作或消息格式无效");
  });
}

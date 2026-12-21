import type {BoardDocument} from "../core/document.ts";
import type {Interaction} from "../core/interactions.ts";
import {app,entry,independentInteraction} from "./app-members.ts";
import {moduleLinks} from "./interaction-linker.ts";
import {tokenize,timelineHeader} from "./interaction-source.ts";
import {appUpdatePatches} from "./app-compatibility.ts";
import {withAppParameters} from "./app-package.ts";

type Available=(id:string)=>boolean;
type Args=Record<string,unknown>;
type Handler={event:string;line:number;start:number;end:number;from:number;to:number};
type Destination={id:string;event:string;line:number};

/** Parse only structure, never execute a script to discover which control owns
 * an event. Offsets are in the original source, so comments and whitespace in
 * every other block survive an edit byte for byte. */
function sections(c:Interaction){
  const source=c.script!,tokens=tokenize(source);
  const header=timelineHeader(tokens,name=>Object.hasOwn(c.aliases??{},name));
  const events:Handler[]=[],state:string[]=[],functions:string[]=[],actions:string[]=[];
  let depth=0,active:Handler|undefined,render=source.length;
  for(let i=header?.end??0;i<tokens.length;i++){
    const t=tokens[i],name=tokens[i+1]?.s;
    if(t.s==="{"){depth++;continue;}
    if(t.s==="}"){
      if(--depth<0)throw new Error("事件块括号不匹配");
      if(!depth&&active){
        active.end=t.offset;active.to=t.offset+1;events.push(active);active=undefined;
      }
      continue;
    }
    if(depth||tokens[i-1]?.s===".")continue;
    if(t.s==="on"&&tokens[i+2]?.s==="{"){
      active={event:name,line:t.line,start:tokens[i+2].offset+1,end:0,from:t.offset,to:0};
    }else if(t.s==="state"&&tokens[i+2]?.s==="=")state.push(name);
    else if(t.s==="action"&&tokens[i+2]?.s==="(")actions.push(name);
    else if(t.s==="fn"&&tokens[i+2]?.s==="(")functions.push(name);
    else if((t.s==="frame"&&name==="."||t.s==="if"||t.s==="let")&&render===source.length)render=t.offset;
  }
  if(depth||active)throw new Error("事件块缺少右括号");
  return {source,events,state,functions,actions,render,clock:header?.timeline};
}

const index=new WeakMap<BoardDocument,Map<string,string[]>>();
function candidates(doc:BoardDocument){
  let rows=index.get(doc);
  if(rows)return rows;
  rows=new Map();
  for(const owner of doc.order){
    const c=doc.objects[owner].interaction;
    if(!app(c))continue;
    for(const ref of Object.values(c?.aliases??{})){
      if(ref.lost)continue;
      if(!rows.has(ref.id))rows.set(ref.id,[]);
      rows.get(ref.id)!.push(owner);
    }
  }
  if(Object.isFrozen(doc))index.set(doc,rows);
  return rows;
}
export function eventOwners(doc:BoardDocument,id:string,available:Available):Destination[]{
  const result:Destination[]=[];
  if(!available(id))return result;
  for(const owner of new Set(candidates(doc).get(id))){
    if(owner===id||!available(owner))continue;
    try{
      const c=independentInteraction(doc,owner,available);
      const {events,clock}=sections(c);
      const slots=new Set([clock?.reset,clock?.seek,clock?.loop,clock?.rate]);
      for(const {event,line} of events){
        const alias=event==="reset"?clock?.reset:event==="press"?undefined:event;
        if(alias&&c.aliases?.[alias]?.id===id&&!c.aliases[alias].lost){
          result.push({id:owner,event,line});slots.delete(alias);
        }
      }
      for(const name of slots)if(name&&c.aliases?.[name]?.id===id&&!c.aliases[name].lost)
        result.push({id:owner,event:name,line:1});
    }catch{/* An invalid program must not hide other available routes. */}
  }
  return result;
}

export function inspectProgram(doc:BoardDocument,id:string,args:Args,available:Available){
  const current=doc.objects[id]?.interaction;
  if(!available(id)||!current)throw new Error("请选择可用的交互组件");
  if(args.includeSource!==undefined&&typeof args.includeSource!=="boolean")throw new Error("includeSource 必须为布尔值");
  if(args.event!==undefined&&typeof args.event!=="string")throw new Error("请提供有效的事件名");
  const owners=eventOwners(doc,id,available);
  if(!app(current))return {id,owners,kind:current.kind,...(args.includeSource?{source:current.script??""}:{})};
  const local=independentInteraction(doc,id,available);
  const {events,state,functions,actions,source,clock}=sections(local);
  const links=moduleLinks(local);
  return {id,owners,definition:current.definition,legacy:!!moduleLinks(current).instance,
    parameters:local.parameters??{},...(local.parameterLabels?{labels:local.parameterLabels}:{}),state,functions,actions,libraries:links.libraries??[],clock,
    events:events.map(({event,line,start,end})=>{
      const alias=event==="reset"?clock?.reset:event,ref=alias&&local.aliases?.[alias];
      return {event,line,target:event==="press"?id:ref&&!ref.lost&&available(ref.id)?ref.id:undefined,
        ...(args.event===event?{body:source.slice(start,end).trim()}:{})};
    }),...(args.includeSource?{source}:{})};
}

export function editProgram(doc:BoardDocument,id:string,args:Args,available:Available){
  const c=entry(doc,id,available).interaction;
  if(args.op==="setParameters"){
    if(!args.parameters)throw new Error("请提供 parameters");
    return appUpdatePatches(doc,id,withAppParameters(doc,id,args.parameters,available),available);
  }
  const {event,body}=args;
  if(typeof event!=="string"||!/^[A-Za-z][A-Za-z0-9_]{0,47}$/.test(event)||typeof body!=="string")
    throw new Error("请提供事件名和事件正文");
  const local=independentInteraction(doc,id,available),{events,source,render}=sections(local);
  const old=events.find(h=>h.event===event);
  if(old&&body.trim()&&body.trim()===source.slice(old.start,old.end).trim())return [];
  if(!old&&!body.trim())throw new Error("没有对应事件 · "+event);
  // Closing the supplied block early must never let a caller edit another event.
  let level=0;
  for(const token of tokenize(body)){
    if(token.s==="{")level++;
    if(token.s==="}"&&--level<0)throw new Error("事件正文不能跨越事件边界");
  }
  if(level)throw new Error("事件正文括号不匹配");
  const block="on "+event+" {\n"+body.trim()+"\n}";
  const start=old?.from??render;
  let end=old?.to??render;
  if(old&&!body.trim()&&source[end]===";")end++;
  const script=source.slice(0,start)+(body.trim()?block+(old?"":"\n"):"")+source.slice(end);
  if(!app({...c,script}))throw new Error("无效的应用脚本");
  return appUpdatePatches(doc,id,{...local,script},available);
}

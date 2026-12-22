import {tr} from "./i18n.ts";
import {address} from "../core/binding-keys.ts";
import {parameterLabel} from "../features/interaction-values.ts";
import type {BoardDocument} from "../core/document.ts";
import type {Interaction} from "../core/interactions.ts";
import type {Program} from "../features/interaction-script.ts";
import {runtimeText,runtimeValue,type AppEvent,type AppState,type StateChange} from "../features/interaction-runtime.ts";
import {programOrigin} from "../features/interaction-modules.ts";

type Position={line:number;sourceId?:string;library?:string};
type Target={id:string;field:string;alias:string;row?:number;col?:number;topicId?:string;jump?:Position};
type Issue={message:string;reason:string;jump?:Position};
type Entry={
  time:number;at:number;sourceId:string;source:string;event:string;state:AppState;
  input?:AppEvent["input"];changed:string[];changes:(StateChange&Position)[];saved:Target[];
  failure?:Issue;truncated?:boolean;size:number;
};
export type History=readonly Entry[];
type Details={
  doc:BoardDocument;config:Interaction;program:Program;time:number;
  sourceId:string;event:string;state:AppState;receipt?:AppEvent;
  error?:unknown;reason?:string;input?:AppEvent["input"];
};

function where(program:Program,line:number):Position{
  const origin=programOrigin(program,line);
  return {line:origin.line,...(origin.id&&{sourceId:origin.id}),...(origin.library&&{library:origin.library})};
}
function problem(program:Program,error:unknown,reason:string):Issue{
  const message=runtimeText(error instanceof Error?error.message:String(error),320);
  const origin=(error as {scriptOrigin?:{id?:string;line:number;library?:string}})?.scriptOrigin;
  const number=Number(message.match(/第\s*(\d+)\s*行/)?.[1]);
  const jump=origin?{line:origin.line,sourceId:origin.id,library:origin.library}:
    number&&!program.dependencies?.length&&!program.libraries?.length?where(program,number):undefined;
  return {message,reason,jump};
}

/** Only compact state snapshots, never document, frame or callback references.
 * Selecting an entry is a read-only local inspection, not a replay. */
export function appendHistory(rows:History,d:Details):History{
  const {doc,config,program,receipt,sourceId,event}=d,item=doc.objects[sourceId];
  const source=runtimeText(item?.kind==="shape"&&parameterLabel(item.label,item.interaction)||sourceId,64);
  const state=Object.fromEntries(Object.entries(d.state).map(([k,v])=>[k,runtimeValue(v)]));
  const changes=(receipt?.assignments??receipt?.changes??[]).map(change=>({
    name:change.name,from:runtimeValue(change.from),to:runtimeValue(change.to),...where(program,change.line)
  }));
  const saved:Target[]=[];
  for(const [i,{alias,field}] of (receipt?.writes??[]).slice(0,16).entries()){
    const ref=config.aliases?.[alias];
    if(!ref)continue;
    const target=doc.objects[ref.id],line=receipt?.saveLines?.[i];
    const position=target?.kind==="table"&&ref.row!==undefined?address(target,ref):undefined;
    saved.push({id:ref.id,alias,field,...position,...(ref.topicId&&{topicId:ref.topicId}),...(line&&{jump:where(program,line)})});
  }
  const entry:Entry={
    event,sourceId,source,time:d.time,at:Date.now(),state,changes,saved,size:0,
    input:receipt?.input??d.input,changed:receipt?.changes.map(r=>r.name)??[],
    failure:d.error===undefined?undefined:problem(program,d.error,d.reason??tr("事件失败")),
    truncated:receipt?.truncated||(receipt?.writes.length??0)>saved.length
  };
  // 20 entries or 64 KiB in UTF-8 per app, whichever comes first.
  entry.size=new TextEncoder().encode(JSON.stringify(entry)).length+8;
  if(entry.size>65536)return rows;
  let total=entry.size,start=rows.length;
  while(start>0&&rows.length-start<19&&(total+=rows[start-1].size)<=65536)start--;
  return [...rows.slice(start),entry];
}

/** No input, old/new state, raw error text or write values leave the inspector. */
export function traceMetadata(rows:History){
  return rows.slice(-8).map(({event,sourceId,source,time,changed,changes,saved,failure})=>({
    event,sourceId,source,time:Number(time.toFixed(3)),changed,
    ...(changes.length&&{changes:changes.slice(0,8).map(({name,line,sourceId,library})=>({name,line,sourceId,...(library&&{library})}))}),
    ...(saved.length&&{saved:saved.slice(0,8).map(({alias,jump,...target})=>target)}),
    ...(failure&&{failure:{reason:failure.reason,line:failure.jump?.line,sourceId:failure.jump?.sourceId,library:failure.jump?.library}})
  }));
}

import {tr} from "./i18n.ts";
import type {Interaction} from "../core/interactions.ts";
import type {Inputs,Intent,Program,ScriptLink} from "../features/interaction-script.ts";
import {resolveAppSource} from "../features/interaction-modules.ts";
import type {Lookup} from "../features/interaction-values.ts";
import {bindingsOf,contextFor,resolveWrites,activateProgram,scalar} from "../features/interaction-programs.ts";
import type {Write} from "../features/interaction-edits.ts";
export {scriptInputs} from "../features/interaction-programs.ts";
declare const __INTERACTION_WORKER__:string;

type Job={source:string;inputs:Inputs;extended?:boolean;link?:ScriptLink};
async function request(payload:{programs:Job[]}|Job&{checkOnly:boolean},signal:AbortSignal){
  signal.throwIfAborted();
  const url=URL.createObjectURL(new Blob([__INTERACTION_WORKER__],{type:"text/javascript"}));
  let worker:Worker|undefined,timer:number|undefined,abort:(()=>void)|undefined;
  try{
    worker=new Worker(url);
    return await new Promise<{intents:Intent[];plans:Program[]}>((resolve,reject)=>{
      abort=()=>reject(new Error(tr("脚本已取消")));
      signal.addEventListener("abort",abort,{once:true});
      timer=window.setTimeout(()=>reject(new Error(tr("脚本运行超时"))),1000);
      worker!.onmessage=({data})=>{
        if(data.error)reject(Object.assign(new Error(data.error),{scriptOrigin:data.scriptOrigin}));
        else resolve(data);
      };
      worker!.onerror=()=>reject(new Error(tr("脚本工作线程不可用")));
      worker!.postMessage(payload);
    });
  }finally{
    if(abort)signal.removeEventListener("abort",abort);
    worker?.terminate();window.clearTimeout(timer);URL.revokeObjectURL(url);
  }
}
// Cache only the program and the names of readable fields. The WeakMap releases
// a program with its configuration. Runtime values always come from a new snapshot.
const compiled=new WeakMap<Interaction,{shape:string;program:Program}>();
export async function compileExtended(c:Interaction,get:Lookup,signal:AbortSignal,available?:(id:string)=>boolean){
  if(!c.script?.trim())throw new Error(tr("请先填写脚本"));
  signal.throwIfAborted();
  const {source,dependencies,origins,providers,libraries}=resolveAppSource(c,get,available);
  const link=dependencies.length||libraries?.length?{dependencies,origins,providers,libraries}:undefined;
  const inputs=contextFor(c,get);
  for(const row of Object.values(inputs))for(const key of Object.keys(row))row[key]=null;
  signal.throwIfAborted();
  // Even if the instance itself is unchanged, one of its source buttons may
  // have been edited, replaced or locked. Never return the old plan in that case.
  const shape=JSON.stringify([inputs,source,link]),saved=compiled.get(c);
  if(saved?.shape===shape)return saved.program;
  const {plans}=await request({programs:[{source,inputs,extended:true,link}]},signal);
  compiled.set(c,{shape,program:plans[0]});
  return plans[0];
}
export async function evaluateScript(c:Interaction,get:Lookup,available:(id:string)=>boolean,signal:AbortSignal,checkOnly=false):Promise<Write[]>{
  if(!c.script?.trim())throw new Error(tr("请先填写脚本"));
  const bindings=bindingsOf(c);
  if(Object.values(bindings).some(r=>r.lost||!available(r.id)))throw new Error(tr("脚本目标失效、隐藏或已锁定"));
  const inputs=contextFor(c,get);
  if(c.trigger&&!checkOnly){
    const f=c.field??"text",v=scalar(f,inputs.target?.[f]?.toString()??"");
    inputs.event={field:f,old:v,value:typeof v==="boolean"?!v:v};
  }
  const {intents}=await request({source:c.script,inputs,checkOnly},signal);
  return resolveWrites(intents,bindings,inputs);
}

/** Compilation only needs field names. Don't ship every referenced value into a batch worker. */
export async function authorizeScripts(items:[string,Interaction][],get:Lookup,signal:AbortSignal){
  const jobs:Job[]=[],indices=new Map<string,number>();
  const slots=items.map(([,c])=>{
    const inputs=contextFor(c,get);
    for(const row of Object.values(inputs))for(const key of Object.keys(row))row[key]=null;
    const source=c.script!,extended=c.version===2,key=JSON.stringify([source,inputs,extended]);
    if(!indices.has(key)){indices.set(key,jobs.length);jobs.push({source,inputs,extended});}
    return indices.get(key)!;
  });
  const {plans}=await request({programs:jobs},signal);
  if(!Array.isArray(plans)||plans.length!==jobs.length)throw new Error(tr("自动脚本编译结果不完整"));
  return new Map(items.map(([id,c],i)=>[id,activateProgram(c,plans[slots[i]])]));
}

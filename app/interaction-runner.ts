import {fields} from "../core/interactions.ts";
import type {Interaction,Reference} from "../core/interactions.ts";
import type {Inputs,Intent} from "../features/interaction-script.ts";
import type {Lookup} from "../features/interaction-values.ts";
import type {Write} from "../features/interaction-edits.ts";
import {readField} from "../features/interaction-values.ts";

declare const __INTERACTION_WORKER__:string;

/** Only aliases explicitly chosen in the editor cross the worker boundary. */
export function scriptInputs(get:Lookup,bindings:Record<string,Reference>):Inputs{
  const inputs:Inputs=Object.create(null);
  let size=0;
  for(const [name,ref] of Object.entries(bindings)){
    const row:Inputs[string]=inputs[name]=Object.create(null);
    for(const field of fields){
      const value=readField(get,ref,field);
      if(value===undefined)continue;
      if((size+=value.length)>128000)throw new Error("脚本输入过大，请减少引用");
      row[field]=field==="completed"?value==="true":field==="progress"||field==="duration"?value?Number(value):null:value;
      if(field==="count")[row.doneCount,row.leafCount]=value.split("/").map(Number);
    }
    if(!Object.keys(row).length)throw new Error("目标已失效 · "+name);
  }
  return inputs;
}
export async function evaluateScript(c:Interaction,get:Lookup,available:(id:string)=>boolean,signal:AbortSignal,checkOnly=false):Promise<Write[]>{
  if(!c.script?.trim())throw new Error("请先填写脚本");
  const bindings={...c.aliases,...(c.target?{target:c.target}:{})} as Record<string,Reference>;
  if(Object.values(bindings).some(r=>r.lost||!available(r.id)))throw new Error("脚本目标失效、隐藏或已锁定");
  const inputs=scriptInputs(get,bindings);
  signal.throwIfAborted();
  const url=URL.createObjectURL(new Blob([__INTERACTION_WORKER__],{type:"text/javascript"}));
  let worker:Worker|undefined,timer:number|undefined;
  const stop=()=>worker?.terminate();
  try{
    worker=new Worker(url);
    const items=await new Promise<Intent[]>((resolve,reject)=>{
      const abort=()=>{stop();reject(new Error("脚本已取消"));};
      signal.addEventListener("abort",abort,{once:true});
      const cleanup=()=>signal.removeEventListener("abort",abort);
      timer=window.setTimeout(()=>{cleanup();reject(new Error("脚本运行超时"));},1000);
      worker!.onmessage=({data})=>{cleanup();if(data.error)reject(new Error(data.error));else resolve(data.intents);};
      worker!.onerror=()=>{cleanup();reject(new Error("脚本工作线程不可用"));};
      worker!.postMessage({source:c.script,inputs,checkOnly});
    });
    if(!Array.isArray(items)||items.length>64)throw new Error("脚本返回数量无效");
    return items.map(({alias,field,value})=>{
      if(!Object.hasOwn(bindings,alias)||!fields.includes(field)||!Object.hasOwn(inputs[alias],field)||
        typeof value!=="string"||value.length>12000)throw new Error("脚本写入未授权");
      return {target:bindings[alias],field,value};
    });
  }finally{
    stop();window.clearTimeout(timer);URL.revokeObjectURL(url);
  }
}

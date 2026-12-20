import {validInteraction} from "../core/interactions.ts";
import type {Interaction,Reference} from "../core/interactions.ts";
import {renameScriptReference} from "./interaction-script.ts";
import {rebind} from "./interaction-commands.ts";
import {referenceKey} from "./interaction-dependencies.ts";

export function renameAlias(c:Interaction,from:string,to:string):Interaction{
  if(!Object.hasOwn(c.aliases??{},from)||Object.hasOwn(c.aliases??{},to)||from==="gate"||to==="gate"||
    ["if","else","let","true","false","null"].includes(to))throw new Error("引用缺失、名称已占用或为保留词");
  const aliases=Object.fromEntries(Object.entries(c.aliases!).map(([k,r])=>[k===from?to:k,r]));
  const settings={...c.settings};
  if(settings.branches)settings.branches=settings.branches.map(k=>k===from?to:k);
  if(settings.format)settings.format=settings.format.replaceAll("{"+from+".","{"+to+".");
  const next:Interaction={...c,aliases,...(c.settings?{settings}:{}),
    ...(c.script?{script:renameScriptReference(c.script,from,to)}:{}),
    ...(c.effects?{effects:c.effects.map(action=>action.conditions?{...action,conditions:action.conditions.map(test=>({...test,
      ...(test.alias===from?{alias:to}:{}),...(test.other===from?{other:to}:{})}))}:action)}:{})};
  if(!validInteraction(next))throw new Error("请使用字母开头的英文引用名称，最多 48 个字符");
  return next;
}

export function repairSlots(c:Interaction){
  const refs=new Map<string,Reference>();
  if(c.target)refs.set("primary",c.target);
  if(c.task?.after)refs.set("after",c.task.after);
  for(const [name,r] of Object.entries(c.aliases??{}))refs.set("alias."+name,r);
  for(const [i,a] of (c.effects??[]).entries())refs.set("action."+(a.slot??i),a.target);
  return refs;
}
export function repairReference(c:Interaction,slot:string,dest:Reference){
  if(!slot.startsWith("lost."))return rebind(c,slot,dest);
  let value=c;
  for(const [key,r] of repairSlots(c))if(r.lost&&"lost."+referenceKey(r)===slot)value=rebind(value,key,dest);
  if(value===c)throw new Error("没有匹配的失效引用");
  return value;
}

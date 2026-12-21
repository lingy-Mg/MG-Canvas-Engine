import {assertDocument,type BoardDocument,type BoardObject} from "../core/document.ts";
import type {Patch} from "../core/history.ts";
import {app,codeSlots,independentInteraction} from "./app-members.ts";
import {validateApp} from "./app-package.ts";

const index=new WeakMap<BoardDocument,string[]>();

/** Reading the upgrade count must not compile programs or inspect data values.
 * Explicit library imports are already independent of canvas objects. */
export function legacyIds(doc:BoardDocument):string[]{
  const cached=index.get(doc);
  if(cached)return cached.slice();
  const ids=doc.order.filter(id=>{
    const c=doc.objects[id].interaction;
    if(!c||!app(c))return false;
    try{return codeSlots(c).size>0;}
    catch{
      // Keep a malformed old header visible for diagnosis. The actual upgrade
      // will reject it without changing any of the other applications.
      return /^(?:\s|\/\/[^\n]*\n)*(?:instance\b|app\s*\([^)]*\)\s*;?\s*use\b)/.test(c.script!);
    }
  });
  if(Object.isFrozen(doc))index.set(doc,ids.slice());
  return ids;
}

/** Explicit, whole-board migration. Resolve every old link on the same source
 * revision so order cannot affect inherited parameters or transitive exports.
 * Only the caller can commit this single undoable transaction. */
export function upgradeLegacyPrograms(doc:BoardDocument,available:(id:string)=>boolean):Patch[]{
  const ids=legacyIds(doc);
  if(!ids.length)return [];
  const locked=new Set(doc.layerLocks?.ids);
  const usable=(id:string)=>Object.hasOwn(doc.objects,id)&&!locked.has(id)&&available(id);
  const objects:Record<string,BoardObject>={...doc.objects},patches:Patch[]=[];
  for(const id of ids){
    if(!usable(id))throw new Error("旧版组件已锁定、隐藏或不可用，请先恢复编辑");
    try{
      const interaction=independentInteraction(doc,id,usable);
      for(const [name,ref] of Object.entries(interaction.aliases??{}))
        if(ref.lost||!usable(ref.id))throw new Error("数据引用失效、锁定或隐藏 · "+name);
      const item=doc.objects[id];
      if(item.kind==="shape")for(const match of item.label.matchAll(/\{param\.([a-zA-Z]\w{0,47})\}/g))
        if(!Object.hasOwn(interaction.parameters??{},match[1]))throw new Error("标题参数缺失 · "+match[1]);
      const value={...item,interaction};
      objects[id]=value;
      patches.push({op:"putObject",value});
    }catch(error){throw new Error(id+" · "+(error as Error).message);}
  }
  const proposed={...doc,objects};
  assertDocument(proposed);
  for(const id of ids){
    // First-frame validation cannot dispatch a button, persist data or play a clock.
    try{validateApp(proposed,objects[id].interaction!,usable);}
    catch(error){throw new Error(id+" · "+(error as Error).message);}
  }
  return patches;
}

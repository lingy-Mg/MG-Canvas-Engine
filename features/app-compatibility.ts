import type {BoardDocument,BoardObject} from "../core/document.ts";
import {validInteraction,type Interaction} from "../core/interactions.ts";
import {prepareTimeline,timelineScript} from "./interaction-animation.ts";
import {lookup} from "./interaction-edits.ts";
import {compileComponentScript,moduleLinks} from "./interaction-modules.ts";
import {contextFor} from "./interaction-programs.ts";
import {appDependents} from "./app-dependencies.ts";
import type {Program} from "./interaction-script.ts";

type Available=(id:string)=>boolean;
type Put={op:"putObject";value:BoardObject};
type Member={
  id:string;sourceId?:string;missing:string[];extra:string[];incompatible:string[];issues:string[];
};
export type CompatibilityReport={valid:boolean;repairable:boolean;issues:string[];members:Member[]};
const app=(c?:Interaction):c is Interaction=>!!c&&!!timelineScript(c)&&
  /^(?:\s|\/\/[^\n]*\n)*(?:app|instance)\b/.test(c.script!);
const message=(err:unknown)=>err instanceof Error?err.message:String(err);
const kind=(v:unknown)=>typeof v==="boolean"?"开关":typeof v==="number"?"数字":"文字";
const member=(id:string):Member=>({id,missing:[],extra:[],incompatible:[],issues:[]});

/** Only instance() inherits the owner's parameter contract. A use module
 * always runs against the caller's own parameters and local references. */
function complete(doc:BoardDocument,c:Interaction,available:Available,row:Member,previous?:Interaction,keepTypes=false):Interaction{
  if(!app(c))return c;
  const slot=moduleLinks(c).instance;
  if(!slot)return c;
  const ref=c.aliases?.[slot];
  if(!ref||ref.lost||!available(ref.id))throw new Error("原件来源失效、隐藏或被锁定 · "+slot);
  const source=doc.objects[ref.id]?.interaction;
  if(!app(source))throw new Error("原件来源需要 app 脚本 · "+slot);
  row.sourceId=ref.id;
  const defaults=source.parameters??{};
  const local={...previous?.parameters,...c.parameters};
  for(const [name,value] of Object.entries(defaults)){
    if(!Object.hasOwn(local,name))row.missing.push(name);
    else if(typeof local[name]!==typeof value)row.incompatible.push(name);
  }
  row.extra=Object.keys(local).filter(key=>!Object.hasOwn(defaults,key));
  if(row.incompatible.length&&!keepTypes)throw new Error("副本参数类型不符 · "+row.incompatible.map(key=>
    key+" 需要"+kind(defaults[key])+"，当前为"+kind(local[key])).join("、")+"。请在副本「开发工作台 → 组件与参数 → 检查参数与关联脚本」修复类型，或转为独立脚本");
  if(!row.missing.length&&Object.keys(local).length===Object.keys(c.parameters??{}).length)return c;
  const next={...c,parameters:{...defaults,...local}};
  if(!validInteraction(next)){
    if(keepTypes)return c;
    throw new Error("补齐后超过参数上限，已保留本地参数。请先精简或转为独立脚本");
  }
  return next;
}

/** Normalise a candidate before worker compilation so new linked instances
 * see the same default values as copies made with the package tools. */
export function completeAppParameters(doc:BoardDocument,c:Interaction,available:Available,previous?:Interaction){
  return complete(doc,c,available,member(""),previous);
}

/** Detachment no longer has to match the original's types. The caller still
 * has to compile the resulting independent code and validate its first frame. */
export function parametersForDetach(doc:BoardDocument,c:Interaction,available:Available){
  const row=member("");
  const interaction=complete(doc,c,available,row,undefined,true);
  return {interaction,incompatible:row.incompatible};
}

function inspect(doc:BoardDocument,ids:readonly string[],available:Available){
  const rows:Member[]=[],issues:string[]=[],patches:Put[]=[];
  let blocked=false;
  let draft:Record<string,BoardObject>|undefined;
  for(const key of ids){
    if(!available(key)){
      if(!blocked)issues.push("存在已锁定、隐藏或不可用的关联应用，请先恢复可编辑状态");
      blocked=true;continue;
    }
    const item=doc.objects[key],row=member(key),c=item?.interaction;
    rows.push(row);
    try{
      if(!app(c))throw new Error("需要独立的 app 或 instance 应用按钮");
      const next=complete(doc,c,available,row);
      if(next!==c){
        const value={...item,interaction:next};
        (draft??={...doc.objects})[key]=value;patches.push({op:"putObject",value});
      }
    }catch(err){row.issues.push(message(err));}
  }
  // Compile against one projected document. Do not dispatch on press, on reset
  // or input handlers. No save, timer or automatic action can run in this pass.
  const proposed=draft?{...doc,objects:draft}:doc,get=lookup(proposed);
  const plans=new Map<string,Program>();
  for(const row of rows){
    const item=proposed.objects[row.id],c=item?.interaction;
    if(!row.issues.length&&c)try{
      if(item.kind==="shape")for(const match of item.label.matchAll(/\{param\.([a-zA-Z]\w{0,47})\}/g))
        if(!Object.hasOwn(c.parameters??{},match[1]))throw new Error("标题引用了不存在的参数 · "+match[1]);
      const inputs=contextFor(c,get);
      // Linked copies of one provider often have exactly the same interface.
      // Cache only a compiled plan for this pass. Each prepareTimeline below
      // rechecks links, permissions, actual values and the local first frame.
      const key=row.sourceId&&rows.length>1?JSON.stringify([row.sourceId,moduleLinks(c).instance,
        Object.entries(inputs).map(([name,fields])=>[name,Object.keys(fields)])]):undefined;
      let program=key?plans.get(key):undefined;
      if(!program){
        program=compileComponentScript(c,inputs,get,available);
        if(key&&plans.size<64)plans.set(key,program);
      }
      if(!program.app)throw new Error("引用来源需要 app 脚本");
      prepareTimeline(proposed,c,program,available).sample(0);
    }catch(err){row.issues.push(message(err));}
    for(const issue of row.issues)issues.push(row.id+" · "+issue);
  }
  const unsafe=issues.length>0;
  const details=rows.filter(r=>r.missing.length).map(r=>r.id+" · 缺少参数 "+r.missing.join("、"));
  const report:CompatibilityReport={
    valid:!unsafe&&!details.length,repairable:!unsafe&&patches.length>0,
    issues:[...issues,...details],members:rows
  };
  return {report,patches};
}

function ensure(result:ReturnType<typeof inspect>){
  const {report,patches}=result;
  if(!report.valid&&!report.repairable)throw new Error(report.issues.slice(0,3).join("；"));
  return patches;
}

/** Check a publication with one dependency walk and one shared compile cache. */
export function verifyPlacements(before:BoardDocument,after:BoardDocument,ids:string[],available:Available){
  if(!ids.length)return;
  const {report}=inspect(after,appDependents(before,ids),available);
  if(!report.valid)throw new Error(report.issues.slice(0,3).join("；"));
}

export function compatibilityReport(doc:BoardDocument,id:string,available:Available):CompatibilityReport{
  return inspect(doc,appDependents(doc,id),available).report;
}
export function syncAppParameters(doc:BoardDocument,id:string,available:Available):Put[]{
  return ensure(inspect(doc,appDependents(doc,id),available));
}

/** The caller commits all returned patches as one transaction, including any
 * newly declared defaults. Removing a declaration never removes local values. */
export function appUpdatePatches(doc:BoardDocument,id:string,next:Interaction,available:Available):Put[]{
  const item=doc.objects[id],before=item?.interaction;
  if(!item||!available(id))throw new Error("组件已删除、锁定或隐藏");
  // Ordinary script edits are local. Only updateComponent may publish to a definition.
  if(before?.definition&&(!next.definition||before.script!==next.script)){
    const {definition:_,...independent}=next;
    const labels=doc.componentDefinitions?.[before.definition]?.labels;
    next=independent;
    if(labels&&independent.parameters){
      const entries=Object.entries(labels).filter(([key])=>Object.hasOwn(independent.parameters!,key));
      if(entries.length)next={...independent,parameterLabels:Object.fromEntries(entries)};
    }
  }
  if(!validInteraction(next))throw new Error("组件配置无效");
  const value={...item,interaction:completeAppParameters(doc,next,available,before)};
  const own:Put={op:"putObject",value};
  if(!app(before)&&!app(next))return [own];
  const sameKeys=before&&Object.keys(before.parameters??{}).length===Object.keys(next.parameters??{}).length&&
    Object.keys(before.parameters??{}).every(key=>typeof before.parameters![key]===typeof next.parameters?.[key]);
  const local=sameKeys&&before?.script===next.script&&before?.aliases===next.aliases&&before?.disabled===next.disabled&&
    before?.settings===next.settings;
  const ids=local?[id]:appDependents(doc,id);
  if(!app(next)){
    if(ids.length>1)throw new Error("其他应用仍在引用这个脚本，请先解除关联");
    return [own];
  }
  const proposed={...doc,objects:{...doc.objects,[id]:value}};
  return [own,...ensure(inspect(proposed,ids,available))];
}

/** An explicit repair is distinct from filling gaps. Retain the original local
 * value under a fresh name, then install the provider's typed default. Never
 * coerce text to a number/boolean or overwrite a previous backup. */
export function repairParameterTypes(doc:BoardDocument,id:string,available:Available){
  const c=doc.objects[id]?.interaction;
  if(!available(id)||!app(c))throw new Error("副本已移除、锁定或隐藏");
  const row=member(id);
  const hydrated=complete(doc,c,available,row,undefined,true);
  if(!row.sourceId||!row.incompatible.length)throw new Error("这个副本没有类型冲突，请重新检查");
  const defaults=doc.objects[row.sourceId].interaction!.parameters!;
  const parameters={...defaults,...hydrated.parameters};
  if(Object.keys(parameters).length+row.incompatible.length>32)
    throw new Error("保留旧值会超过 32 个参数。请先转为独立脚本，或在副本的脚本编辑器中改为只使用现有参数的 app()，保存后在「管理参数」中移除不用的项。");
  const backups=row.incompatible.map(name=>{
    let index=1,backup:string;
    do{
      const suffix="Local"+(index===1?"":index);
      backup=name.slice(0,48-suffix.length)+suffix;
      index++;
    }while(Object.hasOwn(parameters,backup));
    parameters[backup]=parameters[name];
    parameters[name]=defaults[name];
    return {name,backup,type:kind(parameters[name])};
  });
  const patches=appUpdatePatches(doc,id,{...c,parameters},available);
  return {patches,backups};
}

/** Independent libraries cannot supply defaults. Require every affected app
 * to compile and validate its initial frame before publishing a library edit. */
export function verifyLibraryUpdate(_doc:BoardDocument,after:BoardDocument,name:string,available:Available,users:readonly string[]){
  if(!users.length)return;
  const {report}=inspect(after,[...new Set(users)],available);
  if(!report.valid)throw new Error("共享库 "+name+" 更新会影响应用 · "+report.issues.slice(0,3).join("；"));
}

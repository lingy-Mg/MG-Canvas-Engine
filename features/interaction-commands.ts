import type {BoardDocument,BoardObject} from "../core/document.ts";
import {prepareTimeline,timelineScript} from "./interaction-animation.ts";
import type {Interaction,Reference} from "../core/interactions.ts";
import {validInteraction,mapReferences} from "../core/interactions.ts";
import {isId} from "../core/id.ts";
import {entry,replaceEntry,single} from "./interaction-entries.ts";
import {problems} from "./interaction-templates.ts";
import {controlWrites,impacts,lookup,transactionFor} from "./interaction-edits.ts";
import type {Write} from "./interaction-edits.ts";
import {watchRules} from "./interaction-rules.ts";
import {controlField} from "./interaction-values.ts";
import {componentCode,componentSource,pruneModuleAliases,usesObjectSyntax} from "./component-code.ts";
import {isComponentOrGantt} from "./components.ts";
import {isGantt} from "../core/document.ts";
import {makeControl,checkProgram,trialProgram,mapTableRecords,reviewRecords} from "./interaction-ai.ts";
import type {BoardPlanner} from "./interaction-planner.ts";
import type {Transaction} from "../core/history.ts";
import {appUpdatePatches,completeAppParameters} from "./app-compatibility.ts";
export {initJSEngine} from "./js-engine.ts";
export {automationCommand} from "./automation-commands.ts";
export {scriptDirectory,scriptHelp} from "./interaction-ai.ts";
export {upgradeLegacyPrograms} from "./legacy-programs.ts";
export {defineComponent,renameComponent,updateComponent,detachComponent,insertComponent,removeComponent,inspectComponents} from "./component-definitions.ts";
export {inspectProgram,editProgram} from "./program-inspection.ts";
export {instantiateApp} from "./app-package.ts";
export {layoutApps,placeApp} from "./app-layout.ts";
export {syncAppParameters,repairParameterTypes} from "./app-compatibility.ts";
export {libraryPlan} from "./code-library.ts";
export {inspectApp,inspectLibrary} from "./app-inspection.ts";
export {inspectAttachments,editAttachment} from "./app-attachments.ts";

export function rebind(c:Interaction,slot:string,r:Reference){
  if(slot==="primary"&&c.target)return {...c,target:r};
  if(slot==="after"&&c.task?.after)return {...c,task:{...c.task,after:r}};
  if(slot.startsWith("alias.")&&Object.hasOwn(c.aliases??{},slot.slice(6)))return {...c,aliases:{...c.aliases,[slot.slice(6)]:r}};
  if(slot.startsWith("action.")&&c.effects){
    const n=c.effects.findIndex((a,i)=>"action."+(a.slot??i)===slot);
    if(n>=0)return {...c,effects:c.effects.map((a,i)=>i===n?{...a,target:r}:a)};
  }
  throw new Error("找不到目标槽 · "+slot);
}

export function interactionOperation(doc:BoardDocument,op:Record<string,unknown>,put:(value:BoardObject)=>void,available:(id:string)=>boolean,
  native:BoardPlanner,validate:(tx:Transaction)=>{added:readonly string[];updated:readonly string[];removed:readonly string[]}){
  const {id,topicId,target,input,end}=op;
  const inputConfig=op.config;
  if(!isId(id)||topicId!==undefined&&!isId(topicId))throw new Error("无效的控件或主题编号");
  const get=lookup(doc),owner=op.op==="control"?makeControl(id,op):get(id);
  if(!owner||op.op!=="control"&&!available(id))throw new Error("控件缺失、锁定或隐藏 · "+id);
  if(topicId&&(owner.kind!=="mindmap"||!owner.topics[topicId]))throw new Error("主题不存在");
  if(op.op==="reviewRecords")return reviewRecords(doc,owner,op,put,available);
  if(op.op==="mapRecords")return mapTableRecords(doc,owner,op,put,available);
  if(op.op!=="control"&&op.op!=="inspectInteraction"&&(!isComponentOrGantt(owner)||topicId!==undefined))
    throw new Error("仅独立组件可设置或触发动作。请用 control 新建组件，将画板对象作为目标");
  const raw=entry(owner.interaction,topicId),c=raw&&single(raw);
  const basic={id,...(topicId?{topicId}:{})};
  function validateProgram(next:Interaction){
    // Resolve the proposed owner too, so changing a source cannot introduce
    // a cycle through one of its existing instances.
    const proposed=replaceEntry(owner!,topicId as string|undefined,next);
    const {program}=checkProgram(next,Object.assign((key:string)=>key===id?proposed:get(key),get),available);
    if(program.timeline)prepareTimeline(doc,next,program,available).sample(0);
  }
  function write(next:Interaction){
    if(!validInteraction(next)||next.hotspots||next.sourceTopic!==topicId||topicId&&next.kind!=="hotspot")
      throw new Error("配置或主题入口无效");
    const errors=problems(next,get,op.op==="rebindInteraction");
    if(errors.length&&!(next.disabled&&op.op==="setInteractionEnabled"))throw new Error(errors.join("、"));
    const item=replaceEntry(owner!,topicId as string|undefined,next);
    if(op.op!=="control"&&op.op!=="setInteractionEnabled"&&(timelineScript(next)||timelineScript(c))){
      for(const patch of appUpdatePatches(doc,item.id,item.interaction!,available))put(patch.value);
    }else put(item);
    return {...basic,kind:next.kind,enabled:!next.disabled};
  }
  if(op.op==="configureInteraction"||op.op==="configureScript"||op.op==="control")return configure(id,owner);
  if(!c)throw new Error("未找到联动入口");
  if(op.op==="previewScript")return {...basic,...trialProgram(doc,id,c,op,available,native,validate)};
  if(op.op==="inspectInteraction")return inspect(c);
  if(op.op==="setInteractionEnabled"){
    if(typeof op.enabled!=="boolean")throw new Error("enabled 应为布尔值");
    const {disabled,...rest}=c;
    return write(op.enabled?rest:{...rest,disabled:true});
  }
  if(op.op==="rebindInteraction")return rebindSlot(c);
  return trigger(id,c);

  function configure(id:string,owner:BoardObject){
    if(!validInteraction(inputConfig)||inputConfig.definition||inputConfig.parts||inputConfig.kind==="hotspot"||inputConfig.sourceTopic||inputConfig.hotspots||inputConfig.outputs||inputConfig.links)throw new Error("请提供单项配置，映射和运行结果由引擎管理");
    let config=inputConfig;
    if(c&&isGantt(owner)!==(config.kind==="gantt"))throw new Error("甘特图和交互控件不能相互转换");
    if(config.kind==="variable"&&c?.kind!=="variable")throw new Error("新建单行输入请使用 kind: text，通过 .value 读写内容");
    if(op.op!=="configureInteraction"&&config.script&&usesObjectSyntax(config.script)){
      config=componentCode(doc,id,config,config.script);
      if(!validInteraction(config))throw new Error("无效的对象脚本");
    }else if(op.op==="configureScript"&&!config.script)throw new Error("缺少脚本正文");
    return saveConfig(config);
  }

  function saveConfig(config:Interaction){
    if(op.op==="configureInteraction"&&config.script!==undefined)throw new Error("含脚本请使用 configureScript");
    if(!config.script&&(config.command==="script"||config.trigger))throw new Error("缺少脚本正文");
    if(c?.task&&config.kind!=="task")throw new Error("更改独立任务类型请先在工作台确认");
    if(c&&op.op==="configureScript")config=pruneModuleAliases(c,config);
    if(c?.parts&&config.kind==="button")config={...config,parts:c.parts};
    mapReferences(config,r=>{if(r.lost||!available(r.id)||!get(r.id))throw new Error("目标不可用 · "+r.id);return r;});
    const next=completeAppParameters(doc,{...config,...(c?.links?{version:2 as const,links:c.links}:{})},available,c);
    if(c?.outputs){
      if(!next.retain||next.script!==c.script||JSON.stringify(next.aliases)!==JSON.stringify(c.aliases)||
        JSON.stringify(next.target)!==JSON.stringify(c.target))throw new Error("请先在工作台确认是否清除旧脚本的创建结果");
      Object.assign(next,{outputs:c.outputs});
    }
    if(config.script)validateProgram(next);
    return {...write(next),...(config.script?{compiled:true}:{})};
  }

  function inspect(c:Interaction){
    const slots:Record<string,Reference>={};
    if(c.target)slots.primary=c.target;
    if(c.task?.after)slots.after=c.task.after;
    for(const [name,r] of Object.entries(c.aliases??{}))slots["alias."+name]=r;
    c.effects?.forEach((a,i)=>slots["action."+(a.slot??i)]=a.target);
    const issues=problems(c,get);
    let dependencies:readonly string[]|undefined;
    if(c.script)try{
      const {program}=checkProgram(c,get,available);
      dependencies=program.dependencies;
      if(program.timeline)prepareTimeline(doc,c,program,available);
    }catch(error){issues.push((error as Error).message);}
    return {...basic,kind:c.kind,field:controlField(c),enabled:!c.disabled,script:!!c.script,
      ...(dependencies?.length?{dependencies}:{}),
      ...(c.version===2&&!issues.length&&(c.target||c.script)?{source:componentSource(doc,c)}:{}),slots,issues,valid:!issues.length};
  }

  function rebindSlot(c:Interaction){
    if(typeof op.slot!=="string"||!validInteraction({version:1,kind:"display",target}))throw new Error("目标槽或引用无效");
    const ref=target as Reference;
    if(ref.lost||!get(ref.id)||!available(ref.id))throw new Error("目标不可用 · "+ref.id);
    const next=completeAppParameters(doc,rebind(c,op.slot,ref),available,c);
    if(timelineScript(next))validateProgram(next);
    return {...write(next),slot:op.slot,target:ref};
  }

  function trigger(id:string,c:Interaction){
    if(!["previewInteraction","triggerInteraction"].includes(String(op.op))||c.script||c.kind==="form"||c.kind==="gantt"||
      ["focus","outline","filter","gantt","child","script","locate"].includes(c.command??""))
      throw new Error("仅支持无脚本的普通控件，表单与窗口操作请在界面中执行");
    if(input!==undefined&&typeof input!=="string"||end!==undefined&&typeof end!=="string"||
      op.rules!==undefined&&typeof op.rules!=="boolean")throw new Error("控件输入参数无效");
    mapReferences(c,r=>{if(r.lost||!available(r.id))throw new Error("目标不可用 · "+r.id);return r;});
    const direct=controlWrites(get,id,input,end,undefined,c),tx=transactionFor(get,direct),extra:Write[]=[];
    const plan=op.rules?watchRules(doc)?.(doc,tx,available,(a,all)=>{if(a.count)extra.push(...all.slice(-a.count));})??tx:tx;
    const changes=impacts(get,plan,[...direct,...extra]);
    if(op.op==="triggerInteraction")for(const patch of plan.patches)if(patch.op==="putObject")put(patch.value);
    return {...basic,preview:op.op==="previewInteraction",changes,objects:plan.patches.length,limit:256};
  }
}

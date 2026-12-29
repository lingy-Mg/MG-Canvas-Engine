import type {BoardDocument,BoardObject} from "../core/document.ts";
import {bindingValue} from "../core/automation-bindings.ts";
import {isRecord} from "../core/document.ts";
import {automationNode,automationPatches,type Variables,type Program,type AutomationChange,type Bindings} from "../core/automation.ts";
import {createHistory,dispatch,type Patch} from "../core/history.ts";
import {scriptObjects} from "./script-objects.ts";
import {parentScope,scopeMembers} from "./automation-scopes.ts";
import {editable,executeJS,objectFields,programFor,scriptInput,setFields,type Access,type Values,type Clock} from "./automation-runtime.ts";
import type {WebAction,WebContext} from "./web-program.ts";

type Output={changes:Patch[];report:Values;clock?:Clock|null;state?:Values;web?:WebAction[]};
function inspect(doc:BoardDocument,id:string|null,op:Values,available:Access){
  const node=automationNode(doc,id),p=node.program,index=scriptObjects(doc);
  const members=scopeMembers(doc,id).filter(available);
  const modules=doc.automation?.modules??{};
  const names=id===null?Object.keys(modules):p?.moduleNames;
  const bindings=Object.entries(node.bindings??{}).map(([field,b])=>({field,...b}));
  return {id,parent:id?parentScope(doc,id)??null:null,keys:Object.keys(node.data??{}),
    ...(op.includeValues?{data:node.data??{},defaults:node.defaults??{}}:{}),
    bindings,modules:names??[],...(op.includeSource&&id===null?{sources:modules}:{}),
    ...(p?{language:p.language,event:p.event,refs:p.refs??{},...(op.includeSource?{source:p.source,localModules:p.modules}:{})}:{}),
    memberCount:members.length,members:members.slice(0,40).map(key=>{
      const o=doc.objects[key],entry=o&&index.identify({id:key});
      return {id:key,...(entry?{number:entry.id,name:entry.name}:{}),kind:o?.kind??"group"};
    })};
}
function validateModule(doc:BoardDocument,name:unknown,source:unknown){
  if(typeof name!=="string"||!name.trim()||typeof source!=="string")throw Error("请指定模块名和源码");
  const modules={...doc.automation?.modules};
  if(source.trim())modules[name]=source;else delete modules[name];
  const board={...doc,automation:{...doc.automation,modules}};
  if(source.trim())programFor(board,null,"import "+JSON.stringify("./"+name),{language:"ts",modules:{}});
  const changes=automationPatches(doc,null,{modules});
  const programs:[string|null,Program|undefined][]=[[null,board.automation.program],
    ...Object.entries(board.automation.nodes??{}).map(([id,node])=>[id,node.program] as [string,Program|undefined])];
  for(const [id,p] of programs){
    if(!p?.moduleNames?.includes(name)||p.modules?.[name]!==undefined)continue;
    const updated=programFor(board,id,p.source,{language:p.language,event:p.event});
    if(JSON.stringify(updated.moduleNames)===JSON.stringify(p.moduleNames))continue;
    if(id===null)changes[0]=automationPatches(doc,null,{modules,program:updated})[0];
    else changes.push(...automationPatches(doc,id,{program:updated}));
  }
  return changes;
}

export function automationCommand(doc:BoardDocument,op:Values,access:Access,state:Values={},context?:WebContext):Output{
  const id=op.id===undefined?null:op.id;
  if(id!==null&&typeof id!=="string")throw Error("对象编号无效");
  editable(doc,id,access);
  const node=automationNode(doc,id),p=node.program;
  if(op.op==="inspectAutomation"){
    if([op.includeValues,op.includeSource].some(x=>x!==undefined&&typeof x!=="boolean"))throw Error("请选择是否需要代码或值");
    return {changes:[],report:inspect(doc,id,op,access)};
  }
  if(op.op==="setJSModule"){
    const changes=validateModule(doc,op.name,op.source);
    return {changes,report:{name:op.name}};
  }
  if(op.op==="setProgram"){
    if(typeof op.source!=="string")throw Error("需要程序源码");
    const program=op.source.trim()?programFor(doc,id,op.source,op):null;
    const changes=automationPatches(doc,id,{program});
    return {changes,report:{id,refs:program?.refs,modules:program?.moduleNames}};
  }
  const rebound=new Map<string,Bindings>();
  let web:WebAction[]=[];
  const changes:Patch[]=[],fields=new Map<string,BoardObject>(),data=new Map<string|null,Variables>();
  let clock:Clock|null|undefined,logs:string[]=[],next=state,bindings=node.bindings,hidden:Set<string>|undefined;
  if(op.op==="setVariables")setVariables(id);
  else runEvent(id);
  applyBindings(id);
  for(const value of fields.values()){
    if(JSON.stringify(value)!==JSON.stringify(doc.objects[value.id]))changes.push({op:"putObject",value});
  }
  // A trial should surface the same document validation failures as a write.
  // Timeline samples deliberately permit fractional transient geometry.
  if(op.op==="previewAutomation"&&op.event!=="frame"&&changes.length)
    dispatch(createHistory(doc),{label:"程序预演",patches:changes});
  const watch=observe();
  return {changes:op.op==="previewAutomation"?[]:changes,clock,state:next,
    ...(web.length&&op.op==="runAutomation"?{web}:{}),
    report:{id,writes:changes.length,...(web.length?{webActions:web.length}:{}),...(op.watch?{watch}:{}),...(clock?{clock}:{}),...(logs.length?{logs}:{})}};

  function setVariables(id:string|null){
    const {op:_,id:__,...settings}=op;
    const update=automationPatches(doc,id,settings as AutomationChange);
    const change=update[0];
    if(change?.op==="setAutomation"){
      bindings=change.value?.bindings;
      data.set(id,change.value?.data??{});
      changes.push(change);
    }
  }

  function runEvent(id:string|null){
    if(!p&&!node.bindings?.value?.twoWay)throw Error("目标没有可执行的程序或双向绑定");
    if(op.time!==undefined&&(!Number.isFinite(op.time)||Number(op.time)<0))throw Error("时间必须是非负秒数");
    const kind=op.event??p?.event??"change";
    if(typeof kind!=="string")throw Error("事件名无效");
    if(kind==="frame"&&op.op!=="previewAutomation")throw Error("动画帧只能预演");
    const before=eventDocument(id,kind);
    if(p){
      const value=op.value===undefined&&kind==="change"&&id?doc.objects[id]?.interaction?.value:op.value;
      const event={type:kind,value,time:op.time??0,playing:!!op.playing,...context?.event};
      const result=executeJS(before,id,p,access,event,state,scriptInput(before,p,access,context));
      web=result.web;
      for(const [key,value] of result.fields)fields.set(key,value);
      for(const [key,value] of result.data)data.set(key,value);
      applyBindingEdits(result.bindings,kind);
      clock=result.clock;logs=result.logs;next=result.state;hidden=result.hidden;
    }
    for(const owner of new Set([...data.keys(),...rebound.keys()])){
      const settings:AutomationChange={...(data.has(owner)?{data:data.get(owner),reset:true}:{}),
        ...(owner!==null&&rebound.has(owner)?{bindings:rebound.get(owner)}:{})};
      changes.push(...automationPatches(doc,owner,settings));
    }
  }

  function eventDocument(id:string|null,kind:string){
    let before=doc;
    if(id!==null&&op.value!==undefined&&doc.objects[id]?.interaction&&kind==="change"){
      const control=setFields(doc.objects[id],{value:op.value});
      fields.set(id,control);
      const b=node.bindings?.value,automation={...doc.automation};
      if(b?.twoWay){
        const {owner,key}=b;
        editable(doc,owner,access);
        const record=automationNode(doc,owner),old=record.data?.[key];
        const value=bindingValue(op.value,old);
        const current={...record.data,[key]:value};
        data.set(owner,current);
        if(owner===null)automation.globals=current;
        else automation.nodes={...automation.nodes,[owner]:{...record,data:current}};
      }
      before={...doc,objects:{...doc.objects,[id]:control},automation};
    }
    return before;
  }

  function applyBindingEdits(editsById:ReturnType<typeof executeJS>["bindings"],kind:string){
    for(const [key,edits] of Object.entries(editsById)){
      editable(doc,key,access);
      if(!isRecord(edits)||!doc.objects[key]||kind==="frame")throw Error("只能在普通事件中修改元素绑定");
      const next:Record<string,unknown>={...automationNode(doc,key).bindings};
      for(const [field,rule] of Object.entries(edits)){
        if(rule===null)delete next[field];else next[field]=rule;
      }
      rebound.set(key,next as Bindings);
    }
  }

  function applyBindings(id:string|null){
    const targets=new Set(Object.keys(doc.automation?.nodes??{}));
    if(id!==null)targets.add(id);
    for(const key of rebound.keys())targets.add(key);
    for(const key of targets){
      const rules=rebound.get(key)??(key===id?bindings:doc.automation?.nodes?.[key]?.bindings);
      if(!rules)continue;
      for(const [field,rule] of Object.entries(rules)){
        const initial=rebound.has(key)||key===id&&op.op==="setVariables"&&op.bindings!==undefined;
        if(!initial&&!data.has(rule.owner))continue;
        if(!rule.owner&&rule.owner!==null)throw Error("绑定已失效 · "+key+"."+field);
        editable(doc,rule.owner,access);
        const source=data.get(rule.owner)??automationNode(doc,rule.owner).data;
        if(!source||!Object.hasOwn(source,rule.key))throw Error("变量不存在 · "+rule.key);
        const target=fields.get(key)??doc.objects[key];
        if(!target)throw Error("绑定目标需要是画布元素");
        const old=objectFields(target)[field],value=source[rule.key];
        if(String(old)===String(value)&&!initial)continue;
        editable(doc,key,access);
        fields.set(key,setFields(target,{[field]:value}));
      }
    }
  }

  function observe(){
    const watch:Record<string,unknown>=Object.create(null);
    if(op.watch!==undefined){
      if(!Array.isArray(op.watch)||op.watch.length>32)throw Error("最多检查 32 个对象");
      for(const key of op.watch){
        if(typeof key!=="string")throw Error("观察对象需要编号");
        if(!fields.has(key))editable(doc,key,access);
        const o=fields.get(key)??doc.objects[key];
        watch[key]={...(o?objectFields(o):{}),...(op.event==="frame"?{visible:!hidden?.has(key)}:{}),data:data.get(key)??automationNode(doc,key).data??{}};
      }
    }
    return watch;
  }
}

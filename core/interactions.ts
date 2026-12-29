import {moduleName} from "./script-library.ts";
import {isId} from "./id.ts";
import {validDateRange} from "./calendar-date.ts";
import type {Id} from "./document.ts";

/** Only inert, versioned data crosses the file/clipboard/peer boundary. */
export const controls=["button","checkbox","switch","select","radio","multi","text","textarea","number","range","date","progress","display","hotspot","task","form","variable","dates"] as const;
// Existing projects and scripts encode the chart's task bindings as an interaction.
export const interactionKinds=[...controls,"gantt"] as const;
export const fields=["completed","status","progress","date","endDate","duration","owner","priority","tags","text","note","fill","stroke","color","value","count","description","strokeWidth","strike","disabled"] as const;
export const commands=["complete","reopen","toggle","set","append","add","shift","clear","script","locate","outline","focus","filter","gantt","milestone","cycle","reset","replace","child"] as const;
export type Field=typeof fields[number];
export type ControlKind=typeof controls[number];
const actions=["outline","soft","text","raised"],choices=["pills","buttons","cards"];
const toggles=["circle","button","card"],fieldsWithCaption=["line","filled","stacked"];
/** Only the variant identifiers cross the project and clipboard boundaries. */
export const basicVariants:Readonly<Record<ControlKind,readonly string[]>>={
  button:actions,form:actions,checkbox:toggles,task:toggles,switch:["slim","square","words"],
  radio:choices,multi:choices,select:fieldsWithCaption,text:fieldsWithCaption,textarea:fieldsWithCaption,
  date:fieldsWithCaption,dates:fieldsWithCaption,variable:fieldsWithCaption,number:[...fieldsWithCaption,"stepper"],
  range:["compact","stacked"],progress:["thin","segments","ring"],display:["tag","metric","notice"],
  hotspot:[]
};
// A specialized editor keeps its data format when the input border or caption changes.
export const styledFields=["email","url","tel","search","time","datetime","month","week","count","code","combobox","listbox","dropdown"] as const;
const buttonStyles=["dashed","link","round","leading","icon"];
export const componentVariants:Readonly<Record<ControlKind,readonly string[]>>={
  ...basicVariants,
  button:[...actions,...buttonStyles],form:[...actions,...buttonStyles],
  checkbox:[...toggles,"tile","chip"],task:[...toggles,"tile","chip"],switch:[...basicVariants.switch,"check","ios"],
  text:[...fieldsWithCaption,"search","email","url","tel","time","datetime","month","week","color","otp","tags"],
  textarea:[...fieldsWithCaption,"count","code","todo"],
  select:[...fieldsWithCaption,"combobox","listbox","tabs","steps","breadcrumb","tree","cascader"],
  radio:[...choices,"segmented"],multi:[...choices,"segmented","dropdown","transfer"],
  number:[...basicVariants.number,"rating","hearts","pagination","pager"],
  range:[...basicVariants.range,"ticks","vertical"],progress:[...basicVariants.progress,"dashboard","striped"],
  display:[...basicVariants.display,"badge","alert","avatar","skeleton","spinner","collapse","statistic","empty","timeline","divider"],
  date:[...fieldsWithCaption,"today"],dates:[...fieldsWithCaption,"periods"]
};
export const feedbackStates=["info","success","warning","error","loading"] as const;
export const controlIcons=["add","check","edit","search","arrow","save","send","delete","star","refresh","close","more"] as const;
export type Reference=Readonly<{id:Id;topicId?:Id;row?:number;col?:number;lost?:true}>;
export type Work=Readonly<{stage?:"todo"|"active"|"blocked";progress?:number;owner?:string;priority?:string;tags?:string;
  after?:Reference;gap?:number}>;
export type TaskRecord=Work&Readonly<{completed?:boolean;date?:string;endDate?:string}>;
const comparisons=["eq","ne","contains","empty","gt","lt","ge","le","entered","left"] as const;
export type Preferences=Readonly<{group?:string;unit?:string;help?:string;confirm?:string;required?:true;readOnly?:true;guardAuto?:true;
  feedback?:typeof feedbackStates[number];feedbackText?:string;size?:"small"|"large";icon?:typeof controlIcons[number];
  liveInput?:true;hideLabel?:true;variant?:string;fieldStyle?:"line"|"filled"|"stacked";layout?:"row"|"column"|"grid";
  limit?:number;order?:number;labels?:readonly string[];defaultValue?:string;format?:string;when?:string;hide?:true;
  branches?:readonly string[];columns?:readonly string[];statusLabels?:readonly string[];statusColors?:readonly string[];
  match?:readonly string[];replace?:string;accent?:string;scale?:string}>;
export type Condition=Readonly<{alias:string;field:Field;op:Exclude<typeof comparisons[number],"entered"|"left">;
  equals?:string;other?:string;otherField?:Field}>;
export type Effect=Readonly<{conditions?:readonly Condition[];any?:true;slot?:Id;target:Reference;field:Field;value:string;otherwise?:string;equals?:string;op?:typeof comparisons[number];from?:"next"|"old";click?:true}>;
export const mappedFields=["text","completed","status","progress","owner","priority","tags","date","endDate","duration"] as const;
export type CellLink=Readonly<{cell:Reference;task:Reference;field:typeof mappedFields[number];both?:true;labels?:readonly string[];original?:string}>;
export type Interaction=Readonly<{
  version:1|2;links?:readonly CellLink[];outputs?:Readonly<Record<string,Reference>>;retain?:"reuse"|"stop";kind:typeof interactionKinds[number];settings?:Preferences;target?:Reference;field?:Field;command?:typeof commands[number];value?:string;
  options?:readonly string[];min?:number;max?:number;step?:number;disabled?:true;sourceTopic?:Id;hotspots?:readonly Interaction[];
  aliases?:Readonly<Record<string,Reference>>;script?:string;trigger?:"change";
  parts?:readonly Reference[];definition?:string;parameterLabels?:Readonly<Record<string,string>>;parameters?:Readonly<Record<string,string|boolean|number>>;template?:Readonly<{id:string;name:string;version:number}>;effects?:readonly Effect[];task?:TaskRecord;
}>;
const row=(x:unknown,keys:readonly string[]):x is Record<string,unknown>=>typeof x==="object"&&x!==null&&!Array.isArray(x)&&
  (Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null)&&Object.keys(x).every(k=>keys.includes(k)&&Reflect.get(x,k)!==undefined);
const string=(v:unknown,limit=12000):v is string=>typeof v==="string"&&v.length<=limit;
const listed=<T extends string>(choices:readonly T[],v:unknown):v is T=>typeof v==="string"&&choices.some(value=>value===v);
function reference(r:unknown):r is Reference{
  if(!row(r,["id","topicId","row","col","lost"])||!isId(r.id)||"lost" in r&&r.lost!==true)return false;
  if("topicId" in r)return isId(r.topicId)&&!("row" in r||"col" in r);
  return !("row" in r||"col" in r)||[r.row,r.col].every(n=>typeof n==="number"&&Number.isSafeInteger(n)&&n>=0);
}
export function validWork(w:unknown,standalone=false):w is Work{
  return row(w,["stage","progress","owner","priority","tags","after","gap",...(standalone?["completed","date","endDate"]:[])])&&
    (!("after" in w)||reference(w.after)&&w.after.row===undefined)&&
    (!("gap" in w)||"after" in w&&typeof w.gap==="number"&&Number.isInteger(w.gap)&&w.gap>=0&&w.gap<=36500)&&
    (!("stage" in w)||listed(["todo","active","blocked"],w.stage))&&
    (!("progress" in w)||typeof w.progress==="number"&&Number.isInteger(w.progress)&&w.progress>=0&&w.progress<100&&(!w.progress||w.stage==="active"||w.stage==="blocked"))&&
    ["owner","priority","tags"].every(k=>!(k in w)||string(w[k],160))&&
    (!standalone||(!("completed" in w)||typeof w.completed==="boolean")&&validDateRange(w.date,w.endDate));
}
function condition(v:unknown){
  return row(v,["alias","field","op","equals","other","otherField"])&&isId(v.alias)&&listed(fields,v.field)&&
    listed(comparisons,v.op)&&v.op!=="entered"&&v.op!=="left"&&
    ("other" in v?isId(v.other)&&listed(fields,v.otherField)&&!("equals" in v):!("otherField" in v)&&string(v.equals));
}
function effect(e:unknown){
  return row(e,["slot","target","field","value","equals","otherwise","op","from","click","conditions","any"])&&
    (!("conditions" in e)||Array.isArray(e.conditions)&&e.conditions.length>0&&e.conditions.length<=16&&e.conditions.every(condition))&&
    (!("any" in e)||e.any===true&&"conditions" in e)&&
    (!("slot" in e)||isId(e.slot)&&e.slot.length<=90)&&
    (!("op" in e)||listed(comparisons,e.op))&&(!("from" in e)||listed(["next","old"],e.from))&&(!("click" in e)||e.click===true)&&reference(e.target)&&listed(fields,e.field)&&string(e.value)&&
    (!("equals" in e)||string(e.equals))&&(!("otherwise" in e)||string(e.otherwise));
}

type ControlData=Record<string,unknown>;
function validBindings(x:ControlData){
  if("links" in x||"outputs" in x||"retain" in x){
    if(x.version!==2)return false;
    if("links" in x){
      const links=x.links;
      if(x.kind!=="hotspot"||x.sourceTopic||!Array.isArray(links)||links.length>10000||!links.length||
        !links.every(l=>row(l,["cell","task","field","both","labels","original"])&&reference(l.cell)&&l.cell.row!==undefined&&
          reference(l.task)&&l.task.row===undefined&&listed(mappedFields,l.field)&&
          (!("both" in l)||l.both===true)&&(!("original" in l)||string(l.original))&&
          (!("labels" in l)||Array.isArray(l.labels)&&l.labels.length===(l.field==="completed"?2:l.field==="status"?4:0)&&
            new Set(l.labels).size===l.labels.length&&l.labels.every(s=>string(s,80)&&s.length>0)))||
          new Set(links.map(l=>l.cell.row+"/"+l.cell.col)).size!==links.length)return false;
    }
    if("retain" in x&&(!x.script||x.retain!=="reuse"&&x.retain!=="stop"))return false;
    if("outputs" in x&&(!x.retain||!x.outputs||typeof x.outputs!=="object"||Array.isArray(x.outputs)||
      Object.keys(x.outputs).length>64||!Object.entries(x.outputs).every(([key,r])=>isId(key)&&reference(r))))return false;
  }
  return true;
}

function validHotspots(x:ControlData){
  if("hotspots" in x){
    const more=x.hotspots;
    if(x.kind!=="hotspot"||!Array.isArray(more)||!more.length||more.length>127||
      !more.every(c=>c&&typeof c==="object"&&!("hotspots" in c)&&c.kind==="hotspot"&&c.sourceTopic&&validInteraction(c))||
      new Set([x.sourceTopic,...more.map(c=>c.sourceTopic)]).size!==more.length+1)return false;
  }
  return true;
}

function validSettings(x:ControlData,kind:Interaction["kind"]){
  const p=x.settings;
  if(!p||typeof p!=="object"||Array.isArray(p))return false;
  return !Object.entries(p).some(([key,v])=>{
    if(["group","unit","help","confirm","defaultValue","format","when","replace","accent","scale"].includes(key))return !string(v,2048);
    if(["required","readOnly","hide","guardAuto","hideLabel"].includes(key))return v!==true;
    if(key==="feedback")return kind==="hotspot"||!listed(feedbackStates,v);
    if(key==="feedbackText")return kind==="hotspot"||!string(v,160);
    if(key==="size")return kind==="hotspot"||!listed(["small","large"],v);
    if(key==="icon")return !listed(["button","form"],kind)||!listed(controlIcons,v);
    if(key==="liveInput")return v!==true||!listed(["text","textarea","variable"],kind);
    if(key==="layout")return !listed(["radio","multi"],kind)||!listed(["row","column","grid"],v);
    if(key==="fieldStyle")return !listed(fieldsWithCaption,v)||!listed(styledFields,Reflect.get(p,"variant"));
    if(key==="variant"){
      if(kind==="gantt")return v!=="default"&&v!=="compact";
      return kind==="hotspot"||v!=="default"&&!listed(componentVariants[kind],v);
    }
    if(["limit","order"].includes(key))return !Number.isSafeInteger(v)||v<1||v>12000;
    return !validListSetting(key,v,x.aliases);
  });
}

function validListSetting(key:string,v:unknown,aliases:unknown){
  if(!Array.isArray(v))return false;
  if(key==="branches")return v.length<=32&&v.every(s=>isId(s)&&!!aliases&&Object.hasOwn(aliases,s));
  if(key==="columns")return v.length<=3&&v.every(s=>["owner","priority","tags"].includes(s));
  if(key==="statusLabels"||key==="statusColors")return v.length===4&&v.every(s=>string(s,24)&&(key==="statusLabels"||/^#[0-9a-f]{6}$/i.test(s)));
  if(["labels","match"].includes(key))return v.length<=256&&v.every(s=>string(s,160));
  return false;
}

function validComponentData(x:ControlData){
  if("trigger" in x&&(x.trigger!=="change"||!x.script||x.command==="script"||!x.target&&x.version!==2))return false;
  if("parts" in x&&(!Array.isArray(x.parts)||x.parts.length>999||!x.parts.length||
    !x.parts.every(r=>reference(r)&&row(r,["id","lost"]))||new Set(x.parts.map(r=>r.id)).size!==x.parts.length))return false;
  if("definition" in x&&(!moduleName(x.definition)||x.kind!=="button"||x.version!==2||x.command!=="script"||!x.script))return false;
  if("template" in x){
    const t=x.template;
    if(!row(t,["id","name","version"])||!isId(t.id)||!string(t.name,100)||!t.name||typeof t.version!=="number"||!Number.isSafeInteger(t.version)||t.version<1)return false;
  }
  return true;
}

function validParameters(x:ControlData){
  if("parameters" in x){
    const p=x.parameters;
    if(!p||typeof p!=="object"||Array.isArray(p)||Object.keys(p).length>32||
      !Object.entries(p).every(([k,v])=>/^[a-zA-Z][a-zA-Z0-9_]{0,47}$/.test(k)&&isId(k)&&(string(v,1024)||typeof v==="boolean"||Number.isFinite(v))))return false;
  }
  if("parameterLabels" in x){
    const labels=x.parameterLabels;
    if(!labels||typeof labels!=="object"||Array.isArray(labels)||Object.entries(labels).some(([key,value])=>
      !Object.hasOwn(x.parameters??{},key)||typeof value!=="string"||!value.trim()||value.length>64))return false;
  }
  return true;
}

function validControlValues(x:ControlData){
  if(x.kind==="task"?!validWork(x.task,true):"task" in x)return false;
  if("effects" in x&&(!Array.isArray(x.effects)||x.effects.length>32||!x.effects.every(effect)))return false;
  if(Array.isArray(x.effects)){
    const slots=x.effects.map((e,i)=>e.slot??String(i));
    if(new Set(slots).size!==slots.length)return false;
  }
  if("options" in x&&(!Array.isArray(x.options)||x.options.length>256||!x.options.every(o=>string(o,160))||new Set(x.options).size!==x.options.length))return false;
  if("aliases" in x){
    const a=x.aliases;
    if(!a||typeof a!=="object"||Array.isArray(a)||Object.keys(a).length>32||
      !Object.entries(a).every(([name,r])=>/^[a-zA-Z][a-zA-Z0-9_]{0,47}$/.test(name)&&isId(name)&&!["event","param","target"].includes(name)&&reference(r)))return false;
  }
  return ["min","max","step"].every(k=>!(k in x)||Number.isFinite(x[k]))&&
    (typeof x.step!=="number"||x.step>0)&&(typeof x.min!=="number"||typeof x.max!=="number"||x.min<=x.max);
}

export function validInteraction(x:unknown):x is Interaction{
  if(!row(x,["version","links","outputs","retain","kind","target","field","command","value","options","min","max","step","disabled","aliases","script","effects","task","sourceTopic","hotspots","trigger","parameters","parameterLabels","parts","definition","template","settings"])||
     x.version!==1&&x.version!==2||!listed(interactionKinds,x.kind)||"target" in x&&!reference(x.target)||"field" in x&&!listed(fields,x.field)||
     "command" in x&&!listed(commands,x.command)||"value" in x&&!string(x.value)||"disabled" in x&&x.disabled!==true||
     "sourceTopic" in x&&!isId(x.sourceTopic)||"script" in x&&(!string(x.script,16384)||new TextEncoder().encode(x.script).length>16384))return false;
  return validBindings(x)&&validHotspots(x)&&(!("settings" in x)||validSettings(x,x.kind))&&
    validComponentData(x)&&validParameters(x)&&validControlValues(x);
}

/** Rewire explicit references, including those hidden inside named script inputs. */
export function mapReferences(value:Interaction,remap:(ref:Reference,field?:Field,owner?:Interaction,name?:string)=>Reference):Interaction{
  let changed=false;
  const update=(ref:Reference,field?:Field,name?:string)=>{const next=remap(ref,field,value,name);if(ref!==next)changed=true;return next;};
  const next={...value,...(value.target?{target:update(value.target,value.kind==="gantt"||value.command==="gantt"||value.command==="filter"?"date":
      value.command==="complete"||value.command==="reopen"?"completed":value.field??"text","target")}:{}),
    ...(value.parts?{parts:value.parts.map(r=>update(r))}:{}),
    ...(value.links?{links:value.links.map(l=>{
      const cell=update(l.cell,"text"),task=update(l.task,"completed");
      return cell===l.cell&&task===l.task?l:{...l,cell,task};
    })}:{}),
    ...(value.outputs?{outputs:Object.fromEntries(Object.entries(value.outputs).map(([key,r])=>[key,update(r,"text")]))}:{}),
    ...(value.task?.after?{task:{...value.task,after:update(value.task.after,"date")}}:{}),
    ...(value.aliases?{aliases:Object.fromEntries(Object.entries(value.aliases).map(([key,r])=>[key,update(r,undefined,key)]))}:{}),
    ...(value.effects?{effects:value.effects.map(e=>({...e,target:update(e.target,e.field)}))}:{})};
  if(value.hotspots){
    const hotspots=value.hotspots.map(c=>mapReferences(c,remap));
    if(hotspots.some((c,i)=>c!==value.hotspots![i]))return {...next,hotspots};
  }
  return changed?next:value;
}

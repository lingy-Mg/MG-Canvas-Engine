import {
  DOCUMENT_SCHEMA_VERSIONS,DocumentValidationError,MAX_BOARD_INK_SAMPLES,MAX_BOARD_PATH_VERTICES,
  contentVersion,isHexPaint,isId,isPoint,isRecord,isTextAlign,organization,validateDocument,validAttachmentName,
} from "./document.ts";
import type {BoardDocument,BoardObject,GroupMembers,ValidationIssue} from "./document.ts";
import {readHistoryInput} from "./history.ts";
import {validCardStyle} from "./card.ts";
import type {TierEntry} from "./tier-list.ts";
import {numberScriptObjects,scriptMembers,validScriptIdentities,validScriptName} from "./script-identities.ts";
import {validScriptLibrary} from "./script-library.ts";
import {validAutomation} from "./automation.ts";
import {allocateId} from "./id.ts";
import {isTextFamily,isTextWeight} from "./text-style.ts";
import {pruneLinks} from "./task-links.ts";

export type RescueIssue={path:string;reason:string;objectId?:string;placeholder?:boolean};
type Row=Record<string,unknown>;
type Report=(path:string,reason:string,objectId?:string,placeholder?:boolean)=>void;
const positive=(n:unknown)=>typeof n==="number"&&Number.isFinite(n)&&n>0;
const empty={schemaVersion:1,id:"rescue",theme:"paper",objects:{},assets:{},order:[]} as const;
const boxes=new Set(["shape","text","image","attachment","calendar","table","section","timer","gantt"]);
const explanations=new Map([
  ["unknown object kind","无法识别对象类型"],["unsupported field","当前版本不支持此字段，已移除"],
  ["invalid asset metadata","图片资源信息无效"],["invalid file asset metadata","附件资源信息无效"],
  ["invalid image geometry or missing asset","图片损坏或缺失"],["invalid attachment or missing file asset","附件损坏或缺失"],
  ["invalid web source or missing project resource","网页配置或引用资源不完整，已停用网页"],
  ["invalid topic image or inconsistent image asset","脑图主题图片缺失或信息不符"],
  ["missing or inconsistent Markdown resource","图文引用的资源缺失或信息不符"],
  ["missing or inconsistent tier image","榜单图片缺失或信息不符，已保留原有排名"],
  ["expected an image asset on a non-card shape","节点引用的图片不可用"],
  ["invalid node image settings or missing image","节点图片缺失或显示设置无效"],
  ["invalid text object","文字内容或格式无效"],["invalid shape stroke width","形状描边宽度无效"],
  ["invalid connector route or style","连线路径或样式无效"],["cyclic connector binding","连线存在循环绑定"],
  ["endpoint must be finite or bound to a valid port or object position","连线端点缺失或绑定无效"],
  ["missing tree root","脑图缺少根主题"],["invalid topic","脑图主题内容不完整"],
  ["invalid rectangular card style","卡片类型或样式无效"],["invalid flow label size","标签字号无效"],
]);

function readCounters(book:Row){
  const last:Record<string,number>={};
  let problem="";
  if(isRecord(book.last))for(const [type,n] of Object.entries(book.last)){
    if(typeof n==="number"&&validScriptIdentities({...empty,scriptObjects:{last:{[type]:n},ids:{}}}))last[type]=n;
    else if(!problem){
      const label=type.slice(0,64);
      problem=validScriptIdentities({...empty,scriptObjects:{last:{[type]:1},ids:{}}})?
        "「"+label+"」的最大编号无效":"编号表中有无法识别的类型「"+label+"」";
    }
  }
  if(!isRecord(book.last)||!isRecord(book.ids))problem="编程对象编号表缺少有效的编号或计数记录";
  return {last,problem};
}

function existingNumber(type:string,id:unknown){
  if(typeof id!=="string")return;
  const prefix=type==="Web"&&id.startsWith("附件")?"附件":type;
  const n=Number(id.slice(prefix.length));
  if(Number.isSafeInteger(n)&&n>0&&id===prefix+String(n).padStart(2,"0"))return {id,n,prefix};
}

// Keep valid public numbers, custom names and high water marks, including
// deleted types. Never guess a reference from a label or a neighbouring row.
function withNumbers(doc:BoardDocument,value:unknown,report:Report){
  if(value===undefined)return doc;
  const original={...doc,scriptObjects:value} as BoardDocument;
  try{if(validScriptIdentities(original))return readHistoryInput(original);}
  catch{/* A legacy type may have no public number prefix. Rebuild below. */}
  const book=isRecord(value)?value:{};
  const ids:Record<string,string>={},names:Record<string,string>={};
  const seen=new Set<string>();
  let {last,problem}=readCounters(book);
  for(const {type,key,item} of scriptMembers(doc)){
    if(typeof type!=="string"){report("scriptObjects","旧对象类型无法安全编号，已隔离编号表");return doc;}
    const prior=existingNumber(type,isRecord(book.ids)?book.ids[key]:undefined);
    const name=isRecord(book.names)?book.names[key]:undefined;
    if(prior&&!seen.has(prior.id)){
      const {id,n,prefix}=prior;
      ids[key]=id;seen.add(id);
      if(!problem&&n>(last[prefix]??0))problem="「"+prefix+"」的最大编号缺失或小于已用编号";
      last[prefix]=Math.max(last[prefix]??0,n);
    }
    if(validScriptName(name)||typeof name==="string"&&name.length<=120&&/^(Web|计算卡片)\d{2,}$/.test(name))names[key]=name;
    else if(name!==undefined)report("scriptObjects.names."+key,"编程名称无效，已移除",item.id);
  }
  if(seen.size)for(const {key,item} of scriptMembers(doc)){
    if(!Object.hasOwn(ids,key))report("scriptObjects.ids."+key,"对象编号缺失、重复或与类型不符，已重新分配",item.id);
  }
  report("scriptObjects",(problem||"编程对象编号或名称无效")+"，已按现有对象修复编号表");
  try{
    const scriptObjects=numberScriptObjects(doc,{last,ids,...(Object.keys(names).length?{names}:{})});
    return readHistoryInput({...doc,scriptObjects});
  }catch{
    // A corrupt counter can exhaust safe integers. Do not wrap and reuse IDs.
    report("scriptObjects.last","无法安全分配编号，已隔离编号表");
    return doc;
  }
}

// Inspect independent definitions separately. A stale component must not
// discard another component or an unrelated program. All source is inert.
function keepDefinitions(value:unknown,assets:BoardDocument["assets"],report:Report){
  if(!isRecord(value)){report("componentDefinitions","组件定义无效");return;}
  const keep:Row={};
  let count=0,objects=0;
  for(const [name,def] of Object.entries(value)){
    const path="componentDefinitions."+name;
    if(count>=64||!isRecord(def)||!isRecord(def.members)||!isRecord(def.members.assets)||
        !Array.isArray(def.members.order)||objects+def.members.order.length>10000){
      report(path,"自定义组件成员无效或超出容量");continue;
    }
    const uses:Row={};
    for(const id of Object.keys(def.members.assets))if(isId(id)&&Object.hasOwn(assets,id))uses[id]=assets[id];
    try{
      const errors=validateDocument({...empty,assets:uses,componentDefinitions:{[name]:def}});
      if(errors.length){report(path,errors[0].message);continue;}
      keep[name]=def;count++;objects+=def.members.order.length;
    }catch{report(path,"无法解析旧组件定义，已隔离该组件");}
  }
  return count?keep:undefined;
}

function keepAutomation(value:unknown,doc:BoardDocument){
  if(!isRecord(value))return;
  const keep:Row={};
  for(const field of ["origin","globals","modules","program","nodes"]){
    if(Object.hasOwn(value,field)&&validAutomation({...doc,automation:{[field]:value[field]}}))keep[field]=value[field];
  }
  if(isRecord(value.nodes)&&!keep.nodes){
    const nodes:Row={};
    for(const [key,node] of Object.entries(value.nodes)){
      if(isId(key)&&Object.hasOwn(doc.objects,key)&&isRecord(node)&&
          validAutomation({...doc,automation:{nodes:{[key]:node}}}))nodes[key]=node;
    }
    if(Object.keys(nodes).length)keep.nodes=nodes;
  }
  return Object.keys(keep).length?keep:undefined;
}

function readAssets(input:unknown,missing:ReadonlySet<string>,report:Report){
  const assets:Row={};
  if(!isRecord(input))report("assets","资源清单无效");
  else for(const [id,meta] of Object.entries(input)){
    const path="assets."+id;
    if(missing.has(id)){report(path,"资源缺失或校验失败");continue;}
    if(!isId(id)||!isRecord(meta)){report(path,"资源信息无效");continue;}
    const keys=meta.mime==="application/octet-stream"?["id","mime","byteLength"]:["id","mime","pixelWidth","pixelHeight"];
    if(meta.id!==id||Object.keys(meta).some(k=>!keys.includes(k))){
      report(path,"已按资源键修复元数据并移除未知字段");
      assets[id]={...Object.fromEntries(keys.map(k=>[k,meta[k]])),id};
    }else assets[id]=meta;
  }
  // Isolate metadata from referring objects before deciding which references
  // can be preserved. A missing file never removes an unrelated bitmap.
  for(const error of validateDocument({...empty,assets})){
    delete assets[error.path.slice("assets.".length)];
    report(error.path,error.message);
  }
  return assets as BoardDocument["assets"];
}

function position(row:Row,index:number){
  if(isPoint(row.at))return row.at;
  if(isPoint(row.origin))return row.origin;
  for(const end of [row.from,row.to])if(isRecord(end)&&isPoint(end.point))return end.point;
  return {x:(index%10)*260,y:Math.floor(index/10)*120};
}

// Salvage literal display text only. Never render a script, HTML project or
// URL as an active component while substituting an unreadable object.
function placeholder(row:Row,id:string,index:number):Row{
  const lines=["【待恢复】"+id];
  const collect=(value:unknown)=>{
    if(!isRecord(value))return;
    for(const field of ["title","name","label","text","description","note"]){
      const text=value[field];
      if(typeof text==="string"&&text.trim())lines.push(text);
    }
  };
  collect(row);collect(row.content);
  if(isRecord(row.topics))for(const topic of Object.values(row.topics))collect(topic);
  if(Array.isArray(row.tasks))for(const task of row.tasks)collect(task);
  if(Array.isArray(row.cells))for(const cells of row.cells)if(Array.isArray(cells))for(const cell of cells)collect(cell);
  for(const days of [row.entries,row.holidays])if(isRecord(days)){
    for(const [day,text] of Object.entries(days))if(typeof text==="string")lines.push(day+" "+text);
  }
  if(Array.isArray(row.taskLinks))for(const link of row.taskLinks)collect(link);
  return {kind:"shape",id,shape:"rect",at:position(row,index),width:positive(row.width)?row.width:230,
    height:positive(row.height)?row.height:92,rotation:Number.isFinite(row.rotation)?row.rotation:0,
    cornerRadius:6,stroke:"#bf360c",strokeWidth:3,fill:"#fff1ce",label:lines.join("\n")};
}

// Validation paths are dotted, and IDs can themselves contain dots. Prefer
// the full key, then a real owning key, never split at the first dot.
function ownerOf(rows:Row,path:string,fieldOnly=false){
  for(let end=Math.min(128,path.length);end>0;end=path.lastIndexOf(".",end-1)){
    if((end===path.length&&!fieldOnly||path[end]===".")&&Object.hasOwn(rows,path.slice(0,end)))return path.slice(0,end);
  }
}

function issueOwner(objects:Record<string,Row>,error:ValidationIssue){
  const path=error.path.slice(8);
  const id=ownerOf(objects,path,error.message==="unsupported field");
  if(!id||id!==path||!id.includes("."))return id;
  const parent=ownerOf(objects,path,true);
  if(!parent)return id;
  // "a.strokeWidth" could identify an object or a field of object "a".
  // Only the ambiguous row needs an independent probe. A wrong guess here
  // could turn an unrelated healthy object into a placeholder.
  const isolated={...empty,schemaVersion:15,objects:{[id]:objects[id]},order:[id]};
  return validateDocument(isolated).some(i=>i.path===error.path&&i.message===error.message)?id:parent;
}

function repairTopic(topics:Row,key:string,error:ValidationIssue){
  const path=key.slice(7),topicId=ownerOf(topics,path,error.message==="unsupported field");
  const topic=topicId&&topics[topicId];
  if(!topicId||!isRecord(topic))return false;
  const field=path.slice(topicId.length+1);
  if(field&&Object.hasOwn(topic,field)){delete topic[field];return true;}
  if(error.message==="invalid branch side"||error.message.startsWith("side applies")){
    delete topic.side;return true;
  }
  if(error.message==="invalid topic"&&typeof topic.text==="string"&&Array.isArray(topic.childIds)){
    topic.id=topicId;
    if(typeof topic.collapsed!=="boolean")topic.collapsed=false;
    return true;
  }
  return false;
}

function repairField(row:Row,key:string,error:ValidationIssue,assets:BoardDocument["assets"]){
  if(error.message==="unsupported field"&&Object.hasOwn(row,key)){delete row[key];return true;}
  if(key.startsWith("topics.")&&isRecord(row.topics))return repairTopic(row.topics,key,error);
  if(key==="content.media"&&isRecord(row.content)&&Array.isArray(row.content.media)){
    const media=row.content.media.filter(item=>{
      if(!isRecord(item)||!isId(item.assetId)||!validAttachmentName(item.name))return false;
      const asset=assets[item.assetId];
      return asset&&("byteLength" in asset?item.width===undefined:asset.pixelWidth===item.width&&asset.pixelHeight===item.height);
    });
    const list=validCardStyle(row.content)?row.content.ranking:undefined;
    if(list){
      const paths=new Set(media.map(m=>m.path));
      const repair=(entry:TierEntry)=>entry.image&&!paths.has(entry.image)?{text:entry.text||"（图片缺失）"}:entry;
      row.content.ranking={tiers:list.tiers.map(t=>({...t,items:t.items.map(repair)})),pool:list.pool.map(repair)};
    }
    if(media.length)row.content.media=media;else delete row.content.media;
    return true;
  }
  if(key==="layout"){row.layout="right";return true;}
  if(key==="shape"){row.shape="rect";return true;}
  if(key==="cornerRadius"){row.cornerRadius=0;return true;}
  if(key==="fill"||key==="stroke"){row[key]=key==="fill"?"#fff1ce":"#374151";return true;}
  if(key==="label"&&typeof row.label!=="string"&&typeof row.text==="string"){row.label=row.text;return true;}
  if(key==="assetId"&&row.kind==="shape"){
    delete row.assetId;delete row.imageSettings;delete row.imageFrame;
    return typeof row.label==="string"&&!!row.label.trim();
  }
  if(key.startsWith("summaries."))key="summaries";
  if(key&&key!=="from"&&key!=="to"&&key!=="label"&&Object.hasOwn(row,key)){
    delete row[key];return true;
  }
  return false;
}

function repairStyle(row:Row){
  if(row.kind==="text"&&typeof row.text==="string"){
    if(!positive(row.fontSize))row.fontSize=16;
    if(!isTextAlign(row.align))row.align="left";
    if(typeof row.color!=="string")row.color="#374151";
    if(!isHexPaint(row.background))delete row.background;
    if(row.heightMode!=="fixed")delete row.heightMode;
    if(row.colorMode!=="custom"&&row.colorMode!=="auto")delete row.colorMode;
    if(!isTextFamily(row.fontFamily))delete row.fontFamily;
    if(!isTextWeight(row.fontWeight))delete row.fontWeight;
    if(typeof row.italic!=="boolean")delete row.italic;
    return true;
  }
  const optional:Record<string,string[]>={
    image:["lockAspect","shadow"],table:["rowWeights","columnWeights","style","bindingKeys"],
    mindmap:["theme","spacing","density","scale","skin","fishboneDirection","structureOptions"],
    path:["curves","fill"],gantt:["range"],section:["transparent"],timer:["progress"],
    connector:["fontFamily","labelFontSize","labelFontWeight","linePattern","arrowhead","autoPorts","portCurve","unedited","strokeWidth"],
  };
  if(!isId(row.kind)||!optional[row.kind])return false;
  let changed=false;
  for(const key of optional[row.kind])if(key in row){delete row[key];changed=true;}
  return changed;
}

// The strict validator reports the first unresolved line in a cycle. Find
// every back edge in one iterative traversal instead of retrying per cycle.
function isolateCycles(objects:Record<string,Row>,replace:(id:string,reason:string)=>void){
  const active=new Set<string>(),done=new Set<string>();
  for(const [id,row] of Object.entries(objects)){
    if(row.kind!=="connector"||done.has(id))continue;
    const stack=[{id,exit:false}];
    while(stack.length){
      const step=stack.pop()!;
      if(step.exit){active.delete(step.id);done.add(step.id);continue;}
      if(done.has(step.id))continue;
      if(active.has(step.id)){replace(step.id,"cyclic connector binding");continue;}
      active.add(step.id);stack.push({id:step.id,exit:true});
      const link=objects[step.id];
      for(const end of [link.from,link.to]){
        if(isRecord(end)&&end.kind==="anchor"&&isId(end.objectId)&&objects[end.objectId]?.kind==="connector")
          stack.push({id:end.objectId,exit:false});
      }
    }
  }
}

function tryOriginal(source:Row,report:Report){
  try{return readHistoryInput(source);}
  catch(error){if(!(error instanceof DocumentValidationError))report("$","无法直接读取旧文档，已分项校验");}
  // A numbering bug must not touch a valid legacy board, even when its
  // original schema is newer than the minimum required by its contents.
  if("scriptObjects" in source){
    const {scriptObjects,...rest}=source;
    try{
      const body=readHistoryInput(rest);
      return withNumbers(body,scriptObjects,report);
    }catch{/* Independent damage requires field-level recovery below. */}
  }
}

function recoverObjects(originals:Row,assets:BoardDocument["assets"],report:Report){
  const objects:Record<string,Row>={};
  const renamed=new Map<string,string>(),positions=new Map<string,number>(),substituted=new Set<string>();
  let serial=0;
  const replace=(id:string,reason:string)=>{
    if(substituted.has(id))return;
    substituted.add(id);
    objects[id]=placeholder(objects[id],id,positions.get(id)!);
    report("objects."+id,reason,id,true);
  };
  for(const [key,raw] of Object.entries(originals)){
    let id=key;
    if(!isId(id)){
      do{id="rescued-"+(++serial);}while(Object.hasOwn(originals,id)||Object.hasOwn(assets,id));
      renamed.set(key,id);report("objects."+key,"对象键无效，已重新分配",id);
    }
    const index=positions.size;
    positions.set(id,index);
    if(!isRecord(raw)){
      objects[id]=typeof raw==="string"?{text:raw}:{};
      replace(id,"对象数据无法读取");continue;
    }
    objects[id]=raw;
    if(raw.id!==id){raw.id=id;report("objects."+id+".id","已将对象 ID 与对象键对齐",id);}
    if(typeof raw.kind==="string"&&boxes.has(raw.kind)){
      const defaults:Row={at:position(raw,index),width:220,height:100,rotation:0};
      for(const key of Object.keys(defaults)){
        if(key==="at"?isPoint(raw.at):key==="rotation"?Number.isFinite(raw.rotation):positive(raw[key]))continue;
        raw[key]=defaults[key];report("objects."+id+"."+key,"几何数据无效，已使用可编辑的尺寸或位置",id);
      }
    }
  }
  return {objects,renamed,positions,substituted,replace};
}

function recoverOrder(source:Row,data:ReturnType<typeof recoverObjects>,report:Report){
  const {objects,renamed,positions}=data;
  const ordered=new Set<string>();
  if(Array.isArray(source.order))for(const key of source.order){
    const id=renamed.get(key)??key;
    if(!isId(id)||!Object.hasOwn(objects,id)||ordered.has(id)){report("order","已移除重复或不存在的对象引用");continue;}
    ordered.add(id);
  }
  if(ordered.size!==positions.size){
    report("order","已按对象清单补回缺少的图层顺序");
    for(const id of positions.keys())ordered.add(id);
  }
  return ordered;
}

function recoverMetadata(source:Row,assets:BoardDocument["assets"],report:Report){
  const meta:Row={};
  for(const key of Object.keys(source)){
    if(key==="componentDefinitions"){
      const valid=keepDefinitions(source[key],assets,report);
      if(valid)meta[key]=valid;
    }else if(key==="scriptLibrary"){
      if(validScriptLibrary(source[key]))meta[key]=source[key];
      else{
        report(key,"代码库格式异常，已保留可独立校验的模块");
        if(isRecord(source[key])){
          const keep=Object.entries(source[key]).filter(([name,text])=>validScriptLibrary({[name]:text})).slice(0,64);
          if(keep.length)meta[key]=Object.fromEntries(keep);
        }
      }
    }else if(key==="automation")meta[key]=source[key];
    else if(!["schemaVersion","id","theme","assets","objects","order","scriptObjects","flowGroups","layerLocks"].includes(key))
      report(key,"不支持的画板字段，已隔离");
  }
  return meta;
}

function prepareRecovery(source:Row,missing:ReadonlySet<string>,report:Report){
  const assets=readAssets(source.assets,missing,report);
  const data=recoverObjects(source.objects as Row,assets,report);
  const ordered=recoverOrder(source,data,report);
  const order=[...ordered];
  const id=isId(source.id)?source.id:allocateId("rescued-board"),theme=typeof source.theme==="string"?source.theme:"paper";
  if(id!==source.id)report("id","画板 ID 无效");
  if(theme!==source.theme)report("theme","画板主题无效");
  const meta=recoverMetadata(source,assets,report);
  const groups=isRecord(source.flowGroups)&&isRecord(source.flowGroups.members)?source.flowGroups.members:undefined;
  if("flowGroups" in source&&(!groups||!Object.keys(groups).length))report("flowGroups","分组表无效");
  const locks=isRecord(source.layerLocks)&&Array.isArray(source.layerLocks.ids)?source.layerLocks.ids:[];
  if("layerLocks" in source&&!locks.length)report("layerLocks","锁定列表无效");
  const {objects,substituted,replace}=data;
  const typed=objects as unknown as Record<string,BoardObject>;
  return {source,assets,objects,substituted,replace,ordered,order,id,theme,meta,groups,locks,typed,report,
    pruned:false,retriedAutomation:false};
}
type Recovery=ReturnType<typeof prepareRecovery>;

function recoveryCandidate(state:Recovery){
  const {source,locks,ordered,substituted,report,typed,groups,id,theme,assets,order,meta}=state;
  const retained=[...new Set(locks.filter(key=>isId(key)&&ordered.has(key)&&!substituted.has(key)))];
  if(retained.length!==locks.length)report("layerLocks.ids","已解除无效或占位对象的锁定");
  const derived=contentVersion(Object.values(typed));
  const originalBase=isRecord(source.flowGroups)?source.flowGroups.baseVersion:
    isRecord(source.layerLocks)?source.layerLocks.baseVersion:source.schemaVersion;
  const version=derived===1&&originalBase===2?2:derived;
  const layout=organization(version,typed,groups as GroupMembers|undefined,retained);
  if(layout.schemaVersion!==source.schemaVersion)report("schemaVersion","已按保留的内容重建内部版本");
  for(const key of ["flowGroups","layerLocks"]){
    const value=source[key];
    if(isRecord(value)&&(value.baseVersion!==version||Object.keys(value).length!==2))
      report(key,"已按现有对象修复分组或锁定信息");
  }
  return {id,theme,objects:typed,assets,order,...meta,...layout};
}

function recoverTasks(state:Recovery){
  if(!state.pruned){pruneLinks(state.typed);state.pruned=true;return;}
  for(const row of Object.values(state.objects))if(Array.isArray(row.taskLinks)){
    if(row.kind==="calendar"||row.kind==="shape")row.taskLinks=row.taskLinks.map(({group,...item})=>item);
    else delete row.taskLinks;
  }
}

function limitGeometry(state:Recovery,message:string){
  const {objects,order,replace}=state;
  let ink=0,vertices=0;
  for(const id of order){
    const row=objects[id];
    if(row.kind==="ink"&&Array.isArray(row.samples)&&(ink+=row.samples.length)>MAX_BOARD_INK_SAMPLES||
       row.kind==="path"&&Array.isArray(row.vertices)&&(vertices+=row.vertices.length)>MAX_BOARD_PATH_VERTICES)replace(id,message);
  }
}

function limitInteractions(state:Recovery){
  const {typed,objects,order,report}=state;
  let controls=0,size=0;
  const encoder=new TextEncoder();
  for(const id of order){
    const config=typed[id].interaction;
    if(!config)continue;
    const actions=[config,...config.hotspots??[]];
    const bytes=actions.reduce((n,action)=>n+(action.script?encoder.encode(action.script).length:0),0);
    if(controls+actions.length>10000||size+bytes>2*1024*1024){
      delete objects[id].interaction;
      report("objects."+id+".interaction","联动超出画板容量，已隔离该配置",id);
    }else{controls+=actions.length;size+=bytes;}
  }
}

function collectRepairs(state:Recovery,candidate:BoardDocument,errors:readonly ValidationIssue[]){
  const {objects,replace,report,meta}=state;
  const rows=new Map<string,ValidationIssue[]>();
  for(const error of errors){
    const {path,message}=error;
    if(message==="cyclic connector binding"){isolateCycles(objects,replace);continue;}
    const owner=path.startsWith("objects.")&&issueOwner(objects,error);
    if(owner){
      const batch=rows.get(owner)??[];
      batch.push(error);rows.set(owner,batch);continue;
    }
    report(path,message);
    if(path.startsWith("flowGroups"))state.groups=undefined;
    else if(path.startsWith("componentDefinitions"))delete meta.componentDefinitions;
    else if(path==="automation"&&!state.retriedAutomation){
      state.retriedAutomation=true;
      const keep=keepAutomation(meta.automation,candidate);
      if(keep)meta.automation=keep;else delete meta.automation;
    }else if(path==="taskLinks"){
      recoverTasks(state);
    }else if(path==="objects")limitGeometry(state,message);
    else if(path==="schemaVersion"&&!rows.size)limitInteractions(state);
    else delete meta[path];
  }
  return rows;
}

function repairFields(state:Recovery,id:string,batch:ValidationIssue[]){
  const {objects,assets,substituted,report}=state,row=objects[id];
  let changed=false;
  for(const error of batch){
    const key=error.path.slice(9+id.length);
    if(row.kind==="connector"&&(key==="from"||key==="to")){
      const end=row[key];
      if(isRecord(end)&&end.kind==="anchor"&&isId(end.objectId)&&substituted.has(end.objectId)){
        row[key]={kind:"anchor",objectId:end.objectId,relative:{x:.5,y:.5}};
        report(error.path,"原绑定位置失效，已将端点连接到对应的占位标记",id);
        changed=true;continue;
      }
    }
    if(key&&repairField(row,key,error,assets)){
      report(error.path,error.message,id);changed=true;
    }
  }
  return changed;
}

function repairRows(state:Recovery,rows:Map<string,ValidationIssue[]>,pass:number){
  const {objects,substituted,replace,report}=state;
  for(const [id,batch] of rows){
    const row=objects[id];
    if(substituted.has(id))continue;
    // Invalid nodes temporarily invalidate their ports. Give them a
    // chance to recover before touching any dependent line.
    if(pass<4&&row.kind==="connector"&&batch.every(e=>e.path.endsWith(".from")||e.path.endsWith(".to"))&&
        [row.from,row.to].some(end=>isRecord(end)&&isId(end.objectId)&&rows.has(end.objectId)&&objects[end.objectId].kind!=="connector"))continue;
    const changed=repairFields(state,id,batch);
    if(!changed&&pass<3&&repairStyle(row)){
      report(batch[0].path,batch[0].message,id);continue;
    }
    if(!changed||pass>=4)replace(id,batch[0].message);
  }
}

/** Last resort for an owned recovery copy. Never used by the normal reader
 * or encoder. All retries operate on batches, not one full scan per object. */
export function rescueDocument(input:unknown,missing:ReadonlySet<string>=new Set()):
    {document:BoardDocument;issues:RescueIssue[]}|undefined{
  if(!isRecord(input)||!DOCUMENT_SCHEMA_VERSIONS.some(version=>version===input.schemaVersion)||
      !isRecord(input.objects)||!Object.keys(input.objects).length)return;
  const issues:RescueIssue[]=[],seen=new Set<string>();
  const report:Report=(path,reason,objectId,placeholder)=>{
    const key=path+"\0"+reason+(placeholder?"\0placeholder":"");
    if(seen.has(key))return;
    seen.add(key);
    issues.push({path,reason:explanations.get(reason)??reason,...(objectId?{objectId}:{}),...(placeholder?{placeholder:true}:{})});
  };
  try{
    const source=structuredClone(input);
    if(!missing.size){
      const document=tryOriginal(source,report);
      if(document)return {document,issues};
    }
    const state=prepareRecovery(source,missing,report);
    const {objects,order,replace}=state;
    let isolated=false;
    for(let pass=0;pass<8;pass++){
      const candidate=recoveryCandidate(state);
      let errors:readonly ValidationIssue[];
      try{
        const document=readHistoryInput(candidate);
        return {document:withNumbers(document,source.scriptObjects,report),issues};
      }catch(error){
        if(!(error instanceof DocumentValidationError)){
          if(isolated)return;
          isolated=true;
          // Legacy validators may throw before collecting a field path.
          // Probe each row once with constant-size surroundings, then
          // validate the full references together on the next pass.
          for(const id of order)try{
            validateDocument({...empty,schemaVersion:15,objects:{[id]:objects[id]},order:[id]});
          }catch{replace(id,"无法解析对象结构");}
          continue;
        }
        errors=error.issues;
      }
      const rows=collectRepairs(state,candidate,errors);
      repairRows(state,rows,pass);
    }
  }catch{/* An unreadable input must never become an empty replacement. */}
  return;
}

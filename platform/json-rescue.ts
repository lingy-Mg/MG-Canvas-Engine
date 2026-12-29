import {assertDocument,contentVersion,DOCUMENT_SCHEMA_VERSIONS,FILE_ASSET_MIME,isId,isRecord,organization,readDocument,validateDocument} from "../core/document.ts";
import type {BoardAsset,BoardDocument,BoardObject,GroupMembers} from "../core/document.ts";
import {rescueDocument,type RescueIssue} from "../core/document-rescue.ts";
import {assertAsset,assetByteLimit,MAX_TOTAL_ASSET_BYTES,type AssetPayload} from "../features/image-assets.ts";
import {expandObject} from "./editable-project.ts";
import {EDITABLE_PROJECT_VERSION,PROJECT_NAME} from "./project-format.ts";
import {decodeBase64,MAX_PROJECT_CHARS,readLegacyDocument,readProjectNames,type ProjectPackage} from "./project.ts";

type Row=Record<string,unknown>;
const knownSchema=(value:unknown)=>DOCUMENT_SCHEMA_VERSIONS.some(version=>version===value);
function recognized(data:unknown):data is Row{
  if(!isRecord(data))return false;
  if(!("format" in data))return !("version" in data)&&knownSchema(data.schemaVersion);
  if(data.format===PROJECT_NAME&&data.version===EDITABLE_PROJECT_VERSION)
    return !("schemaVersion" in data)&&(!("baseVersion" in data)||data.baseVersion===2);
  return (data.format===PROJECT_NAME||data.format==="mg-canvas.archive")&&data.version===1&&
    isRecord(data.document)&&knownSchema(data.document.schemaVersion);
}

// Only split on delimiters outside strings and balanced containers. Reparse
// complete slices with JSON.parse, never as expressions. An ambiguous boundary,
// unclosed string or broken identity must fail closed, including ZIP manifests.
function salvageSyntax(text:string,issues:RescueIssue[]){
  const bad=()=>new Error("JSON 边界不明确。");
  const report=(path:string,offset:number,reason:string)=>{
    if(issues.length>=512)throw bad();
    issues.push({path:path||"$",reason:reason+"（第 "+(offset+1)+" 个字符）"});
  };
  // Pass one complete field at a time, without buffering all offsets in large boards.
  function scan(start:number,end:number,list:boolean,visit:(begin:number,end:number,colon:number)=>void){
    const stack:string[]=[];
    let begin=start+1,colon=-1;
    for(let i=begin;i<end;i++){
      const c=text[i];
      if(c==='"'){
        for(i++;i<end&&text[i]!=='"';i++)if(text[i]==="\\")i++;
        if(i>=end)throw bad();
        continue;
      }
      if(c==="{"||c==="["){
        if(stack.length>=128)throw bad();
        stack.push(c==="{"?"}":"]");continue;
      }
      if(i<end-1&&(c==="}"||c==="]")){
        if(stack.pop()!==c)throw bad();
        continue;
      }
      if(stack.length)continue;
      if(c===":"&&!list){
        if(colon!==-1)throw bad();
        colon=i;
      }
      if(c!==","&&i!==end-1)continue;
      visit(begin,i,colon);
      begin=i+1;colon=-1;
    }
    if(stack.length)throw bad();
  }
  function part(start:number,end:number,path:string,level:number):unknown{
    while(start<end&&/[ \r\n\t]/.test(text[start]))start++;
    while(end>start&&/[ \r\n\t]/.test(text[end-1]))end--;
    if(level)try{return JSON.parse(text.slice(start,end));}catch{/* Try its children only. */}
    if(level>16)throw bad();
    const list=text[start]==="[";
    if(!(list&&text[end-1]==="]"||text[start]==="{"&&text[end-1]==="}")){
      if(!level)throw bad();
      report(path,start,"JSON 值无法解析");
      return null;
    }
    const object:Row=Object.create(null),array:unknown[]=[];
    function child(from:number,to:number,field:string){
      const first=issues.length;
      try{return part(from,to,field,level+1);}
      catch(error){
        // The parent scanner established a whole record boundary. A bad
        // member separator in this row does not invalidate its neighbours.
        if(!["objects","assets","document.objects","document.assets"].includes(path))throw error;
        report(field,from,"此条记录的 JSON 结构无效");
        return null;
      }finally{
        // Capture the exact dictionary key here. IDs may contain dots, so
        // splitting the error path afterwards can mark a different object.
        if(!list&&(path==="objects"||path==="document.objects")){
          const id=field.slice(path.length+1);
          if(isId(id))for(let i=first;i<issues.length;i++)issues[i].objectId=id;
        }
      }
    }
    scan(start,end,list,(begin,i,colon)=>{
      if(i===end-1&&!text.slice(begin,i).trim()){
        if(begin>start+1)report(path,begin-1,"已忽略多余的尾逗号");
      }else if(list){
        array.push(child(begin,i,path+"["+array.length+"]"));
      }else{
        let key:unknown;
        if(colon!==-1)try{key=JSON.parse(text.slice(begin,colon));}catch{/* Malformed property name. */}
        if(typeof key!=="string"){
          if(!level||path==="document")throw bad();
          report(path,begin,"JSON 字段名无法解析");
        }else{
          if(Object.hasOwn(object,key))throw bad();
          object[key]=child(colon+1,i,path?path+"."+key:key);
        }
      }
    });
    return list?array:object;
  }
  return part(0,text.length,"",0);
}

/** Recovery entry only. The normal project and ZIP readers stay strict. */
export function parseDamagedJson(text:string):{value:unknown;issues:RescueIssue[]}|undefined{
  if(typeof text!=="string"||!text.length||text.length>MAX_PROJECT_CHARS)return;
  const issues:RescueIssue[]=[];
  text=text.replace(/^\uFEFF/,"");
  let value:unknown;
  try{value=JSON.parse(text);}
  catch{
    try{value=salvageSyntax(text,issues);}catch{return;}
  }
  if(recognized(value))return {value,issues};
}

function reason(error:unknown){
  return error instanceof Error?error.message.slice(0,240):"内容无效。";
}

// Keep the resource and its bytes together. A bad row never licenses a
// placeholder payload or prevents another attachment from being decoded.
function recoverAssets(data:Row,raw:Row,editable:boolean,issues:RescueIssue[]){
  const assets:Record<string,BoardAsset>=Object.create(null),bytes=new Map<string,Uint8Array>();
  const missing=new Set<string>();
  let total=0;
  function accept(id:string,meta:unknown,payload:unknown,path:string,source:string){
    if(bytes.has(id)){issues.push({path,reason:"资源 ID 重复，已保留第一份完整数据。"});return;}
    if(!isId(id)||!isRecord(meta)){
      missing.add(id);issues.push({path,reason:"资源标识或描述无效。"});return;
    }
    const clean=(meta.mime===FILE_ASSET_MIME?{id,mime:meta.mime,byteLength:meta.byteLength}:
      {id,mime:meta.mime,pixelWidth:meta.pixelWidth,pixelHeight:meta.pixelHeight}) as BoardAsset;
    try{
      const limit=Math.min(assetByteLimit(clean),MAX_TOTAL_ASSET_BYTES-total);
      const original=decodeBase64(payload,limit);
      if(original.length>limit)throw new Error("资源超出容量限制。");
      assertAsset(clean,original);
      if(meta.id!==id||Object.keys(meta).some(k=>!Object.hasOwn(clean,k)))
        issues.push({path,reason:"已按资源键及原始数据校正资源描述。"});
      missing.delete(id);assets[id]=clean;bytes.set(id,original);total+=original.length;
    }catch(error){
      missing.add(id);issues.push({path:source,reason:reason(error)});
    }
  }
  if(editable){
    if(Array.isArray(data.assets)){
      for(const [index,row] of data.assets.entries()){
        const path="assets["+index+"]";
        if(!isRecord(row)||!isId(row.id)){issues.push({path,reason:"资源缺少有效 ID。"});continue;}
        const {base64,...meta}=row;
        accept(row.id,meta,base64,path,path+".base64");
      }
    }else if(data.assets!==undefined)issues.push({path:"assets",reason:"资源列表应为数组。"});
  }else{
    const wrapped=data!==raw,prefix=wrapped?"document.assets":"assets";
    const payload=wrapped&&isRecord(data.assets)?data.assets:{};
    if(wrapped&&!isRecord(data.assets))issues.push({path:"assets",reason:"工程缺少有效的资源数据表。"});
    if(!isRecord(raw.assets))issues.push({path:prefix,reason:"画板缺少有效的资源描述表。"});
    const meta=isRecord(raw.assets)?raw.assets:{};
    for(const [id,row] of Object.entries(meta))accept(id,row,payload[id],prefix+"."+id,"assets."+id);
    for(const id of Object.keys(payload))if(!Object.hasOwn(meta,id))
      issues.push({path:"assets."+id,reason:"数据没有对应的资源描述。"});
  }
  return {assets,bytes,missing};
}

const bookFields=["scriptObjects","scriptLibrary","automation","componentDefinitions"];
const editableFields=new Set(["format","version","title","fileName","view","id","theme","baseVersion",
  "objects","groups","lockedIds","assets",...bookFields]);
function expandRows(rows:readonly unknown[],issues:RescueIssue[],paths:Map<string,string>){
  const objects:Row=Object.create(null),order:string[]=[],expanded:BoardObject[]=[];
  const reserved=new Set(rows.map(row=>isRecord(row)?row.id:undefined));
  let serial=0;
  for(const [index,row] of rows.entries()){
    const path="objects["+index+"]";
    const original=isRecord(row)?row.id:undefined;
    let id:string;
    if(isId(original)&&!Object.hasOwn(objects,original))id=original;
    else{
      do{id="rescued-"+(++serial);}while(reserved.has(id));
      issues.push({path:path+".id",objectId:id,reason:"对象 ID 无效或重复，已分配独立 ID。"});
    }
    order.push(id);paths.set("objects."+id,path);
    if(!isRecord(row)){objects[id]=null;continue;}
    try{
      const item=expandObject({...row,id},path);
      objects[id]=item;expanded.push(item);
    }catch(error){
      issues.push({path,reason:reason(error),objectId:id});
      objects[id]={...row,id};
    }
  }
  return {objects,order,expanded};
}

function editableInput(data:Row,issues:RescueIssue[],paths:Map<string,string>):Row|undefined{
  if(!Array.isArray(data.objects)||!data.objects.some(row=>isRecord(row)&&(isId(row.id)||typeof row.kind==="string")))return;
  for(const key of Object.keys(data))if(!editableFields.has(key))
    issues.push({path:key,reason:"易读工程没有这个字段，已忽略。"});
  const {objects,order,expanded}=expandRows(data.objects,issues,paths);
  if(Array.isArray(data.assets))for(const [index,row] of data.assets.entries())
    if(isRecord(row)&&isId(row.id))paths.set("assets."+row.id,"assets["+index+"]");
  const derived=contentVersion(expanded),base=data.baseVersion===2&&derived===1?2:derived;
  if(data.baseVersion!==undefined&&derived!==1)issues.push({path:"baseVersion",reason:"已按实际对象校正基础版本。"});
  const groups=isRecord(data.groups)?data.groups as GroupMembers:undefined;
  const locks=Array.isArray(data.lockedIds)&&data.lockedIds.length?data.lockedIds:undefined;
  if(data.groups!==undefined&&!groups)issues.push({path:"groups",reason:"分组表格式无效。"});
  if(data.lockedIds!==undefined&&!locks)issues.push({path:"lockedIds",reason:"锁定列表无效。"});
  const input:Row={id:data.id,theme:data.theme===undefined?"paper":data.theme,objects,order,
    ...organization(base,objects as Record<string,BoardObject>,groups,locks)};
  for(const key of bookFields)if(key in data)input[key]=data[key];
  paths.set("flowGroups.members","groups");paths.set("layerLocks.ids","lockedIds");
  return input;
}

function originalPath(path:string,paths:Map<string,string>){
  for(let key=path;key;key=key.slice(0,Math.max(0,key.lastIndexOf(".")))){
    const source=paths.get(key);
    if(source)return source+path.slice(key.length);
  }
  return path;
}

const legacyColumns=["uneditedConnectors","shadowlessImages","portCurves","autoFrom","autoTo","flowLabelSizes",
  "flowLabelWeights","flowLabelDirections","flowNodeStyles","mindLayouts","fishboneDirections","mindStructureOptions",
  "mindDensities","topicCompletions","topicDates","topicEndDates","topicTasks","topicStructureData","topicBranchStructures",
  "topicBranchSides","topicNotes","topicAlignments","topicImages","flowImages","outlinePatterns","wireframes","connectorStyles","flowNotes"];

type Entry={id:string;topic?:string;value:unknown};
function columnEntries(key:string,value:unknown){
  if(!Array.isArray(value)&&!isRecord(value)||key==="topicStructureData")return [];
  const entries:Entry[]=[];
  for(const [id,row] of Object.entries(value)){
    if(key.startsWith("topic")&&isRecord(row)&&Object.keys(row).length){
      for(const [topic,field] of Object.entries(row))entries.push({id,topic,value:field});
    }else entries.push({id,value:row});
  }
  return entries;
}

function columnData(entries:Entry[],list:boolean){
  if(list)return entries.map(entry=>entry.value);
  const result:Row=Object.create(null);
  for(const {id,topic,value} of entries){
    if(topic===undefined)result[id]=value;
    else ((result[id]??=Object.create(null)) as Row)[topic]=value;
  }
  return result;
}

function legacyFields(data:Row,document:BoardDocument,issues:RescueIssue[]){
  const read=(fields:Row)=>{
    const result=readLegacyDocument({...fields,document});
    assertDocument(result);
    return result;
  };
  try{return read(data);}catch{/* Isolate invalid compatibility fields below. */}
  const kept:Row={};
  let result=read(kept);
  // Retrying a compatibility overlay validates the full tree. Bound that
  // cost even if every single entry in a large style table is malformed.
  let budget=32;
  for(const key of legacyColumns){
    if(!Object.hasOwn(data,key))continue;
    const value=data[key];
    try{
      result=read({...kept,[key]:value});kept[key]=value;
    }catch(error){
      const entries=columnEntries(key,value),list=Array.isArray(value);
      let accepted:Entry[]=[];
      function isolate(start:number,end:number,problem:unknown){
        if(end-start<=1||budget<2){
          const item=end-start===1?entries[start]:undefined;
          const path=!item?key:list?key+"["+item.id+"]":key+"."+item.id+(item.topic?"."+item.topic:"");
          const owner=item&&(list?item.value:item.id);
          issues.push({path,reason:reason(problem),...(isId(owner)&&Object.hasOwn(document.objects,owner)&&{objectId:owner})});
          return;
        }
        // Sparse damage in a large style table should not discard all the
        // valid entries. Split only failed batches, in their original order.
        budget-=2;
        const mid=Math.floor((start+end)/2);
        for(const [from,to] of [[start,mid],[mid,end]]){
          const batch=accepted.concat(entries.slice(from,to)),field=columnData(batch,list);
          try{
            result=read({...kept,[key]:field});kept[key]=field;accepted=batch;
          }catch(next){isolate(from,to,next);}
        }
      }
      isolate(0,entries.length,error);
    }
  }
  return result;
}

function noteEditableIssues(input:Row,document:BoardDocument,paths:Map<string,string>,issues:RescueIssue[]){
  // readDocument can migrate fractional geometry from old raw snapshots.
  // In an editable file it was an error, so record the migrated rows too.
  if(!issues.length)for(const issue of validateDocument(input))
    issues.push({path:originalPath(issue.path,paths),reason:issue.message});
  if(!issues.length)return;
  for(const issue of issues){
    const index=/^objects\[(\d+)\]/.exec(issue.path);
    if(index&&!issue.objectId)issue.objectId=document.order[Number(index[1])];
  }
}

/** Editor-only salvage. Callers must retain the source and open a detached
 * copy. All accepted documents and original bytes pass the regular checks. */
export function rescueJsonProject(text:string):ProjectPackage|undefined{
  try{
    const parsed=parseDamagedJson(text);
    if(!parsed||!isRecord(parsed.value)||parsed.value.format==="mg-canvas.archive")return;
    const {value:data,issues}=parsed;
    const editable=data.version===EDITABLE_PROJECT_VERSION,wrapped=data.version===1;
    const paths=new Map<string,string>();
    const raw=editable?editableInput(data,issues,paths):wrapped?data.document:data;
    if(!isRecord(raw)||!isRecord(raw.objects)||!Object.keys(raw.objects).length)return;
    const {assets,bytes,missing}=recoverAssets(data,raw,editable,issues);
    const input:Row={...raw,assets};
    // Old numbered cards used a stroke token to hold their real kind. Check
    // their numbering only once that token has been unpacked by the v1 reader.
    const numbered=!editable&&"scriptObjects" in raw&&Object.values(raw.objects).some(item=>
      isRecord(item)&&item.kind==="shape"&&typeof item.stroke==="string"&&item.stroke.startsWith("mgcanvas:card-style/1:"));
    if(numbered)delete input.scriptObjects;
    function repair(value:Row){
      const recovered=rescueDocument(value,missing);
      if(!recovered)return;
      for(const issue of recovered.issues){
        const path=wrapped?(issue.path==="$"?"document":"document."+issue.path):originalPath(issue.path,paths);
        issues.push({...issue,path});
      }
      return recovered.document;
    }
    let document=repair(input);
    if(!document)return;
    if(!editable)document=legacyFields(wrapped?data:{},document,issues);
    if(numbered)document=repair({...document,scriptObjects:raw.scriptObjects});
    if(!document||!document.order.length)return;
    const names=readProjectNames(data);
    for(const key of ["title","fileName","view"] as const)
      if(key in data&&!names[key])issues.push({path:key,reason:"已忽略无效的工程信息。"});
    if(editable)noteEditableIssues(input,document,paths,issues);
    if(!issues.length)return;
    const payload:AssetPayload[]=[];
    for(const [id,meta] of Object.entries(document.assets)){
      const original=bytes.get(id);
      if(!original)return;
      assertAsset(meta,original);
      payload.push({meta,bytes:original});
    }
    const checked=readDocument(document);
    assertDocument(checked);
    return {document:checked,assets:payload,...names,...(editable?{encoding:"editable"}:{}),rescueIssues:issues};
  }catch{return;}
}

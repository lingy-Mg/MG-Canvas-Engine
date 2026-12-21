import type {BoardDocument} from "../core/document.ts";
import {flowGroupOf} from "../core/flow-groups.ts";
import {buildScene,groupBounds} from "../scene/board.ts";
import {scriptObjects} from "./script-objects.ts";
import {appMembers} from "./app-package.ts";
import {moduleLinks,resolveAppSource} from "./interaction-modules.ts";
import {lookup} from "./interaction-edits.ts";
import {compatibilityReport} from "./app-compatibility.ts";
import {libraryUsers,libraryDependents,libraryIssues} from "./code-library.ts";

type Available=(id:string)=>boolean;
type Args=Record<string,unknown>;
export function describeMembers(doc:BoardDocument,id:string,keys:readonly string[]){
  const index=scriptObjects(doc),aliases=doc.objects[id].interaction?.aliases??{};
  const names=new Map<string,string[]>();
  for(const [slot,ref] of Object.entries(aliases))if(!ref.lost){
    if(!names.has(ref.id))names.set(ref.id,[]);
    names.get(ref.id)!.push(slot);
  }
  return keys.map(key=>{
    const item=doc.objects[key],entry=index.identify({id:key});
    const kind=item.interaction?.kind??item.kind;
    const role=key===id?"owner":item.interaction?"control":names.has(key)?"target":item.kind==="connector"?"connector":"member";
    return {id:key,role,kind,name:(entry?.name??key).slice(0,80),number:entry?.id,
      group:flowGroupOf(doc,key),aliases:names.get(key)};
  });
}

function pageNumber(value:unknown,fallback:number,max:number){
  if(value===undefined)return fallback;
  if(typeof value!=="number"||!Number.isSafeInteger(value)||value<0||value>max)
    throw new Error("分页参数需要 0 到 "+max+" 的整数");
  return value;
}

/** Inspection is read-only. Do not copy source text or entire control configurations into a plan. */
export function inspectApp(doc:BoardDocument,id:string,args:Args,available:Available){
  const ids=appMembers(doc,id,available);
  const report=compatibilityReport(doc,id,available),c=doc.objects[id].interaction!,links=moduleLinks(c);
  const scene=buildScene(doc,undefined,ids),bounds=groupBounds(scene);
  const members=describeMembers(doc,id,ids);
  const roles:Record<string,number>={};
  for(const row of members)roles[row.role]=(roles[row.role]??0)+1;
  const limit=pageNumber(args.limit,12,100),offset=pageNumber(args.offset,0,1000);
  if(args.query!==undefined&&(typeof args.query!=="string"||args.query.length>160))throw new Error("query 最多 160 字");
  const q=String(args.query??"").trim().toLowerCase();
  const matches=q?members.filter(m=>[m.id,m.name,m.kind,m.role,m.number,...m.aliases??[]].some(s=>s?.toLowerCase().includes(q))):members;
  const found=new Map(scene.map(g=>[g.id,g.bounds]));
  const code=(links.instance?[links.instance]:links.uses).map(slot=>c.aliases?.[slot]?.id).filter(key=>key&&available(key));
  let libraries=links.libraries??[];
  if(links.instance||links.uses.length){
    try{libraries=resolveAppSource(c,lookup(doc),available).libraries??libraries;}
    catch{/* The compatibility report carries the reference error. */}
  }
  return {id,memberCount:ids.length,roles,bounds,code,libraries,matches:matches.length,
    members:matches.slice(offset,offset+limit).map(row=>({...row,bounds:found.get(row.id)})),
    ...(limit&&offset+limit<matches.length?{nextOffset:offset+limit}:{}),
    compatibility:{valid:report.valid,repairable:report.repairable,issues:report.issues.slice(0,8),
      checked:report.members.length,affected:report.members.filter(m=>m.issues.length||m.missing.length||m.incompatible.length||m.extra.length).slice(0,10)}};
}

export function inspectLibrary(doc:BoardDocument,args:Args,available:Available){
  const {name,includeSource=false}=args,library=doc.scriptLibrary??{};
  if(name!==undefined&&(typeof name!=="string"||!Object.hasOwn(library,name)))throw new Error("找不到此模块");
  if(typeof includeSource!=="boolean"||(includeSource&&!name))throw new Error("查看源码需指定一个模块名，includeSource 使用布尔值");
  const names=typeof name==="string"?[name]:Object.keys(library);
  return {modules:names.map(key=>{
    const users=libraryUsers(doc,key).filter(available);
    return {name:key,length:library[key].length,userCount:users.length,...(name?{users:users.slice(0,100),
      dependents:libraryDependents(doc,key),issues:libraryIssues(doc,key,available).slice(0,10)}:{}),
      ...(includeSource?{source:library[key]}:{})};
  })};
}

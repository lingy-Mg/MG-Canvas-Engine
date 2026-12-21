import type {BoardDocument} from "../core/document.ts";
import type {Transaction} from "../core/history.ts";
import {moduleName,validScriptLibrary} from "../core/script-library.ts";
import {checkLibrarySource} from "./interaction-script.ts";
import {lookup} from "./interaction-edits.ts";
import {resolveAppSource} from "./interaction-modules.ts";
import {libraryDependents,libraryUsers} from "./app-dependencies.ts";
export {libraryDependents,libraryUsers} from "./app-dependencies.ts";
import {verifyLibraryUpdate} from "./app-compatibility.ts";

function check(doc:BoardDocument,name:string){
  const script="app()\nuse library("+JSON.stringify(name)+")";
  const linked=resolveAppSource({version:2,kind:"button",command:"script",script},lookup(doc));
  checkLibrarySource(linked.source,linked);
}
export function libraryIssues(doc:BoardDocument,name:string,available:(id:string)=>boolean=id=>!!doc.objects[id]):string[]{
  try{
    check(doc,name);
    verifyLibraryUpdate(doc,doc,name,available,libraryUsers(doc,name));
    return [];
  }catch(error){return [(error as Error).message];}
}

/** A single edit updates the text, never the calling objects. Check all
 * transitive consumers against the candidate before publishing the patch. */
export function libraryPlan(doc:BoardDocument,name:string,source:string|null,
    available:(id:string)=>boolean=id=>!!doc.objects[id]):Transaction{
  if(!moduleName(name))throw new Error("名称请以字母或汉字开头，最多 48 字，可含数字、点、横线和下划线");
  const current=doc.scriptLibrary?.[name],label=source===null?"删除代码模块":current?"编辑代码模块":"新建代码模块";
  if(source===null&&current===undefined)throw new Error("找不到代码库模块 · "+name);
  if(current===source)return {label,patches:[]};
  const users=libraryUsers(doc,name),others=libraryDependents(doc,name);
  if(source===null){
    if(users.length||others.length)throw new Error("模块仍被 "+users.length+" 个应用和 "+others.length+" 个模块引用，请先解除引用");
  }else{
    const scriptLibrary={...doc.scriptLibrary,[name]:source};
    if(!validScriptLibrary(scriptLibrary))throw new Error("代码库最多 64 个模块，每个模块不能为空且不超过 16 KiB");
    const after={...doc,scriptLibrary};
    check(after,name);
    for(const other of others)check(after,other);
    verifyLibraryUpdate(doc,after,name,available,users);
  }
  return {label,patches:[{op:"setScriptModule",name,source}]};
}

import type {BoardDocument,BoardObject} from "../core/document.ts";
import type {Transaction} from "../core/history.ts";
import type {Reference} from "../core/interactions.ts";
import {parameterLabel} from "./interaction-values.ts";
import {numberScriptObjects,scriptKey,scriptMembers,validScriptName} from "../core/script-identities.ts";

export type ScriptObject=Readonly<{id:string;name:string;customName?:string;ref:Reference}>;
export type ScriptObjectIndex=Readonly<{
  list:readonly ScriptObject[];
  resolve:(idOrName:string)=>Reference;
  identify:(ref:Reference)=>ScriptObject|undefined;
}>;
// An undo stack can retain 100 documents. Do not pin a full reverse index per
// historical document after its inspector has closed.
const cache=new WeakMap<BoardDocument,WeakRef<ScriptObjectIndex>>();

function title(item:BoardObject,topicId?:string){
  switch(item.kind){
    case "mindmap":return item.topics[topicId??item.rootId].text.trim();
    case "connector":return item.label.trim();
    case "shape":{
      if(!item.content)return parameterLabel(item.label,item.interaction).trim();
      const first=item.label.trimStart().split("\n",1)[0].trim();
      return item.content.kind==="markdown"?first.replace(/^#{1,6}\s+/,""):first;
    }
    case "text":return item.text.trimStart().split("\n",1)[0].trim();
    case "section":return item.title.trim();
    case "attachment":return item.name;
    case "calendar":return item.month;
    case "table":return item.cells[0][0].text.trim();
    default:return "";
  }
}

/** Resolve once when authoring. Stored references keep the immutable engine
 * IDs, so future title changes or duplicate names cannot redirect a script. */
export function scriptObjects(doc:BoardDocument):ScriptObjectIndex{
  const known=cache.get(doc)?.deref();
  if(known)return known;
  const book=doc.scriptObjects??numberScriptObjects(doc);
  const byId=new Map<string,ScriptObject>(),byKey=new Map<string,ScriptObject>();
  const byName=new Map<string,ScriptObject|null>();
  function entryFor(item:BoardObject,key:string,topicId?:string){
    const id=book.ids[key],customName=book.names?.[key];
    const ref=Object.freeze(topicId?{id:item.id,topicId}:{id:item.id});
    const name=customName||title(item,topicId)||id;
    const entry=Object.freeze({id,name,ref,...(customName?{customName}:{})});
    byKey.set(key,entry);
    return entry;
  }
  let list:readonly ScriptObject[]|undefined;
  function collect(){
    if(list)return list;
    const rows:ScriptObject[]=[];
    for(const {item,key,topicId} of scriptMembers(doc)){
      const entry=byKey.get(key)??entryFor(item,key,topicId);
      rows.push(entry);
      byId.set(entry.id,entry);
      byName.set(entry.name,byName.has(entry.name)?null:entry);
    }
    list=Object.freeze(rows);
    return list;
  }
  const index:ScriptObjectIndex=Object.freeze({
    get list(){return collect();},
    resolve(idOrName:string){
      collect();
      const key=idOrName.trim();
      const entry=byId.get(key)??byName.get(key);
      if(entry===null)throw new Error("存在同名对象「"+key+"」，请改用编程 ID");
      if(!entry)throw new Error("未找到对象「"+key+"」");
      return entry.ref;
    },
    identify(ref:Reference){
      const key=scriptKey(doc,ref);
      if(key===undefined)return;
      // The property panel usually asks for just its own ID.
      const item=doc.objects[ref.id];
      return byKey.get(key)??entryFor(item,key,item.kind==="mindmap"?ref.topicId??item.rootId:undefined);
    }
  });
  if(Object.isFrozen(doc))cache.set(doc,new WeakRef(index));
  return index;
}

/** Empty names restore the live title. Renaming does not alter displayed text. */
export function renameScriptObject(doc:BoardDocument,ref:Reference,name:string):Transaction{
  const key=scriptKey(doc,ref);
  if(!key||ref.row!==undefined||ref.columnId)throw new Error("请选择现有对象或脑图主题");
  name=name.trim();
  if(name&&!validScriptName(name))throw new Error("编程名称限 120 个字符，不能换行或使用保留的编号");
  return {label:"修改编程名称",patches:[{op:"setScriptName",key,name}]};
}

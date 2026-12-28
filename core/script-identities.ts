import type {BoardDocument,BoardObject} from "./document.ts";
import type {CardKind} from "./card.ts";
import type {ControlKind,Reference} from "./interactions.ts";
import {walkTopics} from "./topic-tree.ts";

// Keys contain only immutable storage IDs. A topic ID is local to its own map.
// A table contributes one identity regardless of its dimensions.
export type ScriptIdentities=Readonly<{
  last:Readonly<Record<string,number>>;
  ids:Readonly<Record<string,string>>;
  names?:Readonly<Record<string,string>>;
}>;
const kinds={shape:"流程图",connector:"连线",mindmap:"脑图",text:"文字",image:"图片",attachment:"附件",
  ink:"笔迹",path:"路径",table:"表格",calendar:"日历",timer:"计时器",gantt:"甘特图",section:"区域框"} satisfies Record<BoardObject["kind"],string>;
const controls={button:"按钮",checkbox:"复选框",switch:"开关",select:"下拉框",radio:"单选",multi:"多选",
  text:"输入框",textarea:"多行输入",number:"数字框",range:"滑块",date:"日期",dates:"日期范围",
  task:"任务",progress:"进度条",display:"动态文本",variable:"共享变量",form:"表单"
} satisfies Record<Exclude<ControlKind,"hotspot">,string>;
// Allocation and validation must use the same prefixes, even after all cards of a kind are deleted.
const cards={tier:"分档榜单",sticky:"便签",markdown:"文档",calculator:"计算卡片",todo:"待办清单"} satisfies Record<CardKind,string>;
const types=new Set([...Object.values(kinds),...Object.values(controls),...Object.values(cards),"主题","Web"]);

export function scriptType(item:BoardObject){
  if(item.kind==="attachment"&&item.web)return "Web";
  if(item.kind==="shape"){
    if(item.content)return cards[item.content.kind];
    if(item.assetId)return "图片";
    const c=item.interaction;
    if(c&&c.kind!=="hotspot"&&!c.sourceTopic)return c.kind==="gantt"?"甘特图":controls[c.kind];
  }
  return kinds[item.kind];
}

export function scriptKey(doc:BoardDocument,ref:Reference){
  const item=doc.objects[ref.id];
  if(!item||ref.lost||!Object.hasOwn(doc.objects,ref.id))return;
  if(ref.topicId&&item.kind!=="mindmap"||ref.row!==undefined&&item.kind!=="table")return;
  if(item.kind==="mindmap"&&ref.topicId&&ref.topicId!==item.rootId)
    return Object.hasOwn(item.topics,ref.topicId)?ref.id+"/"+ref.topicId:undefined;
  return ref.id;
}

export function* scriptMembers(doc:BoardDocument){
  for(const id of doc.order){
    const item=doc.objects[id];
    yield {key:id,type:scriptType(item),item,topicId:item.kind==="mindmap"?item.rootId:undefined};
    if(item.kind==="mindmap")for(const {topic,parentId} of walkTopics(item)){
      if(parentId!==null)yield {key:id+"/"+topic.id,type:"主题",item,topicId:topic.id};
    }
  }
}

const format=(type:string,n:number)=>type+String(n).padStart(2,"0");
const validNumber=(value:unknown):value is number=>typeof value==="number"&&Number.isSafeInteger(value)&&value>0;
const record=(v:unknown):v is Record<string,unknown>=>typeof v==="object"&&v!==null&&!Array.isArray(v)&&
  (Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
export function validScriptName(name:unknown):name is string{
  return typeof name==="string"&&name.length>0&&name.length<=120&&name===name.trim()&&!/[\u0000-\u001f\u007f]/.test(name)&&
    !(/^\D+\d{2,}$/.test(name)&&types.has(name.replace(/\d+$/,"")));
}

/** Called only after tree validation. Reject dangling entries and duplicate public IDs. */
export function validScriptIdentities(doc:BoardDocument){
  const book=doc.scriptObjects;
  if(!record(book)||!record(book.last)||!record(book.ids)||Object.keys(book).some(k=>!["ids","last","names"].includes(k)))return false;
  for(const [type,n] of Object.entries(book.last))if(!types.has(type)||!validNumber(n))return false;
  // Both ranges were once legal as custom names. Preserve old names without assigning them as new IDs.
  const legacyName=(name:unknown)=>typeof name==="string"&&name.length<=120&&/^(Web|计算卡片)\d{2,}$/.test(name);
  if("names" in book&&(!record(book.names)||Object.entries(book.names).some(([key,name])=>
    !Object.hasOwn(book.ids,key)||!validScriptName(name)&&!legacyName(name))))return false;
  const seen=new Set<string>();
  for(const {type,key} of scriptMembers(doc)){
    const id=book.ids[key];
    if(typeof id!=="string"||seen.has(id))return false;
    // Web objects in existing boards can already be referenced by their original attachment number.
    const prefix=type==="Web"&&id.startsWith("附件")?"附件":type;
    const n=Number(id.slice(prefix.length));
    if(!validNumber(n)||!Object.hasOwn(book.last,prefix)||n>book.last[prefix]||id!==format(prefix,n))return false;
    seen.add(id);
  }
  return Object.keys(book.ids).length===seen.size;
}

/** Number legacy boards by layer and outline order once. Afterwards compare
 * permanent keys, retaining the high water mark even after the last deletion. */
export function numberScriptObjects(doc:BoardDocument,previous?:ScriptIdentities):ScriptIdentities{
  const last={...previous?.last},ids:Record<string,string>={},names:Record<string,string>={};
  let reserved:Set<string>|undefined;
  let same=!!previous,count=0;
  for(const {type,key} of scriptMembers(doc)){
    const old=previous?.ids[key];
    if(old&&(old.replace(/\d+$/,"")===type||type==="Web"&&old.startsWith("附件")))ids[key]=old;
    else{
      same=false;
      const avoidNames=type==="Web"||type===cards.calculator||type===cards.todo;
      if(avoidNames)reserved??=new Set(Object.values(previous?.names??{}));
      do{
        last[type]=(last[type]??0)+1;
        if(!Number.isSafeInteger(last[type]))throw new Error("对象编号已超出上限");
      }while(avoidNames&&reserved!.has(format(type,last[type])));
      ids[key]=format(type,last[type]);
    }
    const name=previous?.names?.[key];
    if(name)names[key]=name;
    count++;
  }
  if(same&&previous&&Object.keys(previous.ids).length===count)return previous;
  return Object.freeze({last:Object.freeze(last),ids:Object.freeze(ids),
    ...(Object.keys(names).length?{names:Object.freeze(names)}:{})});
}

export function maintainScriptObjects(before:BoardDocument,after:BoardDocument,renames:ReadonlyMap<string,string>):BoardDocument{
  let book=before.scriptObjects;
  if(!book&&!renames.size&&!after.automation&&![before,after].some(doc=>doc.order.some(id=>{
    const item=doc.objects[id];
    return item.kind==="attachment"&&item.web||doc.schemaVersion>=9&&item.interaction&&item.interaction.kind!=="hotspot";
  })))return after;
  if(!book)book=numberScriptObjects(before);
  if(before.objects!==after.objects)book=numberScriptObjects(after,book);
  if(renames.size){
    const names={...book.names};
    for(const [key,name] of renames){
      if(typeof key!=="string"||!Object.hasOwn(book.ids,key)||name!==""&&!validScriptName(name))throw new Error("编程名称或对象无效");
      if(name)names[key]=name;
      else delete names[key];
    }
    book=Object.freeze({last:book.last,ids:book.ids,...(Object.keys(names).length?{names:Object.freeze(names)}:{})});
  }
  const next={...after,scriptObjects:book};
  // The transaction validated the tree before numbering. Check the derived data
  // as well, before history publishes it to undo, autosave or collaboration.
  if(book!==before.scriptObjects&&!validScriptIdentities(next))throw new Error("编程对象编号或名称无效");
  return next;
}

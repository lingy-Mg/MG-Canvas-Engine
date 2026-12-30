import type {BoardDocument} from "../core/document.ts";
import {memberOf,taskValue} from "../core/task-links.ts";
import {parseTodos} from "../features/todo.ts";
import {boardTags,boardText,wikiLinks} from "../platform/obsidian/board-links.ts";
import {noteTarget} from "./src/notes-model.ts";

export type IndexData={
  documentId:string;
  fields:{id:string;text:string}[];
  references:string[];
  tags:string[];
  objects:number;
  tasks:number;
  completed:number;
};

export function indexData(doc:BoardDocument):IndexData {
  const fields:IndexData["fields"]=[],tags=new Set<string>(),references=new Set<string>();
  let size=0;
  for(const {id,text} of boardText(doc)){
    size+=text.length;
    if(size>2*1024*1024||fields.length>=50000)throw new Error("正文过长，未生成索引笔记。请使用插件的画板搜索。");
    fields.push({id,text});
    for(const tag of boardTags(text))tags.add(tag);
    for(const link of wikiLinks(text))references.add(link);
  }
  const groups=new Set<string>();
  let tasks=0,completed=0;
  function count(done:boolean){
    tasks++;
    if(done)completed++;
  }
  for(const item of Object.values(doc.objects)){
    if(item.kind==="shape"&&item.content?.kind==="todo")for(const entry of parseTodos(item.label))count(entry.done);
    const keys=item.kind==="gantt"?item.tasks.map(t=>t.id):item.kind==="mindmap"
      ?Object.values(item.topics).filter(t=>t.task||t.completed!==undefined||t.date||memberOf(item,t.id)).map(t=>t.id)
      :item.taskLinks?.map(t=>t.key)??[];
    for(const key of keys){
      const group=memberOf(item,key)?.group;
      if(group&&groups.has(group))continue;
      if(group)groups.add(group);
      const value=taskValue(item,key);
      if(value)count(value.progress===100);
    }
  }
  return {documentId:doc.id,fields,references:[...references],tags:[...tags],objects:doc.order.length,tasks,completed};
}

// Preserve search text as indented code. Only links assembled from verified
// vault paths become active Markdown, never board-provided embeds or HTML.
export function indexMarkdown(path:string,data:IndexData,resolve:(link:string)=>string|undefined) {
  if(noteTarget(path)!==path||path.includes("#"))throw new Error("画板路径包含内部链接不支持的字符。");
  const links=new Set<string>();
  for(const ref of data.references){
    const target=resolve(ref);
    if(target&&noteTarget(target)===target)links.add(target);
  }
  const lines=[
    "---","mgcanvas-index: true","mgcanvas-source: "+JSON.stringify("[["+path+"]]"),
    "mgcanvas-objects: "+data.objects,"mgcanvas-links: "+links.size,
    "mgcanvas-tasks: "+data.tasks,"mgcanvas-completed: "+data.completed,
    "tags: "+JSON.stringify(data.tags),"---","","# 画板索引","","[["+path+"]]",
    "","由图个明白生成。手动修改后，插件会停止更新这篇笔记。","",
  ];
  if(links.size){
    lines.push("## 库内引用","");
    for(const link of links)lines.push("- [["+link+"]]");
    lines.push("");
  }
  if(data.fields.length)lines.push("## 画板正文","");
  let previous="",number=0;
  for(const {id,text} of data.fields){
    if(id!==previous){
      lines.push("[["+path+"#^"+id+"|定位对象 "+(++number)+"]]","");
      previous=id;
    }
    lines.push("    "+text.replace(/\r\n?|\n/g,"\n    "),"");
  }
  const result=lines.join("\n");
  if(result.length>4*1024*1024)throw new Error("索引笔记过长，请使用插件的画板搜索。");
  return result;
}

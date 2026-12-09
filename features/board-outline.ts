import type {BoardDocument,BoardObject,MindMap} from "../core/document.ts";
import {reject} from "./board-commands.ts";
import {escapeMarkdownLine,mindMapMarkdownRows} from "./mindmap-markdown.ts";

export type OutlineQuery={map?:string;branch?:string;depth?:number;includeIds?:boolean;offset?:number;limit?:number};
const excerpt=(value:string)=>escapeMarkdownLine(Array.from(value.trim().replace(/\s+/g," ")).slice(0,72).join(""));

function resolve<T extends {id:string}>(items:readonly T[],selector:string,title:(item:T)=>string):T{
  const byId=items.find(item=>item.id===selector);
  if(byId)return byId;
  const matches=items.filter(item=>title(item)===selector);
  if(matches.length>1)reject("CONFLICT","Several titles match. Use an ID: "+matches.slice(0,12).map(item=>item.id).join(", "));
  return matches[0]??reject("NOT_FOUND","Unknown title or ID: "+selector);
}

function* directory(items:BoardObject[],ids:boolean){
  const suffix=(id:string)=>ids?" ["+id+"]":"";
  for(const item of items){
    if(item.kind==="section")yield "- "+excerpt(item.title)+suffix(item.id)+"\n";
    if(item.kind!=="mindmap")continue;
    const root=item.topics[item.rootId],names=root.childIds.slice(0,6).map(id=>excerpt(item.topics[id].text));
    if(root.childIds.length>6)names.push("另 "+(root.childIds.length-6)+" 支");
    yield "- "+excerpt(root.text)+suffix(item.id)+(names.length?" · "+names.join(" / "):"")+"\n";
  }
  const text=items.filter(item=>item.kind==="text").filter(item=>item.text.trim()).sort((a,b)=>b.fontSize-a.fontSize);
  for(const item of text.slice(0,7))yield "- "+excerpt(item.text)+suffix(item.id)+"\n";
  const shapes=items.filter(item=>item.kind==="shape").filter(item=>item.label.trim());
  for(const item of shapes.slice(0,3))yield "- "+excerpt(item.label)+suffix(item.id)+"\n";
}

export function readBoardOutline(doc:BoardDocument,args:OutlineQuery,title?:string){
  const {map,branch,depth,includeIds=false,offset=0,limit=80}=args;
  const board={id:doc.id,title:title??doc.id,objectCount:doc.order.length};
  const items=doc.order.map(id=>doc.objects[id]);
  let rows:Iterable<string>,header="",mapId:string|undefined;
  if(map===undefined){
    if(branch!==undefined||depth!==undefined)reject("INVALID","branch and depth require map");
    const counts=new Map<string,number>();
    for(const item of items)counts.set(item.kind,(counts.get(item.kind)??0)+1);
    header="# "+excerpt(board.title)+"\n\n"+Array.from(counts,([kind,n])=>kind+" ×"+n).join(" · ")+"\n";
    rows=directory(items,includeIds);
  }else{
    const selected=resolve(items.filter((item):item is MindMap=>item.kind==="mindmap"),map,item=>item.topics[item.rootId].text);
    mapId=selected.id;
    const root=branch===undefined?selected.rootId:resolve(Object.values(selected.topics),branch,t=>t.text).id;
    rows=mindMapMarkdownRows(selected,root,depth??(branch===undefined?1:Infinity),includeIds);
  }
  const page:string[]=[];
  let index=0,nextOffset:number|null=null;
  for(const row of rows){
    if(index++<offset)continue;
    if(page.length===limit){nextOffset=offset+page.length;break;}
    page.push(row);
  }
  return {board,mapId,offset,nextOffset,markdown:header+page.join("")};
}

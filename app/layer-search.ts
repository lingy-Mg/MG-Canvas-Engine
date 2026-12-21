import type {BoardDocument,BoardObject,Id} from "../core/document.ts";
import type {ChangeSet} from "../core/history.ts";
import {graphemePrefix} from "../features/text-layout.ts";
import {isCard} from "../core/document.ts";
import {cardTitle} from "../features/card-content.ts";
import {DEFAULT_SECTION_TITLE} from "../core/section.ts";

export const kindNames:Record<BoardObject["kind"],string>={shape:"流程节点",connector:"连接线",mindmap:"标准脑图",text:"独立文字",image:"独立图片",attachment:"附件",ink:"手写笔迹",path:"矢量路径",table:"表格",gantt:"甘特图",calendar:"日历",section:"区域框"};
export const LAYER_PAGE_SIZE=180;

/** The first line is a text layer's name. Search the full line even when its caption is shortened. */
export function layerName(item:BoardObject):string{
  if(isCard(item))return cardTitle(item);
  if(item.kind==="section")return item.title.trim()||DEFAULT_SECTION_TITLE;
  if(item.kind==="calendar")return "日历 · "+item.month;
  if(item.kind==="gantt")return "甘特图 · "+item.title;
  if(item.kind==="table")return "表格 · "+item.cells.length+" 行 × "+item.cells[0].length+" 列";
  if(item.kind==="shape"||item.kind==="connector")return item.label||kindNames[item.kind];
  if(item.kind==="mindmap")return item.topics[item.rootId].text||kindNames.mindmap;
  if(item.kind==="text")return item.text.split("\n",1)[0]||"空文字";
  if(item.kind==="attachment")return item.name;
  return kindNames[item.kind];
}
export function layerTitle(item:BoardObject):string{
  const name=layerName(item);return item.kind==="text"||isCard(item)?(graphemePrefix(name,100)||"空文字"):name;
}
export function layerQuery(raw:string):string{return raw.trim().normalize("NFC").toLowerCase();}

export class LayerSearch {
  private names=new WeakMap<BoardObject,string>();
  private previous?:BoardDocument;
  private query="";
  private ids:readonly Id[]=[];
  private matches(item:BoardObject,query:string):boolean{
    let name=this.names.get(item);
    if(name===undefined){
      const notes=item.kind==="calendar"?[...Object.entries(item.entries),...Object.entries(item.holidays??{}).filter(([,name])=>name)]
        .map(([day,value])=>"\n"+day+"\n"+value).join(""):"";
      const rows=item.kind==="gantt"?item.tasks:item.kind==="calendar"?item.taskLinks:undefined;
      const tasks=rows?.map(t=>[t.text,t.owner,t.date,t.endDate].join("\n")).join("\n");
      name=layerQuery(layerName(item)+notes+(tasks?"\n"+tasks:""));
      this.names.set(item,name);
    }
    return name.includes(query);
  }
  /** Keep document stacking order. Only the visible page is reversed for the sidebar. */
  list(doc:BoardDocument,query:string,change?:ChangeSet):readonly Id[]{
    const before=this.previous,sameQuery=query===this.query;
    if(before===doc&&sameQuery)return this.ids;
    if(!sameQuery||!before||before.order!==doc.order||before.schemaVersion!==doc.schemaVersion||!change||
      change.updated.some(id=>before.objects[id].kind!==doc.objects[id].kind)||
      change.updated.some(id=>this.matches(before.objects[id],query)!==this.matches(doc.objects[id],query))){
      const order=query?doc.order.filter(id=>this.matches(doc.objects[id],query)):doc.order;
      this.ids=doc.schemaVersion>=7?
        [...order.filter(id=>doc.objects[id].kind==="section"),...order.filter(id=>doc.objects[id].kind!=="section")]:order;
    }
    this.previous=doc;this.query=query;return this.ids;
  }
}
export function pageOfLayer(ids:readonly Id[],id:Id):number{
  const i=ids.indexOf(id);return i<0?-1:Math.floor((ids.length-1-i)/LAYER_PAGE_SIZE);
}
export function layerPageIds(ids:readonly Id[],page:number):Id[]{
  const end=Math.max(0,ids.length-page*LAYER_PAGE_SIZE);
  return ids.slice(Math.max(0,end-LAYER_PAGE_SIZE),end).reverse();
}

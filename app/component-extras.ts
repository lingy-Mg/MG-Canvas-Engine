import {tr} from "./i18n.ts";
import {offsetCalendarDate} from "../core/calendar-date.ts";
import {btn,el} from "./interaction-ui.ts";
import type {FaceContext} from "./component-face.ts";
import type {componentIcons} from "../features/component-library.ts";

const paths:Record<keyof typeof componentIcons,string>={
  add:"M12 5v14M5 12h14",check:"m4 12 5 5L20 6",edit:"m4 16 13-13 4 4L8 20l-5 1Z M14 6l4 4",
  search:"M17 10a7 7 0 1 0-14 0 7 7 0 1 0 14 0M15 15l6 6",arrow:"M4 12h16m-7-7 7 7-7 7",
  save:"M4 3h13l4 4v14H4Z M8 3v6h8V3M8 21v-7h9v7",send:"M3 3l18 9-18 9 3-9z M6 12h14",
  delete:"M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
  star:"m12 3 3 6 7 1-5 5 1 7-6-4-6 4 1-7-5-5 7-1Z",
  refresh:"M20 4v6h-6M4 20v-6h6M4 10a8 8 0 0 1 16 0M4 14a8 8 0 0 0 16 0",
  close:"m6 6 12 12M18 6 6 18",more:"M5 12h.1M12 12h.1M19 12h.1"
};
export function actionIcon(key:keyof typeof paths){
  const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
  svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");
  const path=document.createElementNS(svg.namespaceURI,"path");
  path.setAttribute("d",paths[key]);svg.append(path);return svg;
}
export function drawSummary({box,c,title,caption,named}:FaceContext,text:string){
  if(c.kind!=="display")return false;
  switch(c.settings?.variant){
    case "empty":{
      const icon=el("span","","mc-empty-icon");
      icon.setAttribute("aria-hidden","true");box.append(icon,title,el("span",text));return true;
    }
    case "divider":box.append(named(el("strong",title.hidden?text:caption)));return true;
    case "timeline":{
      const list=named(el("ol","","mc-timeline"));
      const items=text.split(/\r?\n|、/).filter(Boolean);
      for(const value of items.slice(0,100))list.append(el("li",value));
      if(items.length>100)list.append(el("li",tr("另有 ")+(items.length-100)+tr(" 项")));
      box.append(title,list);return true;
    }
    default:return false;
  }
}
export function dateShortcuts({box,c,submit}:FaceContext){
  const today=()=>{
    const d=new Date();
    return [String(d.getFullYear()).padStart(4,"0"),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
  };
  const row=el("div","","mc-relative-dates");
  if(c.kind==="date")row.append(btn(tr("今天"),()=>submit(today())));
  else for(const n of [7,14,30])row.append(btn(tr("近 ")+n+tr(" 天"),()=>{
    const end=today();submit(offsetCalendarDate(end,1-n),end);
  }));
  if(!c.settings?.required)row.append(btn(tr("清空"),()=>submit("","")));
  box.append(row);
}

import type {BoardObject,CardObject,MindMap} from "../core/document.ts";
import {flowLabelDefaults,isCard,isHexPaint,isTextAlign,validFlowLabelSize} from "../core/document.ts";
import {validCardStyle} from "../core/card.ts";
import {isTextWeight} from "../core/text-style.ts";
import {allocateId} from "../core/id.ts";
import {fittedCard,newCard,newFittedSticky,withCardPaper} from "./card-content.ts";
import {formatMarkdown} from "./markdown-format.ts";
import type {MarkdownAction,MarkdownBlock} from "./markdown-format.ts";
import {initialMindMap,parseTopicOutline,withTopicRows} from "./mindmap.ts";
import {markdownOutline,mindMapMarkdownRows} from "./mindmap-markdown.ts";
import {planTextStyle} from "./standalone.ts";
import type {Operation} from "./interaction-catalog.ts";
import type {ScriptArgs} from "./interaction-table.ts";

type Budget=(chars:number,additionalTopics?:number)=>void;
const blocks:readonly MarkdownBlock[]=["paragraph","quote","bullet","number","h1","h2","h3","h4","h5","h6"];
function action(name:Operation,value:string):MarkdownAction{
  if(name==="document.link")return {link:value};
  if(value==="bold"||value==="italic"||value==="strike")return {mark:value};
  const block=blocks.find(b=>b===value);
  if(!block)throw new Error("未知 Markdown 样式");
  return {block};
}
function markdown(item:BoardObject):CardObject{
  if(!isCard(item)||item.content.kind!=="markdown")throw new Error("请选择 Markdown 文档");
  return item;
}
function editMarkdown(name:Operation,item:CardObject,a:ScriptArgs,budget:Budget):CardObject{
  const source=item.label;
  budget(source.length);
  const start=a.size>2?a.num(2)-1:0,end=a.size>3?a.num(3):source.length;
  const splitsPair=(at:number)=>/[\uD800-\uDBFF]/.test(source[at-1]??"")&&/[\uDC00-\uDFFF]/.test(source[at]??"");
  if(start<0||end<=start||end>source.length||splitsPair(start)||splitsPair(end))
    throw new Error("请选择完整的文字，位置从 1 开始");
  const next=formatMarkdown(source,{start,end},action(name,a.str(1)));
  if(!next)throw new Error("该选区不支持此格式，或链接无效");
  if(next.source.length>12000)throw new Error("文档超出脚本长度限制");
  return next.source===source?item:fittedCard({...item,label:next.source});
}
function textStyle(item:BoardObject,a:ScriptArgs):BoardObject{
  let prop=a.str(1),value=a.value(2);
  if(prop==="fontDelta"){
    const size=isCard(item)?item.content.fontSize:item.kind==="text"?item.fontSize:
      item.kind==="shape"||item.kind==="connector"?item.labelFontSize??flowLabelDefaults[item.kind].size:undefined;
    if(size===undefined)throw new Error("对象不支持字号");
    prop="fontSize";value=size+a.num(2);
  }
  if(value===null||!["fontSize","fontWeight","fontFamily","italic","strike","underline","align"].includes(prop))
    throw new Error("文字样式属性无效");
  if(isCard(item)){
    const content={...item.content,[prop]:value};
    if(validCardStyle(content))return fittedCard({...item,content});
  }else if(item.kind==="text"&&prop!=="strike"&&prop!=="underline"){
    const next=planTextStyle(item,{...item,[prop]:value});
    if(next)return next;
  }else if(item.kind==="shape"||item.kind==="connector"){
    if(prop==="fontWeight"&&isTextWeight(value))return {...item,labelFontWeight:value};
    if(prop==="fontSize"&&validFlowLabelSize(value))return {...item,labelFontSize:value};
    if(item.kind==="shape"&&prop==="align"&&isTextAlign(value))return {...item,nodeStyle:{...item.nodeStyle,align:value}};
  }
  throw new Error("对象不支持这个文字样式，或属性值无效");
}

export function documentEdit(name:Operation,item:BoardObject,a:ScriptArgs,budget:Budget):BoardObject|undefined{
  switch(name){
    case "document.format":case "document.link":return editMarkdown(name,markdown(item),a,budget);
    case "text.style":{
      if(isCard(item)||item.kind==="text")budget(item.kind==="text"?item.text.length:item.label.length);
      return textStyle(item,a);
    }
    case "card.paper":{
      const fill=a.str(1);
      if(!isCard(item)||!isHexPaint(fill)&&!(fill==="transparent"&&item.content.kind==="sticky"))throw new Error("请选择卡片和有效纸色");
      return withCardPaper(item,fill);
    }
    case "topic.import":{
      const {topicId,columnId}=a.handle(0).ref;
      if(item.kind!=="mindmap"||!topicId||columnId)throw new Error("请选择父主题");
      const source=a.str(1);
      budget(source.length);
      const rows=parseTopicOutline(source);
      budget(0,rows.length-1);
      return withTopicRows(item,rows,topicId);
    }
  }
}

/** Conversions keep the source and never transfer an interaction or its authority. */
export function fromDocument(item:BoardObject,a:ScriptArgs,budget:Budget):MindMap{
  const source=markdown(item).label;
  budget(source.length);
  const rows=markdownOutline(source,true);
  if(!rows.length)throw new Error("文档中没有可用的主题");
  budget(0,rows.length-Number(rows.filter(r=>r.parent===undefined).length===1));
  const map=initialMindMap({x:a.coord(1),y:a.coord(2)},allocateId("map"),allocateId("topic"));
  return withTopicRows(map,rows)!;
}
export function toCard(item:BoardObject,a:ScriptArgs,budget:Budget,sticky:boolean){
  const at={x:a.coord(1),y:a.coord(2)};
  if(sticky){
    if(item.kind!=="text")throw new Error("请选择独立文字");
    budget(item.text.length);
    const {fontFamily="system",fontSize,fontWeight=500,italic=false,align,color}=item;
    return newFittedSticky(at,item.text,{style:{fontFamily,fontSize,fontWeight,italic,align,color},fill:item.background});
  }
  const {topicId,columnId}=a.handle(0).ref;
  if(item.kind!=="mindmap"||!topicId||columnId)throw new Error("请选择脑图主题");
  let source="";
  for(const part of mindMapMarkdownRows(item,topicId)){
    if(source.length+part.length>12000)throw new Error("请选择较小的分支");
    source+=part;
  }
  budget(source.length);
  return newCard("markdown",at,source);
}

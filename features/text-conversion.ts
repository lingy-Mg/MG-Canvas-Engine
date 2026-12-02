import {isCard,isHexPaint,objectById} from "../core/document.ts";
import type {BoardObject,CardObject,Id,TextObject} from "../core/document.ts";
import {flowGroupOf} from "../core/flow-groups.ts";
import {incidentConnectorIds} from "../core/history.ts";
import {DEFAULT_TEXT_COLOR} from "../core/text-style.ts";
import type {TextFace,TextWeight} from "../core/text-style.ts";
import type {EditorSession} from "../session/editor.ts";
import {cardPadding,defaultStickyFill,newFittedSticky} from "./card-content.ts";
import {MAX_TEXT_LENGTH,MAX_TEXT_WIDTH,MIN_TEXT_WIDTH,textHeight} from "./plain-text.ts";
import {normalizeBreaks} from "./text-layout.ts";

export const textConversionLabels={sticky:"转换为便签",text:"转换为独立文字"} as const;
type TextConversionTarget=keyof typeof textConversionLabels;

export function textConversionTarget(item:BoardObject|undefined):TextConversionTarget|undefined{
  if(item?.kind==="text")return "sticky";
  if(isCard(item)&&item.content.kind==="sticky")return "text";
}

function textFace(style:TextFace,weight:TextWeight):TextFace{
  return {fontFamily:style.fontFamily??"system",fontWeight:style.fontWeight??weight,italic:style.italic??false};
}

export function convertTextAndSticky(editor:EditorSession,id:Id,target:TextConversionTarget):boolean{
  if(editor.busy||editor.isLocked(id)||editor.isHidden(id))return false;
  const item=objectById(editor.doc,id);
  let value:TextObject|CardObject;
  if(target==="sticky"&&item?.kind==="text"){
    const style={...textFace(item,500),fontSize:Math.max(6,Math.min(160,item.fontSize)),align:item.align};
    value={...newFittedSticky(item.at,item.text,{style,fill:item.background}),id,rotation:item.rotation};
  }else if(target==="text"&&isCard(item)&&item.content.kind==="sticky"){
    if(flowGroupOf(editor.doc,id))throw new Error("请先取消便签所在的流程分组。");
    if(incidentConnectorIds(editor.doc,id).length)throw new Error("请先解除便签的连线。");
    const text=normalizeBreaks(item.label);
    if(text.length>MAX_TEXT_LENGTH)throw new Error("独立文字最多 "+MAX_TEXT_LENGTH+" 个字符。");
    const {fontSize,align="left"}=item.content,face=textFace(item.content,400);
    const textWidth=item.width-2*cardPadding("sticky",item.width,fontSize);
    const width=Math.max(MIN_TEXT_WIDTH,Math.min(MAX_TEXT_WIDTH,Math.ceil(textWidth)));
    value={kind:"text",id,at:item.at,rotation:item.rotation,text,fontSize,align,...face,width,
      height:textHeight(text,width,fontSize,face),color:DEFAULT_TEXT_COLOR,
      ...(item.fill!==defaultStickyFill&&isHexPaint(item.fill)?{background:item.fill}:{})};
  }else return false;
  return editor.commitEdit({label:textConversionLabels[target],patches:[{op:"putObject",value}]},editor.generation,[id]);
}

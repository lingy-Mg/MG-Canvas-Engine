import {isCard,isHexPaint,objectById} from "../core/document.ts";
import type {BoardObject,CardObject,Id} from "../core/document.ts";
import {automaticTextColor} from "../core/text-style.ts";
import type {EditorSession} from "../session/editor.ts";
import {defaultStickyFill,isPlainSticky,newFittedSticky,withCardPaper} from "./card-content.ts";

export const textConversionLabels={sticky:"转换为便签",text:"设为无底色",paper:"恢复浅黄纸色"} as const;
type TextConversionTarget=keyof typeof textConversionLabels;

export function textConversionTarget(item:BoardObject|undefined):TextConversionTarget|undefined{
  if(item?.kind==="text")return "sticky";
  if(isCard(item)&&item.content.kind==="sticky")return isPlainSticky(item)?"paper":"text";
}

export function convertTextAndSticky(editor:EditorSession,id:Id,target:TextConversionTarget):boolean{
  if(editor.busy||editor.isLocked(id)||editor.isHidden(id))return false;
  const item=objectById(editor.doc,id);
  let value:CardObject;
  if(target==="sticky"&&item?.kind==="text"){
    const style={fontFamily:item.fontFamily??"system",fontWeight:item.fontWeight??500,italic:item.italic??false,
      fontSize:Math.max(6,Math.min(160,item.fontSize)),align:item.align,
      ...(!automaticTextColor(item)&&isHexPaint(item.color)&&{color:item.color})};
    value={...newFittedSticky(item.at,item.text,{style,fill:item.background}),id,rotation:item.rotation};
  }else if(isCard(item)&&item.content.kind==="sticky"&&textConversionTarget(item)===target){
    value=withCardPaper(item,target==="text"?"transparent":defaultStickyFill);
  }else return false;
  return editor.commitEdit({label:textConversionLabels[target],patches:[{op:"putObject",value}]},editor.generation,[id]);
}

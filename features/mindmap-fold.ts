import type {MindMap,Topic} from "../core/document.ts";
import type {Point} from "../core/geometry.ts";
import {inkWidth,nodeFont} from "../platform/text-metrics.ts";

// Measurements stay in unscaled topic units, just like completion check spacing.
export type TopicFold=Readonly<{count:number;text:string;width:number;spaceX:number;spaceY:number}>;
export const FOLD_FONT=12;
const FOLD_HEIGHT=20;

/** Only visible folded branches are measured. Their hidden subtrees are disjoint,
 * even when the map contains nested folds or several layout scopes. */
export function foldedCount(topics:MindMap["topics"],topic:Topic):number{
  if(!topic.collapsed||!topic.childIds.length)return 0;
  const pending=[topic];
  let count=0;
  while(pending.length){
    const parent=pending.pop()!;
    count+=parent.childIds.length;
    for(const id of parent.childIds)if(topics[id].childIds.length)pending.push(topics[id]);
  }
  return count;
}

export function measureFold(topic:Topic,count:number,available:number,fontSize:number,context?:CanvasRenderingContext2D):TopicFold{
  const text="+"+count;
  if(context)context.font=nodeFont(FOLD_FONT,700,topic.appearance?.fontFamily);
  const ink=context?inkWidth(context.measureText(text)):text.length*8;
  const width=Math.max(26,Math.ceil(ink)+10);
  if(available-width-6>=2*fontSize)return {count,text,width,spaceX:width+6,spaceY:0};
  // A fixed-width topic must keep room for both the check and a full CJK glyph.
  // Give the badge a separate line above the date when it cannot fit alongside.
  const compact=width+12>(topic.appearance?.width??Infinity);
  return {count,text:compact?"+":text,width:compact?FOLD_HEIGHT:width,spaceX:0,spaceY:FOLD_HEIGHT+10};
}

/** The primitive's font size carries both map and group scale. */
export function foldPill(at:Point,size:number,foldWidth:number){
  const width=foldWidth*size/FOLD_FONT,height=FOLD_HEIGHT*size/FOLD_FONT;
  return {x:at.x-width/2,y:at.y-height/2,width,height};
}

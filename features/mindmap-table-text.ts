import type {TextFamily} from "../core/text-style.ts";
import {inkWidth,nodeFont,topicMeasureContext} from "../platform/text-metrics.ts";
import {estimatedTextWidth,normalizeBreaks,textRows} from "./text-layout.ts";

/** Use the same font as the painter. Measure at 100% so resizing a map
 * scales its cells without changing the line breaks at fractional sizes. */
export function tableLabelText(family:TextFamily|undefined,weight:number,scale:number){
  const context=topicMeasureContext(),size=13,font=nodeFont(size,weight,family);
  const measure=context?(s:string)=>inkWidth(context.measureText(s)):undefined;
  const advance=measure??((s:string)=>estimatedTextWidth(s,size));
  return {
    fontSize:size*scale,
    width(text:string){
      if(context)context.font=font;
      return normalizeBreaks(text).split("\n").reduce((width,line)=>Math.max(width,advance(line)),0)*scale;
    },
    wrap(text:string,width:number){
      if(context)context.font=font;
      return textRows(text,width/scale,size,{wordWrap:true,measure});
    },
  };
}

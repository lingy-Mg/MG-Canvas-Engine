import type {CardObject} from "../core/document.ts";
import {standaloneFont} from "../platform/text-metrics.ts";
import type {CardGlyphs,CardLayout} from "./card-content.ts";
import {calculate,calculationMessage} from "./calculator.ts";
import {estimatedTextWidth,textRows} from "./text-layout.ts";

// The calculator glyph follows the workbench icon's 24-unit view box.
const icon="M6.5 2.5h11A2.5 2.5 0 0 1 20 5v14a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 19V5a2.5 2.5 0 0 1 2.5-2.5ZM8 7h8M8 12h.25M12 12h.25M8 16.5h.25M12 16.5h.25M16 12v4.5";
export const calcColors={number:"#166751",muted:"#596579",danger:"#b02940"};
export function calculatorMetrics(width:number,size:number){
  const narrow=width<500,pad=narrow?16:36;
  const output=Math.min(width*.33,Math.max(144,7*size));
  return {pad,header:narrow?60:76,line:Math.round(size*2.35),output,source:Math.max(1,width-2*pad-output-12)};
}

/** The same card glyphs feed the canvas, exports and click-to-copy hit testing. */
export function calculatorLayout(item:Pick<CardObject,"content"|"width"|"label">,ctx?:CanvasRenderingContext2D):CardLayout{
  const {width,content:style}=item,size=style.fontSize,{pad,source,output,line,header}=calculatorMetrics(width,size);
  const glyphs:CardGlyphs[]=[],blocks:{start:number;top:number;bottom:number}[]=[];
  const bands:CardLayout["bands"][number][]=[{kind:"rule",x:0,y:header-1,width,height:1}];
  const font=standaloneFont(size,{...style,fontWeight:style.fontWeight??400});
  const measure=(text:string,face=font,px=size)=>{
    if(!ctx)return estimatedTextWidth(text,px);
    ctx.font=face;return ctx.measureText(text).width;
  };
  const titleSize=width<500?19:24,titleFont=standaloneFont(titleSize,{fontWeight:700});
  const title=textRows(item.content.title?.trim()||"计算卡片",width-2*pad-34,titleSize,
    {measure:t=>measure(t,titleFont,titleSize),maxLines:1})[0];
  bands.push({kind:"icon",path:icon,x:pad-3,y:header/2-12,width:24,height:24});
  glyphs.push({text:title,marker:true,at:0,x:pad+34,baseline:header/2+titleSize*.34,size:titleSize,font:titleFont,width:measure(title,titleFont,titleSize)});
  let top=header+20;
  for(const row of calculate(item.label)){
    const parts=textRows(row.text,source,size,{measure:t=>measure(t),wordWrap:true});
    const bottom=top+parts.length*line;
    blocks.push({start:row.start,top,bottom});
    let at=0,tokenIndex=0,lastX=pad;
    for(const [index,part] of parts.entries()){
      const end=at+part.length,baseline=top+line*(index+.5)+size*.34;
      let x=pad;
      while(at<end){
        const token=row.tokens[tokenIndex],inside=token&&token.at<=at;
        const to=Math.min(end,inside?token.at+token.text.length:token?.at??end);
        const text=row.text.slice(at,to),w=measure(text);
        const bad=inside&&row.issue?.token===token&&row.issue.kind!=="waiting";
        const color=bad?calcColors.danger:!inside||token.kind==="name"?undefined:
          token.kind==="number"?calcColors.number:calcColors.muted;
        glyphs.push({text,at:row.start+at,x,baseline,width:w,font,size,color,underline:bad});
        at=to;x+=w;
        if(token&&at===token.at+token.text.length)tokenIndex++;
      }
      lastX=x;
    }
    const issue=row.issue,waiting=issue?.kind==="waiting";
    if(row.result||issue){
      const px=issue?15:size*1.1,face=standaloneFont(px,{fontWeight:issue?400:700});
      const value=issue?calculationMessage(issue):row.result!;
      const text=textRows(value,output,px,{measure:t=>measure(t,face,px),maxLines:1})[0];
      const w=measure(text,face,px),x=width-pad-w,baseline=bottom-line/2+px*.34;
      glyphs.push({text,marker:true,at:row.start,x,baseline,width:w,font:face,size:px,
        color:waiting?calcColors.muted:issue?calcColors.danger:calcColors.number,result:row.result?.replaceAll(",","")});
      if(!issue&&x-lastX>48)bands.push({kind:"leader",x:lastX+18,y:bottom-line/2+2,width:x-lastX-36,height:1});
    }
    top=bottom;
  }
  return {glyphs,blocks,bands,height:top+24};
}

import type {CardObject} from "../core/document.ts";
import {standaloneFont,topicMeasureContext} from "../platform/text-metrics.ts";
import type {CardGlyphs,CardLayout} from "./card-content.ts";
import {calculate,calculationCopy,calculationSummary,type CalculationRow} from "./calculator.ts";
import {exponent,superscript} from "./calculator-units.ts";
import {estimatedTextWidth,textRows} from "./text-layout.ts";

// The calculator glyph follows the workbench icon's 24-unit view box.
const icon="M6.5 2.5h11A2.5 2.5 0 0 1 20 5v14a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 19V5a2.5 2.5 0 0 1 2.5-2.5ZM8 7h8M8 12h.25M12 12h.25M8 16.5h.25M12 16.5h.25M16 12v4.5";
export const calcColors={number:"#166751",muted:"#596579",heading:"#395a84",danger:"#b02940"};
export function calculatorMetrics(width:number,size:number){
  const narrow=width<500,pad=narrow?14:36;
  const output=Math.min(width*(narrow ? .29 : .33),Math.max(144,7*size));
  return {pad,header:narrow?60:76,line:Math.round(size*2.35),output,source:Math.max(1,width-2*pad-output-12)};
}

// Fit the same number in the canvas, editor and exports. Never abbreviate by dropping digits at the end.
export function calculatorResult(value:string,output:number,size:number,ctx=topicMeasureContext()){
  const limit=Math.max(1,output-4),base=size*1.1,min=Math.min(base,output>=140&&value.includes(" × 10")?16:12);
  const measure=(s:string,px:number)=>{
    if(!ctx)return estimatedTextWidth(s,px);
    ctx.font=standaloneFont(px,{fontWeight:700});
    return ctx.measureText(s).width;
  };
  const natural=measure(value,base);
  if(natural<=limit)return {text:value,size:base,width:natural,font:standaloneFont(base,{fontWeight:700})};
  let text=value;
  if(measure(text,min)>limit){
    text=value.replaceAll(",","");
    if(measure(text,min)>limit){
      // Retain the unit even at the narrowest size. Dates and symbolic results
      // such as π rad are not decimal numbers and must never become NaN.
      const match=/^≈?(-?\d+(?:\.\d+)?)(?: × 10([⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+))?( [^\s]+|°)?$/.exec(text);
      if(match){
        const suffix=match[3]??"",n=Number(match[1]+(match[2]?"e"+exponent(match[2]):""));
        if(Number.isFinite(n)){
          for(let digits=7;digits>=2;digits--){
            const [mantissa,order]=n.toExponential(digits).split("e");
            const short=Number(mantissa)+"e"+Number(order);
            const prefix=Number(short)===n&&!value.startsWith("≈")?"":"≈";
            const power=prefix+Number(mantissa)+" × 10"+superscript(Number(order))+suffix;
            if(measure(power,min)<=limit){text=power;break;}
            const compact=prefix+short+suffix;
            const current=measure(text,min);
            if(current>limit&&measure(compact,min)<current)text=compact;
            // Prefer typeset powers on regular cards. Narrow cards can fit
            // more significant digits in the shorter E notation.
            if(output<140&&measure(text,min)<=limit)break;
          }
        }
      }
    }
  }
  const width=text===value?natural:measure(text,base);
  const px=width<=limit?base:Math.max(1,Math.floor(2*base*limit/width)/2);
  return {text,size:px,width:measure(text,px),font:standaloneFont(px,{fontWeight:700})};
}

// Drafts share the immutable card style. Keep only its latest calculation, never a project-wide scope.
const sheets=new WeakMap<CardObject["content"],{source:string;rows:CalculationRow[]}>();
export function calculatorRows({content,label}:Pick<CardObject,"content"|"label">){
  const last=sheets.get(content);
  if(last?.source===label)return last.rows;
  const rows=calculate(label,last?.rows);
  sheets.set(content,{source:label,rows});
  return rows;
}

// A narrow editor alternates between the paper width and the available
// screen width. Keep just the latest two layouts per immutable style.
type SheetView={
  width:number;font:string;ctx?:CanvasRenderingContext2D;
  rows:CalculationRow[];offsets:Uint32Array;layout:CardLayout;
};
const views=new WeakMap<CardObject["content"],SheetView[]>();

/** The same card glyphs feed the canvas, exports and click-to-copy hit testing. */
export function calculatorLayout(item:Pick<CardObject,"content"|"width"|"label">,ctx?:CanvasRenderingContext2D):CardLayout{
  const {width,content:style}=item,size=style.fontSize,{pad,source,output,line,header}=calculatorMetrics(width,size);
  const glyphs:CardGlyphs[]=[],blocks:{start:number;top:number;bottom:number}[]=[];
  const bands:CardLayout["bands"][number][]=[{kind:"rule",x:0,y:header-1,width,height:1}];
  const font=standaloneFont(size,{...style,fontWeight:style.fontWeight??400});
  const rows=calculatorRows(item),prior=views.get(style);
  const previous=prior?.find(view=>view.width===width&&view.font===font&&view.ctx===ctx);
  if(previous?.rows===rows)return previous.layout;
  const offsets=new Uint32Array(2*(rows.length+1));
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
  for(let i=0;i<rows.length;i++){
    const row=rows[i],atIndex=i*2;
    offsets[atIndex]=glyphs.length;offsets[atIndex+1]=bands.length;
    // calculate retains the token array only when the expression and all
    // its inputs agree. A changed line above can still shift source offsets.
    if(previous&&previous.rows[i]?.tokens===row.tokens&&previous.layout.blocks[i].top===top){
      const {layout,offsets:old}=previous,block=layout.blocks[i],shift=row.start-block.start;
      blocks.push(shift?{...block,start:row.start}:block);
      for(let j=old[atIndex];j<old[atIndex+2];j++){
        const run=layout.glyphs[j];
        glyphs.push(shift?{...run,at:run.at+shift}:run);
      }
      for(let j=old[atIndex+1];j<old[atIndex+3];j++)bands.push(layout.bands[j]);
      top=block.bottom;
      continue;
    }
    layoutRow(row);
  }
  offsets[rows.length*2]=glyphs.length;offsets[rows.length*2+1]=bands.length;
  const layout={glyphs,blocks,bands,height:top+24};
  const next={width,font,ctx,rows,offsets,layout};
  const other=prior?.find(view=>view!==previous&&view.font===font&&view.ctx===ctx);
  views.set(style,other?[next,other]:[next]);
  return layout;

  function layoutRow(row:CalculationRow){
    const parts=textRows(row.text,source,size,{measure:t=>measure(t),wordWrap:"keep-all"});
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
        const bad=inside&&token.invalid;
        const color=bad?calcColors.danger:!inside||token.kind==="name"&&!token.role?undefined:
          token.kind==="comment"&&row.tokens.length===1?calcColors.heading:
          token.kind==="number"||token.kind==="date"||token.kind==="power"||token.role==="constant"?calcColors.number:calcColors.muted;
        glyphs.push({text,at:row.start+at,x,baseline,width:w,font,size,color,underline:bad});
        at=to;x+=w;
        if(token&&at===token.at+token.text.length)tokenIndex++;
      }
      lastX=x;
    }
    layoutResult(row,lastX,bottom);
    top=bottom;
  }

  function layoutResult(row:CalculationRow,lastX:number,bottom:number){
    const issue=row.issue,waiting=issue?.kind==="waiting";
    if(row.result||issue){
      const fitted=row.result?calculatorResult(row.result,output,size,ctx):undefined;
      const px=fitted?.size??15,face=fitted?.font??standaloneFont(px,{fontWeight:400});
      const text=fitted?.text??textRows(calculationSummary(row),output,px,{measure:t=>measure(t,face,px),maxLines:1})[0];
      const w=fitted?.width??measure(text,face,px),x=width-pad-w,baseline=bottom-line/2+px*.34;
      glyphs.push({text,marker:true,at:row.start,x,baseline,width:w,font:face,size:px,
        color:waiting?calcColors.muted:issue?calcColors.danger:calcColors.number,result:row.result?calculationCopy(row):undefined});
      if(!issue&&x-lastX>48)bands.push({kind:"leader",x:lastX+18,y:bottom-line/2+2,width:x-lastX-36,height:1});
    }
  }
}

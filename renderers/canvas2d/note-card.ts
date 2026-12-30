import type {CardGlyphs,NoteAccent} from "../../features/card-content.ts";
import {contrastInk} from "../../platform/theme.ts";

type Palette=Readonly<Record<NoteAccent|"link",string>&{opacity:number}>;
const light:Palette={
  link:"#7546cf",example:"#7546cf",info:"#0a7590",note:"#2563ae",success:"#137849",tip:"#08776e",
  warning:"#a4520c",danger:"#be3445",question:"#82700c",quote:"#52647a",opacity:.10,
};
const dark:Palette={
  link:"#c4a4ff",example:"#c4a4ff",info:"#67d6ed",note:"#8abfff",success:"#69d6a2",tip:"#63d6c3",
  warning:"#ffbc79",danger:"#ff93a0",question:"#e6cf74",quote:"#b5c6d9",opacity:.15,
};
// The card's resolved ink already accounts for its paper, including the
// surface behind a transparent card. Cached tiles have the same ink key.
export const notePalette=(ink:string)=>contrastInk(ink)==="#000"?dark:light;

type SymbolName=NonNullable<CardGlyphs["symbol"]>;
// Round-capped strokes on a 20-unit square. Share the geometry with SVG so
// neither printing nor the workbench depends on a platform checkbox font.
const strokes:Record<SymbolName,number[][]>={
  example:[[2,4,2.5,4],[7,4,18,4],[2,10,2.5,10],[7,10,18,10],[2,16,2.5,16],[7,16,18,16]],
  info:[[10,4,10,4.5],[8,9,10,9,10,16],[7,16,13,16]],
  tip:[[7,13,4,9,4,6,7,3,13,3,16,6,16,9,13,13],[8,14,12,14],[9,17,11,17]],
  note:[[4,3,4,17,16,17,16,3,4,3],[7,8,13,8],[7,12,11,12]],
  question:[[6,6,7,4,9,3,12,3,14,5,14,8,10,11,10,12],[10,16,10,16.5]],
  quote:[[4,9,8,9,8,13,4,13,4,8,7,5],[12,9,16,9,16,13,12,13,12,8,15,5]],
  danger:[[4,4,16,16],[4,16,16,4]],
  warning:[[10,2,19,17,1,17,10,2],[10,8,10,11],[10,14,10,14.1]],
  success:[[3,10,8,15,17,5]],checked:[[5,10,8.5,13.5,15,6.5]],unchecked:[],
};

export function noteSymbol(name:SymbolName,run:CardGlyphs,baseline:number,palette:Palette){
  const checked=name==="checked",box=checked||name==="unchecked";
  return {x:run.x,y:baseline-run.size*.34-run.width/2,scale:run.width/20,box,
    fill:checked?"#8459dc":undefined,stroke:checked?"#ffffff":box?palette.quote:palette[name],
    lines:strokes[name]};
}

export function drawNoteSymbol(ctx:CanvasRenderingContext2D,name:SymbolName,run:CardGlyphs,baseline:number,palette:Palette){
  const {x,y,scale,box,fill,stroke,lines}=noteSymbol(name,run,baseline,palette);
  ctx.save();
  ctx.translate(x,y);ctx.scale(scale,scale);
  ctx.strokeStyle=stroke;ctx.lineCap="round";ctx.lineJoin="round";ctx.lineWidth=1.9;
  if(box){
    ctx.beginPath();ctx.roundRect(1.5,1.5,17,17,3.5);
    if(fill){ctx.fillStyle=fill;ctx.fill();}else ctx.stroke();
  }
  if(lines.length){
    ctx.beginPath();
    for(const points of lines){
      ctx.moveTo(points[0],points[1]);
      for(let i=2;i<points.length;i+=2)ctx.lineTo(points[i],points[i+1]);
    }
    ctx.stroke();
  }
  ctx.restore();
}

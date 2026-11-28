/** Reinforce the partial pixel coverage of small glyphs with the same glyph mask. */
export function fillCanvasText(c:CanvasRenderingContext2D,text:string,x:number,y:number,fontPixels:number,maxWidth?:number){
  const coverage=Math.min(.42,(16-fontPixels)*.07);
  if(coverage>0&&text&&c.globalAlpha===1){
    // Canvas serializes opaque sRGB colors as hex. Respect explicit transparency and fades.
    const ink=c.fillStyle;
    if(typeof ink==="string"&&ink[0]==="#"&&(ink.length===7||ink.length===4)){
      c.globalAlpha=coverage;
      c.fillText(text,x,y,maxWidth);
      c.globalAlpha=1;
    }
  }
  c.fillText(text,x,y,maxWidth);
}

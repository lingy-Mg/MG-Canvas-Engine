import {fileStyle,type PreviewFormat} from "../../features/file-preview.ts";
import {graphemePrefix} from "../../features/text-layout.ts";
import type {OfficePage} from "../../platform/office-preview.ts";
import {previewScale} from "../../platform/preview-source.ts";

function columnLabel(index:number){
  let title="";
  for(let n=index+1;n;n=Math.floor((n-1)/26))title=String.fromCharCode(65+(n-1)%26)+title;
  return title;
}

export async function drawOfficePage(page:OfficePage,width:number,aspect:number,signal:AbortSignal,format:PreviewFormat,index:number){
  signal.throwIfAborted();
  const w={paper:600,slide:800,grid:720}[page.kind],h=w/aspect;
  const scale=previewScale(w,h,width),canvas=document.createElement("canvas");
  canvas.width=Math.ceil(w*scale);canvas.height=Math.ceil(h*scale);
  const c=canvas.getContext("2d")!;
  c.scale(scale,scale);
  c.fillStyle="#fff";c.fillRect(0,0,w,h);
  c.textBaseline="middle";
  function line(value:string,x:number,y:number,width:number,size:number,bold=false,color="#25364a"){
    c.font=(bold?"bold ":"")+size+'px "Microsoft YaHei", sans-serif';
    c.fillStyle=color;c.fillText(value,x,y,width);
  }
  const {color:accent}=fileStyle(format),number=String(index+1).padStart(2,"0");
  function block(x:number,y:number,width:number,height:number,fill:string,radius=0){
    c.fillStyle=fill;c.beginPath();c.roundRect(x,y,width,height,radius);c.fill();
  }
  if(page.kind==="paper"){
    block(42,28,516,2,"#e7ecf3");block(42,27,60,4,accent,2);
    const free=Math.max(0,30-page.lines.length);
    const leading=25+Math.min(6,free*.6);
    let y=56;
    for(const text of page.lines){
      const heading=page.headings?.has(text);
      if(heading)block(29,y-9,4,18,accent,2);
      line(text,44,y,512,heading?22:18,heading,heading?accent:"#263446");
      y+=leading;
    }
    block(42,802,516,1,"#e7ecf3");
    c.textAlign="right";line(number,557,819,80,14,true,"#7a8799");
  }else if(page.kind==="slide"){
    const {picture,lines}=page;
    if(lines.length){
      const panel=picture?400:w;
      block(0,0,panel,h,"#fffbf7");
      block(0,0,9,h,accent);
      block(36,26,48,5,accent,2);
      if(!picture&&lines.length<=5){
        block(w-190,-120,340,300,"#fceadc",140);
        block(w-135,-64,230,190,"#f9d7bd",95);
      }
    }
    if(picture){
      const bitmap=await createImageBitmap(picture);
      if(signal.aborted){bitmap.close();canvas.width=canvas.height=0;signal.throwIfAborted();}
      const x=lines.length?400:0,k=Math.min((w-x)/bitmap.width,h/bitmap.height);
      const bw=bitmap.width*k,bh=bitmap.height*k;
      c.drawImage(bitmap,x+(w-x-bw)/2,(h-bh)/2,bw,bh);bitmap.close();
    }
    if(!lines.length&&!picture)line("此页没有可预览的文字或图片",40,220,720,20);
    const start=lines.length<=5?(h-lines.length*35)/2:62;
    lines.forEach((text,i)=>line(text,36,start+i*29+(i?20:0),picture?340:730,i?22:36,!i,i?"#504a49":"#402b24"));
    if(lines.length)line(number,36,h-24,100,15,true,accent);
  }else{
    const {title,rows,start,columns}=page;
    const dx=648/columns;
    block(16,14,6,24,accent,3);
    line(title,32,26,440,20,true,accent);
    c.textAlign="right";
    line(columnLabel(start)+" – "+columnLabel(start+columns-1),700,26,210,16,true,accent);
    block(16,50,688,34,accent,5);
    c.textAlign="center";
    for(let i=0;i<columns;i++)line(columnLabel(start+i),56+(i+.5)*dx,67,dx-8,16,true,"#ffffff");
    for(const [j,row] of rows.entries()){
      const y=84+j*33;
      if(j%2)block(16,y,688,33,accent+"09");
      block(16,y,40,33,accent+"0f");
      c.textAlign="center";
      line(String(row.number),36,y+16,31,14,false,accent);
      for(let i=0;i<columns;i++){
        const value=(row.cells[start+i]??"").replace(/[\n\r\t]/g," ");
        const numeric=/^[+-]?\d+(?:\.\d+)?%?$/.test(value);
        const short=graphemePrefix(value,Math.floor(dx/10));
        c.textAlign=numeric?"right":"left";
        line(value===short?short:short+"…",56+i*dx+(numeric?dx-9:9),y+16,dx-18,17);
      }
    }
    for(let i=0;i<=columns;i++)block(56+i*dx,84,1,rows.length*33,"#dfe6ec");
    for(let i=0;i<=rows.length;i++)block(16,84+i*33,688,1,"#dfe6ec");
  }
  return canvas;
}

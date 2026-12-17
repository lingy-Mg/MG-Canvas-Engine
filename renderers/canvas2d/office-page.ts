import {graphemePrefix} from "../../features/text-layout.ts";
import type {OfficePage} from "../../platform/office-preview.ts";
import {previewScale} from "../../platform/preview-source.ts";

function columnLabel(index:number){
  let title="";
  for(let n=index+1;n;n=Math.floor((n-1)/26))title=String.fromCharCode(65+(n-1)%26)+title;
  return title;
}

export async function drawOfficePage(page:OfficePage,width:number,aspect:number,signal:AbortSignal){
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
  if(page.kind==="paper"){
    page.lines.forEach((text,i)=>{
      const heading=page.headings?.has(text);
      line(text,46,48+i*25.5,508,heading?22:18,heading);
    });
  }else if(page.kind==="slide"){
    const {picture,lines}=page;
    if(picture){
      const bitmap=await createImageBitmap(picture);
      if(signal.aborted){bitmap.close();canvas.width=canvas.height=0;signal.throwIfAborted();}
      const x=lines.length?400:0,k=Math.min((w-x)/bitmap.width,h/bitmap.height);
      const bw=bitmap.width*k,bh=bitmap.height*k;
      c.drawImage(bitmap,x+(w-x-bw)/2,(h-bh)/2,bw,bh);bitmap.close();
    }
    if(!lines.length&&!picture)line("此页没有可预览的文字或图片",40,220,720,20);
    lines.forEach((text,i)=>line(text,36,54+i*30+(i?18:0),picture?340:730,i?22:32,!i));
  }else{
    const {title,rows,start,columns}=page;
    const dx=648/columns;
    line(title,16,24,680,20,true,"#11624b");
    c.fillStyle="#dcefe8";c.fillRect(16,46,688,32);
    c.textAlign="center";
    for(let i=0;i<columns;i++)line(columnLabel(start+i),56+(i+.5)*dx,62,dx-8,16,true,"#11624b");
    c.textAlign="left";
    for(const [j,row] of rows.entries()){
      const y=78+j*33;
      if(j%2){c.fillStyle="#f2f6f9";c.fillRect(16,y,688,33);}
      line(String(row.number),20,y+16,31,14,false,"#667989");
      for(let i=0;i<columns;i++){
        const value=(row.cells[start+i]??"").replace(/[\n\r\t]/g," ");
        const short=graphemePrefix(value,Math.floor(dx/10));
        line(value===short?short:short+"…",64+i*dx,y+16,dx-16,17);
      }
    }
    c.strokeStyle="#d4e2e7";c.lineWidth=1;
    for(let i=0;i<=columns;i++)c.strokeRect(56+i*dx,46,0,32+rows.length*33);
    for(let i=0;i<=rows.length;i++)c.strokeRect(16,78+i*33,688,0);
  }
  return canvas;
}

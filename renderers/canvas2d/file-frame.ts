import type {Box} from "../../core/geometry.ts";
import {pageLayout,type PageInfo} from "../../features/file-preview.ts";
import type {PageBitmap} from "../../platform/preview-source.ts";

export type FileFrame=Readonly<{
  source?:PageInfo;
  position:number;
  pages:ReadonlyMap<number,PageBitmap|null>;
  error?:string;
}>;
export type FileFrameLookup=(owner:string)=>FileFrame|undefined;

export function drawFileFrame(c:CanvasRenderingContext2D,box:Box,frame:FileFrame,dark:boolean){
  c.save();
  c.translate(box.at.x,box.at.y);
  const {width,height}=box;
  const layout=frame.source&&pageLayout(box,frame.source,frame.position);
  c.textBaseline="middle";c.font='500 11px "Microsoft YaHei", sans-serif';
  if(layout?.track&&frame.source){
    c.textAlign="right";c.fillStyle=dark?"#b0c6e1":"#52677f";
    const page=Math.max(layout.first,Math.min(layout.last,Math.floor((height/2-layout.top)/layout.pitch)));
    c.fillText((page+1)+" / "+frame.source.count,width-50,-17,width-176);
  }
  c.beginPath();c.roundRect(0,0,width,height,5);c.clip();
  c.fillStyle=dark?"#192536":"#e2eaf5";c.fillRect(0,0,width,height);
  c.font='500 13px "Microsoft YaHei", sans-serif';c.textAlign="center";
  c.fillStyle=dark?"#c2d1e6":"#485d76";
  if(!layout)c.fillText(frame.error??"正在读取文件…",width/2,height/2,width-24);
  else{
    const {first,last,pitch,top,available,pageHeight,track,thumb,thumbY}=layout;
    for(let i=first;i<=last;i++){
      const page=frame.pages.get(i),y=top+i*pitch;
      if(page){
        const scale=Math.min(available/page.width,pageHeight/page.height);
        const w=page.width*scale,h=page.height*scale;
        c.drawImage(page,(available-w)/2,y+(pageHeight-h)/2,w,h);
      }else{
        const text=page===null?"该页无法预览":"正在加载…";
        c.fillText(text,available/2,y+pageHeight/2,available-20);
      }
    }
    if(track){
      c.fillStyle=dark?"#8da7c5":"#8297b2";
      c.beginPath();c.roundRect(available+3,thumbY+2,track-6,thumb-4,4);c.fill();
    }
  }
  c.restore();
}

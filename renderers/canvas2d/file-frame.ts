import type {Box} from "../../core/geometry.ts";
import {textRows} from "../../features/text-layout.ts";
import {fileStyle,pageControls,pagerWidth,type FileHover,pageLayout,projectPreviewButton,type PageInfo} from "../../features/file-preview.ts";
import type {PageBitmap} from "../../platform/preview-source.ts";

export type FileFrame=Readonly<{
  format?:import("../../features/file-preview.ts").PreviewFormat;
  hover?:FileHover;
  source?:PageInfo;
  position:number;
  pages:ReadonlyMap<number,PageBitmap|null>;
  error?:string;
  projectLabel?:string;
}>;
export type FileFrameLookup=(owner:string)=>FileFrame|undefined;

export function drawFileFrame(c:CanvasRenderingContext2D,box:Box,frame:FileFrame,dark:boolean){
  c.save();
  c.translate(box.at.x,box.at.y);
  const {width,height}=box;
  const layout=frame.source&&pageLayout(box,frame.source,frame.position);
  c.textBaseline="middle";c.font='500 11px "Microsoft YaHei", sans-serif';
  const nested=frame.format==="mgcanvas";
  function drawHeader(){
    if(frame.hover==="download"){
      c.fillStyle=nested?"#ff781c38":"#579afa38";
      c.beginPath();c.roundRect(width-38,-44,34,34,9);c.fill();
    }
    if(frame.projectLabel){
      const button=projectPreviewButton(box);
      c.fillStyle=frame.hover==="preview"?"#a43b05":"#ce4d08";
      c.beginPath();c.roundRect(button.x,button.y,button.width,button.height,9);c.fill();
      c.fillStyle="#ffffff";c.textAlign="center";
      c.font='600 13px "Microsoft YaHei", sans-serif';
      c.fillText(button.width>34?frame.projectLabel+" ↗":"↗",button.x+button.width/2,button.y+17,button.width-12);
    }
  }
  drawHeader();
  const accent=frame.format?fileStyle(frame.format).color:"#52677f";
  const controls=layout&&frame.source?pageControls(box,frame.source,layout):[];
  function drawPager(){
    if(layout?.track&&frame.source&&pagerWidth(box)){
      const x=width-154;
      c.fillStyle=dark?"#333e4f":"#f0f3f7";
      c.beginPath();c.roundRect(x,-44,108,34,9);c.fill();
      c.textAlign="center";c.fillStyle=dark?"#e1e8f1":"#354155";
      c.font='600 12px "Microsoft YaHei", sans-serif';
      c.fillText((layout.current+1)+" / "+frame.source.count,x+54,-27,48);
      for(const b of controls){
        if(typeof b.key==="number")continue;
        const enabled=b.page>=0&&b.page<frame.source.count,hot=enabled&&frame.hover===b.key;
        if(hot){
          c.fillStyle=accent;c.beginPath();c.roundRect(b.x+2,b.y+3,28,28,7);c.fill();
        }
        const cx=b.x+16,d=b.key==="next"?1:-1;
        c.strokeStyle=hot?"#ffffff":!enabled?dark?"#657185":"#bcc6d2":dark?"#dbe6f5":accent;
        c.lineWidth=1.9;c.lineCap="round";c.lineJoin="round";
        c.beginPath();c.moveTo(cx-2*d,-32);c.lineTo(cx+3*d,-27);c.lineTo(cx-2*d,-22);c.stroke();
      }
    }else if(layout?.track&&frame.source){
      c.textAlign="right";c.fillStyle=dark?"#b0c6e1":"#52677f";
      const page=layout.current;
      c.fillText((page+1)+" / "+frame.source.count,width-50,-17,Math.min(74,width-188));
    }
  }
  drawPager();
  c.beginPath();c.roundRect(0,0,width,height,9);c.clip();
  c.fillStyle=nested?"#fff7ec":dark?"#171e28":"#eff2f6";c.fillRect(0,0,width,height);
  function drawTabs(){
    if(layout?.tabHeight){
      c.fillStyle=dark?"#242f39":"#e6eeeb";
      c.fillRect(0,layout.height,width,layout.tabHeight);
      c.textAlign="center";c.font='600 12px "Microsoft YaHei", sans-serif';
      for(const b of controls){
        if(b.label===undefined)continue;
        const hot=frame.hover===b.key;
        if(b.active||hot){
          c.fillStyle=b.active?accent:dark?"#394c53":"#ffffff";
          c.beginPath();c.roundRect(b.x+2,b.y+3,b.width-4,26,6);c.fill();
        }
        c.fillStyle=b.active?"#ffffff":dark?"#c3e3d7":"#386253";
        const label=textRows(b.label,b.width-14,12,{maxLines:1})[0]??"";
        c.fillText(label,b.x+b.width/2,b.y+16,b.width-14);
      }
      c.beginPath();c.rect(0,0,width,layout.height);c.clip();
    }
  }
  drawTabs();
  if(frame.format==="psd"){
    const tile=Math.max(12,width/64,height/64);
    c.fillStyle=dark?"#222c39":"#e2e7ef";
    for(let i=0;i*tile<width;i++)for(let j=i%2;j*tile<height;j+=2)c.fillRect(i*tile,j*tile,tile,tile);
  }
  if(nested){
    // Bound the number of dots even for very large resized boards.
    const step=Math.max(16,Math.sqrt(width*height/1200),width/240,height/240);
    c.fillStyle="#e7cdb3";
    c.beginPath();
    for(let x=step/2;x<width;x+=step)for(let y=step/2;y<height;y+=step)c.rect(x-0.8,y-0.8,1.6,1.6);
    c.fill();
  }
  c.font='500 13px "Microsoft YaHei", sans-serif';c.textAlign="center";
  c.fillStyle=dark&&!nested?"#c2d1e6":"#485d76";
  if(!layout)c.fillText(frame.error??"正在读取文件…",width/2,height/2,width-24);
  else{
    const {first,last,pitch,top,available,pageHeight,track,thumb,thumbY}=layout;
    for(let i=first;i<=last;i++){
      const page=frame.pages.get(i),y=top+i*pitch;
      if(page){
        const inset=nested?0:5;
        const scale=Math.min((available-2*inset)/page.width,(pageHeight-2*inset)/page.height);
        const w=page.width*scale,h=page.height*scale,left=(available-w)/2,top=y+(pageHeight-h)/2;
        if(!nested&&frame.format!=="psd"){
          c.fillStyle=dark?"#00000040":"#1d365819";
          c.fillRect(left-1,top+1,w+2,h+1);
        }
        c.drawImage(page,left,top,w,h);
      }else{
        const text=page===null?"该页无法预览":"正在加载…";
        c.fillText(text,available/2,y+pageHeight/2,available-20);
      }
    }
    if(track){
      c.fillStyle=dark?"#91a6ba":accent+"99";
      c.beginPath();c.roundRect(available+3,thumbY+2,track-6,thumb-4,4);c.fill();
    }
  }
  c.restore();
}

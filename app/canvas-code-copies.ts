import type {Id} from "../core/document.ts";
import {boxBounds,localToWorld,worldToScreen} from "../core/geometry.ts";
import type {Camera,Rect} from "../core/geometry.ts";
import {cardInk} from "../features/card-content.ts";
import type {WorkspaceTheme} from "../platform/theme.ts";
import {hitDetail} from "../scene/board.ts";
import type {Scene} from "../scene/board.ts";
import {codeCopyButton,codeCopyInset,codeCopySize} from "./code-copy-button.ts";
import type {CopyCode} from "./code-copy-button.ts";

type Control={button:HTMLButtonElement;label:string;end:number};
export class CanvasCodeCopies{
  private layer=document.createElement("div");
  private controls=new Map<Id,Map<number,Control>>();
  private copy:CopyCode;
  constructor(viewport:HTMLElement,copy:CopyCode){
    this.copy=copy;
    this.layer.className="canvas-code-copies";
    viewport.append(this.layer);
  }
  place(groups:Scene,camera:Camera,width:number,height:number,theme:WorkspaceTheme,near:(bounds:Rect)=>Scene){
    const next=new Map<Id,Map<number,Control>>(),z=camera.zoom;
    for(const group of groups){
      if(group.table||group.topicCount)continue;
      const card=group.items.find(item=>item.kind==="cardText");
      if(!card)continue;
      const {box,layout}=card;
      let color:string|undefined;
      for(const band of layout.bands){
        if(band.kind!=="code")continue;
        const right=band.x+band.width,top=band.y+codeCopyInset;
        const size=Math.min(28/z,codeCopySize(Math.min(band.height,box.height-band.y),band.rightPadding));
        if(size*z<16)continue;
        const left=right-codeCopyInset-size,half=size/2;
        const center=localToWorld({x:left+half,y:top+half},box),screen=worldToScreen(center,camera);
        const bounds=boxBounds({at:{x:center.x-half,y:center.y-half},width:size,height:size,rotation:box.rotation});
        const min=worldToScreen(bounds.min,camera),max=worldToScreen(bounds.max,camera);
        if(min.x<0||min.y<0||max.x>width||max.y>height)continue;
        const nearby=near(bounds);
        if(nearby.at(-1)?.id!==group.id&&[
          center,...[0,size].flatMap(dx=>[0,size].map(dy=>localToWorld({x:left+dx,y:top+dy},box)))
        ].some(point=>hitDetail(nearby,point,0,z)?.group.id!==group.id))continue;
        const old=this.controls.get(group.id);
        let control=old?.get(band.bodyStart);
        if(!control){
          const entry:Control={label:box.label,end:band.bodyEnd,
            button:codeCopyButton(()=>this.copy(entry.label.slice(band.bodyStart,entry.end)))};
          this.layer.append(entry.button);
          control=entry;
        }
        control.label=box.label;control.end=band.bodyEnd;
        const {button}=control;
        button.style.setProperty("--code-copy-size",size*z+"px");
        button.style.color=color??=cardInk(box,theme);
        button.style.transform=`translate(${screen.x}px,${screen.y}px) rotate(${box.rotation}rad) translate(-50%,-50%)`;
        let row=next.get(group.id);
        if(!row){row=new Map();next.set(group.id,row);}
        row.set(band.bodyStart,control);
      }
    }
    for(const [id,row] of this.controls)for(const [at,{button}] of row){
      if(!next.get(id)?.has(at))button.remove();
    }
    this.controls=next;
  }
  clear(){
    if(!this.controls.size)return;
    this.controls.clear();this.layer.replaceChildren();
  }
  dispose(){this.clear();this.layer.remove();}
}

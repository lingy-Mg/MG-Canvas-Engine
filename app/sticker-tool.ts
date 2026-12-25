import type {Point} from "../core/geometry.ts";
import {stickerSize} from "../features/standalone.ts";
import type {Sticker} from "./stickers.ts";
import type {ViewState} from "./react/workspace-ui.ts";

export type StickerView={tool:StickerTool;armed?:Sticker;repeat:boolean};
type Host={
  view:ViewState<StickerView|undefined>;viewport:HTMLElement;canvas:HTMLCanvasElement;
  submit:(sticker:Sticker,point:Point)=>boolean;
  refresh:()=>void;zoom:()=>number;opacity:()=>number;
};

// Preview geometry follows the camera but never enters the document or export.
export class StickerTool{
  private host:Host;
  private image?:HTMLImageElement;
  private url?:string;
  private source?:Blob;
  constructor(host:Host){this.host=host;}
  get active(){return !!this.host.view.read();}
  get armed(){return this.host.view.read()?.armed;}
  show(armed?:Sticker,repeat=this.host.view.read()?.repeat??false){
    this.hidePreview();
    this.host.view.set({tool:this,armed,repeat});
    this.host.refresh();
    if(armed)this.host.canvas.focus({preventScroll:true});
  }
  reset(){
    if(!this.active)return;
    this.hidePreview();
    this.host.view.set(undefined);
  }
  close(){
    this.reset();
    this.host.refresh();
    this.host.canvas.focus({preventScroll:true});
  }
  place(item:Sticker,point:Point){
    if(!this.active||!this.host.submit(item,point))return;
    if(this.host.view.read()?.repeat)this.show(item);
    else this.close();
  }
  drag(item:Sticker,clientX:number,clientY:number,finish=false){
    const {canvas}=this.host,box=canvas.getBoundingClientRect();
    const point={x:clientX-box.left,y:clientY-box.top};
    if(finish){
      this.hidePreview();
      if(document.elementFromPoint(clientX,clientY)===canvas)this.place(item,point);
    }else this.preview(point,item);
  }
  preview(point?:Point,drag?:Sticker){
    const item=drag??this.armed,opacity=drag?0.84:this.host.opacity();
    if(!this.active||!item||!point||!opacity){
      if(this.image)this.image.hidden=true;
      return;
    }
    if(!this.image||this.source!==item.preview){
      this.hidePreview();
      this.image=new Image();
      this.image.className="sticker-preview";
      this.image.alt="";
      this.source=item.preview;
      this.image.src=this.url=URL.createObjectURL(item.preview);
      this.host.viewport.append(this.image);
    }
    const size=this.host.zoom()*stickerSize;
    this.image.hidden=false;
    Object.assign(this.image.style,{opacity:String(opacity),width:size+"px",height:size+"px",
      transform:"translate("+(point.x-size/2)+"px,"+(point.y-size/2)+"px)"});
  }
  hidePreview(){
    this.image?.remove();
    if(this.url)URL.revokeObjectURL(this.url);
    this.image=undefined;this.source=undefined;this.url=undefined;
  }
}

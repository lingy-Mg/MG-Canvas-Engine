import type {Point} from "../core/geometry.ts";
import {stickerSize} from "../features/standalone.ts";
import type {Sticker} from "./stickers.ts";
import type {ViewState} from "./react/workspace-ui.ts";

export type StickerView={tool:StickerTool;armed?:Sticker;repeat:boolean;pin?:Point};
type Host={
  view:ViewState<StickerView|undefined>;viewport:HTMLElement;canvas:HTMLCanvasElement;
  prepare:()=>boolean;
  submit:(sticker:Sticker,point:Point)=>boolean;
  refresh:(cancelPointer:boolean)=>void;zoom:()=>number;opacity:()=>number;
};

const pinKey="mg-canvas:sticker-pin";

// Preview geometry follows the camera but never enters the document or export.
export class StickerTool{
  private host:Host;
  private image?:HTMLImageElement;
  private url?:string;
  private source?:Blob;
  private pin?:Point;
  onRecent?:(ids:string[])=>void;
  constructor(host:Host){this.host=host;}
  get visible(){return !!this.host.view.read();}
  get armed(){return this.host.view.read()?.armed;}
  show(){
    try{
      const pin=JSON.parse(window.localStorage.getItem(pinKey)??"null");
      this.pin=Number.isFinite(pin?.x)&&Number.isFinite(pin?.y)?{x:pin.x,y:pin.y}:undefined;
    }catch{/* The current window can keep its own pin without storage. */}
    this.host.view.set({tool:this,repeat:false,pin:this.pin});
    this.host.refresh(false);
  }
  setPin(pin?:Point){
    const view=this.host.view.read();
    if(!view)return;
    this.pin=pin;
    try{
      if(pin)window.localStorage.setItem(pinKey,JSON.stringify(pin));
      else window.localStorage.removeItem(pinKey);
    }catch{/* Session only. */}
    this.host.view.set({...view,pin});
  }
  setRepeat(repeat:boolean){
    const view=this.host.view.read();
    if(view)this.host.view.set({...view,repeat});
  }
  choose(item:Sticker){
    if(!this.visible||!this.armed&&!this.host.prepare())return;
    this.setArmed(this.armed?.id===item.id?undefined:item);
    this.focus();
  }
  setArmed(armed?:Sticker){
    const view=this.host.view.read();
    if(!view||view.armed===armed)return;
    this.hidePreview();
    this.host.view.set({...view,armed});
    this.host.refresh(!!view.armed);
  }
  // Other creation tools take the canvas, but a pinned library stays available.
  dismiss(){
    if(!this.visible)return;
    if(this.pin)this.setArmed();
    else this.close(false);
  }
  reset(){
    if(!this.visible)return;
    this.hidePreview();
    this.host.view.set(undefined);
  }
  focus(){this.host.canvas.focus({preventScroll:true});}
  cancel(){
    if(this.armed){this.setArmed();this.focus();return true;}
    if(!this.visible||this.pin)return false;
    this.close();return true;
  }
  close(focus=true){
    const placing=!!this.armed;
    this.reset();
    this.host.refresh(placing);
    if(focus)this.focus();
  }
  place(item:Sticker,point:Point){
    const view=this.host.view.read();
    if(!view||!view.armed&&!this.host.prepare()||!this.host.submit(item,point))return;
    this.setArmed(view.repeat?item:undefined);
    this.focus();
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
    if(!this.visible||!item||!point||!opacity){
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

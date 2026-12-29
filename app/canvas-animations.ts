import {tr} from "./i18n.ts";
import {objectAssetIds,type BoardDocument,type Id} from "../core/document.ts";
import {boxBounds,boxIntersectsRect,localToWorld,screenToWorld,worldToScreen,type Box,type Camera,type Point,type Rect} from "../core/geometry.ts";
import {mergeBounds,type Scene} from "../scene/board.ts";
import {MAX_TOTAL_ASSET_BYTES,type AssetVault} from "../features/image-assets.ts";
import {AnimatedImage} from "./animated-image.ts";
import {MAX_CACHE_PIXELS,type ImageCache} from "./image-cache.ts";
import {propertySection} from "./property-choices.ts";

type Entry={
  player:AnimatedImage;bounds?:Rect;button?:HTMLButtonElement;
  bytes:number;automatic:boolean;
};
// Tiny repeated stickers can otherwise create thousands of independent native decoders.
const MAX_ACTIVE_DECODERS=32;
const MAX_STARTS_PER_FRAME=2;

function* animatedPictures(scene:Scene,vault:AssetVault){
  for(const group of scene){
    if(group.topicCount||group.table)continue;
    for(const item of group.items){
      if(item.kind==="image"&&vault.isAnimated(item.assetId))yield {id:group.id,item};
    }
  }
}

/** Playback is local to a board object, even when copies share the same original file. */
export class CanvasAnimations {
  private entries=new Map<Id,Map<Id,Entry>>();
  private *players(){
    for(const group of this.entries.values())yield* group.values();
  }
  private panel?:{entry:Entry;toggle:HTMLButtonElement;restart:HTMLButtonElement};
  private layer=document.createElement("div");
  private redraw:(bounds?:Rect)=>void;
  private autoplay:boolean;
  constructor(viewport:HTMLElement,redraw:(bounds?:Rect)=>void,autoplay=true){
    this.layer.className="canvas-animations";
    viewport.append(this.layer);
    this.redraw=redraw;
    this.autoplay=autoplay;
  }
  setAutoplay(enabled:boolean){
    if(enabled===this.autoplay)return;
    this.autoplay=enabled;
    for(const entry of this.players()){
      // Explicit play/pause and a naturally ended animation belong to the user.
      if(!entry.automatic)continue;
      if(enabled)entry.player.play();
      else{
        // Use the shared poster until resumed. Retaining every paused frame
        // outside the pixel budget would crowd out explicitly played copies.
        entry.player.pause();entry.player.release();
      }
      this.sync(entry);
    }
    if(this.entries.size)this.redraw();
  }
  status(id:Id,asset:Id){
    if(typeof ImageDecoder==="undefined")return {state:"unsupported"};
    return this.entries.get(id)?.get(asset)?.player.status??{state:"inactive"};
  }
  frame(id:Id,asset:Id){
    return this.entries.get(id)?.get(asset)?.player.present();
  }
  private entry(id:Id,asset:Id){
    let group=this.entries.get(id);
    if(!group)this.entries.set(id,group=new Map());
    const current=group.get(asset);
    if(current)return current;
    const player=new AnimatedImage(()=>{
      if(entry.bounds)this.redraw(entry.bounds);
    },()=>{entry.automatic=false;this.sync(entry);this.redraw();});
    if(!this.autoplay)player.pause();
    const entry:Entry={player,bytes:0,automatic:true};
    group.set(asset,entry);
    return entry;
  }
  private sync(entry:Entry){
    const {player,button}=entry;
    const title=player.failed?tr("当前环境无法播放动图"):player.playing?tr("暂停动图"):tr("播放动图");
    if(button){
      button.title=title;
      button.setAttribute("aria-label",title);
      button.dataset.playing=String(player.playing);
    }
    if(this.panel?.entry===entry){
      this.panel.toggle.textContent=title;
      this.panel.toggle.disabled=this.panel.restart.disabled=player.failed;
    }
  }
  private toggle(entry:Entry,restart=false){
    entry.automatic=false;
    if(entry.player.playing&&!restart)entry.player.pause();
    else entry.player.play(restart);
    this.sync(entry);this.redraw();
  }
  releasePanel(){this.panel=undefined;}
  properties(form:HTMLElement,id:Id,asset:Id|undefined,vault:AssetVault){
    if(!asset||!vault.isAnimated(asset)||typeof ImageDecoder==="undefined")return;
    const entry=this.entry(id,asset),fields=propertySection(form,tr("动图播放"));
    form.prepend(fields.parentElement!);
    const toggle=document.createElement("button"),restart=document.createElement("button");
    toggle.type=restart.type="button";toggle.className=restart.className="button";
    toggle.onclick=()=>this.toggle(entry);
    restart.textContent=tr("从头播放");restart.onclick=()=>this.toggle(entry,true);
    fields.append(toggle,restart);this.panel={entry,toggle,restart};
    this.sync(entry);
  }
  private placeControl(entry:Entry,id:Id,box:Box,camera:Camera,width:number,height:number,hit?:(point:Point)=>Id|undefined){
    const shortSide=Math.min(box.width,box.height)*camera.zoom;
    if(hit&&shortSide>=46&&!entry.player.failed){
      const size=Math.min(30,Math.max(12,Math.round(shortSide/5))),radius=size/2;
      // Leave room for the 24px hit target and keep the control in the rotated image's corner.
      const inset=Math.max(12,radius+Math.round(size*8/30))/camera.zoom;
      const point=localToWorld({x:inset,y:box.height-inset},box),screen=worldToScreen(point,camera);
      if(screen.x>=radius&&screen.x<width-radius&&screen.y>=radius&&screen.y<height-radius&&hit(point)===id){
        if(!entry.button){
          const button=entry.button=document.createElement("button");
          button.className="animation-toggle";button.type="button";
          button.onpointerdown=e=>{if(e.button===0)e.preventDefault();};
          button.onclick=()=>this.toggle(entry);
          this.sync(entry);this.layer.append(button);
        }
        entry.button.style.setProperty("--animation-size",size+"px");
        entry.button.style.transform=`translate(${screen.x-radius}px,${screen.y-radius}px)`;
        return;
      }
    }
    entry.button?.remove();entry.button=undefined;
  }
  place(scene:Scene,camera:Camera,width:number,height:number,vault:AssetVault,cache:ImageCache,
    foreground:boolean,hit?:(point:Point)=>Id|undefined){
    if(typeof ImageDecoder==="undefined")return;
    for(const entry of this.players())entry.bounds=undefined;
    const view={min:screenToWorld({x:0,y:0},camera),max:screenToWorld({x:width,y:height},camera)};
    let pixels=0,bytes=0,active=0,starts=0,waiting=false;
    for(const {id,item} of animatedPictures(scene,vault)){
      if(!boxIntersectsRect(item.box,view))continue;
      const poster=cache.get(item.assetId);
      if(!poster)continue;
      const entry=this.entry(id,item.assetId),{player}=entry;
      // Repeated references inside one card share a decoder. Repaint every visible copy.
      const repeated=!!entry.bounds;
      entry.bounds=mergeBounds(entry.bounds,boxBounds(item.box));
      if(repeated)continue;
      this.placeControl(entry,id,item.box,camera,width,height,hit);
      if(!foreground||player.failed||entry.automatic&&!this.autoplay)continue;
      const area=poster.width*poster.height;
      if(pixels+area>MAX_CACHE_PIXELS){player.release();continue;}
      pixels+=area;
      if(!player.playing&&player.hasFrame)continue;
      // Charge repeated copies too, since each decoder owns its compressed input.
      if(active>=MAX_ACTIVE_DECODERS||bytes+entry.bytes>MAX_TOTAL_ASSET_BYTES){player.suspend();continue;}
      if(!player.active){
        // Copies may share one poster but each native decoder takes its own compressed bytes.
        if(starts>=MAX_STARTS_PER_FRAME){waiting=true;continue;}
        const data=vault.get(item.assetId);
        if(!data)continue;
        entry.bytes=data.bytes.byteLength;
        if(bytes+entry.bytes>MAX_TOTAL_ASSET_BYTES)continue;
        starts++;
        void player.start(data.bytes,data.meta.mime,poster.width,poster.height);
      }
      active++;bytes+=entry.bytes;
    }
    for(const entry of this.players()){
      if(!entry.bounds){
        entry.player.release();entry.button?.remove();entry.button=undefined;
      }else if(!foreground)entry.player.suspend();
    }
    if(waiting)this.redraw();
  }
  suspend(){for(const entry of this.players())entry.player.suspend();}
  retain(doc?:BoardDocument){
    for(const [id,group] of this.entries){
      const assets=objectAssetIds(doc?.objects[id]);
      for(const [asset,entry] of group){
        if(assets.includes(asset))continue;
        entry.player.release();entry.button?.remove();group.delete(asset);
      }
      if(!group.size)this.entries.delete(id);
    }
  }
  dispose(){this.retain();this.layer.remove();}
}

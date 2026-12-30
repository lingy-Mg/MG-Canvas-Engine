import {invoke} from "@tauri-apps/api/core";
import type {Point,Rect} from "../core/geometry.ts";
import type {InkBrush} from "../core/ink.ts";
import type {AssetVault} from "../features/image-assets.ts";
import {hitDetail,type Scene,type DrawGroup} from "../scene/board.ts";
import type {EditorSession} from "../session/editor.ts";
import {CanvasView} from "../renderers/canvas2d/canvas.ts";
import type {AttachmentFiles} from "./attachment-files.ts";
import {desktopProjectPreferences} from "./desktop-bridge.ts";
import {pinBounds,pinDraft,pinDraw,pinMove,pinPoint,pinSize,pinTap,samePinScene,type PinDraft} from "./desktop-pin-edit.ts";
import type {PinDisplay,PinMode,PinRegion,PinRequest,PinResponse,PinSide,PinSpec} from "./desktop-pin-types.ts";
import {FilePreviews} from "./file-previews.ts";
import {englishMode,subscribeLanguage,tr} from "./i18n.ts";
import {ImageCache} from "./image-cache.ts";

type Host={
  editor:EditorSession;signal:AbortSignal;external:AttachmentFiles;
  vault:()=>AssetVault;query:(bounds:Rect)=>Scene;configure:(view:CanvasView)=>void;
  dark:()=>boolean;title:()=>string;brush:()=>InkBrush;ready:()=>boolean;
  focus:(bounds:Rect)=>void;notice:(message:string)=>void;refresh:()=>void;
};
type Pin={
  spec:PinSpec;channel:BroadcastChannel;timeout?:number;size?:Extract<PinRequest,{action:"ready"|"resize"}>;
  frame:number;drawn:number;scene?:Scene;zoom:number;draft?:PinDraft;dirty:boolean;assets:Set<string>;
};
function randomToken(){
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,"0")).join("");
}
function pinId(){
  const t=randomToken();
  return [t.slice(0,8),t.slice(8,12),"4"+t.slice(13,16),"a"+t.slice(17,20),t.slice(20)].join("-");
}
const message=(e:unknown)=>e instanceof Error?e.message:String(e);
const send=(p:Pin,data:PinResponse)=>p.channel.postMessage(data);
const changed=()=>new Error(tr("画面已更新，请重试。"));

// Chromium can defer HTMLCanvasElement.toBlob until its next idle period.
// Share one encoder per board. The paint loop only transfers cropped pixels
// and waits for each response, so no frame queue builds up.
const pinEncoderSource=`onmessage=async({data:bitmap})=>{
  try{
    const canvas=new OffscreenCanvas(bitmap.width,bitmap.height);
    const target=canvas.getContext("bitmaprenderer");
    if(target)target.transferFromImageBitmap(bitmap);
    else canvas.getContext("2d").drawImage(bitmap,0,0);
    postMessage(await canvas.convertToBlob({type:"image/png"}));
  }catch{postMessage(null);}
  finally{bitmap.close();}
};`;
function pinEncoder(canvas:HTMLCanvasElement){
  let worker:Worker|undefined,disabled=false,closed=false,release=0;
  let complete:((blob:Blob|null)=>void)|undefined;
  function stop(){
    clearTimeout(release);worker?.terminate();worker=undefined;
    complete?.(null);complete=undefined;
  }
  function start(){
    const url=URL.createObjectURL(new Blob([pinEncoderSource],{type:"text/javascript"}));
    try{
      const w=new Worker(url);
      w.onmessage=({data})=>complete?.(data instanceof Blob?data:null);
      w.onerror=e=>{e.preventDefault();complete?.(null);};
      w.onmessageerror=()=>complete?.(null);
      return w;
    }finally{URL.revokeObjectURL(url);}
  }
  async function encode(){
    if(!disabled&&!closed){
      let bitmap:ImageBitmap|undefined;
      try{
        clearTimeout(release);
        const snapshot=bitmap=await createImageBitmap(canvas);
        if(closed)return null;
        const w=worker??=start();
        const frame=await new Promise<Blob|null>(resolve=>{
          complete=resolve;
          w.postMessage(snapshot,[snapshot]);
        });
        complete=undefined;
        if(closed)return null;
        if(frame){release=window.setTimeout(stop,15000);return frame;}
      }catch{/* Fall back to the DOM canvas on older WebViews. */}
      finally{bitmap?.close();}
      disabled=true;stop();
    }
    if(closed)return null;
    return new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/png"));
  }
  return {encode,dispose(){closed=true;stop();}};
}

/** One renderer per open board. Spatial queries reuse the workbench projection.
 * No document copies, viewport polling, or background animation loops. */
function pinRenderer(host:Host,pins:Map<string,Pin>){
  let timer=0,rendering=false,pending=false,disposed=false;
  const canvas=document.createElement("canvas"),encoder=pinEncoder(canvas);
  const images=new ImageCache(id=>{
    for(const p of pins.values())if(!id||p.assets.has(id))p.dirty=true;
    request();
  });
  const files=new FilePreviews(()=>request(true),host.external);
  const views=new Map<boolean,CanvasView>();
  function request(force=false){
    if(disposed)return;
    if(force)for(const p of pins.values())p.dirty=true;
    if(rendering){pending=true;return;}
    if(timer)return;
    // WebView2 throttles timers in a hidden owner. The paint is still driven
    // by a committed edit (or a resize), never by a background heartbeat.
    if(document.hidden){timer=-1;queueMicrotask(()=>void paint());}
    else timer=window.setTimeout(paint,40);
  }
  function view(transparent:boolean){
    let layer=views.get(transparent);
    if(!layer){
      layer=new CanvasView(canvas,{overviewDetail:true,cardPlaceholders:true,transparentBackground:transparent,fileFrame:files.frame});
      views.set(transparent,layer);
    }
    host.configure(layer);
    return layer;
  }
  async function paint(){
    timer=0;
    if(disposed)return;
    rendering=true;
    const visible=new Set<string>(),previews=new Map<string,DrawGroup>();
    let scale=0;
    try{
      for(const p of pins.values()){
        if(disposed)return;
        if(!p.size||p.spec.collapsed)continue;
        const {region,transparent}=p.spec,box=pinBounds(region);
        const scene=host.query(box);
        const size=pinSize(region,p.size.width,p.size.height,p.size.ratio);
        for(const group of scene)if(group.filePreview)previews.set(group.id,group);
        scale=Math.max(scale,size.scale);
        if(p.dirty||!samePinScene(p.scene,scene)){
          p.dirty=false;
          const layer=view(transparent),assets=new Set<string>();
          layer.sizePixels(size.width,size.height,size.scale/size.zoom);
          layer.draw(scene,{zoom:size.zoom,offset:{x:-region.x*size.zoom,y:-region.y*size.zoom}},[],undefined,
            id=>{assets.add(id);return images.get(id);});
          // A newer stroke can commit during async PNG encoding.
          const drawn=p.drawn;
          const image=await encoder.encode();
          if(disposed)return;
          if(pins.get(p.spec.id)!==p||p.spec.collapsed)continue;
          if(!image)throw new Error(tr("固定窗口未能加载，请重新打开画板。"));
          p.scene=scene;p.assets=assets;p.zoom=size.zoom;
          send(p,{kind:"frame",image,frame:++p.frame,drawn});
        }
        for(const id of p.assets)visible.add(id);
      }
      if(disposed)return;
      images.retain(visible);images.updateVisible(visible,host.vault());
      if(!scale){images.reset();canvas.width=canvas.height=0;views.clear();}
      // Only attachment boxes in the actual per-pin queries enter this union.
      files.sync([...previews.values()],host.editor.doc,host.vault(),scale,
        {min:{x:-Number.MAX_SAFE_INTEGER,y:-Number.MAX_SAFE_INTEGER},max:{x:Number.MAX_SAFE_INTEGER,y:Number.MAX_SAFE_INTEGER}});
    }catch(error){
      if(!disposed)host.notice(message(error));
    }finally{
      rendering=false;
      if(pending){pending=false;request();}
    }
  }
  function dispose(){
    disposed=true;clearTimeout(timer);encoder.dispose();images.reset();files.clear();views.clear();canvas.width=canvas.height=0;
  }
  return {request,dispose};
}

export function desktopPins(host:Host){
  const {editor,signal}=host,pins=new Map<string,Pin>();
  let fileId:string|undefined,encrypted=false,epoch=0,renderer:ReturnType<typeof pinRenderer>|undefined;
  let tail=Promise.resolve();
  // Serialize native changes, including clear-before-restore when the same
  // workbench is reused. Drawing and text entry never wait on disk placement.
  function enqueue<T>(task:()=>Promise<T>){
    const run=tail.then(task);
    tail=run.then(()=>{},()=>{});
    return run;
  }
  const command=<T=unknown>(action:string,extra?:object)=>invoke<T>("desktop_pins",{action,fileId,...extra});
  const displays=()=>command<PinDisplay[]>("displays");
  const active=(p:Pin)=>pins.get(p.spec.id)===p&&!signal.aborted&&!encrypted;
  function config(p:Pin){
    const {baseWidth,color}=host.brush();
    send(p,{kind:"config",pin:p.spec,title:host.title(),dark:host.dark(),english:englishMode,baseWidth,color});
  }
  function refreshVisible(){
    if(!renderer)return;
    for(const p of pins.values())if(!p.spec.collapsed){renderer.request();return;}
    renderer.dispose();renderer=undefined;
  }
  function forget(p:Pin){
    clearTimeout(p.timeout);p.channel.close();pins.delete(p.spec.id);
    refreshVisible();host.refresh();
  }
  async function focusIfHidden(){
    if(!pins.size)await command("focusIfHidden");
  }
  async function spawn(spec:PinSpec,restore:boolean){
    const channel=new BroadcastChannel(randomToken());
    const p:Pin={spec,channel,frame:0,drawn:0,zoom:1,dirty:true,assets:new Set()};
    pins.set(spec.id,p);
    channel.onmessage=({data}:{data:PinRequest})=>{
      if(!active(p))return;
      void receive(p,data).catch(error=>{if(active(p))send(p,{kind:"error",message:message(error),rejected:data.action==="draw"?data.sequence:undefined});});
    };
    try{
      const result=await command<PinSpec>(restore?"restore":"create",{pin:spec,channel:channel.name});
      if(!active(p))return;
      p.spec=result;
      if(p.size)config(p);
      else p.timeout=window.setTimeout(()=>{
        if(active(p)&&!p.size){
          void command("focusIfHidden").catch(()=>{});
          host.notice(tr("固定窗口未能加载，请重新打开画板。"));
        }
      },15000);
      host.refresh();
    }catch(error){if(active(p))forget(p);throw error;}
  }
  function bind(id:string|undefined,privateBoard:boolean,reset=false){
    if(!reset&&id===fileId&&privateBoard===encrypted)return;
    const token=++epoch,hadPins=pins.size>0;
    for(const p of pins.values())forget(p);
    fileId=id;encrypted=privateBoard;
    if(hadPins)void enqueue(()=>command("clear")).catch(e=>host.notice(message(e)));
    if(!id||privateBoard||signal.aborted)return;
    void enqueue(async()=>{
      if(token!==epoch)return;
      const saved=await command<PinSpec[]>("list");
      for(const spec of saved){
        if(token!==epoch)return;
        try{await spawn(spec,true);}catch(e){if(token===epoch)host.notice(message(e));}
      }
      if(token===epoch&&saved.length)await focusIfHidden();
    }).catch(e=>{
      if(token!==epoch)return;
      host.notice(message(e));void command("focusIfHidden").catch(()=>{});
    });
  }
  function update(id:string,patch:Partial<PinSpec>){
    // A window drop may still be saving when the owner changes a setting.
    return change(pins.get(id),s=>({...s,...patch}));
  }
  function applied(p:Pin,spec:PinSpec,moved=false){
    const wasCollapsed=p.spec.collapsed;
    p.spec=spec;
    if(spec.collapsed){p.scene=undefined;p.assets.clear();}
    else if(wasCollapsed)p.size=undefined; // Wait for the expanded WebView dimensions.
    // Moving a window on the same monitor changes no canvas pixels. The
    // child reports its new dimensions after a transfer to a different DPI.
    if(!moved||wasCollapsed!==spec.collapsed){
      p.dirty=true;
      if(!wasCollapsed)refreshVisible();
    }
    config(p);host.refresh();
  }
  function change(p:Pin|undefined,derive:(current:PinSpec)=>PinSpec,geometry=false){
    return enqueue(async()=>{
      if(!p||!active(p))return;
      const spec=await command<PinSpec>(geometry?"geometry":"update",{pin:derive(p.spec)});
      if(!active(p))return;
      if(geometry)p.spec=spec;
      else applied(p,spec);
    });
  }
  function remove(id:string){
    const p=pins.get(id);
    return enqueue(async()=>{
      if(!p||!active(p))return;
      await command("remove",{id});
      if(active(p)){forget(p);await focusIfHidden();}
    });
  }
  function resize(p:Pin,m:NonNullable<Pin["size"]>){
    if(!(m.width>0&&m.height>0&&m.ratio>0))return;
    clearTimeout(p.timeout);p.size=m;p.dirty=true;
    if(m.action==="ready"){p.draft=undefined;p.drawn=0;config(p);}
    if(!p.spec.collapsed)(renderer??=pinRenderer(host,pins)).request();
  }
  function edit(p:Pin,m:PinRequest){
    const {region}=p.spec;
    if(!host.ready()||p.spec.passThrough||p.spec.collapsed)throw new Error(tr("请先在原画板完成当前操作。"));
    if(m.action==="save"){
      if(!p.draft)throw changed();
      p.draft.save(m.text);p.draft=undefined;send(p,{kind:"saved"});return;
    }
    if(m.action==="undo"||m.action==="redo"){editor[m.action]();return;}
    if(m.action==="draw"){
      pinDraw(editor,m.tool==="erase"?host.query(pinBounds(region)):[],region,p.zoom,host.brush(),m);
      p.drawn=m.sequence;
      p.dirty=true;renderer?.request();return;
    }
    if(!("point" in m))return;
    const current=host.query(pinBounds(region));
    if(!("frame" in m)||m.frame!==p.frame||!samePinScene(p.scene,current))throw changed();
    const at=(pt:Point)=>pinPoint(region,pt);
    if(m.action==="locate"){
      const box=hitDetail(current,at(m.point),3/p.zoom,p.zoom)?.group.bounds;
      if(box)send(p,{kind:"outline",request:m.request,rect:{
        x:(box.min.x-region.x)/region.width,y:(box.min.y-region.y)/region.height,
        width:(box.max.x-box.min.x)/region.width,height:(box.max.y-box.min.y)/region.height,
      }});
    }else if(m.action==="move")pinMove(editor,current,at(m.point),at(m.to),p.zoom);
    else if(m.action==="tap")pinTap(editor,current,at(m.point),p.zoom);
    else{
      p.draft=pinDraft(editor,host.vault(),m.action==="note"?[]:current,region,at(m.point),p.zoom);
      send(p,{kind:"edit",text:p.draft.text});
    }
  }
  async function receive(p:Pin,m:PinRequest){
    const {id,region}=p.spec;
    switch(m.action){
      case "ready":case "resize":return resize(p,m);
      case "geometry":return p.spec.mode==="edge"?undefined:change(p,s=>s,true);
      case "previewDrag":case "dropDrag":case "cancelDrag":
        return enqueue(async()=>{
          if(!active(p))return;
          const args=m.action==="cancelDrag"?{id}:{id,point:m.point,grip:m.grip};
          if(m.action==="previewDrag"){
            const side=await command<PinSide|null>(m.action,args);
            if(active(p))send(p,{kind:"dragPreview",side,request:m.request});
            return;
          }
          try{
            const spec=await command<PinSpec>(m.action,args);
            if(active(p))applied(p,spec,true);
          }catch(error){
            if(active(p))config(p);
            throw error;
          }
        });
      case "focus":await command("focus");if(active(p))host.focus(pinBounds(region));return;
      case "remove":return remove(id);
      case "fold":return change(p,s=>({...s,collapsed:!s.collapsed}));
      case "mode":return change(p,s=>({...s,mode:m.mode,collapsed:m.mode==="edge"}));
      case "displays":{
        const items=await displays();
        if(active(p))send(p,{kind:"displays",items});
        return;
      }
      case "place":
        if(p.spec.mode==="edge")return change(p,s=>({...s,side:m.side,display:m.display}));
        return;
      case "cancel":p.draft=undefined;return;
    }
    edit(p,m);
  }
  function create(region:PinRegion,mode:PinMode,side?:PinSide,display?:string){
    const token=epoch;
    return enqueue(async()=>{
      if(token!==epoch)throw changed();
      if(encrypted)throw new Error(tr("加密画板不支持固定到桌面。"));
      if(!fileId)throw new Error(tr("请先保存画板，再固定到桌面。"));
      await spawn({id:pinId(),region,mode,side,display,collapsed:mode==="edge",transparent:false,passThrough:false,x:0,y:0,width:0,height:0},false);
    });
  }
  function refresh(){
    for(const p of pins.values())config(p);
    renderer?.request(true);
  }
  const unsubscribe=subscribeLanguage(refresh);
  signal.addEventListener("abort",()=>{unsubscribe();bind(undefined,false,true);},{once:true});
  return {
    bind,refresh,changed:()=>renderer?.request(),create,remove,update,displays,
    locate(id:string){
      const p=pins.get(id);
      if(p&&active(p))host.focus(pinBounds(p.spec.region));
    },
    list:()=>Array.from(pins.values(),p=>p.spec),
    hasDraft:()=>Array.from(pins.values()).some(p=>!!p.draft),
    hide:()=>pins.size?command<boolean>("hide"):false,
    login:async(value?:boolean)=>{
      const result=await desktopProjectPreferences(value===undefined?undefined:{key:"pinStartAtLogin",value});
      if(result.pinStartAtLogin==null)throw new Error(result.loginError||tr("无法更新桌面固定设置。"));
      return result.pinStartAtLogin;
    },
  };
}

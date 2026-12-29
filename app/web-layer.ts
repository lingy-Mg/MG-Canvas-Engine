import {screenToWorld,worldToScreen,type Camera,type Rect} from "../core/geometry.ts";
import {htmlPath} from "../core/web.ts";
import {widgetClip} from "./wireframe-clip.ts";
import {webEvent,type WebAction,type WebEvent,type WebStatus} from "../features/web-program.ts";
import type {EditorSession} from "../session/editor.ts";
import {visibleBounds,type DrawGroup} from "../scene/board.ts";
import type {AssetVault} from "../features/image-assets.ts";
import {checkWebSize,isWeb,readWeb,webLink,type WebObject} from "../features/web-component.ts";
import {projectURL,projectPath,sitePage} from "../platform/web-site.ts";
import {tr} from "./i18n.ts";

type Display="preview"|"live";
type Page={
  item:WebObject;
  display:Display;
  view:HTMLIFrameElement;
  history:string[];
  files?:Map<string,Uint8Array>;
  pending?:{token:string;html:string};
  token?:string;
  port?:MessagePort;
  ready?:boolean;
  home:string;
  since:number;
  count:number;
  redirects:number;
  visible:boolean;
};
type Listener=(id:string,event:WebEvent,current:()=>boolean)=>void;
function disconnect(page:Page){
  page.port?.close();page.port=undefined;page.token=undefined;page.ready=false;page.pending=undefined;
}
function pageURL(page:Page){
  const address=page.history.at(-1)!;
  if(!page.files)return address;
  const url=new URL(address);
  return url.pathname+url.search+url.hash;
}
function sameSource(a:WebObject,b:WebObject){
  return a.assetId===b.assetId&&(a.web===b.web||JSON.stringify(a.web)===JSON.stringify(b.web));
}

// A cached camera frame supplies the full, ordered scene. Apply the same
// padded viewport and selection exceptions as the normal scene query.
export function webCovered(groups:readonly DrawGroup[],index:number,view?:Rect,include?:readonly string[]){
  const visible=visibleBounds(groups[index]);
  if(!visible)return true;
  const {min,max}=visible;
  for(let i=index+1;i<groups.length;i++){
    const group=groups[i],b=visibleBounds(group);
    if(!b||b.min.x>=max.x||b.min.y>=max.y||b.max.x<=min.x||b.max.y<=min.y)continue;
    if(!view||b.max.x>=view.min.x&&b.min.x<=view.max.x&&b.max.y>=view.min.y&&b.min.y<=view.max.y||
      include?.includes(group.id))return true;
  }
  return false;
}

export function webLayer(editor:EditorSession,viewport:HTMLElement,canvas:HTMLCanvasElement,vault:()=>AssetVault,
  signal:AbortSignal,notify:(message:string)=>void,refresh:()=>void,configure:()=>void,nativeFrame?:string){
  const pages=new Map<string,Page>(),layer=document.createElement("div"),bar=document.createElement("div");
  layer.className="web-layer";bar.className="web-bar";bar.hidden=true;layer.append(bar);viewport.append(layer);
  // Undo/redo must restore a pasted preview without promoting it to a live page.
  let generation=editor.generation,active:string|undefined,opened=new WeakMap<WebObject,Display>();
  let receive:Listener|undefined;
  function subscribe(listener:Listener,lifetime:AbortSignal){
    receive=listener;
    lifetime.addEventListener("abort",()=>{if(receive===listener)receive=undefined;},{once:true});
  }
  function connect(page:Page,port:MessagePort){
    disconnect(page);
    page.port=port;
    const id=page.item.id;
    const current=()=>page.port===port&&pages.get(id)===page&&generation===editor.generation&&
      editor.programmingEnabled&&!editor.isLocked(id)&&!editor.isHidden(id);
    function emit(event:WebEvent){
      if(!current()||!receive)return;
      const now=performance.now();
      if(now-page.since>=1000){page.since=now;page.count=0;}
      if(++page.count<=32)receive(id,event,current);
      else if(page.count===33)notify(tr("网页事件过于频繁，已暂时限流。"));
    }
    function ready(){
      page.ready=true;
      emit({type:"load",name:"load",url:pageURL(page),data:null,value:null});
    }
    port.onmessage=e=>{
      if(page.port!==port)return;
      if(!page.ready){if(e.data==="ready")ready();return;}
      if(!current()||!receive)return;
      const event=webEvent(e.data,pageURL(page));
      if(event)emit(event);
    };
    if(page.files)ready();
  }
  function close(id:string){
    const page=pages.get(id);
    if(page){disconnect(page);page.view.remove();pages.delete(id);}
    if(id===active)active=undefined;
  }
  function clear(){for(const id of pages.keys())close(id);bar.hidden=true;}
  signal.addEventListener("abort",()=>{clear();layer.remove();},{once:true});
  function sync(restored?:readonly string[]){
    if(generation!==editor.generation){clear();generation=editor.generation;opened=new WeakMap();}
    for(const [id,page] of pages){
      const current=editor.doc.objects[id];
      if(!isWeb(current)||!sameSource(current,page.item)||editor.isHidden(id))close(id);
      else {page.item=current;opened.set(current,page.display);}
    }
    if(restored)for(const id of restored){
      const item=editor.doc.objects[id];
      if(!isWeb(item)||pages.has(id)||editor.isHidden(id))continue;
      const display=opened.get(item);
      if(display)try{mount(item,display);}catch(error){notify(String(error));}
    }
    if(active&&(editor.selectedIds.length!==1||editor.selection!==active||editor.isLocked(active)))leave();
  }
  function leave(){
    const page=active&&pages.get(active);
    if(page){page.view.inert=true;page.view.classList.remove("using");}
    active=undefined;refresh();
  }
  function navigate(page:Page,address:string,replace=false){
    try{
      let missing:string|undefined;
      const token=crypto.getRandomValues(new Uint32Array(4)).join("-");
      const html=page.files?sitePage(page.files,address,key=>{missing??=key;},page.display==="live"?token:undefined):undefined;
      if(missing)notify(tr("缺少网页资源")+" · "+missing);
      disconnect(page);
      page.token=token;
      if(replace)page.history.pop();
      page.history.push(address);
      if(page.history.length>100)page.history.shift();
      if(html===undefined)page.view.src=address;
      else if(nativeFrame){
        page.pending={token,html};
        page.view.src=nativeFrame+"?page="+token+"#"+token;
      }else page.view.srcdoc=html;
      refresh();
    }catch(error){notify(String(error));}
  }
  function mount(item:WebObject,display:Display){
    // sitePage consumes bytes. Avoid decoding and re-encoding a large HTML
    // file just to put it in the same resource map as a multi-file site.
    const source=item.web.kind==="html"?item.web:readWeb(item,vault());
    if(source.kind==="empty"||source.kind==="project"&&!source.entry||display==="preview"&&source.kind==="url")return;
    const view=document.createElement("iframe");
    view.className="web-view";view.referrerPolicy="no-referrer";view.title=item.name;
    // The native frame uses a one-shot script to receive the document. The
    // preview document itself forbids scripts on both hosts.
    view.setAttribute("sandbox",display==="live"||nativeFrame?"allow-scripts":"");view.inert=true;
    view.setAttribute("allow","camera 'none'; microphone 'none'; geolocation 'none'; clipboard-read 'none'; clipboard-write 'none'");
    const page:Page={item,display,view,history:[],visible:false,redirects:0,home:"",count:0,since:0};
    if(source.kind==="url"){
      const url=webLink(source.value);
      if(!url)throw new Error(tr("网页链接无效。"));
      page.home=url;
      // A remote page must explicitly accept its own port. No canvas data
      // travels in the handshake, including across redirects.
      view.onload=()=>{
        if(pages.get(item.id)!==page)return;
        const channel=new MessageChannel();
        connect(page,channel.port1);
        view.contentWindow?.postMessage({type:"mg-web:connect"},"*",[channel.port2]);
      };
    }else{
      const files=new Map<string,Uint8Array>();
      const resources=source.kind==="project"?source.files:[{path:source.path??"index.html",assetId:item.assetId}];
      checkWebSize(resources,vault());
      for(const file of resources){
        const payload="assetId" in file&&vault().get(file.assetId);
        if(!payload)throw new Error(tr("缺少网页资源")+" · "+file.path);
        files.set(file.path,payload.bytes);
      }
      page.files=files;
      page.home=projectURL(source.kind==="project"?source.entry:source.path??"index.html");
    }
    navigate(page,page.home);
    opened.set(item,display);pages.set(item.id,page);layer.insertBefore(view,bar);
    return page;
  }
  function show(item:WebObject,action:"play"|"reload"|"preview"){
    sync();
    if(!isWeb(editor.doc.objects[item.id])||editor.isHidden(item.id)||editor.isLocked(item.id))return;
    if(active)leave();
    if(action!=="play"||pages.get(item.id)?.display==="preview")close(item.id);
    try{
      const page=pages.get(item.id)??mount(item,action==="preview"?"preview":"live");
      if(action==="play"&&page){
        active=item.id;page.view.inert=false;page.view.classList.add("using");
        page.view.focus({preventScroll:true});
      }else if(!page&&action==="play")configure();
      refresh();
    }catch(error){notify(String(error));}
  }
  window.addEventListener("message",event=>{
    if(!event.source||!event.data||event.origin!=="null")return;
    for(const page of pages.values()){
      if(page.view.contentWindow!==event.source||!page.files)continue;
      if(page.pending&&event.data.webReady===page.pending.token&&event.ports.length===1){
        event.ports[0].postMessage(page.pending.html);event.ports[0].close();page.pending=undefined;
      }else if(page.display==="preview")continue;
      else if(!page.pending&&page.token&&event.data.webConnect===page.token&&event.ports.length===1){
        connect(page,event.ports[0]);
      }else if(event.data.webExit===true&&active===page.item.id){leave();canvas.focus({preventScroll:true});}
      else if(!page.pending&&typeof event.data.webPage==="string"&&event.data.webPage.length<=8192&&projectPath(event.data.webPage)){
        page.redirects=event.data.webReplace?page.redirects+1:0;
        if(page.redirects>12){notify(tr("网页重定向次数过多。"));break;}
        navigate(page,event.data.webPage,!!event.data.webReplace);
      }
      break;
    }
  },{signal});
  function status(id:string):WebStatus|undefined{
    const page=pages.get(id);
    if(page?.display==="live"&&page.history.length)return {url:pageURL(page),ready:!!page.ready,canGoBack:page.history.length>1};
  }
  // Validate every target before committing any document patches. Navigation
  // is session state and must not change a project's saved entry or files.
  function prepare(actions:WebAction[]){
    const jobs=actions.map(action=>{
      const id=action.id,page=pages.get(id);
      if(!page?.history.length||page.display!=="live"||!editor.programmingEnabled||editor.isLocked(id)||editor.isHidden(id))
        throw Error(tr("请先在画布上加载网页。"));
      if(action.action==="send"){
        const port=page.port;
        if(!page.ready||!port)throw Error(tr("网页尚未连接，请等待加载或检查消息接口。"));
        const packet=JSON.stringify({name:action.name,data:action.data});
        return ()=>port.postMessage(packet);
      }
      let address=page.history.at(-1)!;
      if(action.action==="home")address=page.home;
      if(action.action==="back"){
        const last=page.history.at(-2);
        if(!last)throw Error(tr("没有上一页。"));
        address=last;
      }
      if(action.action==="navigate"){
        const url=new URL(action.url,address);
        if(url.origin!==new URL(page.home).origin||!webLink(url.href))throw Error(tr("只能在当前项目或同源网站内跳转。"));
        address=url.href;
      }
      if(page.files){
        const path=projectPath(address);
        if(!path||!htmlPath(path)||!page.files.has(path))throw Error(tr("未找到网页文件")+" · "+(path??""));
      }
      return ()=>{
        if(action.action==="back")page.history.pop();
        navigate(page,address,action.action==="reload"||action.action==="back");
      };
    });
    return ()=>{for(const job of jobs)job();};
  }
  document.addEventListener("pointerdown",e=>{
    if(active&&!bar.contains(e.target as Node))leave();
  },{capture:true,signal});
  window.addEventListener("keydown",e=>{
    if(active&&e.key==="Escape"&&!e.isComposing){
      e.preventDefault();e.stopImmediatePropagation();leave();canvas.focus({preventScroll:true});
    }
  },{capture:true,signal});
  const back=document.createElement("button"),settings=document.createElement("button"),toggle=document.createElement("button");
  settings.type="button";settings.textContent=tr("设置");settings.onclick=configure;
  back.type=toggle.type="button";back.textContent="←";back.title=tr("返回上一页");
  back.onclick=()=>{
    const page=editor.selection&&pages.get(editor.selection);
    if(!page||page.history.length<2)return;
    page.history.pop();navigate(page,page.history.at(-1)!,true);
  };
  toggle.onclick=()=>{
    const item=editor.selection&&editor.doc.objects[editor.selection];
    if(active){leave();canvas.focus({preventScroll:true});}
    else if(item&&isWeb(item))show(item,"play");
  };
  bar.append(back,settings,toggle);
  const webIndices=new WeakMap<readonly DrawGroup[],number[]>();
  function place(groups:readonly DrawGroup[],camera:Camera,width:number,height:number,usable:boolean,include?:readonly string[]){
    const selection=editor.selection&&editor.doc.objects[editor.selection];
    if(!pages.size&&(!selection||!isWeb(selection))){if(!bar.hidden)bar.hidden=true;return;}
    const zoom=camera.zoom;
    let toolbar=false;
    for(const page of pages.values())page.visible=false;
    const view=include?{min:screenToWorld({x:-32,y:-32},camera),max:screenToWorld({x:width+32,y:height+32},camera)}:undefined;
    let indices=include&&webIndices.get(groups);
    if(include&&!indices){
      indices=[];
      for(let i=0;i<groups.length;i++)if(isWeb(editor.doc.objects[groups[i].id]))indices.push(i);
      webIndices.set(groups,indices);
    }
    function placePage(page:Page,group:DrawGroup,origin:ReturnType<typeof worldToScreen>,right:ReturnType<typeof worldToScreen>,selected:boolean){
      const bounds=group.bounds;
      const view=page.view,inset=selected?5:1;
      page.visible=true;
      view.style.clipPath=group.clip?widgetClip(group.clip,{x:bounds.min.x+inset/zoom,y:bounds.min.y+inset/zoom}):"";
      view.style.width=Math.max(1,(right.x-origin.x-2*inset)/zoom)+"px";
      view.style.height=Math.max(1,(right.y-origin.y-2*inset)/zoom)+"px";
      view.style.transform="translate("+(origin.x+inset)+"px,"+(origin.y+inset)+"px) scale("+zoom+")";
    }
    function showToolbar(page:Page|undefined,item:WebObject,origin:ReturnType<typeof worldToScreen>,using:boolean){
      toolbar=true;
      const noBack=!page||page.history.length<2;
      if(back.hidden!==noBack)back.hidden=noBack;
      const empty=item.web.kind==="empty"||item.web.kind==="project"&&!item.web.entry;
      const hideSettings=using||empty||!!viewport.querySelector("#mind-quick-panel:not([hidden]) .web-properties");
      if(settings.hidden!==hideSettings)settings.hidden=hideSettings;
      const label=using?tr("返回画布"):empty?tr("设置内容"):page?.display==="live"?tr("操作网页"):tr("加载网页");
      if(toggle.textContent!==label)toggle.textContent=label;
      bar.style.left=Math.min(Math.max(8,origin.x+8),Math.max(8,width-160))+"px";
      bar.style.top=Math.min(height-46,origin.y>54?origin.y-48:Math.max(6,origin.y+8))+"px";
    }
    function placeGroup(i:number){
      const group=groups[i],id=group.id,item=editor.doc.objects[id];
      if(!isWeb(item))return;
      const page=pages.get(id),using=id===active;
      if(!page&&selection!==item)return;
      const bounds=group.bounds,origin=worldToScreen(bounds.min,camera),right=worldToScreen(bounds.max,camera);
      if(right.x<=0||right.y<=0||origin.x>=width||origin.y>=height)return;
      const selected=usable&&editor.selectedIds.length===1&&editor.selection===id&&!editor.selectionLocked&&!editor.groupAt(id);
      if(page&&!item.rotation&&zoom>.12){
        // A DOM document can't participate in Canvas 2D's paint order. Restore the
        // static face while covered, without throwing away the running document.
        if(using||!webCovered(groups,i,view,include))placePage(page,group,origin,right,selected);
      }
      if(selected||using)showToolbar(page,item,origin,using);
    }
    for(let n=0;n<(indices?.length??groups.length);n++)placeGroup(indices?indices[n]:n);
    if(bar.hidden===toolbar)bar.hidden=!toolbar;
    for(const page of pages.values())if(page.view.hidden===page.visible)page.view.hidden=!page.visible;
  }
  return {show,sync,place,subscribe,status,prepare,get mounted(){return pages.size>0;}};
}

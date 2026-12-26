import {worldToScreen,type Camera} from "../core/geometry.ts";
import type {EditorSession} from "../session/editor.ts";
import type {DrawGroup} from "../scene/board.ts";
import type {AssetVault} from "../features/image-assets.ts";
import {checkWebSize,isWeb,readWeb,webLink,type WebObject} from "../features/web-component.ts";
import {projectURL,projectPath,sitePage} from "../platform/web-site.ts";
import {tr} from "./i18n.ts";

type Page={
  item:WebObject;
  view:HTMLIFrameElement;
  history:string[];
  files?:Map<string,Uint8Array>;
  pending?:{token:string;html:string};
  redirects:number;
  visible:boolean;
};
function sameSource(a:WebObject,b:WebObject){
  return a.assetId===b.assetId&&(a.web===b.web||JSON.stringify(a.web)===JSON.stringify(b.web));
}

export function webLayer(editor:EditorSession,viewport:HTMLElement,canvas:HTMLCanvasElement,vault:()=>AssetVault,
  signal:AbortSignal,notify:(message:string)=>void,refresh:()=>void,configure:()=>void,nativeFrame?:string){
  const pages=new Map<string,Page>(),layer=document.createElement("div"),bar=document.createElement("div");
  layer.className="web-layer";bar.className="web-bar";bar.hidden=true;layer.append(bar);viewport.append(layer);
  let generation=editor.generation,active:string|undefined,trusted=new WeakSet<WebObject>();
  function close(id:string){
    pages.get(id)?.view.remove();pages.delete(id);
    if(id===active)active=undefined;
  }
  function clear(){for(const id of pages.keys())close(id);bar.hidden=true;}
  signal.addEventListener("abort",()=>{clear();layer.remove();},{once:true});
  function sync(restored?:readonly string[]){
    if(generation!==editor.generation){clear();generation=editor.generation;trusted=new WeakSet();}
    for(const [id,page] of pages){
      const current=editor.doc.objects[id];
      if(!isWeb(current)||!sameSource(current,page.item)||editor.isHidden(id))close(id);
      else {page.item=current;trusted.add(current);}
    }
    if(restored)for(const id of restored){
      const item=editor.doc.objects[id];
      if(isWeb(item)&&trusted.has(item)&&!pages.has(id)&&!editor.isHidden(id)){
        try{mount(item);}catch(error){notify(String(error));}
      }
    }
    if(active&&(editor.selectedIds.length!==1||editor.selection!==active||editor.isLocked(active)))leave();
  }
  function leave(){
    const page=active&&pages.get(active);
    if(page){page.view.inert=true;page.view.classList.remove("using");}
    active=undefined;refresh();
  }
  function navigate(page:Page,address:string,replace=false){
    if(!page.files||!projectPath(address))return;
    try{
      let missing:string|undefined;
      const html=sitePage(page.files,address,key=>{missing??=key;});
      if(missing)notify(tr("缺少网页资源")+" · "+missing);
      if(replace)page.history.pop();
      page.history.push(address);
      if(page.history.length>100)page.history.shift();
      if(nativeFrame){
        const token=crypto.randomUUID();
        page.pending={token,html};
        page.view.src=nativeFrame+"?page="+token+"#"+token;
      }else page.view.srcdoc=html;
      refresh();
    }catch(error){notify(String(error));}
  }
  function mount(item:WebObject){
    // sitePage consumes bytes. Avoid decoding and re-encoding a large HTML
    // file just to put it in the same resource map as a multi-file site.
    const source=item.web.kind==="html"?item.web:readWeb(item,vault());
    if(source.kind==="empty"||source.kind==="project"&&!source.entry)return;
    const view=document.createElement("iframe");
    view.className="web-view";view.referrerPolicy="no-referrer";view.title=item.name;
    view.setAttribute("sandbox","allow-scripts");view.inert=true;
    view.setAttribute("allow","camera 'none'; microphone 'none'; geolocation 'none'; clipboard-read 'none'; clipboard-write 'none'");
    const page:Page={item,view,history:[],visible:false,redirects:0};
    if(source.kind==="url"){
      const url=webLink(source.value);
      if(!url)throw new Error(tr("网页链接无效。"));
      view.src=url;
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
      navigate(page,projectURL(source.kind==="project"?source.entry:source.path??"index.html"));
    }
    trusted.add(item);pages.set(item.id,page);layer.insertBefore(view,bar);
    return page;
  }
  function show(item:WebObject,play=false,reset=false){
    sync();
    if(!isWeb(editor.doc.objects[item.id])||editor.isHidden(item.id)||editor.isLocked(item.id))return;
    if(active)leave();
    if(reset)close(item.id);
    try{
      const page=pages.get(item.id)??mount(item);
      if(play&&page){
        active=item.id;page.view.inert=false;page.view.classList.add("using");
        page.view.focus({preventScroll:true});
      }else if(!page&&play)configure();
      refresh();
    }catch(error){notify(String(error));}
  }
  window.addEventListener("message",event=>{
    if(!event.source||!event.data||event.origin!=="null")return;
    for(const page of pages.values()){
      if(page.view.contentWindow!==event.source||!page.files)continue;
      if(page.pending&&event.data.webReady===page.pending.token&&event.ports.length===1){
        event.ports[0].postMessage(page.pending.html);event.ports[0].close();page.pending=undefined;
      }else if(event.data.webExit===true&&active===page.item.id){leave();canvas.focus({preventScroll:true});}
      else if(!page.pending&&typeof event.data.webPage==="string"&&event.data.webPage.length<=8192){
        page.redirects=event.data.webReplace?page.redirects+1:0;
        if(page.redirects>12){notify(tr("网页重定向次数过多。"));break;}
        navigate(page,event.data.webPage,!!event.data.webReplace);
      }
      break;
    }
  },{signal});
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
    else if(item&&isWeb(item))show(item,true);
  };
  bar.append(back,settings,toggle);
  function place(groups:readonly DrawGroup[],camera:Camera,width:number,height:number,usable:boolean){
    const selection=editor.selection&&editor.doc.objects[editor.selection];
    if(!pages.size&&(!selection||!isWeb(selection))){bar.hidden=true;return;}
    const zoom=camera.zoom;
    bar.hidden=true;
    for(const page of pages.values())page.visible=false;
    for(let i=0;i<groups.length;i++){
      const group=groups[i],id=group.id,item=editor.doc.objects[id];
      if(!isWeb(item))continue;
      const page=pages.get(id),using=id===active;
      const bounds=group.bounds,origin=worldToScreen(bounds.min,camera),right=worldToScreen(bounds.max,camera);
      if(right.x<=0||right.y<=0||origin.x>=width||origin.y>=height)continue;
      const selected=usable&&editor.selectedIds.length===1&&editor.selection===id&&!editor.selectionLocked&&!editor.groupAt(id);
      if(page){
        // A DOM document can't participate in Canvas 2D's paint order. Restore the
        // static face while covered, without throwing away the running document.
        const covered=!using&&groups.slice(i+1).some(g=>g.bounds.min.x<bounds.max.x&&g.bounds.min.y<bounds.max.y&&
          g.bounds.max.x>bounds.min.x&&g.bounds.max.y>bounds.min.y);
        if(!covered&&!item.rotation&&zoom>.12){
          const view=page.view,inset=selected?5:1;
          page.visible=true;
          view.style.width=Math.max(1,(right.x-origin.x-2*inset)/zoom)+"px";
          view.style.height=Math.max(1,(right.y-origin.y-2*inset)/zoom)+"px";
          view.style.transform="translate("+(origin.x+inset)+"px,"+(origin.y+inset)+"px) scale("+zoom+")";
        }
      }
      if(selected||using){
        bar.hidden=false;
        back.hidden=!page||page.history.length<2;
        const empty=item.web.kind==="empty"||item.web.kind==="project"&&!item.web.entry;
        settings.hidden=using||empty||!!viewport.querySelector("#mind-quick-panel:not([hidden]) .web-properties");
        toggle.textContent=using?tr("返回画布"):empty?tr("设置内容"):page?tr("操作网页"):tr("加载网页");
        bar.style.left=Math.min(Math.max(8,origin.x+8),Math.max(8,width-160))+"px";
        bar.style.top=Math.min(height-46,origin.y>54?origin.y-48:Math.max(6,origin.y+8))+"px";
      }
    }
    for(const page of pages.values())page.view.hidden=!page.visible;
  }
  return {show,sync,place,get mounted(){return pages.size>0;}};
}

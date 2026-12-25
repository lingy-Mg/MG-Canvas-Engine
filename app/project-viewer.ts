import type {AttachmentObject,Id} from "../core/document.ts";
import {panBy,screenToWorld,zoomAt,type Camera,type Point} from "../core/geometry.ts";
import type {WorkspaceTheme} from "../platform/theme.ts";
import {CanvasView} from "../renderers/canvas2d/canvas.ts";
import {fitBounds,hitDetail} from "../scene/board.ts";
import {FilePreviews} from "./file-previews.ts";
import {tr} from "./i18n.ts";
import {ImageCache} from "./image-cache.ts";
import {readPreviewBoard,type PreviewBoard} from "./project-preview.ts";
import {readProjectForOpen} from "./project-transfer.ts";
import {bindViewerGestures} from "./viewer-gestures.ts";

type Level={file:AttachmentObject;camera?:Camera};

/** A modal canvas with its own camera and media caches. Only the original
 * attachment and the current level are kept in memory as the path grows. */
export function showProjectViewer(root:HTMLElement,file:AttachmentObject,original:Uint8Array,theme:WorkspaceTheme,lifetime:AbortSignal){
  const dialog=document.createElement("dialog");
  dialog.className="project-viewer";
  dialog.setAttribute("aria-label",tr("只读画板"));
  dialog.innerHTML=`<header>
    <button class="workspace-command" aria-label="${tr("返回上一级")}">←</button>
    <span>${tr("只读")}</span><small></small><strong dir="auto"></strong>
    <select hidden aria-label="${tr("子画板")}"></select>
    <button class="workspace-command" aria-label="${tr("关闭")}">×</button>
  </header>
  <canvas class="board-surface" tabindex="0" autofocus></canvas>
  <div role="status"></div>
  <footer><button class="workspace-command" aria-label="${tr("缩小")}">−</button>
    <output></output><button class="workspace-command" aria-label="${tr("放大")}">+</button>
    <button class="workspace-command" aria-label="${tr("适配画布")}">${tr("全图")}</button>
  </footer>`;
  const [back,close,out,plus,fit]=dialog.querySelectorAll("button");
  const trail=dialog.querySelector("small")!,title=dialog.querySelector("strong")!,children=dialog.querySelector("select")!;
  const canvas=dialog.querySelector("canvas")!,percent=dialog.querySelector("output")!;
  const status=dialog.querySelector<HTMLElement>("[role=status]")!;
  const controller=new AbortController(),{signal}=controller;
  const path:Level[]=[{file}];
  let loading:AbortController|undefined,board:PreviewBoard|undefined;
  let width=0,height=0,frame=0;
  const current=()=>path[path.length-1];
  const camera=()=>current().camera??fitBounds(board?.bounds,width,height);
  const refresh=()=>{if(!frame&&dialog.open)frame=requestAnimationFrame(draw);};
  const images=new ImageCache(refresh),files=new FilePreviews(refresh);
  const view=new CanvasView(canvas,{overviewDetail:true,cardPlaceholders:true,fileFrame:files.frame});
  view.setTheme(theme);
  function draw(){
    frame=0;
    if(!board||!dialog.open)return;
    const {scene,document:doc,vault}=board,at=camera();
    const ratio=Math.min(window.devicePixelRatio||1,Math.sqrt(12_000_000/Math.max(1,width*height)));
    const visible=new Set<Id>();
    view.size(width,height,ratio);
    files.sync(scene,doc,vault,at.zoom*ratio,{min:screenToWorld({x:0,y:0},at),max:screenToWorld({x:width,y:height},at)});
    view.draw(scene,at,[],undefined,id=>{visible.add(id);return images.get(id);});
    images.updateVisible(visible,vault);
    percent.textContent=at.zoom<.01?"<1%":Math.round(at.zoom*100)+"%";
  }
  const resize=new ResizeObserver(()=>{
    const delta={x:(canvas.clientWidth-width)/2,y:(canvas.clientHeight-height)/2};
    for(const level of path)if(level.camera)level.camera=panBy(level.camera,delta);
    width=canvas.clientWidth;height=canvas.clientHeight;refresh();
  });
  const clear=()=>{
    loading?.abort();images.reset();files.clear();board=undefined;
    canvas.width=canvas.height=0;
  };
  async function load(input?:Uint8Array){
    clear();
    loading=new AbortController();
    const {signal}=loading;
    back.hidden=path.length===1;
    trail.textContent=path.slice(0,-1).map(level=>level.file.name.replace(/\.mgcanvas$/i,"")).join("  ›  ");
    title.textContent=current().file.name;
    title.title=path.map(level=>level.file.name).join(" › ");
    canvas.setAttribute("aria-label",current().file.name+tr(" · 只读画板"));
    children.hidden=true;children.replaceChildren();
    status.textContent=tr("正在打开画板…");percent.textContent="—";
    try{
      // Reconstruct ancestors on back instead of pinning every decoded archive.
      let bytes=input??original;
      if(!input)for(const {file} of path.slice(1)){
        const parent=await readProjectForOpen(bytes,signal);
        bytes=parent.assets.find(({meta})=>meta.id===file.assetId)!.bytes;
      }
      const next=await readPreviewBoard(bytes,signal);
      signal.throwIfAborted();
      board=next;
      view.setDrawingTheme(next.document.theme);
      if(next.children.size){
        children.add(new Option(tr("子画板")+" ("+next.children.size+")",""));
        for(const [id,child] of next.children)children.add(new Option(child.name,id));
        children.hidden=false;
      }
      status.textContent=next.bounds?"":tr("画板为空");refresh();
    }catch{
      if(!signal.aborted)status.textContent=tr("无法预览此画板");
    }
  }
  function enter(id:Id){
    const child=board?.children.get(id);
    if(!board||!child)return;
    const bytes=board.vault.get(child.assetId)?.bytes;
    if(bytes){path.push({file:child});void load(bytes);}
  }
  function up(){
    if(path.length>1){path.pop();void load();canvas.focus();}
    else dialog.close();
  }
  const magnify=(point:Point,factor:number)=>{
    if(board){const at=camera();current().camera=zoomAt(at,point,at.zoom*factor);refresh();}
  };
  const pan=(delta:Point)=>{if(board){current().camera=panBy(camera(),delta);refresh();}};
  bindViewerGestures(canvas,()=>"zoom",magnify,pan,signal);
  back.onclick=up;close.onclick=()=>dialog.close();
  children.onchange=()=>{enter(children.value);canvas.focus();};
  out.onclick=()=>magnify({x:width/2,y:height/2},.8);
  plus.onclick=()=>magnify({x:width/2,y:height/2},1.25);
  fit.onclick=()=>{current().camera=undefined;refresh();};
  // Follow a single stationary tap only. A drag or pinch over an attachment is navigation.
  const actionAt=(event:PointerEvent)=>{
    if(!board)return;
    const rect=canvas.getBoundingClientRect(),at=camera();
    const point=screenToWorld({x:event.clientX-rect.left,y:event.clientY-rect.top},at);
    const hit=hitDetail(board.scene,point,0,at.zoom);
    if(!hit)return;
    const {id}=hit.group;
    return board.children.has(id)?{run:()=>enter(id)}:files.navigation(id,point);
  };
  let tap:PointerEvent|undefined;
  canvas.onpointerdown=event=>{tap=event.isPrimary&&event.button===0?event:undefined;};
  canvas.onpointermove=event=>{
    if(tap&&Math.hypot(event.clientX-tap.clientX,event.clientY-tap.clientY)>5)tap=undefined;
    canvas.style.cursor=!event.buttons&&actionAt(event)?"pointer":"";
  };
  canvas.onpointercancel=()=>{tap=undefined;};
  canvas.onpointerup=event=>{
    const start=tap;tap=undefined;
    if(start?.pointerId!==event.pointerId||Math.hypot(event.clientX-start.clientX,event.clientY-start.clientY)>5)return;
    actionAt(event)?.run();
  };
  dialog.oncancel=event=>{event.preventDefault();up();};
  dialog.onkeydown=event=>{
    event.stopPropagation();
    if(event.ctrlKey||event.metaKey||event.altKey){event.preventDefault();return;}
    // A second native dialog cancel can be non-cancelable. Handle each key
    // press before the browser tries to dismiss the whole preview stack.
    if(event.key==="Escape"&&!event.isComposing){event.preventDefault();if(!event.repeat)up();return;}
    if(event.target===children)return;
    switch(event.key){
      case "+":case "=":plus.click();break;
      case "-":out.click();break;
      case "0":fit.click();break;
      case "ArrowLeft":pan({x:48,y:0});break;
      case "ArrowRight":pan({x:-48,y:0});break;
      case "ArrowUp":pan({x:0,y:48});break;
      case "ArrowDown":pan({x:0,y:-48});break;
      default:return;
    }
    event.preventDefault();
  };
  for(const name of ["paste","cut","drop","dragover","beforeinput"]){
    dialog.addEventListener(name,event=>{event.stopPropagation();event.preventDefault();});
  }
  dialog.onclose=()=>{
    controller.abort();resize.disconnect();cancelAnimationFrame(frame);clear();dialog.remove();
  };
  lifetime.addEventListener("abort",()=>dialog.close(),{signal});
  root.append(dialog);dialog.showModal();resize.observe(canvas);
  void load(original);
}

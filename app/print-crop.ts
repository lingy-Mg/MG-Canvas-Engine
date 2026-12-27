import type {Point,Rect} from "../core/geometry.ts";
import {adjustCrop,cropPoint,cropWindow,span,type CropAction,type CropHandle} from "../features/print-crop.ts";
import {pinchDelta,wheelZoomFactor} from "../session/navigation.ts";
import {wheelIntent} from "./canvas-navigation.ts";
import {PrintArtwork,type PrintSource} from "./print-artwork.ts";
import {tr} from "./i18n.ts";

type Drag={id:number;action:CropAction|"pan";start:Point;box:Rect;view:Rect;editing:boolean};
const center={x:.5,y:.5};

export function mountPrintCrop(picker:HTMLDialogElement,source:PrintSource,whole:Rect,signal:AbortSignal,
  hasContent:(area:Rect)=>boolean,accept:(area:Rect,inView:boolean)=>void){
  const $=<T extends HTMLElement=HTMLElement>(name:string)=>picker.querySelector<T>("#print-"+name)!;
  const map=$("source"),frame=$("crop"),cropView=$<HTMLInputElement>("crop-view"),apply=$<HTMLButtonElement>("apply");
  const fit=$("map-fit"),locate=$<HTMLButtonElement>("map-locate"),pan=$("pan"),draw=$("draw");
  let bounds:Rect,base:Rect,view:Rect,draft:Rect;
  let saved:{region:Rect;inView:boolean;at:Point;scale:number}|undefined;
  let editing=false,hand=false,space=false,drag:Drag|undefined;
  let art:PrintArtwork|undefined,task:AbortController|undefined,detailFrame:number|undefined;
  const contacts=new Map<number,Point>();
  const zoom=()=>span(base,"x")/span(view,"x");
  const relative=(p:Point)=>({x:(p.x-view.min.x)/span(view,"x"),y:(p.y-view.min.y)/span(view,"y")});
  function position(e:MouseEvent){
    const box=map.getBoundingClientRect();
    return {x:(e.clientX-box.left)/box.width,y:(e.clientY-box.top)/box.height};
  }
  function tools(){
    draw.setAttribute("aria-pressed",String(!hand));
    pan.setAttribute("aria-pressed",String(hand));
    map.classList.toggle("pan",hand||space||drag?.action==="pan");
    map.classList.toggle("dragging",drag?.action==="pan");
    map.classList.toggle("editing",editing);
  }
  function outline(){
    const a=relative(draft.min),b=relative(draft.max);
    Object.assign(frame.style,{left:a.x*100+"%",top:a.y*100+"%",width:(b.x-a.x)*100+"%",height:(b.y-a.y)*100+"%"});
  }
  function validate(){
    const small=span(draft,"x")<1||span(draft,"y")<1;
    apply.disabled=small||!hasContent(draft);
    locate.disabled=small;
    $("crop-empty").hidden=small||!apply.disabled;
  }
  function release(){
    if(detailFrame!==undefined)cancelAnimationFrame(detailFrame);
    detailFrame=undefined;
    task?.abort();art?.release();art=undefined;
    map.querySelector("svg,canvas")?.remove();
  }
  function windowSvg(svg:SVGSVGElement){
    svg.setAttribute("viewBox",[view.min.x,view.min.y,span(view,"x"),span(view,"y")].join(" "));
  }
  // Normal maps keep one vector tree for all zoom levels. For very dense or
  // image-heavy boards show an overview, then resolve only the zoomed area.
  function render(area:Rect){
    release();
    const groups=area===base&&bounds===whole?source.all:source.query(area);
    const fallback=()=>{
      partial=true;
      const canvas=document.createElement("canvas");canvas.width=map.clientWidth;canvas.height=map.clientHeight;
      const c=canvas.getContext("2d")!;c.fillStyle="#426395";
      for(const {bounds:b} of groups){
        const a=relative(b.min),z=relative(b.max);
        c.fillRect(a.x*canvas.width,a.y*canvas.height,Math.max(2,(z.x-a.x)*canvas.width),Math.max(2,(z.y-a.y)*canvas.height));
      }
      map.prepend(canvas);
    };
    if(groups.length>2000){fallback();return;}
    const job=task=new AbortController();
    art=new PrintArtwork(source);
    void art.render(groups,area,"pick-",.25,map.classList.contains("mono"),job.signal).then(({svg})=>{
      if(job.signal.aborted)return;
      windowSvg(svg);map.prepend(svg);
    },()=>{if(!job.signal.aborted){art?.release();fallback();}});
  }
  let partial=false;
  function setView(next:Rect){
    view=next;
    const svg=map.querySelector("svg");
    if(svg)windowSvg(svg);
    if(partial&&detailFrame===undefined)detailFrame=requestAnimationFrame(()=>render(view));
    fit.textContent=view===base?tr("适合窗口"):Math.round(zoom()*100)+"%";
    $<HTMLButtonElement>("map-less").disabled=view===base;
    outline();
  }
  function navigate(from:Point,to:Point,factor:number){
    setView(cropWindow(base,cropPoint(view,from),to,zoom()*factor));
  }
  function layout(anchor?:Point,scale=1){
    const {min,max}=bounds,w=span(bounds,"x"),h=span(bounds,"y");
    const limit=Math.max(90,innerHeight-(innerWidth<560?260:215));
    const ratio=Math.min(innerWidth*.82/w,Math.min(limit,innerHeight*.62)/h,1100/w);
    // Only the whole board gets a padded hit area. The current view must
    // match the paper clip exactly, even on a very wide monitor.
    const dx=bounds===whole?Math.max(0,Math.min(340,innerWidth*.82)/ratio-w)/2:0;
    const dy=bounds===whole?Math.max(0,Math.min(240,limit)/ratio-h)/2:0;
    base={min:{x:min.x-dx,y:min.y-dy},max:{x:max.x+dx,y:max.y+dy}};
    map.style.width=(w+2*dx)*ratio+"px";map.style.height=(h+2*dy)*ratio+"px";
    release();partial=false;
    setView(anchor?cropWindow(base,anchor,center,scale):base);
    partial=view!==base&&source.all.length>2000;
    render(partial?view:base);tools();validate();
  }
  function cancel(){
    if(drag){draft=drag.box;editing=drag.editing;setView(drag.view);drag=undefined;validate();}
    for(const id of contacts.keys())if(map.hasPointerCapture(id))map.releasePointerCapture(id);
    contacts.clear();space=false;tools();
  }
  function reset(boundsOnly:boolean,initial?:Rect,restore?:typeof saved){
    cancel();hand=false;
    cropView.checked=boundsOnly;
    bounds=boundsOnly?source.view:whole;
    editing=!!initial;
    draft=initial??bounds;
    layout(restore?.at,restore?.scale);
  }
  cropView.onchange=()=>reset(cropView.checked);
  pan.onclick=()=>{hand=true;tools();};
  draw.onclick=()=>{if(!hand)editing=false;hand=false;tools();};
  fit.onclick=()=>setView(base);
  $("map-less").onclick=()=>navigate(center,center,1/1.5);
  $("map-more").onclick=()=>navigate(center,center,1.5);
  locate.onclick=()=>setView(cropWindow(base,cropPoint(draft,center),center,
    .84*Math.min(span(base,"x")/span(draft,"x"),span(base,"y")/span(draft,"y"))));
  map.addEventListener("wheel",e=>{
    e.preventDefault();e.stopPropagation();
    if(contacts.size)return;
    const size={x:map.clientWidth,y:map.clientHeight},intent=wheelIntent(e,size,"zoom");
    if(!intent)return;
    const at=position(e),{delta}=intent;
    if(intent.zoom)navigate(at,at,wheelZoomFactor(delta.y));
    else navigate(at,{x:at.x-delta.x/size.x,y:at.y-delta.y/size.y},1);
  },{passive:false,signal});
  map.oncontextmenu=e=>e.preventDefault();
  map.onpointerdown=e=>{
    if(e.button>2||contacts.size>=2||contacts.size&&e.pointerType!=="touch")return;
    e.preventDefault();map.focus({preventScroll:true});map.setPointerCapture(e.pointerId);
    const p=position(e);
    contacts.set(e.pointerId,p);
    if(contacts.size===2){
      if(drag){draft=drag.box;editing=drag.editing;drag=undefined;outline();validate();tools();}
      return;
    }
    const target=e.target as HTMLElement;
    const handle=target.dataset.edge as CropHandle|undefined;
    const action=hand||space||e.button!==0?"pan":handle??(target===frame&&!e.shiftKey?"move":"draw");
    drag={id:e.pointerId,action,start:p,box:draft,view,editing};
    tools();
  };
  function move(e:PointerEvent){
    const last=contacts.get(e.pointerId);
    if(!last)return;
    const p=position(e);
    contacts.set(e.pointerId,p);
    if(contacts.size===2){
      const other=[...contacts.values()].find(q=>q!==p)!;
      const css=(a:Point)=>({x:a.x*map.clientWidth,y:a.y*map.clientHeight});
      const {scale}=pinchDelta(css(last),css(p),css(other));
      const mid=(a:Point)=>({x:(a.x+other.x)/2,y:(a.y+other.y)/2});
      navigate(mid(last),mid(p),scale);return;
    }
    if(!drag||drag.id!==e.pointerId)return;
    const {action,box,start}=drag;
    if(action==="pan"){navigate(last,p,1);return;}
    if(action==="draw"&&p.x===start.x&&p.y===start.y)return;
    draft=adjustCrop(bounds,box,action,cropPoint(view,start),cropPoint(view,p));
    if(!editing){editing=true;tools();}
    outline();
    // Avoid querying a large scene on every pointer sample.
    apply.disabled=true;locate.disabled=true;$("crop-empty").hidden=true;
  }
  map.onpointermove=move;
  map.onpointerup=e=>{
    move(e);contacts.delete(e.pointerId);
    if(drag?.id===e.pointerId){if(drag.action!=="pan")validate();drag=undefined;tools();}
  };
  map.onpointercancel=map.onlostpointercapture=e=>{if(contacts.has(e.pointerId))cancel();};
  picker.onkeydown=e=>{
    if(e.code==="Space"&&(e.target===map||map.matches(":hover"))){e.preventDefault();space=true;tools();}
    if(e.key==="Escape"&&contacts.size){e.preventDefault();cancel();}
  };
  picker.onkeyup=e=>{if(e.code==="Space"){space=false;tools();}};
  window.addEventListener("blur",()=>{if(picker.open)cancel();},{signal});
  window.addEventListener("resize",()=>{if(picker.open){cancel();layout(cropPoint(view,center),zoom());}},{signal});
  signal.addEventListener("abort",release,{once:true});
  picker.onclose=()=>{if(!picker.open){cancel();release();}};
  $("cancel").onclick=()=>picker.close();
  apply.onclick=()=>{
    saved={region:draft,inView:cropView.checked,at:cropPoint(view,center),scale:zoom()};
    picker.close();accept(draft,cropView.checked);
  };
  return (scope:string,selected?:Rect,prior?:{region:Rect;inView:boolean})=>{
    picker.showModal();
    if(prior)reset(prior.inView,prior.region);
    else if(scope==="crop"&&saved)reset(saved.inView,saved.region,saved);
    else reset(scope==="view",scope==="selected"?selected:undefined);
  };
}

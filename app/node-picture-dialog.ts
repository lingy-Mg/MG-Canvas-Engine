import type {ImageAsset,NodeImageSettings} from "../core/document.ts";
import {customPictureLimit,pictureLimits} from "../features/node-picture.ts";
import {tr} from "./i18n.ts";

type Host={root:HTMLElement;signal:AbortSignal};
function element<K extends keyof HTMLElementTagNameMap>(tag:K,text?:string,cls?:string){
  const node=document.createElement(tag);
  if(text)node.textContent=text;
  if(cls)node.className=cls;
  return node;
}
function button(label:string,action:()=>void,cls="button"){
  const b=element("button",label,cls);
  b.type="button";b.addEventListener("click",action);return b;
}
function modal(host:Host,title:string,cls:string,cleanup:()=>void){
  const d=element("dialog",undefined,"workspace-dialog "+cls);
  d.setAttribute("aria-label",title);
  const stop=()=>{if(d.open)d.close();};
  const bar=element("div",undefined,"node-picture-bar");
  const close=button("×",stop,"icon-button");close.setAttribute("aria-label",tr("关闭"));
  bar.append(element("h2",title),close);d.append(bar);
  d.addEventListener("keydown",e=>e.stopPropagation());
  d.addEventListener("close",()=>{
    host.signal.removeEventListener("abort",stop);d.remove();cleanup();
  },{once:true});
  host.signal.addEventListener("abort",stop,{once:true});
  host.root.append(d);
  return d;
}

export function viewOriginal(host:Host,asset:ImageAsset,bytes:Uint8Array){
  const url=URL.createObjectURL(new Blob([bytes.slice()],{type:asset.mime}));
  const d=modal(host,tr("查看原图"),"node-picture-viewer",()=>{observer.disconnect();URL.revokeObjectURL(url)});
  const stage=element("div",undefined,"node-picture-stage"),img=element("img");
  const {pixelWidth:w,pixelHeight:h}=asset;
  img.alt=tr("图片")+" · "+w+" × "+h+" px";img.draggable=false;img.src=url;
  const zoom=element("output"),bar=element("div",undefined,"node-picture-zoom");
  let scale=1,x=0,y=0,fit=true;
  const fitScale=()=>Math.min(1,Math.max(1,stage.clientWidth)/w,Math.max(1,stage.clientHeight)/h);
  const draw=()=>{
    if(!d.open)return;
    if(fit){scale=fitScale();x=y=0;}
    else scale=Math.max(scale,fitScale());
    const dx=Math.max(0,(w*scale-stage.clientWidth)/2),dy=Math.max(0,(h*scale-stage.clientHeight)/2);
    x=Math.max(-dx,Math.min(dx,x));y=Math.max(-dy,Math.min(dy,y));
    stage.toggleAttribute("data-pan",dx>.01||dy>.01);
    img.style.width=w*scale+"px";img.style.height=h*scale+"px";
    img.style.transform="translate(-50%,-50%) translate("+x+"px,"+y+"px)";
    const label=Number((scale*100).toFixed(1))+"%";
    if(zoom.textContent!==label)zoom.textContent=label;
  };
  type Point={x:number;y:number};
  const point=(event:MouseEvent):Point=>{
    const r=stage.getBoundingClientRect();
    return {x:event.clientX-r.left-r.width/2,y:event.clientY-r.top-r.height/2};
  };
  // Keep the image point under the cursor or moving pinch midpoint fixed.
  const change=(k:number,from:Point={x:0,y:0},to=from)=>{
    const min=fitScale(),next=Math.max(min,Math.min(16,k));
    x=to.x+(x-from.x)*next/scale;y=to.y+(y-from.y)*next/scale;
    fit=next===min;scale=next;draw();
  };
  const shrink=()=>change(scale/1.4),grow=()=>change(scale*1.4);
  const fitWindow=()=>{fit=true;draw()};
  const original=button("",()=>change(1),"icon-button");
  original.setAttribute("aria-label","100%");original.title=tr("查看原图")+" · "+w+" × "+h+" px (1)";
  original.append(zoom);
  function tool(icon:string,label:string,shortcut:string,action:()=>void){
    const b=button("",action,"icon-button");
    const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg"),use=document.createElementNS(ns,"use");
    svg.setAttribute("aria-hidden","true");svg.classList.add("ui-icon");use.setAttribute("href","#glyph-"+icon);
    svg.append(use);b.append(svg);
    b.setAttribute("aria-label",label);b.title=label+" ("+shortcut+")";return b;
  }
  bar.append(tool("minus",tr("缩小"),"−",shrink),original,tool("plus",tr("放大"),"+",grow),
    tool("fit",tr("适应窗口"),"0",fitWindow),tool("exit-fullscreen",tr("关闭"),"Esc",()=>d.close()));
  stage.append(img);d.replaceChildren(stage,bar);
  stage.addEventListener("wheel",event=>{
    event.preventDefault();
    const delta=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?stage.clientHeight:1);
    if(delta)change(scale*Math.exp(Math.max(-.4,Math.min(.4,-delta*(event.ctrlKey ? .01 : .002)))),point(event));
  },{passive:false});
  const touches=new Map<number,Point>();
  const midpoint=(a:Point,b:Point)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
  const distance=(a:Point,b:Point)=>Math.max(1,Math.hypot(a.x-b.x,a.y-b.y));
  stage.addEventListener("pointerdown",e=>{
    if(e.button!==0||touches.size>=2)return;
    stage.setPointerCapture(e.pointerId);touches.set(e.pointerId,point(e));
  });
  stage.addEventListener("pointermove",e=>{
    const prev=touches.get(e.pointerId);if(!prev)return;
    const next=point(e);touches.set(e.pointerId,next);
    if(touches.size===1){x+=next.x-prev.x;y+=next.y-prev.y;draw();return}
    for(const [id,other] of touches)if(id!==e.pointerId)
      change(scale*distance(next,other)/distance(prev,other),midpoint(prev,other),midpoint(next,other));
  });
  const release=(e:PointerEvent)=>{touches.delete(e.pointerId)};
  stage.addEventListener("pointerup",release);
  stage.addEventListener("pointercancel",release);
  stage.addEventListener("lostpointercapture",release);
  stage.addEventListener("dblclick",e=>{
    if(fit)change(scale<1?1:2,point(e));else fitWindow();
  });
  d.addEventListener("keydown",e=>{
    if(e.isComposing||e.altKey||e.metaKey||e.ctrlKey)return;
    switch(e.key){
      case "0":fitWindow();break;
      case "1":change(1);break;
      case "+":case "=":grow();break;
      case "-":shrink();break;
      case "ArrowLeft":x+=48;draw();break;
      case "ArrowRight":x-=48;draw();break;
      case "ArrowUp":y+=48;draw();break;
      case "ArrowDown":y-=48;draw();break;
      default:return;
    }
    e.preventDefault();
  });
  const observer=new ResizeObserver(draw);observer.observe(stage);
  d.showModal();draw();
}

type Preview={width:number;height:number;conflict?:boolean};
type Config=Host&{flow:boolean;left:boolean;asset:ImageAsset;initial:NodeImageSettings;
  preview:(settings:NodeImageSettings)=>Preview|undefined;apply:()=>boolean;finish:()=>void;original:()=>void};
export function configurePicture(config:Config){
  const d=modal(config,tr("图片设置"),"node-picture-settings",config.finish);
  d.dataset.side=config.left?"left":"right";
  const form=element("form"),modes=element("div",undefined,"node-picture-choices"),sizes=element("div",undefined,"node-picture-choices");
  const {pixelWidth:w,pixelHeight:h}=config.asset;
  let only=!!config.initial.only,size=config.initial.size,custom=config.initial.width;
  const row=element("div",undefined,"node-picture-dimensions"),hint=element("p"),warning=element("p",undefined,"node-picture-warning");
  warning.setAttribute("role","status");
  const footer=element("div",undefined,"workspace-dialog-actions");
  const save=element("button",tr("应用"),"button primary");save.type="submit";
  const both=button(tr("图文"),()=>{only=false;refresh()}),plain=button(tr("仅图片（无边框）"),()=>{only=true;refresh()});
  modes.append(both,plain);
  const buttons=new Map<NodeImageSettings["size"],HTMLButtonElement>();
  function preset(key:NodeImageSettings["size"],title:string){
    const b=button(title,()=>{size=key;custom=undefined;refresh()});
    if(key)b.title=pictureLimits[key].join(" × ");
    buttons.set(key,b);sizes.append(b);
  }
  if(config.flow)preset(undefined,tr("保持原框"));
  preset("small",tr("小图"));preset("medium",config.flow?tr("按图放大"):tr("中图"));preset("large",tr("大图"));
  function dimension(caption:string,axis:"width"|"height"){
    const label=element("label",caption),field=element("input");
    field.name=axis;field.type="number";field.min="0.01";field.max=String(customPictureLimit);field.step="any";field.required=true;
    field.addEventListener("input",()=>{
      const next=field.valueAsNumber*(axis==="height"?w/h:1);
      if(!Number.isFinite(next)||next<1||Math.max(next,next*h/w)>customPictureLimit+1e-6){
        warning.textContent=tr("请按原图比例设置尺寸，宽度至少为 1，最长边不超过 1600。");save.disabled=true;return;
      }
      custom=Math.min(customPictureLimit,next);size=undefined;refresh(field);
    });
    label.append(field);row.append(label);
    return field;
  }
  const width=dimension(tr("宽度"),"width");
  const ratio=element("span","×");ratio.title=tr("锁定比例");row.append(ratio);
  const height=dimension(tr("高度"),"height");
  const round=(value:number)=>String(+value.toFixed(2));
  function refresh(active?:HTMLInputElement){
    both.setAttribute("aria-pressed",String(!only));plain.setAttribute("aria-pressed",String(only));
    for(const [key,b] of buttons)b.setAttribute("aria-pressed",String(custom===undefined&&key===(size??(config.flow?undefined:"medium"))));
    const settings:NodeImageSettings={...(only&&{only:true as const}),...(custom!==undefined?{width:custom}:size?{size}:{})};
    const real=config.preview(settings);
    save.disabled=!real;
    if(!real){warning.textContent=tr("节点已更改，请重新打开图片设置。");return}
    const target=custom??real.width;
    if(active!==width)width.value=round(target);
    if(active!==height)height.value=round(custom===undefined?real.height:target*h/w);
    hint.textContent=tr("等比显示")+" "+round(real.width)+" × "+round(real.height);
    warning.textContent=real.conflict?tr("放大后会与其他节点重叠。应用将保留重叠。"):
      custom!==undefined&&Math.abs(custom-real.width)>1?tr("显示尺寸受当前节点宽度限制。"):"";
    save.textContent=real.conflict?tr("仍然应用"):tr("应用");
  }
  footer.append(button(tr("取消"),()=>d.close()),save);
  const origin=element("div",undefined,"node-picture-origin");
  origin.append(element("span",w+" × "+h+" px"),button(tr("查看原图"),config.original));
  form.append(origin,modes,sizes,row,hint,warning,footer);d.append(form);
  form.noValidate=true;
  form.addEventListener("submit",e=>{
    e.preventDefault();if(save.disabled)return;
    if(config.apply())d.close();else warning.textContent=tr("无法应用图片设置，请检查节点和连线。");
  });
  d.showModal();refresh();
}

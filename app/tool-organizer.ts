import type {WorkspaceUI} from "./react/workspace-ui.ts";
import {canBox,type Drop,type Tray} from "./toolbox.ts";

type Item={id:string;label:string;icon?:string};
type Rows=Record<Tray,readonly string[]>;
type Options={
  items:readonly Item[];english:boolean;dockStyle:WorkspaceUI["dockStyle"];
  move:(id:string,drop:Drop)=>void;
  fixed?:readonly string[];
  liveRail?:HTMLElement;
};
type Drag={id:string;pointer:number;x:number;y:number;started:boolean};
const trays:Tray[]=["rail","box","hidden"];

function el<K extends keyof HTMLElementTagNameMap>(tag:K,cls:string,text=""){
  const n=document.createElement(tag);n.className=cls;n.textContent=text;return n;
}
function glyph(name:string,classic=false){
  const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg"),use=document.createElementNS(ns,"use");
  svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");svg.classList.add("ui-icon");
  const symbol=!classic&&document.getElementById("dock-"+name);
  use.setAttribute("href",symbol instanceof SVGSymbolElement?"#"+symbol.id:"#glyph-"+name);
  svg.append(use);return svg;
}

// Shared by the lazy Windows workspace editor and the web/Android dialog.
// Only the owner changes the draft or records a history step, on drop.
export function toolOrganizer({items,english,dockStyle,move,fixed=[],liveRail}:Options){
  const t=(cn:string,en:string)=>english?en:cn;
  const lookup=new Map(items.map(item=>[item.id,item]));
  const names={rail:t("工具栏","Toolbar"),box:t("工具箱","Toolbox"),hidden:t("已隐藏","Hidden")};
  const tips={rail:t("常用工具放在这里","Keep favorites here"),box:t("收纳不常用的工具","Keep occasional tools here"),
    hidden:t("拖回上方即可恢复","Drag back to restore")};
  const blanks={rail:t("拖到这里，直接放在工具栏","Drop here to pin to the toolbar"),
    box:t("拖到这里，收进工具箱","Drop here to put in the toolbox"),
    hidden:t("拖到这里隐藏工具","Drop here to hide a tool")};
  const root=el("div","organizer"),scroll=el("div","org-scroll"),actions=el("div","org-actions");
  const wells=new Map<Tray,{node:HTMLElement;count:HTMLElement;grid:HTMLElement;empty:HTMLElement;tip:HTMLElement}>();
  const buttons=new Map<string,HTMLButtonElement>();
  const life=new AbortController(),{signal}=life;
  let rows:Rows={rail:[],box:[],hidden:[]},selected="",drag:Drag|undefined,skipClick=false,focusAfter="";
  let scrollFrame=0,previewFrame=0;
  const ghost=el("div","org-ghost"),hint=el("span","org-hint");
  ghost.setAttribute("aria-hidden","true");hint.setAttribute("role","status");
  root.append(scroll,actions);
  for(const tray of trays){
    const node=el("section","org-well"),head=el("div","org-head"),grid=el("div","org-grid");
    const count=el("span","org-count"),empty=el("div","org-empty",blanks[tray]),tip=el("span","org-tip",tips[tray]);
    node.dataset.tray=tray;node.setAttribute("aria-label",names[tray]);
    head.append(el("h3","",names[tray]),count,tip);
    node.append(head,grid,empty);scroll.append(node);
    wells.set(tray,{node,count,grid,empty,tip});
  }
  function trayOf(id:string){return trays.find(key=>rows[key].includes(id));}
  function action(id:string,label:string,icon:string,run:()=>void,disabled=false){
    const btn=el("button","org-action");
    btn.type="button";btn.dataset.move=id;btn.title=label;btn.setAttribute("aria-label",label);
    btn.append(glyph(icon),el("span","",label));btn.onclick=run;btn.disabled=disabled;
    actions.append(btn);
  }
  function commit(id:string,drop:Drop){
    const from=trayOf(id);
    if(id===drop.before||drop.tray==="hidden"&&id==="settings"||drop.tray==="box"&&!canBox(id))return;
    if(from===drop.tray){
      const list=rows[from],at=list.indexOf(id);
      if(from==="hidden"||list[at+1]===drop.before||from==="rail"&&fixed.includes(id))return;
    }
    selected=focusAfter=id;
    move(id,drop);
  }
  function shift(id:string,by:number){
    const tray=trayOf(id);
    if(!tray||tray==="hidden")return;
    const list=rows[tray].filter(k=>tray==="box"||!fixed.includes(k));
    const at=list.indexOf(id),to=Math.min(list.length-1,Math.max(0,at+by));
    if(at>=0&&at!==to)commit(id,{tray,before:list[to<at?to:to+1]});
  }
  function select(id:string){
    selected=trayOf(id)?id:"";
    for(const [key,button] of buttons)button.setAttribute("aria-pressed",String(selected===key));
    actions.replaceChildren(hint);
    const tray=trayOf(selected);
    if(!tray){
      hint.textContent=t("在区域之间拖动，或点选工具移动","Drag between sections or select a tool to move it.");
      return;
    }
    const item=lookup.get(selected)!;
    hint.textContent=item.label;
    const visible=tray!=="hidden",sortable=visible&&(tray==="box"||!fixed.includes(selected));
    if(sortable){
      const list=rows[tray].filter(k=>tray==="box"||!fixed.includes(k)),i=list.indexOf(id);
      action("first",t("置顶","First"),"sticker-up",()=>shift(id,-Infinity),i===0);
      action("prev",t("前移","Earlier"),"chevron",()=>shift(id,-1),i===0);
      action("next",t("后移","Later"),"chevron",()=>shift(id,1),i===list.length-1);
    }
    if(visible&&id!=="settings")action("hide",t("隐藏","Hide"),"visibility",()=>commit(id,{tray:"hidden"}));
    if(tray!=="rail")action("rail",t("放到工具栏","Pin to toolbar"),"plus",()=>commit(id,{tray:"rail"}));
    if(tray!=="box"&&canBox(id))action("box",t("移入工具箱","Move to toolbox"),"toolbox",()=>commit(id,{tray:"box"}));
  }
  function clearMark(){
    if(scrollFrame){cancelAnimationFrame(scrollFrame);scrollFrame=0;}
    liveRail?.removeAttribute("data-landing");
    for(const el of root.querySelectorAll("[data-over],[data-drop]")){
      el.removeAttribute("data-over");el.removeAttribute("data-drop");
    }
  }
  function cancel(){
    if(previewFrame){cancelAnimationFrame(previewFrame);previewFrame=0;}
    const active=drag;drag=undefined;
    if(active){
      const button=buttons.get(active.id);
      if(button?.hasPointerCapture(active.pointer))button.releasePointerCapture(active.pointer);
      button?.removeAttribute("data-source");
    }
    clearMark();ghost.remove();
  }
  // The same hit test also accepts the live toolbar in the Windows editor.
  function hitRail(id:string,x:number,elem:Element,rail:HTMLElement):Drop|undefined{
    const over=elem.closest<HTMLElement>("[data-layout-id]");
    if(over?.dataset.layoutId==="tool-table"&&canBox(id)&&trayOf(id)!=="box"){
      wells.get("box")!.node.dataset.over="";
      return {tray:"box"};
    }
    if(!drag)return; // Existing workspace controls use the workspace insertion marker.
    const before=Array.from(rail.querySelectorAll<HTMLElement>("[data-layout-id]")).find(node=>{
      const r=node.getBoundingClientRect();
      return node.dataset.layoutId!==id&&r.width&&x<r.left+r.width/2;
    });
    rail.dataset.landing="";
    if(before)buttons.get(before.dataset.layoutId!)?.setAttribute("data-drop","before");
    return {tray:"rail",before:before?.dataset.layoutId};
  }
  function scrollOnDrag(id:string,x:number,y:number){
    const bounds=scroll.getBoundingClientRect();
    const dy=y<bounds.top+24?-9:y>bounds.bottom-24?9:0;
    if(dy&&(dy<0?scroll.scrollTop>0:scroll.scrollTop+scroll.clientHeight<scroll.scrollHeight)){
      scrollFrame=requestAnimationFrame(()=>{
        scroll.scrollTop+=dy;
        hit(id,x,y);
      });
    }
  }
  function hit(id:string,x:number,y:number):Drop|undefined{
    clearMark();
    const elem=document.elementFromPoint(x,y);
    if(!elem)return;
    if(liveRail?.contains(elem))return hitRail(id,x,elem,liveRail);
    if(!root.contains(elem))return;
    scrollOnDrag(id,x,y);
    let tray=elem.closest<HTMLElement>("[data-tray]")?.dataset.tray as Tray|undefined;
    const button=elem.closest<HTMLButtonElement>("[data-organize-id]");
    const target=button?.dataset.organizeId;
    if(!tray||tray==="hidden"&&id==="settings")return;
    const list=rows[tray],from=trayOf(id),at=list.indexOf(id);
    const rect=button?.getBoundingClientRect();
    const into=target==="tool-table"&&tray==="rail"&&from!=="box"&&canBox(id)&&rect&&Math.abs(x-rect.left-rect.width/2)<rect.width*.29;
    if(into)tray="box";
    if(tray==="box"&&!canBox(id))return;
    if(from==="rail"&&tray==="rail"&&fixed.includes(id))return;
    const zone=wells.get(tray)!;
    zone.node.dataset.over="";
    if(tray==="hidden"||into)return {tray};
    if(target&&button&&rect){
      if(target===id)return;
      const index=list.indexOf(target);
      const after=at===-1?x>rect.left+rect.width/2+2:index>at;
      button.dataset.drop=after?"after":"before";
      return {tray,before:list[index+(after?1:0)]};
    }
    return {tray};
  }
  function pointerMove(e:PointerEvent){
    if(!drag||e.pointerId!==drag.pointer)return;
    const {id}=drag;
    if(!drag.started){
      if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5)return;
      drag.started=skipClick=true;
      buttons.get(id)!.dataset.source="";
      (root.closest("dialog")??document.body).append(ghost);
    }
    // Combine high-frequency pointer samples. Release still hit-tests at
    // the final coordinates, even if this preview has not run yet.
    drag.x=e.clientX;drag.y=e.clientY;
    if(!previewFrame)previewFrame=requestAnimationFrame(()=>{
      previewFrame=0;
      if(!drag)return;
      const {x,y}=drag,drop=hit(id,x,y);
      const label=lookup.get(id)!.label+(drop?"  →  "+names[drop.tray]:"");
      if(ghost.textContent!==label)ghost.textContent=label;
      const width=ghost.offsetWidth,height=ghost.offsetHeight;
      ghost.style.left=Math.max(4,Math.min(innerWidth-width-4,x+12))+"px";
      ghost.style.top=Math.max(4,Math.min(innerHeight-height-4,y+14))+"px";
    });
  }
  function tile(item:Item){
    const {id,label}=item,button=el("button","org-tool");
    button.type="button";button.dataset.organizeId=id;button.title=label;
    button.append(glyph(item.icon??"menu",dockStyle.read()==="classic"),el("span","",label));
    button.onpointerdown=e=>{
      if(!e.isPrimary||e.button!==0||drag)return;
      skipClick=false;
      drag={id,pointer:e.pointerId,x:e.clientX,y:e.clientY,started:false};
      button.setPointerCapture(e.pointerId);
    };
    button.onpointermove=pointerMove;
    button.onpointerup=e=>{
      if(!drag||e.pointerId!==drag.pointer)return;
      const drop=drag.started&&hit(id,e.clientX,e.clientY);
      cancel();
      if(drop)commit(id,drop);
    };
    button.onlostpointercapture=button.onpointercancel=e=>{if(e.pointerId===drag?.pointer)cancel();};
    button.onclick=e=>{if(!skipClick||!e.detail)select(selected===id?"":id);};
    button.onkeydown=e=>{
      if(e.isComposing||e.altKey||e.metaKey||e.ctrlKey||e.shiftKey)return;
      const delta=({Home:-Infinity,End:Infinity,ArrowLeft:-1,ArrowRight:1} as Record<string,number>)[e.key];
      const here=trayOf(id);
      if(typeof delta==="number")shift(id,delta);
      else if(e.key==="Delete"||e.key==="Backspace")commit(id,{tray:"hidden"});
      else if(e.key==="ArrowUp"&&here!=="rail")commit(id,{tray:"rail"});
      else if(e.key==="ArrowDown"&&here!=="box")commit(id,{tray:"box"});
      else return;
      e.preventDefault();
    };
    return button;
  }
  function update(next:Rows,priority:readonly string[]=[]){
    const focused=document.activeElement instanceof HTMLElement&&root.contains(document.activeElement)?document.activeElement.dataset.organizeId:"";
    cancel();rows=next;
    for(const tray of trays){
      const well=wells.get(tray)!,ids=rows[tray];
      const nodes:HTMLElement[]=[];
      for(const id of ids){
        const item=lookup.get(id);
        if(!item)continue;
        const button=buttons.get(id)??tile(item);
        buttons.set(id,button);
        if(tray==="rail"&&!fixed.includes(id))button.dataset.tool=id.replace(/^tool-/,"");
        else delete button.dataset.tool;
        button.toggleAttribute("data-priority",priority.includes(id));
        nodes.push(button);
      }
      well.grid.replaceChildren(...nodes);well.count.textContent=String(nodes.length);
      well.empty.hidden=!!nodes.length;well.grid.hidden=!nodes.length;
      well.tip.textContent=tray==="rail"&&priority.length?t("橙点标记手机优先项","Dots mark phone shortcuts"):tray==="box"&&rows.hidden.includes("tool-table")?
        t("工具箱入口已隐藏","Toolbox button hidden"):tips[tray];
    }
    select(selected);
    if(focusAfter||focused){
      const btn=buttons.get(focusAfter||focused!);
      if(btn?.isConnected){btn.focus({preventScroll:true});btn.scrollIntoView({block:"nearest",inline:"nearest"});}
      focusAfter="";
    }
  }
  signal.addEventListener("abort",dockStyle.subscribe(()=>{
    for(const [id,button] of buttons){
      button.querySelector("svg")?.replaceWith(glyph(lookup.get(id)?.icon??"menu",dockStyle.read()==="classic"));
    }
  }),{once:true});
  window.addEventListener("blur",cancel,{signal});
  window.addEventListener("keydown",e=>{
    if(drag&&e.key==="Escape"){e.preventDefault();e.stopImmediatePropagation();cancel();}
  },{capture:true,signal});
  root.addEventListener("touchmove",e=>{if(drag?.started&&e.cancelable)e.preventDefault();},{passive:false,signal});
  return {root,update,hit,select,commit,clearMark,dispose(){cancel();life.abort();root.remove();}};
}

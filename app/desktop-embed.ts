import {invoke} from "@tauri-apps/api/core";
import {desktopDockEnabled,subscribeDesktopDock} from "./desktop-embed-preference.ts";
import {subscribeLanguage,tr} from "./i18n.ts";

type Position=[number,number];
type State={embedded:boolean;editing:boolean;edge:string|null};
type Transition="embedEnter"|"embedEdit"|"embedExit"|"embedReturn";
type Host={
  root:HTMLElement;signal:AbortSignal;
  blocked:()=>boolean;prepare:()=>Promise<boolean>;
  changed:(editing:boolean)=>void;error:(message:string)=>void;
};
type Drag={
  id:number;target:HTMLElement;pending?:Position;frame?:number;waiting:boolean;
};

// The original workbench is the only editor. Its WebView and camera survive
// parent changes, and ordinary editor input never travels through this bridge.
export function desktopEmbed(host:Host){
  const {signal}=host,html=document.documentElement;
  const controls=document.createElement("div");
  controls.id="embed-controls";
  controls.hidden=true;
  const edgeNames=["n","ne","e","se","s","sw","w","nw"];
  controls.innerHTML=`
    <div id="embed-actions">
      <div id="embed-grip" data-embed-edge="move"></div>
      <button type="button" id="embed-edit"><svg class="ui-icon" aria-hidden="true"><use href="#glyph-window-restore"/></svg><span></span></button>
      <button type="button" id="embed-exit"><svg class="ui-icon" aria-hidden="true"><use href="#glyph-exit-fullscreen"/></svg></button>
    </div>
    ${edgeNames.map(edge=>`<div data-embed-edge="${edge}"></div>`).join("")}`;
  const grip=controls.querySelector<HTMLElement>("#embed-grip")!;
  const edit=controls.querySelector<HTMLButtonElement>("#embed-edit")!;
  const exit=controls.querySelector<HTMLButtonElement>("#embed-exit")!;
  function label(){
    grip.title=tr("拖动嵌入窗口");
    edit.title=tr("在普通窗口编辑");
    edit.querySelector("span")!.textContent=edit.title;
    exit.title=tr("退出桌面嵌入");
    for(const button of [edit,exit])button.setAttribute("aria-label",button.title);
  }
  label();
  const stopLanguage=subscribeLanguage(label);
  host.root.append(controls);

  let state:State={embedded:false,editing:false,edge:null};
  let changing=false,drag:Drag|undefined;
  // Begin, the final pointer sample and any subsequent mode switch must be
  // delivered in order. Coalesce moves before entering the IPC queue.
  let tail=Promise.resolve();
  function command(action:string,options?:object){
    const args={action,dock:desktopDockEnabled(),...options};
    const task=tail.then(()=>invoke<State>("desktop_pins",args));
    tail=task.then(()=>{},()=>{});
    return task;
  }
  function report(error:unknown){
    if(!signal.aborted)host.error(tr("桌面嵌入操作失败")+" · "+String(error));
  }
  function reflect(next:State){
    if(signal.aborted||typeof next?.embedded!=="boolean")return;
    state=next;
    controls.hidden=!next.embedded;
    html.toggleAttribute("data-desktop-embedded",next.embedded);
    html.toggleAttribute("data-desktop-editing",next.editing);
    host.changed(next.editing);
  }
  async function transition(action:Transition){
    if(changing||signal.aborted||drag)return false;
    changing=true;
    try{
      if(!await host.prepare()||signal.aborted)return false;
      reflect(await command(action));
      return true;
    }catch(error){report(error);return false;}
    finally{changing=false;}
  }
  function toggle(){
    if(!host.blocked())void transition(state.editing||state.embedded?"embedExit":"embedEnter");
  }
  function popOut(){
    if(state.embedded&&!host.blocked())return transition("embedEdit");
    return Promise.resolve(false);
  }
  edit.onclick=()=>void popOut();
  exit.onclick=toggle;
  window.addEventListener("mgcanvas-embed-edit",()=>void popOut(),{signal});
  void command("embedStatus").then(next=>{
    if(!changing&&(next?.embedded||next?.editing))reflect(next);
  },report);

  const physical=(e:PointerEvent):Position=>[Math.round(e.screenX*devicePixelRatio),Math.round(e.screenY*devicePixelRatio)];
  function finish(commit:boolean,e?:PointerEvent){
    const d=drag;
    if(!d||e&&d.id!==e.pointerId)return;
    drag=undefined;
    if(d.frame!==undefined)cancelAnimationFrame(d.frame);
    if(d.target.hasPointerCapture(d.id))d.target.releasePointerCapture(d.id);
    delete controls.dataset.drag;
    delete controls.dataset.docked;
    void (commit&&e?command("embedEnd",{point:physical(e)}):command("embedCancel")).catch(report);
  }
  function failed(d:Drag,error:unknown){
    if(d===drag){finish(false);report(error);}
  }
  function pump(d:Drag){
    if(d!==drag||!d.pending||d.waiting||d.frame!==undefined)return;
    d.frame=requestAnimationFrame(()=>{
      d.frame=undefined;
      if(d!==drag||!d.pending)return;
      const point=d.pending;
      d.pending=undefined;d.waiting=true;
      void command("embedMove",{point}).then(next=>{
        if(d!==drag)return;
        if(next.edge)controls.dataset.docked=next.edge;
        else delete controls.dataset.docked;
        d.waiting=false;pump(d);
      },error=>failed(d,error));
    });
  }
  controls.onpointerdown=e=>{
    const target=e.target instanceof HTMLElement?e.target:undefined;
    const edge=target?.dataset.embedEdge;
    if(!target||!edge||e.button!==0||!e.isPrimary||drag||changing||!state.embedded||host.blocked())return;
    e.preventDefault();e.stopPropagation();
    target.setPointerCapture(e.pointerId);
    const d:Drag={id:e.pointerId,target,waiting:true};
    drag=d;
    controls.dataset.drag=edge;
    void command("embedBegin",{edge,point:physical(e)}).then(()=>{
      d.waiting=false;pump(d);
    },error=>failed(d,error));
  };
  controls.onpointermove=e=>{
    if(drag?.id!==e.pointerId)return;
    drag.pending=physical(e);pump(drag);
  };
  controls.onpointerup=e=>finish(true,e);
  controls.onlostpointercapture=controls.onpointercancel=e=>finish(false,e);
  window.addEventListener("keydown",e=>{
    if(drag&&e.key==="Escape"){
      e.preventDefault();e.stopImmediatePropagation();finish(false);
    }
  },{capture:true,signal});
  window.addEventListener("blur",()=>finish(false),{signal});
  const stopDock=subscribeDesktopDock(()=>{
    if(!state.embedded)return;
    finish(false);
    void command("embedDock").catch(report);
  });
  signal.addEventListener("abort",()=>{
    finish(false);stopLanguage();stopDock();controls.remove();
    delete html.dataset.desktopEmbedded;delete html.dataset.desktopEditing;
  },{once:true});
  return {
    toggle,popOut,
    get embedded(){return state.embedded;},
    get editing(){return state.editing;},
    get changing(){return changing;},
    returnToDesktop:()=>transition("embedReturn"),
    async detachForHide(){
      finish(false);
      reflect(await command("embedExit"));
    },
  };
}

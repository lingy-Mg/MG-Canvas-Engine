import {webGuestBlocked} from "./web-guest.ts";
import {language,subscribeLanguage,tr} from "./i18n.ts";
import {defaultLayout,desktopItems,layoutKey,migrate,readLayout,repair,readLayoutPresets,saveLayout,saveLayoutPresets} from "./desktop-layout.ts";
import type {DesktopLayout,LayoutSnapshot} from "./desktop-layout.ts";
import {createLayoutSlots} from "./layout-slots.ts";
import type {WorkspaceUI} from "./react/workspace-ui.ts";
import type {DesktopMenuCommand,DesktopMenuKind} from "./desktop-menus.ts";

type Host={
  workspace:HTMLElement;
  ui:WorkspaceUI;
  signal:AbortSignal;
  initial:LayoutSnapshot;
  panels:(value:DesktopLayout["panels"],editing:boolean)=>void;
  changed:()=>void;
  busy:()=>boolean;
  prepare:()=>boolean;
  notice:(message:string)=>void;
  menu:(kind:DesktopMenuKind,only:ReadonlySet<string>)=>readonly {command:DesktopMenuCommand;label:string;disabled:boolean;pressed?:boolean}[];
  execute:(id:DesktopMenuCommand)=>void;
};

const editCommands=new Set(["cut","copy","paste","duplicate","delete","select-all","copy-board-markdown"]);
let styles:Promise<void>|undefined;
function editorStyle(){
  if(document.getElementById("mgcanvas-layout-editor"))return Promise.resolve();
  return styles??=new Promise<void>((resolve,reject)=>{
    const link=document.createElement("link");
    link.rel="stylesheet";link.href=new URL("./layout-editor.css",import.meta.url).href;
    link.onload=()=>resolve();
    link.onerror=()=>{link.remove();styles=undefined;reject(new Error("layout-editor.css"));};
    document.head.append(link);
  });
}

export function desktopLayoutController(host:Host){
  const {workspace,ui,signal}=host;
  let snapshot=host.initial,editing=false,loading=false;
  let slots:ReturnType<typeof createLayoutSlots>|undefined;
  let dispose:(()=>void)|undefined;
  let pending=false,timer=0;
  let commands:Record<DesktopMenuKind,Set<string>>={edit:new Set(),arrange:new Set()};
  let unsubscribe: (()=>void)[]=[];
  const stop=()=>{for(const off of unsubscribe)off();unsubscribe=[];};
  function invoke(id:string,event:Event){
    if(editing)return;
    if(ui.hasAction("workbench-command-"+id,"click")){
      ui.dispatch("workbench-command-"+id,"click",event);
      return;
    }
    const kind=editCommands.has(id)?"edit":"arrange";
    const item=host.menu(kind,new Set([id])).find(i=>i.command===id);
    if(item&&!item.disabled)host.execute(item.command);
  }
  function update(){
    if(!slots||editing)return;
    for(const kind of ["edit","arrange"] as const){
      const ids=commands[kind];
      if(!ids.size)continue;
      const states=host.menu(kind,ids);
      for(const id of ids){
        const node=slots.shortcuts.get(id)!,item=states.find(i=>i.command===id);
        const disabled=!item||item.disabled;
        if(node.disabled!==disabled)node.disabled=disabled;
        if(item&&node.title!==item.label){
          node.title=item.label;node.setAttribute("aria-label",item.label);
          node.querySelector("span")!.textContent=item.label;
        }
        if(item?.pressed===undefined)node.removeAttribute("aria-pressed");
        else node.setAttribute("aria-pressed",String(item.pressed));
      }
    }
  }
  function applyView(layout:DesktopLayout,custom=true,initial=false){
    if(!editing)ui.preferences.changed();
    stop();
    commands={edit:new Set(),arrange:new Set()};
    if(ui.lite()){
      slots?.restore();
      host.panels({...layout.panels,hideComponents:true,hideProperties:true},false);
      return;
    }
    host.panels(layout.panels,editing);
    if(!custom&&!editing){slots?.restore();return;}
    slots??=createLayoutSlots(workspace,signal,host.changed,invoke);
    slots.project(layout,editing);
    if(!initial)connect();
  }
  function connect(){
    if(!slots)return;
    for(const [id,node] of slots.shortcuts){
      if(editing){node.disabled=false;continue;}
      if(ui.hasAction("workbench-command-"+id,"click")){
        const state=ui.control(id==="open-project"?"desktop-open":id);
        const sync=()=>{node.disabled=!!state.read().disabled;};
        sync();unsubscribe.push(state.subscribe(sync));
      }else commands[editCommands.has(id)?"edit":"arrange"].add(id);
    }
    update();
  }
  function restore(){
    dispose?.();dispose=undefined;editing=false;
    clearTimeout(timer);pending=false;
    snapshot=readLayout();
    applyView(snapshot.layout,snapshot.custom);
    const trigger=workspace.querySelector<HTMLElement>("#desktop-more-menu #desktop-settings-open")?
      workspace.querySelector<HTMLElement>("#desktop-more"):workspace.querySelector<HTMLElement>("#desktop-settings-open");
    (trigger?.getClientRects().length?trigger:workspace.querySelector("canvas"))?.focus({preventScroll:true});
  }
  async function open(){
    if(signal.aborted||editing||loading||ui.lite())return;
    loading=true;
    const settings=workspace.parentElement?.querySelector<HTMLDialogElement>("#desktop-settings");
    const button=workspace.parentElement?.querySelector("#customize-interface");
    button?.setAttribute("aria-busy","true");
    try{
      const [{openLayoutEditor}]=await Promise.all([import("./layout-editor.ts"),editorStyle()]);
      if(signal.aborted||ui.lite())return;
      if(settings?.open)settings.close();
      if(!host.prepare()){host.notice(tr("请先完成当前操作，再自定义界面。"));return;}
      snapshot=readLayout();
      editing=true;
      applyView(snapshot.layout);
      dispose=openLayoutEditor({
        workspace,dockStyle:ui.dockStyle,layout:snapshot.layout,defaults:defaultLayout(),items:desktopItems(),
        english:language()==="en",presets:readLayoutPresets(),savePresets:saveLayoutPresets,
        preview:layout=>applyView(layout),cancel:restore,
        latest(){snapshot=readLayout();return snapshot.layout;},
        async apply(layout){
          const result=await saveLayout(layout,snapshot.revision);
          if(result==="conflict")throw new Error(tr("布局已在其他窗口修改，请先载入最新布局。"));
          if(result!=="ok")throw new Error(tr("无法保存布局，草稿已保留。"));
          if(!signal.aborted)restore();
          return true;
        },
      });
    }catch(error){
      console.error(error);
      if(editing)restore();
      if(!signal.aborted){
        settings?.close();
        host.notice(tr("界面编辑器未能加载，请重试。"));
      }
    }finally{
      button?.removeAttribute("aria-busy");loading=false;
    }
  }

  // Storage events are hints, not the source of truth. Read the latest revision
  // after the gesture, not intermediate versions or the other window's draft.
  function receive(){
    if(ui.webGuest)return;
    clearTimeout(timer);
    if(editing||signal.aborted)return;
    if(host.busy()){
      pending=true;timer=window.setTimeout(receive,160);return;
    }
    pending=false;
    const next=readLayout();
    if(snapshot.revision===next.revision&&next.custom===snapshot.custom)return;
    snapshot=next;
    applyView(snapshot.layout,snapshot.custom);
  }
  function applySharedLayout(layout:DesktopLayout,custom=true){
    for(const {id} of desktopItems()){
      if(webGuestBlocked(id)||["home","file","export","theme","customize","status"].includes(id))layout.hidden.push(id);
    }
    layout.hidden=layout.hidden.filter(id=>id!=="share");
    snapshot={layout,custom,revision:snapshot.revision+1};
    applyView(layout,custom);
  }
  if(ui.webGuest){
    ui.preferences.bind("layout",()=>"",raw=>applySharedLayout(raw?repair(JSON.parse(raw)):defaultLayout(),!!raw));
    ui.preferences.bind("dock",()=>"",raw=>applySharedLayout(migrate(JSON.parse(raw)).layout));
  }else ui.preferences.bind("layout",()=>snapshot.custom?JSON.stringify(snapshot.layout):"",()=>{});
  ui.on("customize-interface","click",()=>void open());
  window.addEventListener("storage",e=>{if(e.key===layoutKey||e.key===null)receive();},{signal});
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)receive();},{signal});
  window.addEventListener("pageshow",event=>{if(event.persisted)receive();},{signal});
  for(const event of ["pointerup","pointercancel","compositionend","focusout"]){
    window.addEventListener(event,()=>{if(pending)queueMicrotask(receive);},{signal});
  }
  const offLanguage=subscribeLanguage(()=>{
    if(editing)restore();
    else if(snapshot.custom)queueMicrotask(()=>{if(!signal.aborted)applyView(snapshot.layout);});
  });
  signal.addEventListener("abort",()=>{clearTimeout(timer);offLanguage();dispose?.();stop();},{once:true});
  if(snapshot.custom||ui.lite())applyView(snapshot.layout,snapshot.custom,true);
  return {connect,update,initialSize:slots?.viewportSize,hasCommands:()=>!!slots&&!editing&&(commands.edit.size>0||commands.arrange.size>0),
    refreshMode(){applyView(snapshot.layout,snapshot.custom);},
    schedule:()=>slots?.schedule(),editing:()=>editing};
}

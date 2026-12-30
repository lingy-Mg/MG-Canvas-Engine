import {clientToScreen,screenToWorld,worldToScreen,type Camera,type Point,type Rect} from "../core/geometry.ts";
import {adjustCrop,cropHandles,span,type CropAction} from "../features/print-crop.ts";
import {defaultPinSide,type PinDisplay,type PinMode,type PinRegion,type PinSide,type PinSpec} from "./desktop-pin-types.ts";
import {tr} from "./i18n.ts";

type Options={
  root:HTMLElement;canvas:HTMLCanvasElement;signal:AbortSignal;
  camera:()=>Camera;generation:()=>symbol;selection:()=>Rect|undefined;
  needsSave?:()=>boolean;
  list:()=>readonly PinSpec[];
  locate:(id:string)=>void;
  displays:()=>Promise<PinDisplay[]>;
  create:(region:PinRegion,mode:PinMode,side?:PinSide,display?:string)=>Promise<void>;
  update:(id:string,change:Partial<PinSpec>)=>Promise<void>;
  remove:(id:string)=>Promise<void>;
  login:(enable?:boolean)=>Promise<boolean>;
};

export function pinModes():readonly {mode:PinMode;label:string;description:string}[]{
  return [
    {mode:"top",label:tr("悬浮置顶"),description:tr("显示在其他窗口上方")},
    {mode:"desk",label:tr("桌面常驻"),description:tr("回到桌面就能看到")},
    {mode:"edge",label:tr("贴边收起"),description:tr("点击展开，拖出悬浮")},
  ];
}

export function pinRegion(box:Rect,padding=0):PinRegion{
  return {x:box.min.x-padding,y:box.min.y-padding,width:span(box,"x")+padding*2,height:span(box,"y")+padding*2};
}

// Match the native fallback for a pin without an explicit display. Window and
// monitor bounds are both physical pixels, including negative desktop origins.
function currentDisplay(items:PinDisplay[],pin?:PinSpec){
  let best:PinDisplay|undefined,area=0;
  if(pin)for(const m of items){
    const w=Math.min(pin.x+pin.width,m.x+m.width)-Math.max(pin.x,m.x);
    const h=Math.min(pin.y+pin.height,m.y+m.height)-Math.max(pin.y,m.y);
    if(w>0&&h>0&&w*h>=area){area=w*h;best=m;}
  }
  return best??items.find(m=>m.current)??items.find(m=>m.primary)??items[0];
}

function displayLabel(m:PinDisplay){
  return m.name+(m.primary?" · "+tr("主屏幕"):"")+" · "+m.width+" × "+m.height;
}

function displayMap(map:HTMLElement,items:PinDisplay[],choose:(id:string)=>void){
  const left=Math.min(...items.map(m=>m.x)),top=Math.min(...items.map(m=>m.y));
  const width=Math.max(...items.map(m=>m.x+m.width))-left,height=Math.max(...items.map(m=>m.y+m.height))-top;
  const layout=document.createElement("div");
  layout.style.setProperty("--pin-aspect",String(width/height));
  const buttons=items.map((m,i)=>{
    const b=document.createElement("button"),number=document.createElement("span");
    b.type="button";b.value=m.id;b.dataset.action="screen-"+i;
    b.title=displayLabel(m);
    b.setAttribute("aria-label",b.title);
    number.textContent=m.name.match(/^DISPLAY(\d+)$/i)?.[1]??String(i+1);
    b.append(number);
    Object.assign(b.style,{left:(m.x-left)/width*100+"%",top:(m.y-top)/height*100+"%",
      width:m.width/width*100+"%",height:m.height/height*100+"%"});
    b.onclick=()=>choose(m.id);
    return b;
  });
  layout.append(...buttons);map.replaceChildren(layout);
  return (target:string,side:string)=>{
    map.dataset.side=side;
    for(const b of buttons)b.setAttribute("aria-pressed",String(b.value===target));
  };
}

// Crop over the original canvas. No second scene, bitmap or image decoder is
// needed, even if the board is much larger than its visible portion.
function selectRegion(options:Options,accept:(region:PinRegion)=>void,back:()=>void){
  const {root,canvas}=options;
  const dialog=document.createElement("dialog"),life=new AbortController();
  dialog.id="desktop-pin-crop";
  dialog.setAttribute("aria-label",tr("拖框选择要固定的区域"));
  dialog.innerHTML=`<div class="pin-frame" hidden>${cropHandles.map(edge=>`<span data-edge="${edge}"></span>`).join("")}</div>
    <div class="pin-tools"><span role="status"></span>
      <button type="button" class="button">${tr("取消")}</button>
      <button type="button" class="button primary" disabled>${tr("钉到桌面")}</button>
    </div>`;
  const frame=dialog.querySelector<HTMLElement>(".pin-frame")!,tools=dialog.querySelector<HTMLElement>(".pin-tools")!;
  const hint=tools.querySelector("span")!,[cancel,apply]=tools.querySelectorAll("button");
  let camera:Camera,bounds:Rect,origin:Point,box:Rect|undefined;
  let drag:{id:number;from:Point;initial?:Rect;action:CropAction}|undefined;
  const point=(e:PointerEvent)=>clientToScreen({x:e.clientX,y:e.clientY},origin);
  function outline(){
    frame.hidden=!box;
    if(box)Object.assign(frame.style,{left:box.min.x+"px",top:box.min.y+"px",width:span(box,"x")+"px",height:span(box,"y")+"px"});
    tools.hidden=!!drag;
    if(drag)return;
    tools.classList.toggle("pin-above",!!box&&box.min.y+box.max.y>bounds.max.y);
    apply.disabled=!box||span(box,"x")<1||span(box,"y")<1;
    hint.textContent=apply.disabled?tr("拖框选择要固定的区域"):tr("拖动选框或边角调整区域");
  }
  function cancelDrag(){
    if(!drag)return;
    const {id,initial}=drag;
    box=initial;drag=undefined;
    if(dialog.hasPointerCapture(id))dialog.releasePointerCapture(id);
    outline();
  }
  function layout(){
    cancelDrag();
    // Window resizing can change the camera, so preserve the world rectangle.
    const next=options.camera(),r=canvas.getBoundingClientRect();
    if(box){
      const reproject=(p:Point)=>worldToScreen(screenToWorld(p,camera),next);
      box={min:reproject(box.min),max:reproject(box.max)};
      if(box.min.x<0||box.min.y<0||box.max.x>r.width||box.max.y>r.height)box=undefined;
    }
    camera=next;
    origin={x:r.left,y:r.top};
    bounds={min:{x:0,y:0},max:{x:r.width,y:r.height}};
    Object.assign(dialog.style,{left:r.left+"px",top:r.top+"px",width:r.width+"px",height:r.height+"px"});
    outline();
  }
  function close(){
    life.abort();dialog.close();dialog.remove();
  }
  function returnToPicker(){close();back();}
  function confirm(){
    if(!box||apply.disabled||drag)return;
    const region=pinRegion({min:screenToWorld(box.min,camera),max:screenToWorld(box.max,camera)});
    close();accept(region);
  }
  function move(event:PointerEvent){
    if(event.pointerId!==drag?.id)return;
    box=adjustCrop(bounds,drag.initial??bounds,drag.action,drag.from,point(event));
    outline();
  }
  dialog.onpointerdown=e=>{
    if(e.button!==0||drag||!(e.target instanceof HTMLElement)||tools.contains(e.target))return;
    e.preventDefault();
    const edge=cropHandles.find(side=>side===(e.target as HTMLElement).dataset.edge);
    drag={id:e.pointerId,from:point(e),initial:box,action:edge??(e.target===frame&&!e.shiftKey?"move":"draw")};
    dialog.setPointerCapture(e.pointerId);outline();
  };
  dialog.onpointermove=move;
  dialog.onpointerup=e=>{
    if(e.pointerId!==drag?.id)return;
    move(e);
    if(box&&(span(box,"x")<1||span(box,"y")<1))box=drag.initial;
    drag=undefined;outline();
  };
  dialog.onlostpointercapture=dialog.onpointercancel=e=>{if(e.pointerId===drag?.id)cancelDrag();};
  dialog.oncontextmenu=e=>e.preventDefault();
  dialog.oncancel=e=>{e.preventDefault();if(drag)cancelDrag();else returnToPicker();};
  dialog.onkeydown=e=>{
    if(e.key==="Enter"&&!e.isComposing&&document.activeElement!==cancel){e.preventDefault();confirm();}
  };
  cancel.onclick=returnToPicker;
  apply.onclick=confirm;
  window.addEventListener("blur",cancelDrag,{signal:life.signal});
  window.addEventListener("resize",layout,{signal:life.signal});
  root.append(dialog);layout();dialog.showModal();dialog.focus({preventScroll:true});
  return close;
}

export function desktopPinPicker(options:Options){
  const {canvas,root,signal}=options;
  let mode:PinMode="top",panel:HTMLDialogElement|undefined;
  let closeCrop:(()=>void)|undefined,refresh=()=>{};
  function close(){
    closeCrop?.();closeCrop=undefined;
    panel?.close();panel?.remove();panel=undefined;
    refresh=()=>{};
  }
  signal.addEventListener("abort",close,{once:true});
  function open(useSelection=false){
    if(signal.aborted||panel)return;
    const generation=options.generation(),dialog=panel=document.createElement("dialog");
    const current=()=>panel===dialog&&options.generation()===generation;
    dialog.id="desktop-pins";
    dialog.className="workspace-dialog";
    dialog.setAttribute("aria-labelledby","desktop-pins-heading");
    dialog.innerHTML=`<div class="workspace-dialog-heading">
        <h2 id="desktop-pins-heading">${tr("钉到桌面")}</h2>
        <button type="button" class="button pin-close" aria-label="${tr("关闭")}">×</button>
      </div>
      <p>${tr("框选画板的一部分，固定窗口与原画板同步更新。")}
        ${options.needsSave?.()?tr("未保存的画板会先提示选择保存位置。"):""}<br>
        <small>${tr("拖动小窗顶部的短条，靠边松手收起。右键打开菜单，按 ? 查看快捷键。")}</small></p>
      <fieldset>
        <div class="pin-modes" role="group" aria-label="${tr("固定方式")}">
          ${pinModes().map(({mode,label,description})=>`<button type="button" data-mode="${mode}" aria-pressed="false">
            <span class="pin-icon" aria-hidden="true"></span>
            <strong>${label}</strong><small>${description}</small></button>`).join("")}
        </div>
        <div id="desktop-pin-placement" class="pin-edge" hidden></div>
        <div class="workspace-dialog-actions">
          <button type="button" class="button" id="desktop-pin-selection">${tr("使用当前选区")}</button>
          <button type="button" class="button" id="desktop-pin-draw"><svg class="ui-icon" aria-hidden="true"><use href="#glyph-select"/></svg>${tr("框选区域")}</button>
        </div>
        <section hidden><h3>${tr("本画板的固定区域")}</h3><div class="pin-list"></div>
          <small>${tr("开启穿透后，在原画板的「钉到桌面」里取消穿透。")}</small>
        </section>
        <label class="pin-login"><input type="checkbox" disabled>${tr("登录 Windows 时自动启动并恢复固定区域")}</label>
      </fieldset>
      <div role="alert"></div>`;
    const fields=dialog.querySelector("fieldset")!,status=dialog.querySelector<HTMLElement>('[role="alert"]')!;
    const selected=dialog.querySelector<HTMLButtonElement>("#desktop-pin-selection")!,draw=dialog.querySelector<HTMLButtonElement>("#desktop-pin-draw")!;
    const choices=dialog.querySelectorAll<HTMLButtonElement>(".pin-modes button"),login=dialog.querySelector("input")!;
    const section=dialog.querySelector("section")!,list=dialog.querySelector<HTMLElement>(".pin-list")!;
    const placement=dialog.querySelector<HTMLElement>("#desktop-pin-placement")!;
    const selection=options.selection();
    selected.hidden=!selection;
    selected.classList.toggle("primary",!!selection&&useSelection);
    draw.classList.toggle("primary",!selection||!useSelection);
    type Placement=Pick<PinSpec,"side"|"display">;
    const draft:Placement={side:defaultPinSide};
    let screens:PinDisplay[]|undefined,loading:Promise<PinDisplay[]>|undefined;
    function edgeControls(group:HTMLElement,settings:Placement|PinSpec,change:(value:Placement)=>void){
      group.innerHTML=`<label>${tr("显示器")}<select data-action="display"></select></label>
        <label>${tr("贴边方向")}<select data-action="side">
          <option value="left">${tr("左侧")}</option><option value="right">${tr("右侧")}</option>
          <option value="top">${tr("顶部")}</option><option value="bottom">${tr("底部")}</option>
        </select></label>
        <div class="pin-display-map" role="group" aria-label="${tr("显示器布局")}">${tr("加载中")}</div>`;
      const [display,side]=group.querySelectorAll("select");
      const map=group.querySelector<HTMLElement>(".pin-display-map")!;
      let highlight=()=>{};
      side.value=settings.side??defaultPinSide;
      side.onchange=()=>{highlight();change({side:side.value as PinSide});};
      function selectDisplay(){highlight();change({display:display.value||undefined});}
      display.onchange=selectDisplay;
      display.add(new Option(tr("当前屏幕"),""));
      function fill(items:PinDisplay[]){
        for(const m of items)display.add(new Option(displayLabel(m),m.id));
        if(settings.display&&!items.some(m=>m.id===settings.display)){
          const missing=new Option(tr("上次的显示器未连接"),settings.display);
          missing.disabled=true;display.add(missing);
        }
        display.value=settings.display??"";
        display.disabled=!items.length;
        if(!items.length){map.textContent="—";return;}
        const fallback=currentDisplay(items,"region" in settings?settings:undefined);
        const paint=displayMap(map,items,id=>{
          if(display.value!==id){display.value=id;selectDisplay();}
        });
        highlight=()=>paint(items.find(m=>m.id===display.value)?.id??fallback.id,side.value);
        highlight();
      }
      // Share one enumeration between the draft and all existing edge pins.
      // Reopening the panel picks up displays attached since the last visit.
      if(screens)fill(screens);
      else{
        display.disabled=true;
        loading??=options.displays().then(items=>screens=items).catch(error=>{loading=undefined;fail(error);return [];});
        void loading.then(items=>{if(current()&&dialog.contains(display))fill(items);});
      }
    }
    function choose(value:PinMode){
      mode=value;
      for(const b of choices)b.setAttribute("aria-pressed",String(b.dataset.mode===mode));
      placement.hidden=mode!=="edge";
      if(!placement.hidden&&!placement.childElementCount)edgeControls(placement,draft,value=>Object.assign(draft,value));
    }
    choose(mode);
    for(const button of choices)button.onclick=()=>choose(button.dataset.mode as PinMode);
    function finish(){
      if(panel!==dialog)return;
      close();
      if(!signal.aborted)canvas.focus({preventScroll:true});
    }
    function fail(error:unknown){
      if(current())status.textContent=error instanceof Error?error.message:String(error||tr("无法更新桌面固定设置。"));
    }
    let rendered="";
    function render(active:Element|null=document.activeElement){
      if(!current()){if(panel===dialog)close();return;}
      if(!dialog.open||fields.disabled)return;
      const pins=options.list();
      // A native drag can send many geometry changes. Keep focused controls
      // intact and only rebuild when their displayed state changed.
      const key=JSON.stringify(pins.map(({id,mode,region,side,display,transparent,passThrough})=>[id,mode,region,side,display,transparent,passThrough]));
      if(rendered===key)return;
      rendered=key;section.hidden=!pins.length;
      const previous=active instanceof HTMLElement?active.closest<HTMLElement>(".pin-row"):undefined;
      const control=previous&&active instanceof HTMLElement?active.dataset.action:undefined;
      list.replaceChildren(...pins.map((pin,i)=>{
        const row=document.createElement("div"),{region}=pin;
        row.className="pin-row";row.setAttribute("role","group");row.dataset.pinId=pin.id;
        const label=tr("固定区域")+" "+(i+1);
        row.setAttribute("aria-label",label);
        row.innerHTML=`<div class="pin-summary"><strong>${label}</strong><small></small></div>
          <button class="button" type="button" data-action="locate"><svg class="ui-icon" aria-hidden="true"><use href="#glyph-locate"/></svg>${tr("定位")}</button>
          <select data-action="mode" aria-label="${tr("固定方式")}">${pinModes().map(({mode,label})=>`<option value="${mode}">${label}</option>`).join("")}</select>
          ${pin.mode==="edge"?'<div class="pin-edge"></div>':""}
          <div class="pin-options">
            <label><input type="checkbox" data-action="transparent">${tr("透明背景")}</label>
            <label><input type="checkbox" data-action="pass">${tr("鼠标穿透")}</label>
            <button class="button" type="button" data-action="remove">${tr("取消固定")}</button>
          </div>`;
        row.querySelector("small")!.textContent=Math.round(region.width)+" × "+Math.round(region.height)+"  ·  ("+Math.round(region.x)+", "+Math.round(region.y)+")";
        const select=row.querySelector("select")!,[transparent,pass]=row.querySelectorAll("input");
        select.value=pin.mode;transparent.checked=pin.transparent;pass.checked=pin.passThrough;
        const update=(change:Partial<PinSpec>)=>run(()=>options.update(pin.id,change));
        if(pin.mode==="edge")edgeControls(row.querySelector<HTMLElement>(".pin-edge")!,pin,update);
        const locate=row.querySelector<HTMLButtonElement>('[data-action="locate"]')!;
        locate.title=tr("在画板中定位 ")+label;
        locate.onclick=()=>{if(current()){finish();options.locate(pin.id);}};
        select.onchange=()=>void update({mode:select.value as PinMode,collapsed:select.value==="edge"});
        transparent.onchange=()=>void update({transparent:transparent.checked});
        pass.onchange=()=>void update({passThrough:pass.checked});
        row.querySelector<HTMLButtonElement>('[data-action="remove"]')!.onclick=()=>void run(()=>options.remove(pin.id));
        return row;
      }));
      if(control){
        const row=Array.from(list.querySelectorAll<HTMLElement>(".pin-row")).find(r=>r.dataset.pinId===previous?.dataset.pinId);
        // Removing a row must not put another remove button under the Enter key.
        (row?.querySelector<HTMLElement>(`[data-action="${control}"]`)??draw).focus();
      }
    }
    async function run(action:()=>Promise<void>,done=false){
      if(!current()){finish();return;}
      if(fields.disabled)return;
      // Disabling the fieldset can blur the control before the native update returns.
      const active=document.activeElement;
      status.textContent="";fields.disabled=true;
      try{await action();if(done)finish();}
      catch(error){rendered="";fail(error);}
      finally{
        fields.disabled=false;
        const focused=document.activeElement;
        render(focused===document.body||focused===dialog?active:focused);
      }
    }
    async function changeLogin(value?:boolean){
      login.disabled=true;
      try{login.checked=await options.login(value);}
      catch(error){if(value!==undefined)login.checked=!value;fail(error);}
      finally{login.disabled=false;}
    }
    function show(){
      closeCrop=undefined;
      if(!current()){finish();return;}
      dialog.showModal();render();
      (useSelection&&selection?selected:draw).focus({preventScroll:true});
    }
    function create(region:PinRegion){
      void run(()=>mode==="edge"?options.create(region,mode,draft.side,draft.display):options.create(region,mode),true);
    }
    login.onchange=()=>void changeLogin(login.checked);
    selected.onclick=()=>{if(selection)create(pinRegion(selection,8));};
    draw.onclick=()=>{
      if(!current()){finish();return;}
      dialog.close();
      closeCrop=selectRegion(options,region=>{show();create(region);},show);
    };
    dialog.querySelector<HTMLButtonElement>(".pin-close")!.onclick=finish;
    dialog.onclose=()=>{if(!dialog.open&&!closeCrop)finish();};
    refresh=render;
    root.append(dialog);show();void changeLogin();
  }
  return {open,refresh:()=>refresh(),close};
}

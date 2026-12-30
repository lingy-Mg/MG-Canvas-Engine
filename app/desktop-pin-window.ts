import {defaultPinSide,type PinMode,type PinRequest,type PinResponse,type PinSample,type PinSide} from "./desktop-pin-types.ts";
import {bindMotionPreference} from "./motion-preference.ts";

bindMotionPreference();

// No workbench or native API is loaded in a pin. Only completed edits and
// handle positions cross the channel. The ink preview stays on this window's own 2D surface.
const token=(window as Window&{__MG_PIN__?:string}).__MG_PIN__;
if(token&&/^[a-f0-9]{32}$/.test(token))mount(new BroadcastChannel(token));

function mount(channel:BroadcastChannel){
  const $=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
  const area=$("area"),sheet=$("sheet"),outline=$("outline"),img=sheet.querySelector("img")!,canvas=document.querySelector("canvas")!;
  const tab=$("tab"),menu=$<HTMLDialogElement>("menu"),keys=$<HTMLDialogElement>("keys"),edit=$<HTMLDialogElement>("edit");
  const field=document.querySelector("textarea")!,alert=edit.querySelector("output")!,save=$<HTMLButtonElement>("save");
  const grip=$("pin-grip"),actions=$("pin-actions"),collapse=$("pin-collapse"),toggle=$("pin-toggle"),close=$("pin-close");
  const screen=$<HTMLSelectElement>("edge-screen"),side=$<HTMLSelectElement>("edge-side");
  let menuAfterExpand=false;
  const status=$("status"),mode=$<HTMLSelectElement>("mode"),context=canvas.getContext("2d")!;
  const send=(request:PinRequest)=>channel.postMessage(request);
  const tools={v:["选择","Select"],p:["手写","Pen"],e:["擦笔迹","Erase ink"],t:["便签","Note"],r:["矩形","Rectangle"],l:["直线","Line"]};
  type Tool=keyof typeof tools;
  type Gesture={id:number;tool:Tool;frame:number;box:DOMRect;samples:PinSample[];device:"pen"|"mouse"|"touch";request?:number};
  // Keep local strokes until a decoded board frame includes them. An older
  // PNG arriving midway through the next stroke must not clear that stroke.
  const pending=new Map<number,Gesture>();
  let serial=0;
  let config:Extract<PinResponse,{kind:"config"}>|undefined,gesture:Gesture|undefined;
  let tool:Tool="v",frame=0,url="",notice=0,geometry=0,resize=0;
  const words=new Map(Array.from(document.querySelectorAll<HTMLElement>("[data-en]"),e=>[e,e.textContent!]));
  const label=(zh:string,en:string)=>config?.english?en:zh;
  let reported:{width:number;height:number;ratio:number}|undefined;
  function size(action:"ready"|"resize",force=false){
    const width=innerWidth,height=innerHeight,ratio=devicePixelRatio;
    if(!force&&reported?.width===width&&reported.height===height&&reported.ratio===ratio)return;
    reported={width,height,ratio};send({action,...reported});
  }
  function flash(message:string){
    status.textContent=message;status.hidden=false;
    clearTimeout(notice);notice=window.setTimeout(()=>status.hidden=true,1900);
  }
  function layout(){
    if(!config||config.pin.collapsed)return;
    const r=config.pin.region,z=Math.min(area.clientWidth/r.width,area.clientHeight/r.height);
    sheet.style.width=r.width*z+"px";sheet.style.height=r.height*z+"px";
  }
  function previewClear(){context.clearRect(0,0,canvas.width,canvas.height);}
  function replay(){
    previewClear();
    function draw(g:Gesture){
      if(g.tool==="v")return;
      g.samples.forEach((p,i)=>paint(g,p,g.samples[i-1]??p));
    }
    pending.forEach(draw);
    if(gesture)draw(gesture);
  }
  function cancel(){gesture=undefined;outline.hidden=true;replay();}
  function select(value:Tool){
    cancel();tool=value;
    area.style.cursor=value==="v"?"default":value==="t"?"text":"crosshair";
    flash(tools[value][config?.english?1:0]);
  }
  function configure(data:Extract<PinResponse,{kind:"config"}>){
    const previous=config?.pin;
    config=data;
    const {pin,title,english,dark}=data;
    document.documentElement.lang=english?"en":"zh-CN";
    document.documentElement.classList.toggle("dark",dark);
    for(const [el,zh] of words)el.textContent=english?el.dataset.en!:zh;
    document.title=title;img.alt=title;
    const tabName=label("展开 · ","Expand · ")+title;
    tab.title=tabName+label("　拖动换屏或换边，拖离边缘可悬浮"," · Drag to another display or edge, or away from the edge to float");
    tab.setAttribute("aria-label",tabName);
    if(drag&&(previous?.mode!==pin.mode||previous.collapsed!==pin.collapsed||!pin.collapsed&&pin.passThrough))finishDrag(true);
    tab.hidden=!pin.collapsed;area.hidden=pin.collapsed;
    collapse.dataset.side=side.value=pin.side??defaultPinSide;
    if(!drag?.moving){tab.dataset.side=side.value;tab.classList.remove("floating");}
    collapse.hidden=pin.mode!=="edge";
    collapse.title=label("收起到屏幕边缘","Collapse to screen edge");
    collapse.setAttribute("aria-label",collapse.title);
    grip.hidden=actions.hidden=pin.collapsed||pin.passThrough;
    grip.title=label("拖动小窗，靠近屏幕边缘松开可收起","Drag to move. Release near a screen edge to collapse.");
    const top=pin.mode==="top";
    toggle.setAttribute("aria-pressed",String(top));
    toggle.setAttribute("aria-label",label("悬浮置顶","Always on top"));
    toggle.title=top?label("切换为桌面常驻（Win+D 查看）","Move to desktop (Win+D to show)"):label("切换为悬浮置顶","Keep above other windows");
    close.title=label("取消固定并关闭小窗","Unpin and close this window");
    close.setAttribute("aria-label",close.title);
    screen.hidden=side.hidden=pin.mode!=="edge";
    screen.setAttribute("aria-label",label("显示器","Display"));
    side.setAttribute("aria-label",label("贴边方向","Screen edge"));
    screen.value=pin.display??"";
    area.classList.toggle("clear",pin.transparent);
    mode.value=pin.mode;mode.setAttribute("aria-label",label("固定方式","Pin mode"));
    field.setAttribute("aria-label",label("编辑文字","Edit text"));
    $("fold").hidden=pin.mode!=="edge";
    if(pin.collapsed){
      clearTimeout(geometry);clearTimeout(resize);
      menu.close();keys.close();pending.clear();cancel();
      canvas.width=canvas.height=0;img.removeAttribute("src");URL.revokeObjectURL(url);url="";frame=0;
    }
    else{
      layout();
      if(!drag?.moving)size("resize",previous?.collapsed);
      if(menuAfterExpand){menuAfterExpand=false;openMenu();}
    }
  }
  channel.onmessage=({data}:{data:PinResponse})=>{
    switch(data.kind){
      case "config":configure(data);break;
      case "dragPreview":
        if(drag?.waiting===data.request){
          drag.waiting=undefined;
          if(drag.target===tab){
            tab.classList.toggle("floating",!data.side);
            if(data.side)tab.dataset.side=data.side;
          }else if(data.side)area.dataset.snap=data.side;
          else delete area.dataset.snap;
          if(drag.queued)previewDrag();
        }
        break;
      case "displays":{
        if(!menu.open||config?.pin.mode!=="edge")break;
        screen.replaceChildren(...data.items.map((d,i)=>{
          const number=d.name.match(/\d+$/)?.[0]??String(i+1);
          const name=label("屏幕 ","Display ")+number+(d.primary?label(" · 主屏"," · Main"):"");
          return new Option(name+"  "+d.width+" × "+d.height,d.id);
        }));
        if(config.pin.display)screen.value=config.pin.display;
        screen.disabled=!data.items.length;
        break;
      }
      case "outline":{
        if(gesture?.request!==data.request)break;
        const {x,y,width,height}=data.rect;
        outline.hidden=false;
        Object.assign(outline.style,{left:100*x+"%",top:100*y+"%",width:100*width+"%",height:100*height+"%"});
        break;
      }
      case "frame":{
        if(config?.pin.collapsed||data.frame<frame)break;
        const next=URL.createObjectURL(data.image),old=url;
        url=next;
        img.onload=()=>{
          if(url!==next||img.currentSrc!==next)return;
          frame=data.frame;
          const count=pending.size;
          for(const sequence of pending.keys())if(sequence<=data.drawn)pending.delete(sequence);
          if(pending.size!==count)replay();
        };
        img.src=next;
        URL.revokeObjectURL(old);
        break;
      }
      case "edit":
        field.value=data.text;alert.textContent="";save.disabled=false;
        if(!edit.open)edit.showModal();field.focus();field.setSelectionRange(field.value.length,field.value.length);break;
      case "saved":edit.close();break;
      case "error":
        if(drag)finishDrag(true);
        if(data.rejected!==undefined){pending.delete(data.rejected);replay();flash(data.message);break;}
        if(edit.open){alert.textContent=data.message;save.disabled=false;}else{cancel();flash(data.message);}break;
    }
  };
  const command=(action:"focus"|"fold"|"remove")=>{menu.close();send({action});};
  function openMenu(){
    cancel();
    if(config?.pin.mode==="edge"){
      screen.disabled=true;
      send({action:"displays"});
    }
    menu.showModal();
  }
  actions.onpointerdown=e=>{e.stopPropagation();area.classList.remove("keyboard");};
  actions.addEventListener("focusout",e=>{if(!actions.contains(e.relatedTarget as Node|null))area.classList.remove("keyboard");});
  toggle.onclick=()=>{
    if(config)send({action:"mode",mode:config.pin.mode==="top"?"desk":"top"});
  };
  close.onclick=$("unpin").onclick=()=>command("remove");
  screen.onchange=side.onchange=()=>{
    send({action:"place",side:side.value as PinSide,display:screen.value||config?.pin.display});
  };
  $("back").onclick=()=>command("focus");
  $("fold").onclick=collapse.onclick=()=>command("fold");
  // Keep the grab point stable across DPI changes. Capture on a persistent
  // surface, even as the preview swaps between the small tab and a full window.
  type Pair=[number,number];
  type WindowDrag={target:HTMLElement;id:number;x:number;y:number;grip:Pair;moving:boolean;
    waiting?:number;queued?:Pair;last?:Pair;animation?:number};
  let drag:WindowDrag|undefined,skipClick=false;
  const physical=(e:PointerEvent):Pair=>[Math.round(e.screenX*devicePixelRatio),Math.round(e.screenY*devicePixelRatio)];
  function startDrag(target:HTMLElement,e:PointerEvent){
    if(drag||gesture||!e.isPrimary||!config)return;
    if(target===tab)skipClick=false;
    else{e.preventDefault();area.classList.remove("keyboard");}
    const unit=(value:number)=>Math.max(0,Math.min(1,value));
    drag={target,id:e.pointerId,x:e.screenX,y:e.screenY,moving:false,
      grip:target===tab?[.5,.08]:[unit(e.clientX/innerWidth),unit(e.clientY/innerHeight)]};
    target.setPointerCapture(e.pointerId);
  }
  // At most one preview is in flight. If Windows is still positioning the
  // window, replace queued positions with the most recent pointer location.
  function previewDrag(){
    const d=drag;
    if(!d||d.waiting!==undefined||d.animation!==undefined)return;
    d.animation=requestAnimationFrame(()=>{
      d.animation=undefined;
      if(drag!==d||!d.queued)return;
      d.waiting=++serial;
      send({action:"previewDrag",point:d.queued,grip:d.grip,request:d.waiting});
      d.queued=undefined;
    });
  }
  function moveDrag(e:PointerEvent){
    if(!drag||drag.id!==e.pointerId)return;
    if(!drag.moving){
      if(Math.hypot(e.screenX-drag.x,e.screenY-drag.y)<5)return;
      clearTimeout(geometry);clearTimeout(resize);
      drag.moving=true;drag.target.classList.add("moving");
    }
    // Moving the native window can emit a move event for a stationary cursor.
    const point=physical(e);
    if(drag.last?.[0]===point[0]&&drag.last[1]===point[1])return;
    drag.queued=drag.last=point;previewDrag();
  }
  function finishDrag(cancelled:boolean,event?:PointerEvent){
    const d=drag;
    if(!d||event&&d.id!==event.pointerId)return;
    drag=undefined;
    if(d.animation!==undefined)cancelAnimationFrame(d.animation);
    if(d.target===tab)skipClick=cancelled||d.moving;
    d.target.classList.remove("moving");delete area.dataset.snap;
    if(d.target.hasPointerCapture(d.id))d.target.releasePointerCapture(d.id);
    if(!d.moving)return;
    if(cancelled||!event){
      tab.dataset.side=config?.pin.side??defaultPinSide;tab.classList.remove("floating");
      send({action:"cancelDrag"});
    }else send({action:"dropDrag",point:physical(event),grip:d.grip});
  }
  tab.onpointerdown=e=>{if(e.button===0)startDrag(tab,e);};
  tab.onpointermove=moveDrag;
  tab.onpointerup=e=>finishDrag(false,e);
  tab.onpointercancel=tab.onlostpointercapture=e=>finishDrag(true,e);
  tab.onclick=e=>{if(!drag&&(e.detail===0||!skipClick))command("fold");};
  mode.onchange=()=>{menu.close();send({action:"mode",mode:mode.value as PinMode});};
  $("help").onclick=()=>{menu.close();keys.showModal();};
  $("dismiss").onclick=()=>keys.close();
  menu.onclick=e=>{if(e.target===menu)menu.close();};
  $("cancel").onclick=()=>{edit.close();send({action:"cancel"});};
  edit.oncancel=()=>send({action:"cancel"});
  save.onclick=()=>{save.disabled=true;send({action:"save",text:field.value});};
  window.addEventListener("pin-close",()=>{if(!edit.open)command("remove");else field.focus();});
  window.addEventListener("pin-geometry",()=>{
    clearTimeout(geometry);
    if(drag?.moving||config?.pin.mode==="edge")return;
    geometry=window.setTimeout(()=>send({action:"geometry"}),400);
  });
  window.onresize=()=>{
    clearTimeout(resize);
    if(config?.pin.collapsed)return;
    layout();
    if(drag?.moving)return;
    cancel();
    resize=window.setTimeout(()=>size("resize"),90);
  };
  window.oncontextmenu=e=>{
    if(edit.open)return;
    e.preventDefault();
    if(drag){finishDrag(true);return;}
    if(!tab.hidden){menuAfterExpand=true;command("fold");return;}
    if(!menu.open&&!keys.open)openMenu();
  };
  function canvasShortcut(e:KeyboardEvent,key:string){
    if(key==="tab"&&!actions.hidden){
      area.classList.add("keyboard");
      if(!actions.contains(document.activeElement)){
        e.preventDefault();(e.shiftKey?close:collapse.hidden?toggle:collapse).focus();
      }
      return;
    }
    if(e.ctrlKey&&(key==="z"||key==="y")){e.preventDefault();cancel();send({action:key==="y"||e.shiftKey?"redo":"undo"});return;}
    if(e.altKey||e.metaKey||e.ctrlKey)return;
    if(key==="escape"){
      if(tool==="v"&&!gesture&&config?.pin.mode==="edge")command("fold");else select("v");
    }else if(key==="?"||key==="f1"){e.preventDefault();keys.showModal();}
    else if(Object.hasOwn(tools,key)){e.preventDefault();select(key as Tool);}
  }
  window.onkeydown=e=>{
    if(e.isComposing||e.keyCode===229)return;
    if(edit.open){
      if(e.ctrlKey&&e.key==="Enter"){e.preventDefault();save.click();}
      return;
    }
    if(menu.open||keys.open)return;
    const key=e.key.toLowerCase();
    if(drag){
      if(key==="escape"||key===" "||key==="enter")e.preventDefault();
      if(key==="escape")finishDrag(true);
      return;
    }
    if(key==="f4"&&!e.altKey){e.preventDefault();command("focus");return;}
    if(tab.hidden)canvasShortcut(e,key);
  };
  function sample(e:MouseEvent,box:DOMRect):PinSample{
    const unit=(n:number)=>Math.min(1,Math.max(0,n));
    return {x:unit((e.clientX-box.left)/box.width),y:unit((e.clientY-box.top)/box.height),
      pressure:e instanceof PointerEvent?e.pressure:.5,time:e.timeStamp};
  }
  function begin(e:PointerEvent){
    if(gesture||drag||!config||config.pin.passThrough)return;
    if(e.button===1||e.button===0&&(e.altKey||e.target===grip))return startDrag(area,e);
    if(!frame||e.button!==0||e.target!==sheet)return;
    sheet.focus({preventScroll:true});
    const box=sheet.getBoundingClientRect(),device=e.pointerType==="pen"?"pen":e.pointerType==="touch"?"touch":"mouse";
    if(tool==="t"){send({action:"note",point:sample(e,box),frame});select("v");return;}
    if(tool!=="v"&&pending.size>=64){flash(label("正在同步，请稍候。","Syncing, please wait."));return;}
    gesture={id:e.pointerId,tool,frame,box,device,samples:[]};
    sheet.setPointerCapture(e.pointerId);
    if(tool!=="v"){
      const ratio=Math.min(2,devicePixelRatio,1500/Math.max(box.width,box.height));
      const w=Math.max(1,Math.ceil(box.width*ratio)),h=Math.max(1,Math.ceil(box.height*ratio));
      if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;replay();}
    }
    record(e,gesture);
  }
  function record(e:PointerEvent,g:Gesture){
    const p=sample(e,g.box),samples=g.samples,prev=samples.at(-1)??p;
    if(samples.length>=16384){cancel();flash(label("这笔太长，请分几笔写。","Stroke too long."));return;}
    if(g.tool==="v"||g.tool==="l"||g.tool==="r")samples.splice(1);
    samples.push(p);
    if(g.tool==="v"){
      const point=samples[0],dx=(p.x-point.x)*g.box.width,dy=(p.y-point.y)*g.box.height;
      if(!g.request&&Math.hypot(dx,dy)>3){
        g.request=++serial;
        send({action:"locate",point,frame:g.frame,request:g.request});
      }
      if(g.request)outline.style.transform="translate("+dx+"px,"+dy+"px)";
      return;
    }
    if(g.tool==="l"||g.tool==="r")replay();
    else paint(g,p,prev);
  }
  function paint(g:Gesture,p:PinSample,prev:PinSample){
    const w=canvas.width,h=canvas.height,first=g.samples[0],pen=g.tool==="p",eraser=g.tool==="e";
    context.lineCap="round";
    context.strokeStyle=eraser?"#ff713d88":pen?config!.color:"#6a889f";
    context.lineWidth=eraser?14*w/g.box.width:pen?Math.max(.7,config!.baseWidth*w/config!.pin.region.width*(.2+1.6*(p.pressure||.5))):1.5;
    context.beginPath();
    if(pen||eraser){context.moveTo(prev.x*w,prev.y*h);context.lineTo(p.x*w+.001,p.y*h);}
    else{
      if(p===first)return;
      if(g.tool==="r")context.rect(first.x*w,first.y*h,(p.x-first.x)*w,(p.y-first.y)*h);
      else{context.moveTo(first.x*w,first.y*h);context.lineTo(p.x*w,p.y*h);}
    }
    context.stroke();
  }
  area.onpointerdown=begin;
  area.onpointermove=e=>{
    if(drag)return moveDrag(e);
    if(!gesture||gesture.id!==e.pointerId)return;
    const batch=e.getCoalescedEvents?.();
    for(const event of batch?.length?batch:[e])if(gesture)record(event,gesture);
  };
  area.onpointerup=e=>{
    if(drag)return finishDrag(false,e);
    const g=gesture;if(!g||g.id!==e.pointerId)return;
    if(g.tool!=="p"||g.samples.length===1)record(e,g);
    if(!gesture)return;
    gesture=undefined;outline.hidden=true;
    const {samples,box,device}=g,point=samples[0],to=samples.at(-1)!;
    if(g.tool==="v"){
      if(Math.hypot((point.x-to.x)*box.width,(point.y-to.y)*box.height)>3)send({action:"move",point,to,frame:g.frame});
      else send({action:"tap",point,frame:g.frame});
    }else{
      pending.set(++serial,g);
      send({action:"draw",sequence:serial,tool:g.tool==="p"?"ink":g.tool==="e"?"erase":g.tool==="r"?"rect":"line",samples,device});
    }
  };
  area.ondblclick=e=>{if(!drag&&!e.altKey&&frame&&tool==="v"&&e.target===sheet)send({action:"edit",point:sample(e,sheet.getBoundingClientRect()),frame});};
  area.onpointercancel=area.onlostpointercapture=e=>{
    if(drag)finishDrag(true,e);
    if(gesture?.id===e.pointerId)cancel();
  };
  window.onblur=()=>{finishDrag(true);area.classList.remove("keyboard");if(gesture)cancel();};
  window.addEventListener("pagehide",()=>{finishDrag(true);channel.close();URL.revokeObjectURL(url);},{once:true});
  size("ready");
}

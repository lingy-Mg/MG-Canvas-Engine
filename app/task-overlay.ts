import {boxBounds,screenToWorld,worldToLocal,worldToScreen,localToWorld,type Box,type Point} from "../core/geometry.ts";
import type {BoardObject,MindMap} from "../core/document.ts";
import {flowKey,memberOf,taskHost,taskValue,type TaskPoint} from "../core/task-links.ts";
import {calendarTaskBox} from "../scene/calendar-layout.ts";
import {calendarCell,calendarHit} from "../features/calendar.ts";
import {chartLayout,ganttFrame} from "../features/gantt-geometry.ts";
import {layoutMap,topicAt,topicBox} from "../features/mindmap-layout.ts";
import {linkedPoints,type Destination} from "../features/task-linking.ts";
import type {EditorSession} from "../session/editor.ts";
import {taskPick} from "./task-pick.ts";
import {button,chain,element,taskInspector} from "./task-inspector.ts";

type Target={to:Destination;box:Box;hint:string};
type Drag={ref:TaskPoint;id:number;start:Point;only:boolean;moved:boolean;generation:symbol};

/** Screen layer for link handles and gesture hints. The canvas retains normal selection and move behavior. */
export function taskOverlay(editor:EditorSession,viewport:HTMLElement,canvas:HTMLCanvasElement,signal:AbortSignal,
  inform:(text:string,bad?:boolean)=>void,focus:(p:TaskPoint)=>void,redraw:()=>void,displayMap:(map:MindMap)=>MindMap){
  const layer=element("div","tl-layer");
  const pick=taskPick(editor,layer,canvas,signal,rect,redraw,displayMap);
  const inspector=taskInspector(editor,viewport,signal,inform,focus,pick.start);
  inspector.dialog.addEventListener("close",()=>{
    if(!inspector.dialog.open&&document.activeElement?.closest(".tl-layer"))canvas.focus({preventScroll:true});
  },{signal});
  const handles=element("div","tl-handles"),glow=element("div","tl-glow"),hint=element("div","tl-hint");
  const ns="http://www.w3.org/2000/svg",wires=document.createElementNS(ns,"svg");
  const tag=element("div","tl-tag");
  layer.append(wires,handles,glow,hint,tag);viewport.append(layer);glow.hidden=hint.hidden=tag.hidden=true;
  const badges=new Map<string,HTMLDivElement>();
  const badgeSources=new WeakMap<HTMLDivElement,BoardObject>();
  const maps=new WeakMap<MindMap,{rows:ReturnType<typeof layoutMap>;boxes:{ref:TaskPoint;box:Box}[]}>();
  let pan={x:0,y:0};
  let drag:Drag|undefined,hover:TaskPoint|undefined,lastDoc:typeof editor.doc|undefined;
  let charts:string[]=[],hasCalendar=false,linked:string[]=[],holding=false;
  const locked=(id:string)=>editor.isLocked(id)||editor.isHidden(id)||!!editor.groupAt(id);
  function refresh(){
    if(lastDoc===editor.doc)return;
    lastDoc=editor.doc;charts=[];linked=[];hasCalendar=false;
    for(const id of editor.doc.order){
      const o=editor.doc.objects[id];
      if(o.kind==="calendar")hasCalendar=true;
      if(o.kind==="calendar"||o.kind==="gantt")charts.push(id);
      if(o.taskLinks)linked.push(id);
    }
  }
  function rect(ref:TaskPoint){
    const o=editor.doc.objects[ref.id];
    if(!o||editor.isHidden(o.id))return;
    if(o.kind==="shape")return o;
    if(o.kind==="mindmap")return topicBox(displayMap(o),ref.key)?.box;
    if(o.kind==="calendar"){
      const day=memberOf(o,ref.key)?.date;
      return day?calendarTaskBox(o,ref.key,editor.camera.zoom)??calendarCell(o,day):undefined;
    }
    if(o.kind==="gantt"){
      const {plan,sx,sy}=chartLayout(o),row=plan.byId.get(ref.key);
      if(row)return {at:localToWorld({x:0,y:(ganttFrame.top+(row.number-1)*ganttFrame.row)*sy},o),
        width:ganttFrame.left*sx,height:ganttFrame.row*sy,rotation:o.rotation};
    }
  }
  function screen(box:Box){
    const {min,max}=boxBounds(box),a=worldToScreen(min,editor.camera),b=worldToScreen(max,editor.camera);
    return {x:a.x,y:a.y,w:b.x-a.x,h:b.y-a.y};
  }
  function line(from:Point,to:Point,mid=(from.x+to.x)/2){
    const path=document.createElementNS(ns,"path");
    path.setAttribute("d","M"+from.x+" "+from.y+" C"+mid+" "+from.y+" "+mid+" "+to.y+" "+to.x+" "+to.y);
    wires.append(path);
  }
  function trace(ref?:TaskPoint){
    hover=ref;wires.replaceChildren();tag.hidden=true;
    if(!ref||!editor.doc.objects[ref.id])return;
    const box=rect(ref);if(!box)return;
    const peers=linkedPoints(editor.doc,ref);
    if(!peers.length)return;
    const a=screen(box);
    tag.hidden=false;
    tag.replaceChildren(chain(),element("strong","",taskValue(editor.doc.objects[ref.id],ref.key)?.text),element("span","",peers.length+" 处同步"));
    for(const p of peers){
      const dest=rect(p);if(!dest)continue;
      const b=screen(dest);
      if(p.id!==ref.id){
        const right=a.x+a.w/2<b.x+b.w/2;
        const from={x:a.x+(right?a.w+3:-3),y:a.y+a.h/2},to={x:b.x+(right?-3:b.w+3),y:b.y+b.h/2};
        if(Math.abs(to.x-from.x)<92&&Math.abs(to.y-from.y)>90){
          from.x=a.x+a.w+3;to.x=b.x+b.w+3;
          line(from,to,Math.max(from.x,to.x)+108);
        }else line(from,to);
        const dot=document.createElementNS(ns,"circle");
        dot.setAttribute("cx",String(to.x));dot.setAttribute("cy",String(to.y));dot.setAttribute("r","4");wires.append(dot);
      }
      const outline=document.createElementNS(ns,"rect");
      for(const [k,v] of Object.entries({x:b.x-3,y:b.y-3,width:b.w+6,height:b.h+6,rx:8}))outline.setAttribute(k,String(v));
      wires.prepend(outline);
    }
  }
  function badge(ref:TaskPoint,chart:boolean){
    const div=element("div","tl-badge"),check=button("",()=>{
      inspector.toggle(ref);
      canvas.focus({preventScroll:true});
    },"tl-tick");
    const link=button("",()=>inspector.overview(ref),"tl-link");
    link.prepend(chain());link.title="点击管理绑定，或拖到日历、甘特图、脑图主题与流程节点";
    div.dataset.key=ref.key;div.dataset.object=ref.id;
    if(!chart)div.append(check);
    div.append(link);
    div.onpointerenter=()=>{if(!drag)trace(ref);};
    div.onpointerleave=()=>{if(!drag)trace();};
    link.onpointerdown=event=>{
      if(event.button!==0||editor.busy)return;
      event.stopPropagation();event.preventDefault();
      const b=canvas.getBoundingClientRect();
      arm(event,{x:event.clientX-b.x,y:event.clientY-b.y},ref,true);
      canvas.setPointerCapture(event.pointerId);
    };
    handles.append(div);return div;
  }
  function position(selected:TaskPoint|undefined,hide:boolean){
    if(pick.active){pick.update();return;}
    if(editor.doc.schemaVersion<11&&!selected&&!badges.size)return;
    refresh();
    const hidden=hide||!!drag?.moved;
    if(handles.hidden!==hidden)handles.hidden=hidden;
    if(hidden)return;
    // A board containing only timers and shapes also has a recent schema.
    // Do not force a canvas layout read on each pan if it has no task badges.
    const chosen=editor.selectedIds.length===1?editor.doc.objects[editor.selection??""]:undefined;
    if(!selected&&!badges.size&&!linked.length&&!hover&&chosen?.kind!=="gantt")return;
    const keep=new Set<string>(),w=canvas.clientWidth,h=canvas.clientHeight;
    // Move the overlay in one operation during a pan, keeping coordinates near the viewport.
    const {offset}=editor.camera;
    if(!badges.size||Math.abs(offset.x-pan.x)>4096||Math.abs(offset.y-pan.y)>4096)pan=offset;
    const dx=Math.round(offset.x-pan.x),dy=Math.round(offset.y-pan.y);
    handles.style.transform="translate("+dx+"px,"+dy+"px)";
    function place(ref:TaskPoint,known?:Box){
      const o=editor.doc.objects[ref.id],chart=o.kind==="gantt";
      const key=ref.id+"/"+ref.key;
      if(keep.has(key)||locked(ref.id))return;
      const box=known??rect(ref);if(!box)return;
      const b=screen(box),leaf=o.kind==="mindmap"&&!o.topics[ref.key].childIds.length;
      const left=o.kind==="mindmap"&&box.at.x<o.origin.x;
      const x=chart?b.x-14:leaf?(left?b.x-36:b.x+b.w+36):b.x+b.w-14;
      const y=chart||leaf?b.y+b.h/2:o.kind==="mindmap"?b.y-9:b.y;
      if(x<0||x>w||y<0||y>h||b.h<18)return;
      const div=badges.get(key)??badge(ref,chart);
      if(badgeSources.get(div)!==o){
        const linked=!!memberOf(o,ref.key)?.group,value=taskValue(o,ref.key);
        if(!value){div.remove();return;}
        badgeSources.set(div,o);
        div.classList.toggle("is-linked",linked);
        div.classList.toggle("is-row",chart);
        const link=div.lastElementChild as HTMLButtonElement;
        link.setAttribute("aria-label","绑定任务 · "+value.text);
        if(!chart){
          const toggle=div.firstElementChild as HTMLButtonElement;
          toggle.hidden=!memberOf(o,ref.key);
          toggle.textContent=value.progress===100?"✓":value.progress?value.progress+"%":"";
          toggle.title=value.progress===100?"重新打开":"标记完成";
          toggle.setAttribute("aria-label",toggle.title+" · "+value.text);
          toggle.setAttribute("aria-pressed",String(value.progress===100));
        }
      }
      badges.set(key,div);keep.add(key);
      div.style.transform="translate("+Math.round(x-offset.x+pan.x)+"px,"+Math.round(y-offset.y+pan.y)+"px) translate(-50%,-50%)";
    }
    function rows(id:string,all:boolean){
      const o=editor.doc.objects[id];
      if(o.kind!=="gantt"||locked(id))return;
      const {sy}=chartLayout(o),{top,row}=ganttFrame;
      const step=row*sy*editor.camera.zoom;
      if(!o.rotation&&step<18)return;
      const start=worldToScreen(o.at,editor.camera).y+top*sy*editor.camera.zoom;
      const first=o.rotation?0:Math.max(0,Math.floor(-start/step)),last=o.rotation?o.tasks.length:Math.min(o.tasks.length,Math.ceil((h-start)/step));
      for(let i=first;i<last;i++){
        const key=o.tasks[i].id;
        if(all||memberOf(o,key))place({id,key});
      }
    }
    if(editor.doc.schemaVersion>=13&&editor.camera.zoom>=.38)for(const id of linked){
      const o=editor.doc.objects[id];
      if(o.kind==="gantt"){if(o!==chosen)rows(id,false);}
      else if(o.kind==="mindmap"){
        if(locked(id))continue;
        const map=displayMap(o),rows=layoutMap(map);
        let cache=maps.get(map);
        if(cache?.rows!==rows){
          cache={rows,boxes:[]};
          for(const {key} of o.taskLinks!){
            const box=topicBox(map,key,rows)?.box;
            if(box)cache.boxes.push({ref:{id,key},box});
          }
          maps.set(map,cache);
        }
        const min=screenToWorld({x:-80,y:-40},editor.camera),max=screenToWorld({x:w+80,y:h+40},editor.camera);
        for(const {ref,box} of cache.boxes){
          if(!box.rotation&&(box.at.x>max.x||box.at.y>max.y||box.at.x+box.width<min.x||box.at.y+box.height<min.y))continue;
          place(ref,box);
        }
      }else if(o.kind!=="calendar")for(const {key} of o.taskLinks!)place({id,key});
    }
    if(selected)place(selected);
    if(chosen?.kind==="gantt")rows(chosen.id,true);
    for(const [key,b] of badges)if(!keep.has(key)){b.remove();badges.delete(key);}
    if(hover&&!drag)trace(hover);
  }
  function arm(e:PointerEvent,start:Point,ref:TaskPoint,only=false){
    if(!only&&editor.doc.schemaVersion<11)return;
    refresh();
    if(locked(ref.id)||!taskHost(editor.doc.objects[ref.id])||!only&&!charts.length)return;
    if(e.pointerType==="touch"&&!only&&editor.selection!==ref.id)return;
    drag={ref,id:e.pointerId,start,only,moved:false,generation:editor.generation};
  }
  function destination(d:Drag,p:Point):Target|undefined{
    const point=screenToWorld(p,editor.camera);
    const ids=d.only?editor.doc.order:charts;
    for(let i=ids.length-1;i>=0;i--){
      const id=ids[i],o=editor.doc.objects[id];
      if(id===d.ref.id||!o||!taskHost(o)||locked(id))continue;
      if(o.kind==="calendar"){
        const day=calendarHit(o,point)?.day;
        if(day)return {box:calendarCell(o,day)!,to:{kind:"calendar",id,day},hint:day+"  ·  "+(linkedPoints(editor.doc,d.ref).some(p=>p.id===id)?"改期":"添加绑定日程")};
      }else if(o.kind==="gantt"){
        const {x,y}=worldToLocal(point,o);
        if(x<0||y<0||x>o.width||y>o.height)continue;
        const {sy}=chartLayout(o),{row,top}=ganttFrame,t=o.tasks[Math.floor((y/sy-top)/row)];
        if(t)return {to:{kind:"existing",id,key:t.id,keep:"source"},box:{...rect({id,key:t.id})!,width:o.width},hint:"绑定到「"+t.text+"」"};
        return {to:{kind:"gantt",id},box:{at:localToWorld({x:0,y:o.height-44*sy},o),width:o.width,height:44*sy,rotation:o.rotation},hint:"新增甘特任务并绑定"};
      }else if(o.kind==="mindmap"){
        const t=topicAt(displayMap(o),point);if(t)return {to:{kind:"existing",id,key:t.topicId,keep:"source"},box:t.box,hint:"绑定脑图主题"};
      }else if(o.kind==="shape"){
        const {x,y}=worldToLocal(point,o);
        if(x>=0&&y>=0&&x<=o.width&&y<=o.height)return {to:{kind:"existing",id,key:flowKey,keep:"source"},box:o,hint:"绑定流程节点"};
      }
    }
  }
  function move(e:PointerEvent,p:Point,restore:(start:Point)=>void){
    const d=drag;
    if(!d||d.id!==e.pointerId)return false;
    d.moved||=Math.hypot(p.x-d.start.x,p.y-d.start.y)>=(e.pointerType==="touch"?8:4);
    if(!d.moved)return d.only;
    tag.hidden=true;
    const t=destination(d,p);
    // Clear the temporary object move when the gesture becomes a task drop.
    if(!d.only&&t&&!holding)restore(d.start);
    holding=!!t;
    handles.hidden=true;hint.hidden=!t&&!d.only;glow.hidden=!t;
    wires.replaceChildren();
    if(t||d.only){
      line(d.start,p);hint.textContent=t?.hint??(hasCalendar?"拖到日历日期或其他任务":"拖到另一项任务");
      hint.style.left=Math.max(8,Math.min(canvas.clientWidth-245,p.x-88))+"px";
      hint.style.top=(p.y<62?p.y+26:p.y-54)+"px";
      if(t){
        const b=screen(t.box);
        Object.assign(glow.style,{left:b.x+"px",top:b.y+"px",width:b.w+"px",height:b.h+"px"});
      }
    }
    return d.only||holding;
  }
  function cancel(){
    holding=false;drag=undefined;hint.hidden=glow.hidden=true;handles.hidden=false;trace();
  }
  function calendarHover(ref?:TaskPoint){
    if(!drag&&(ref?.id!==hover?.id||ref?.key!==hover?.key))trace(ref);
  }
  function release(e:PointerEvent,p:Point,abort:()=>void){
    const d=drag;
    if(!d||d.id!==e.pointerId)return false;
    const over=document.elementFromPoint(e.clientX,e.clientY)===canvas;
    const drop=over&&d.moved&&d.generation===editor.generation?destination(d,p):undefined;
    cancel();
    if(!drop&&!d.only)return false;
    abort();
    if(d.generation!==editor.generation||!editor.doc.objects[d.ref.id])return true;
    if(!drop){
      if(!d.moved)inspector.overview(d.ref);
    }else if(drop.to.kind==="existing")inspector.compare(d.ref,drop.to);
    else inspector.connect(d.ref,drop.to);
    return true;
  }
  const reset=()=>{
    pick.cancel();cancel();inspector.dialog.close();
    handles.replaceChildren();badges.clear();lastDoc=undefined;
  };
  window.addEventListener("blur",cancel,{signal});
  window.addEventListener("keydown",e=>{if(e.key==="Escape"&&drag)cancel();},{signal,capture:true});
  signal.addEventListener("abort",()=>layer.remove(),{once:true});
  return {inspector,position,arm,move,release,cancel,reset,rect,calendarHover,pick,get dragging(){return !!drag;}};
}

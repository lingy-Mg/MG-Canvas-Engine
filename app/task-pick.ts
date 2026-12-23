import type {MindMap} from "../core/document.ts";
import {boxBounds,screenToWorld,worldToScreen,worldToLocal,type Point,type Box} from "../core/geometry.ts";
import {flowKey,taskHost,taskValue,type TaskPoint} from "../core/task-links.ts";
import {chartLayout,ganttFrame} from "../features/gantt-geometry.ts";
import {topicAt,topicBox} from "../features/mindmap-layout.ts";
import {revealTopicPath} from "../features/mindmap.ts";
import {taskTrail} from "../features/task-finder.ts";
import {calendarHit} from "../features/calendar.ts";
import {calendarDayView} from "../scene/calendar-layout.ts";
import type {EditorSession} from "../session/editor.ts";
import {button,element,chain} from "./task-inspector.ts";

export type PickRequest={
  source:string;
  preview?:TaskPoint;
  available:(target:TaskPoint)=>boolean;
  choose:(target:TaskPoint)=>void;
  back:()=>void;
};

/** Temporary canvas targeting. The user's selection, collapsed branches and undo stack stay untouched. */
export function taskPick(editor:EditorSession,layer:HTMLElement,canvas:HTMLCanvasElement,signal:AbortSignal,
  rect:(ref:TaskPoint)=>Box|undefined,refresh:()=>void,displayMap:(map:MindMap)=>MindMap){
  const tray=element("div","tl-pick"),caption=element("span"),frame=element("div","tl-pick-frame");
  const heading=element("strong"),sub=element("small");
  const accept=button("选择此项",()=>finish("choose"),"tl-pick-use");
  caption.append(heading,sub);
  tray.append(chain(),caption,accept,button("返回搜索",()=>finish("back")),button("取消",()=>finish("cancel")));
  layer.append(frame,tray);frame.hidden=tray.hidden=true;
  let request:PickRequest|undefined,revealed:MindMap|undefined,hover:TaskPoint|undefined;
  let saved=editor.camera,doc=editor.doc,press:{start:Point;id:number}|undefined;
  const pointers=new Set<number>();
  const point=(e:PointerEvent)=>{
    const b=canvas.getBoundingClientRect();
    return {x:e.clientX-b.left,y:e.clientY-b.top};
  };
  function present(){
    if(!request)return;
    const o=hover&&doc.objects[hover.id];
    const b=hover&&(o?.kind==="mindmap"?topicBox(revealed?.id===o.id?revealed:displayMap(o),hover.key)?.box:rect(hover));
    frame.hidden=!b;
    if(b){
      const {min,max}=boxBounds(b),a=worldToScreen(min,editor.camera),c=worldToScreen(max,editor.camera);
      Object.assign(frame.style,{left:a.x-4+"px",top:a.y-4+"px",width:c.x-a.x+8+"px",height:c.y-a.y+8+"px"});
    }
  }
  function highlight(ref?:TaskPoint){
    if(!request)return;
    hover=ref;
    const o=ref&&doc.objects[ref.id],v=o&&ref&&taskValue(o,ref.key);
    heading.textContent=v?.text||"为「"+request.source+"」点选任务";
    sub.textContent=o?.kind==="mindmap"&&ref?taskTrail(o,ref.key)||"中心主题":
      v?"点击选用，或继续浏览":"点节点或任务行 · 拖动画布平移 · 滚轮缩放";
    sub.title=sub.textContent;
    accept.hidden=!request.preview||!ref;present();
  }
  function at(p:Point){
    const q=screenToWorld(p,editor.camera);
    for(let i=doc.order.length-1;i>=0;i--){
      const id=doc.order[i],o=doc.objects[id];
      if(revealed&&id!==revealed.id||!taskHost(o)||editor.isHidden(id))continue;
      let key:string|undefined;
      if(o.kind==="mindmap")key=topicAt(revealed?.id===id?revealed:displayMap(o),q)?.topicId;
      else if(o.kind==="calendar"){
        const day=calendarHit(o,q)?.day;
        if(day){const hit=calendarDayView(o,day,q,editor.camera.zoom);if(typeof hit==="object"&&hit)key=hit.key;}
      }else if(o.kind==="gantt"||o.kind==="shape"){
        const {x,y}=worldToLocal(q,o);
        if(x<0||x>o.width||y<0||y>o.height)continue;
        key=o.kind==="shape"?flowKey:o.tasks[Math.floor((y/chartLayout(o).sy-ganttFrame.top)/ganttFrame.row)]?.id;
      }
      if(key)return request?.available({id,key})?{id,key}:undefined;
    }
  }
  function start(input:PickRequest){
    if(request)finish("cancel");
    request=input;saved=editor.camera;doc=editor.doc;tray.hidden=false;
    layer.classList.add("is-picking");canvas.focus({preventScroll:true});
    if(input.preview){
      const {id,key}=input.preview,o=doc.objects[id];
      if(o.kind==="mindmap")revealed=revealTopicPath(o,key);
      const b=revealed?topicBox(revealed,key)?.box:rect(input.preview);
      if(b){
        const {min,max}=boxBounds(b);
        const zoom=Math.max(.3,Math.min(1.4,Math.max(1,saved.zoom),(canvas.clientWidth-80)/Math.max(1,max.x-min.x)));
        editor.setCamera({zoom,offset:{x:(canvas.clientWidth-(min.x+max.x)*zoom)/2,y:(canvas.clientHeight-(min.y+max.y)*zoom)/2}});
      }
    }
    highlight(input.preview);refresh();
  }
  function finish(mode:"choose"|"back"|"cancel"){
    const prev=request,ref=hover;
    if(!prev)return;
    request=undefined;revealed=undefined;hover=undefined;press=undefined;
    for(const id of pointers)editor.pointerCancelled(id);
    pointers.clear();tray.hidden=frame.hidden=true;layer.classList.remove("is-picking");
    if(editor.doc!==doc){refresh();return;}
    editor.setCamera(saved);refresh();canvas.focus({preventScroll:true});
    if(mode==="back")prev.back();
    if(mode==="choose"&&ref)prev.choose(ref);
  }
  const options={capture:true,signal};
  canvas.addEventListener("pointerdown",e=>{
    if(!request)return;
    if(e.button!==0){e.stopImmediatePropagation();e.preventDefault();return;}
    e.stopImmediatePropagation();e.preventDefault();
    canvas.focus({preventScroll:true});canvas.setPointerCapture(e.pointerId);
    const start=point(e);
    press=pointers.size?undefined:{id:e.pointerId,start};pointers.add(e.pointerId);
    editor.down(e.pointerId,e.pointerType,start,undefined,true);
  },options);
  canvas.addEventListener("pointermove",e=>{
    if(!request)return;
    const p=point(e);
    if(pointers.has(e.pointerId)){
      e.stopImmediatePropagation();
      if(press&&Math.hypot(p.x-press.start.x,p.y-press.start.y)>5)press=undefined;
      if(!press)editor.move(e.pointerId,p);
      return;
    }
    if(e.buttons)return;
    e.stopImmediatePropagation();
    if(request.preview)return;
    const hit=at(p);
    if(hit?.id!==hover?.id||hit?.key!==hover?.key)highlight(hit);
  },options);
  canvas.addEventListener("pointerup",e=>{
    if(!request)return;
    if(!pointers.delete(e.pointerId)){e.stopImmediatePropagation();return;}
    e.stopImmediatePropagation();
    const p=point(e),tap=press?.id===e.pointerId&&Math.hypot(p.x-press.start.x,p.y-press.start.y)<=5;
    editor.up(e.pointerId,p);press=undefined;
    if(tap){
      const target=at(p);
      if(target){highlight(target);finish("choose");}
      else if(!request.preview)highlight();
    }
  },options);
  canvas.addEventListener("pointercancel",e=>{pointers.delete(e.pointerId);press=undefined;},options);
  canvas.addEventListener("dblclick",e=>{if(request)e.stopImmediatePropagation();},options);
  window.addEventListener("pointerdown",e=>{
    if(request&&e.target!==canvas&&!tray.contains(e.target as Node))finish("cancel");
  },options);
  window.addEventListener("keydown",e=>{
    if(!request||tray.contains(e.target as Node)&&e.key!=="Escape")return;
    if(e.key==="Escape"||e.key==="Enter"&&hover){
      e.preventDefault();e.stopImmediatePropagation();finish(e.key==="Escape"?"cancel":"choose");
    }
  },options);
  return {start,cancel:()=>finish("cancel"),get revealed(){return revealed;},get active(){return !!request;},
    update(){if(request&&editor.doc!==doc)finish("cancel");else present();}};
}

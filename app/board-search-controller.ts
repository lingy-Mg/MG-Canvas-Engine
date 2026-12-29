import type {MindMap} from "../core/document.ts";
import {selectionGroupOf} from "../core/flow-groups.ts";
import {panBy,type Camera,type Point,type Rect} from "../core/geometry.ts";
import {revealTopicPath} from "../features/mindmap.ts";
import type {SearchHit} from "../features/board-search.ts";
import type {DrawGroup} from "../scene/board.ts";
import type {EditorSession} from "../session/editor.ts";
import {searchArea,searchCamera,type SearchArea} from "./board-search-camera.ts";
import {searchMarks} from "./board-search-marks.ts";
import {isCanvasNavigation} from "./canvas-navigation.ts";
import {boardSearchTarget} from "./board-search-target.ts";
import type {CanvasControl} from "./canvas-fit.ts";
import type {BoardSearchView} from "./react/BoardSearch.tsx";
import type {WorkspaceUI} from "./react/workspace-ui.ts";

type Host={
  editor:EditorSession;ui:WorkspaceUI;viewport:HTMLElement;canvas:HTMLCanvasElement;signal:AbortSignal;
  ready:()=>boolean;prepare:()=>void;cancelZoom:()=>void;invalidate:()=>void;
  area:()=>SearchArea;bars:()=>readonly CanvasControl[];local:(event:PointerEvent)=>Point;
  updateScene:()=>void;group:(id:string)=>DrawGroup|undefined;visible:(bounds?:Rect)=>Iterable<DrawGroup>;displayed:()=>MindMap|undefined;
  hit:(point:Point,touch:boolean)=>string|undefined;
  mask:()=>ReadonlySet<string>|undefined;bookmark:()=>()=>void;select:(hit?:SearchHit)=>void;
};

function snapshot(e:EditorSession,mask:ReadonlySet<string>|undefined){
  const {generation,doc,editingGroup,lockRevision,visibilityRevision,readOnly}=e;
  return {generation,doc,editingGroup,mask,valid:(now:ReadonlySet<string>|undefined)=>
    e.generation===generation&&e.doc===doc&&e.editingGroup===editingGroup&&mask===now&&
    e.lockRevision===lockRevision&&e.visibilityRevision===visibilityRevision&&e.readOnly===readOnly};
}

export function boardSearch(host:Host){
  const {editor:e,ui,viewport,canvas,signal}=host;
  const layer=document.createElement("canvas");
  layer.className="board-search-marks";
  layer.setAttribute("aria-hidden","true");
  layer.style.cssText="position:absolute;inset:0;width:100%;height:100%;touch-action:none;z-index:3;cursor:grab";
  const marks=searchMarks(layer);
  function bookmark(){
    const camera=e.camera,w=viewport.clientWidth,h=viewport.clientHeight;
    const focus=document.activeElement;
    return {
      restore:host.bookmark(),
      focus:()=>((focus instanceof HTMLElement&&focus.isConnected&&focus!==document.body)?focus:canvas).focus({preventScroll:true}),
      camera:()=>viewport.clientWidth===w&&viewport.clientHeight===h?camera:
        panBy(camera,{x:(viewport.clientWidth-w)/2,y:(viewport.clientHeight-h)/2}),
    };
  }
  type Origin=ReturnType<typeof bookmark>;
  type Session={origin:Origin;state:ReturnType<typeof snapshot>};
  let session:Session|undefined;
  let returning:(Session&{camera:Camera;ids:readonly string[];topics:EditorSession["selectedTopics"];tool:EditorSession["tool"]})|undefined;
  let current:SearchHit|undefined,revealed:MindMap|undefined,room:SearchArea|undefined,request=0,feedback=0;
  let observed:Element|undefined;
  const observer=new ResizeObserver(()=>scheduleLocate());
  const alive=(s:Session)=>!signal.aborted&&s.state.valid(host.mask());
  function target(hit:SearchHit){
    return boardSearchTarget(hit,e.doc,host.group(hit.id),e.camera.zoom,revealed??host.displayed());
  }
  function resolve(hit:SearchHit){
    host.updateScene();return target(hit);
  }
  function area(){
    const bounds=host.area();
    return searchArea(bounds,host.bars().filter(bar=>bar.edge==="top"||bounds.right-bounds.left>760));
  }
  function locate(){
    const entry=current;
    if(!entry||!aliveSession())return;
    const panel=viewport.querySelector(session?"#board-search":"#board-search-return");
    const rect=panel?.getBoundingClientRect(),port=viewport.getBoundingClientRect();
    const block=rect&&{left:rect.left-port.left,top:rect.top-port.top,right:rect.right-port.left,bottom:rect.bottom-port.top};
    const controls=host.bars();
    room=returning&&block?searchArea(host.area(),[...controls,{...block,id:"board-search-return",edge:"bottom"}]):
      searchArea(host.area(),controls,block);
    marks.refresh();
    const part=resolve(entry);if(!part)return;
    const camera=searchCamera(e.camera,part.bounds,room);
    host.cancelZoom();
    // Set the expected view before the editor emits its synchronous change.
    if(returning)returning.camera=camera;
    e.setCamera(camera);
    host.invalidate();
  }
  function scheduleLocate(){
    cancelAnimationFrame(request);
    if(current)request=requestAnimationFrame(locate);
  }
  function aliveSession(){
    const s=session??returning;
    return !!s&&alive(s);
  }
  function resetLayer(){
    observer.disconnect();observed=undefined;room=undefined;
    cancelAnimationFrame(request);cancelAnimationFrame(feedback);feedback=0;
    current=undefined;revealed=undefined;
    marks.replace([]);layer.remove();layer.width=layer.height=0;
    delete viewport.dataset.searching;
    host.invalidate();
  }
  function dismiss(){
    if(!returning)return;
    returning=undefined;ui.boardSearchReturn.set(undefined);resetLayer();
  }
  function cancel(focus=true){
    const s=session;if(!s)return;
    session=undefined;
    ui.boardSearch.set(undefined);host.cancelZoom();resetLayer();
    if(s.state.generation!==e.generation)return;
    if(e.busy)e.resetPointers();
    e.setCamera(s.origin.camera());
    if(focus)s.origin.focus();
  }
  function preview(hit?:SearchHit){
    host.cancelZoom();
    revealed=undefined;
    if(hit?.topicId){
      const map=e.doc.objects[hit.id];
      if(map?.kind==="mindmap"){
        const expanded=revealTopicPath(map,hit.topicId);
        if(expanded!==map)revealed=expanded;
      }
    }
    current=hit;
  }
  function back(){
    const s=returning;if(!s)return;
    dismiss();
    if(!alive(s)||!host.ready())return;
    host.cancelZoom();s.origin.restore();e.setCamera(s.origin.camera());
    canvas.focus({preventScroll:true});
  }
  function show(s:Session){
    session=s;
    const {state}=s;
    const valid=()=>session===s&&alive(s);
    const include=(id:string)=>!e.isHidden(id)&&e.isInEditingScope(id)&&!state.mask?.has(id);
    const selectable=(hit:SearchHit)=>!e.readOnly&&!e.isLocked(hit.id)&&!selectionGroupOf(state.doc,hit.id,state.editingGroup)&&
      hit.kind!=="calendar"&&!(hit.kind==="summary"&&resolve(hit)?.fallback==="summary")&&!(hit.kind==="gantt"&&hit.row!==undefined);
    const view:BoardSearchView={
      doc:state.doc,grouped:!!state.editingGroup,include,locked:id=>e.isLocked(id),selectable,bounds:area,
      fallback:hit=>valid()?resolve(hit)?.fallback:undefined,
      preview(hit,hits,position){
        if(!valid())return;
        const panel=viewport.querySelector("#board-search");
        if(panel&&observed!==panel){observer.disconnect();observer.observe(panel);observer.observe(viewport);observed=panel;}
        marks.replace(hits,position);
        if(current!==hit){
          preview(hit);
          if(hit)scheduleLocate();else e.setCamera(s.origin.camera());
          host.invalidate();
        }
        // New batches only change feedback, never replay the whole scene for every batch.
        else if(!feedback)feedback=requestAnimationFrame(()=>{
          feedback=0;
          if(session){host.updateScene();draw(viewport.clientWidth,viewport.clientHeight);}
        });
      },
      confirm(hit,position){
        if(!valid()||!include(hit.id)||e.busy||!resolve(hit))return;
        const selected=selectable(hit);
        preview(hit);
        session=undefined;
        observer.disconnect();observed=undefined;
        ui.boardSearch.set(undefined);
        delete viewport.dataset.searching;
        marks.replace([],position);layer.style.pointerEvents="none";
        host.select(selected?hit:undefined);
        if(selected)revealed=undefined;
        canvas.focus({preventScroll:true});
        if(!alive(s)){resetLayer();return;}
        returning={...s,camera:e.camera,ids:e.selectedIds,topics:e.selectedTopics,tool:e.tool};
        const label=[hit.day,hit.kind==="cell"?hit.path:undefined,hit.text,hit.ordinal].filter(Boolean).join(" · ");
        ui.boardSearchReturn.set({label,selected,back,dismiss});
        // Re-measure after React has removed the panel and mounted the return button.
        scheduleLocate();
        host.invalidate();
      },
      cancel:()=>{if(session===s)cancel();},
    };
    ui.boardSearch.set(view);
  }
  function open(){
    if(session){ui.focusBoardSearch?.();return;}
    if(signal.aborted||!host.ready())return;
    dismiss();host.cancelZoom();
    const origin=bookmark();
    host.prepare();layer.style.pointerEvents="auto";
    viewport.dataset.searching="";viewport.append(layer);
    show({origin,state:snapshot(e,host.mask())});host.invalidate();
  }
  function sync(){
    const s=session;
    if(s&&!alive(s)){
      if(e.generation!==s.state.generation){cancel(false);return;}
      preview();marks.replace([]);
      show({origin:s.origin,state:snapshot(e,host.mask())});
      // Do not nest a camera mutation inside a document-change notification.
      const next=session;
      queueMicrotask(()=>{if(session===next&&!current)e.setCamera(s.origin.camera());});
    }
    if(returning&&(!alive(returning)||e.camera!==returning.camera||e.selectedIds!==returning.ids||
      e.selectedTopics!==returning.topics||e.tool!==returning.tool))dismiss();
  }
  function resize(shift:Point){
    if(!returning)return false;
    returning.camera=panBy(e.camera,shift);
    e.setCamera(returning.camera);scheduleLocate();return true;
  }
  function draw(width:number,height:number){
    if(layer.isConnected&&aliveSession())marks.draw(e.camera,current,width,height,target,host.visible,e.doc,room);
  }
  // The overlay owns pointer capture, so previews cannot click, ink, check tasks or run scripts.
  layer.addEventListener("pointerdown",event=>{
    event.preventDefault();
    if(event.button!==0&&event.button!==1)return;
    layer.setPointerCapture(event.pointerId);layer.style.cursor="grabbing";
    host.cancelZoom();e.down(event.pointerId,event.pointerType,host.local(event),undefined,true);
  });
  layer.addEventListener("pointermove",event=>{
    if(layer.hasPointerCapture(event.pointerId))e.move(event.pointerId,host.local(event));
  });
  layer.addEventListener("pointerup",event=>{
    e.up(event.pointerId,host.local(event));layer.style.cursor="grab";
  });
  layer.addEventListener("lostpointercapture",event=>{
    if(session&&e.pointers.has(event.pointerId))e.resetPointers();
    layer.style.cursor="grab";
  });
  layer.addEventListener("contextmenu",event=>event.preventDefault());
  document.addEventListener("focusin",event=>{
    if(returning&&event.target instanceof Element&&event.target.matches("input,textarea,select,[contenteditable=true]"))dismiss();
  },{capture:true,signal});
  document.addEventListener("pointerdown",event=>{
    if(!(event.target instanceof Element)||event.target.closest("#board-search,#board-search-return,#board-find,.board-search-marks"))return;
    if(session&&isCanvasNavigation(event.target)){
      // A click can zoom without stealing the keyboard from the query field.
      event.preventDefault();return;
    }
    if(returning){
      // A read-only or grouped topic can occupy space over another control.
      // Resolve this press against the visible branch before withdrawing it.
      if(revealed&&event.target===canvas&&host.hit(host.local(event),event.pointerType==="touch")===revealed.id){
        event.preventDefault();event.stopImmediatePropagation();
      }
      dismiss();
    }
    if(session)cancel(false);
  },{capture:true,signal});
  signal.addEventListener("abort",()=>{
    session=returning=undefined;observer.disconnect();cancelAnimationFrame(request);cancelAnimationFrame(feedback);
    layer.remove();marks.dispose();delete viewport.dataset.searching;ui.boardSearch.set(undefined);ui.boardSearchReturn.set(undefined);
  },{once:true});
  return {open,cancel,dismiss,sync,resize,draw,get revealed(){return revealed;},get active(){return !!session;},
    get savedCamera(){return session?.origin.camera();}};
}

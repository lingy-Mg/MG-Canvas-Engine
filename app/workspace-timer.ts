import type {TimerObject} from "../core/timer.ts";
import {boxBounds,worldToScreen,type Camera,type Rect} from "../core/geometry.ts";
import {minute,nextRoundAt,startRound,updateRound,type Round} from "../features/timer.ts";
import type {DrawGroup,Scene} from "../scene/board.ts";
import {timerFace,timerGroup,timerHit,type TimerCommand} from "../scene/timer-layout.ts";
import type {EditorSession} from "../session/editor.ts";
import {language,optionLabel,tr} from "./i18n.ts";
import {propertySection} from "./property-choices.ts";
import {liveProperties} from "./property-draft.ts";
import {propertyWidget} from "./property-view.ts";
import {ViewState} from "./react/workspace-ui.ts";
import {synthesizeSound} from "./sound-effects.ts";

export type TimerView={
  item:TimerObject;round?:Round;x:number;y:number;zoom:number;editing:boolean;
  controls:ReturnType<typeof timerFace>["controls"];
  activate:(command:TimerCommand)=>void;
  finish:(seconds?:number,restoreFocus?:boolean)=>void;
};

export type TimerState=ViewState<TimerView|undefined>;

export function timerProperties(editor:EditorSession,item:TimerObject,enabled:()=>boolean,state:TimerState){
  const form=document.createElement("form");form.className="transform";
  const live=liveProperties(editor,form,enabled);
  const grid=propertySection(form,tr("计时设置"));
  grid.classList.add("appearance-fields");
  const mode=propertyWidget(grid,{kind:"select",name:"timer-mode",caption:tr("计时方式"),
    values:[["countdown",tr("倒计时")],["stopwatch",tr("正计时")]]},form).querySelector("select")!;
  const soundField=propertyWidget(grid,{kind:"switch",name:"timer-sound",caption:tr("到时提醒音")},form);
  const sound=soundField.querySelector("input")!;
  function run(command:TimerCommand){
    const view=state.read();
    if(live.current()&&view?.item.id===item.id)view.activate(command);
  }
  const edit=propertyWidget(grid,{kind:"action",label:tr("设置时长"),run:()=>run("edit")},form) as HTMLButtonElement;
  mode.addEventListener("change",()=>run(mode.value==="countdown"?"countdown":"stopwatch"));
  sound.addEventListener("change",()=>run("sound"));
  let last:TimerObject|undefined,disabled:boolean|undefined;
  function sync(){
    const view=state.read(),selected=view?.item.id===item.id;
    const active=selected?view.item:undefined;
    const fixed=!selected||!!view?.round;
    if(last===active&&fixed===disabled)return;
    last=active;disabled=fixed;
    const current=active??item;
    mode.value=current.mode;sound.checked=current.audible;
    mode.disabled=fixed;
    edit.hidden=soundField.hidden=current.mode!=="countdown";
    sound.disabled=!selected||soundField.hidden;
    edit.disabled=mode.disabled||sound.disabled;
  }
  const release=state.subscribe(sync);
  live.watch(sync);
  return {...live,dispose(){release();live.dispose();}};
}

// One audio device and one wake-up per window, even with many timer cards.
function createAlarm(){
  let audio:AudioContext|undefined;
  function close(){
    if(audio)void audio.close().catch(()=>{});
    audio=undefined;
  }
  function arm(){
    try{
      const context=audio??=new AudioContext();
      if(context.state!=="running")void context.resume().catch(()=>{});
    }catch{/* The visual reminder works without an audio device. */}
  }
  function ring(release:()=>boolean){
    const context=audio;
    if(context?.state!=="running"){if(release())close();return;}
    try{
      const data=synthesizeSound("chime","complete",context.sampleRate);
      const buffer=context.createBuffer(1,data.length,context.sampleRate);
      buffer.getChannelData(0).set(data);
      const source=context.createBufferSource(),gain=context.createGain();
      source.buffer=buffer;gain.gain.value=.5;
      source.connect(gain);gain.connect(context.destination);
      source.onended=()=>{if(audio===context&&release())close();};
      source.start();
    }catch{close();}
  }
  return {arm,close,ring};
}

export function boardTimers(editor:EditorSession,canvas:HTMLCanvasElement,
    repaint:(id:string,box:Rect,cacheOnly?:boolean)=>void){
  type Run={item:TimerObject;round:Round;bounds:Rect;visible:boolean};
  const state=new ViewState<TimerView|undefined>(undefined);
  let disposed=false;
  const runs=new Map<string,Run>();
  const faces=new WeakMap<DrawGroup,{round?:Round;english:boolean;face:DrawGroup}>();
  const alarm=createAlarm();
  function silent(){
    for(const {item,round} of runs.values())
      if(item.audible&&round.duration!==null&&(round.phase==="running"||round.phase==="stopping"&&round.resume))return false;
    return true;
  }
  let generation=editor.generation,wake:number|undefined,wakeAt=Infinity,editing:TimerObject|undefined;
  let viewport:Rect|undefined,visibility=editor.visibilityRevision,suspended=false;
  function schedule(inFrame=false){
    let next=Infinity;
    for(const run of runs.values())next=Math.min(next,nextRoundAt(run.round,run.visible&&!suspended));
    // Reuse the alarm across viewport crossings only. A resumed page must
    // reconcile its timeout with wall time even if the deadline is unchanged.
    if(inFrame&&next===wakeAt)return;
    clearTimeout(wake);wakeAt=next;
    if(Number.isFinite(next))wake=window.setTimeout(tick,Math.max(0,next-Date.now()));
  }
  function tick(inFrame=false){
    const now=Date.now();
    let ring=false,expired=false;
    for(const run of runs.values()){
      const {item,round}=run;
      if(now<nextRoundAt(round,run.visible&&!suspended))continue;
      const next=updateRound(round,"tick",now);
      if(next.phase==="finished"&&item.audible){
        expired=true;
        if(now-next.deadline<1500)ring=true;
      }
      run.round=next;
      repaint(item.id,run.bounds,inFrame||!run.visible||suspended);
    }
    if(ring)alarm.ring(silent);
    else if(expired&&silent())alarm.close();
    schedule(inFrame);
  }
  function suspend(value:boolean){
    suspended=value;
    if(runs.size)tick();
  }
  // During motion, crossing a viewport edge changes the schedule. Reconcile
  // elapsed time before the first frame that can show a returning card.
  function viewChanged(view:Rect){
    if(!runs.size)return;
    const {min,max}=view;
    if(viewport&&visibility===editor.visibilityRevision&&viewport.min.x===min.x&&viewport.min.y===min.y&&
      viewport.max.x===max.x&&viewport.max.y===max.y)return;
    viewport=view;visibility=editor.visibilityRevision;
    let changed=false;
    for(const run of runs.values()){
      const b=run.bounds;
      const visible=b.min.x<=max.x&&b.min.y<=max.y&&b.max.x>=min.x&&b.max.y>=min.y&&!editor.isHidden(run.item.id);
      if(run.visible!==visible){run.visible=visible;changed=true;}
    }
    if(changed)tick(true);
  }
  function sync(){
    if(generation!==editor.generation){
      generation=editor.generation;
      editing=undefined;runs.clear();alarm.close();state.set(undefined);clearTimeout(wake);wakeAt=Infinity;
      return;
    }
    if(editing&&(editor.doc.objects[editing.id]!==editing||!available(editing)))editing=undefined;
    let changed=false;
    for(const [id,run] of runs){
      const item=editor.doc.objects[id];
      if(item?.kind!=="timer"||item.mode!==run.item.mode||item.seconds!==run.item.seconds){
        runs.delete(id);changed=true;
      }else{
        if(run.item!==item){run.item=item;run.bounds=boxBounds(item);viewport=undefined;}
        if(run.round.phase==="stopping"&&!available(item)){
          run.round=updateRound(run.round,"cancel",Date.now());changed=true;
          repaint(id,run.bounds,true);
        }
      }
    }
    if(changed){
      if(silent())alarm.close();
      schedule();
    }
  }
  function available(item:TimerObject){
    return !disposed&&editor.generation===generation&&editor.doc.objects[item.id]===item&&
      editor.selectedIds.length===1&&editor.selection===item.id&&!editor.selectionLocked&&!editor.isHidden(item.id)&&!editor.groupAt(item.id);
  }
  function configure(item:TimerObject,changes:Partial<Pick<TimerObject,"mode"|"seconds"|"audible">>){
    const value={...item,...changes};
    if(item.seconds===value.seconds&&item.mode===value.mode&&item.audible===value.audible)return;
    editor.commitEdit({label:tr("计时设置"),patches:[{op:"putObject",value}]},generation,[item.id]);
  }
  function activate(item:TimerObject,command:TimerCommand){
    if(!available(item)||editor.busy)return;
    const run=runs.get(item.id),current=run?.round;
    if(command==="sound"){
      if(current?.phase==="running"&&!item.audible)alarm.arm();
      configure(item,{audible:!item.audible});
      if(item.audible&&silent())alarm.close();
      return;
    }
    if(command==="edit"||command==="stopwatch"||command==="countdown"||typeof command==="number"){
      if(current)return;
      if(command==="edit"){
        if(item.mode!=="countdown")return;
        editing=item;repaint(item.id,boxBounds(item));
      }
      else if(typeof command==="number")configure(item,{seconds:command*60});
      else configure(item,{mode:command});
      return;
    }
    const now=Date.now();
    if(command==="start"||command==="extra"){
      if(current&&current.phase!=="finished")return;
      const duration=command==="extra"?minute:item.mode==="countdown"?item.seconds*1000:null;
      if(item.audible&&duration!==null)alarm.arm();
      runs.set(item.id,{item,round:startRound(duration,now),bounds:boxBounds(item),visible:true});
      viewport=undefined;
    }else if(command==="clear"){
      runs.delete(item.id);
      if(silent())alarm.close();
    }else if(run){
      const old=run.round,round=run.round=updateRound(old,command,now);
      if(item.audible&&round.duration!==null){
        if(round.phase==="running"&&old.phase==="paused")alarm.arm();
        if(round.phase==="finished"&&old.phase!=="finished"&&now-round.deadline<1500)alarm.ring(silent);
        else if((round.phase==="paused"||round.phase==="finished")&&silent())alarm.close();
      }
    }
    schedule();repaint(item.id,boxBounds(item));
  }
  function place(camera:Camera,usable:boolean){
    const item=editor.selection?editor.doc.objects[editor.selection]:undefined;
    if(!usable||item?.kind!=="timer"||!available(item)){
      editing=undefined;state.set(undefined);return;
    }
    const {x,y}=worldToScreen(item.at,camera),zoom=camera.zoom;
    const round=runs.get(item.id)?.round,prev=state.read();
    if(prev?.item===item&&prev.round===round&&prev.x===x&&prev.y===y&&prev.zoom===zoom&&prev.editing===(editing===item))return;
    const controls=prev?.item===item&&prev.round===round?prev.controls:timerFace(item,round,optionLabel).controls;
    state.set({item,round,x,y,zoom,editing:editing===item,controls,
      activate:command=>activate(item,command),finish:(seconds,restoreFocus=true)=>{
        if(editing!==item||!available(item))return;
        editing=undefined;
        if(seconds!==undefined)configure(item,{seconds});
        repaint(item.id,boxBounds(item));if(restoreFocus)canvas.focus({preventScroll:true});
      }});
  }
  function paint(scene:Scene):Scene{
    if(!scene.length)return scene;
    const english=language()==="en";
    if(!runs.size&&!english)return scene;
    let result:DrawGroup[]|undefined,now:number|undefined;
    for(let i=0;i<scene.length;i++){
      const group=scene[i],run=runs.get(group.id);
      const item=run?.item??(english?editor.doc.objects[group.id]:undefined);
      if(item?.kind!=="timer")continue;
      const hit=group.picks[0];
      if(!hit||!("box" in hit))continue;
      // A print snapshot or an overscanned bitmap can request a sleeping
      // timer. Derive its reading without consuming its pending alarm.
      let round=run?.round;
      if(run&&!run.visible&&round?.phase==="running"&&(now??=Date.now())>=nextRoundAt(round,true))
        round=updateRound(round,"tick",now);
      let saved=faces.get(group);
      if(!saved||saved.english!==english||saved.round!==round){
        saved={round,english,face:timerGroup({...item,...hit.box},round,optionLabel)};
        faces.set(group,saved);
      }
      (result??=scene.slice())[i]=saved.face;
    }
    return result??scene;
  }
  function dispose(){
    disposed=true;clearTimeout(wake);runs.clear();alarm.close();state.set(undefined);
  }
  return {state,dispose,sync,paint,place,activate,suspend,viewChanged,
    running:(id:string)=>runs.get(id)?.round.phase==="running",
    hit:(item:TimerObject,world:import("../core/geometry.ts").Point)=>timerHit(item,world,runs.get(item.id)?.round),
    canEdit:(item:TimerObject)=>item.mode==="countdown"&&!runs.has(item.id)
  };
}

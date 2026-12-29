import type {TimerObject} from "../core/timer.ts";
import {boxBounds,worldToScreen,type Camera,type Rect} from "../core/geometry.ts";
import {minute,nextRoundAt,overtime,restoreRound,snapshotTimers,startRound,timerNote,updateRound,type Round} from "../features/timer.ts";
import type {ChangeSet} from "../core/history.ts";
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
  item:TimerObject;round?:Round;x:number;y:number;zoom:number;editing?:"edit"|"rename"|"details";
  controls:ReturnType<typeof timerFace>["controls"];
  activate:(command:TimerCommand)=>void;
  finish:(value?:number|string,restoreFocus?:boolean)=>void;
};

type Reminder={item:TimerObject;locate:()=>void;dismiss:()=>void};
class TimerViews extends ViewState<TimerView|undefined>{
  reminder=new ViewState<Reminder|undefined>(undefined);
}
export type TimerState=TimerViews;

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
  propertyWidget(grid,{kind:"action",label:tr("计时器名称"),run:()=>run("rename")},form);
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

// A reset must survive undoing a deletion, including deletion of the last timer
// (which disposes the window scheduler). A new board has its own generation.
const resetTimers=new WeakMap<EditorSession,{generation:symbol;ids:Set<string>}>();
function resetsFor(editor:EditorSession){
  const previous=resetTimers.get(editor);
  if(previous?.generation===editor.generation)return previous.ids;
  const ids=new Set<string>();
  resetTimers.set(editor,{generation:editor.generation,ids});
  return ids;
}
export function boardTimers(editor:EditorSession,canvas:HTMLCanvasElement,
    repaint:(id:string,box:Rect,cacheOnly?:boolean)=>void,
    hooks:{changed:()=>void;locate:(id:string)=>void;note:(item:TimerObject,text:string)=>void}){
  type Run={item:TimerObject;round:Round;bounds:Rect;visible:boolean};
  const state=new TimerViews(undefined);
  let disposed=false;
  const runs=new Map<string,Run>();
  let cleared=resetsFor(editor);
  const reminders=new Set<string>();
  function updateReminder(){
    for(const id of reminders){
      const run=runs.get(id);
      if(!run||run.visible||run.round.phase!=="finished"||editor.isHidden(id)){
        reminders.delete(id);continue;
      }
      if(state.reminder.read()?.item===run.item)return;
      const dismiss=()=>{reminders.delete(id);updateReminder();};
      state.reminder.set({item:run.item,dismiss,locate:()=>{
        if(!availableBoard()||editor.busy||!reminders.has(id))return;
        hooks.locate(id);dismiss();
      }});
      return;
    }
    state.reminder.set(undefined);
  }
  function restore(ids:readonly string[]){
    for(const id of ids){
      const item=editor.doc.objects[id];
      if(item?.kind==="timer"&&item.progress&&!cleared.has(id)&&!runs.has(id)){
        runs.set(id,{item,round:restoreRound(item.progress),bounds:boxBounds(item),visible:true});
        viewport=undefined;
      }
    }
  }
  const faces=new WeakMap<DrawGroup,{round?:Round;english:boolean;face:DrawGroup}>();
  const alarm=createAlarm();
  function silent(){
    for(const {item,round} of runs.values())
      if(item.audible&&round.duration!==null&&(round.phase==="running"||round.phase==="stopping"&&round.resume))return false;
    return true;
  }
  let generation=editor.generation,wake:number|undefined,wakeAt=Infinity,editing:TimerObject|undefined,panel:TimerView["editing"];
  let viewport:Rect|undefined,visibility=editor.visibilityRevision,suspended=false;
  restore(editor.doc.order);
  const availableBoard=()=>!disposed&&generation===editor.generation;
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
      if(next.phase==="finished"&&round.phase==="running"){
        expired=true;
        if(!run.visible)reminders.add(item.id);
        if(item.audible&&now-next.deadline<1500)ring=true;
      }
      run.round=next;
      repaint(item.id,run.bounds,inFrame||!run.visible||suspended);
    }
    if(ring)alarm.ring(silent);
    else if(expired&&silent())alarm.close();
    if(expired){updateReminder();hooks.changed();}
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
    if(changed){tick(true);if(reminders.size)updateReminder();}
  }
  function sync(change?:ChangeSet){
    if(generation!==editor.generation){
      generation=editor.generation;
      editing=undefined;runs.clear();alarm.close();state.set(undefined);clearTimeout(wake);wakeAt=Infinity;
      cleared=resetsFor(editor);reminders.clear();updateReminder();restore(editor.doc.order);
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
    if(change){
      restore(change.added);
      restore(change.updated);
    }
    if(reminders.size)updateReminder();
    if(changed){
      if(silent())alarm.close();
      schedule();
    }
  }
  function available(item:TimerObject){
    return !disposed&&editor.generation===generation&&editor.doc.objects[item.id]===item&&
      editor.selectedIds.length===1&&editor.selection===item.id&&!editor.selectionLocked&&!editor.isHidden(item.id)&&!editor.groupAt(item.id);
  }
  function configure(item:TimerObject,changes:Partial<Pick<TimerObject,"mode"|"seconds"|"audible"|"title">>){
    const value={...item,...changes};
    if(item.seconds===value.seconds&&item.mode===value.mode&&item.audible===value.audible&&item.title===value.title)return;
    if(!value.title)delete value.title;
    if(item.seconds!==value.seconds||item.mode!==value.mode)delete value.progress;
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
    if(command==="rename"||command==="details"||command==="edit"){
      if(command==="edit"&&(current||item.mode!=="countdown")||command==="details"&&!current?.splits?.length)return;
      panel=command;editing=item;repaint(item.id,boxBounds(item));return;
    }
    if(command==="note"){
      if(current?.phase==="result")hooks.note(item,timerNote(item,current,optionLabel));
      return;
    }
    if(command==="stopwatch"||command==="countdown"||typeof command==="number"){
      if(current)return;
      if(typeof command==="number")configure(item,{seconds:command*60});
      else configure(item,{mode:command});
      return;
    }
    const changeRound=()=>{
      const now=Date.now();
      if(command==="start"||command==="extra"){
        if(current&&current.phase!=="result"&&!overtime(current))return;
        const duration=command==="extra"?minute:item.mode==="countdown"?item.seconds*1000:null;
        if(item.audible&&duration!==null)alarm.arm();
        runs.set(item.id,{item,round:startRound(duration,now),bounds:boxBounds(item),visible:true});
        viewport=undefined;
      }else if(command==="clear"){
        runs.delete(item.id);
        if(item.progress)cleared.add(item.id);
        if(silent())alarm.close();
      }else if(run){
        const old=run.round,round=run.round=updateRound(old,command,now);
        if(item.audible&&round.duration!==null){
          if(round.phase==="running"&&old.phase==="paused")alarm.arm();
          if(round.phase==="finished"&&old.phase==="running"&&now-round.deadline<1500)alarm.ring(silent);
          else if((round.phase==="paused"||round.phase==="finished")&&silent())alarm.close();
        }
      }
      if(reminders.size)updateReminder();
      if(command!=="when"&&command!=="cancel"&&run?.round.phase!=="stopping")hooks.changed();
      schedule();repaint(item.id,boxBounds(item));
    };
    changeRound();
  }
  function place(camera:Camera,usable:boolean){
    const item=editor.selection?editor.doc.objects[editor.selection]:undefined;
    if(!usable||item?.kind!=="timer"||!available(item)){
      editing=undefined;state.set(undefined);return;
    }
    const {x,y}=worldToScreen(item.at,camera),zoom=camera.zoom;
    const round=runs.get(item.id)?.round,prev=state.read();
    const showing=editing===item?panel:undefined;
    if(prev?.item===item&&prev.round===round&&prev.x===x&&prev.y===y&&prev.zoom===zoom&&prev.editing===showing)return;
    const controls=prev?.item===item&&prev.round===round?prev.controls:timerFace(item,round,optionLabel).controls;
    state.set({item,round,x,y,zoom,editing:showing,controls,
      activate:command=>activate(item,command),finish:(seconds,restoreFocus=true)=>{
        if(editing!==item||!available(item))return;
        editing=undefined;
        if(typeof seconds==="string")configure(item,{title:seconds.trim()||undefined});
        else if(seconds!==undefined)configure(item,{seconds});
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
      if(run&&!run.visible&&round&&(now??=Date.now())>=nextRoundAt(round,true))
        round=updateRound(round,"tick",now);
      let saved=faces.get(group);
      if(!saved||saved.english!==english||saved.round!==round){
        saved={round,english,face:timerGroup({...item,...hit.box},round,optionLabel)};
        if(group.clip)Object.assign(saved.face,{clip:group.clip});
        faces.set(group,saved);
      }
      (result??=scene.slice())[i]=saved.face;
    }
    return result??scene;
  }
  function dispose(){
    disposed=true;clearTimeout(wake);runs.clear();reminders.clear();state.reminder.set(undefined);alarm.close();state.set(undefined);
  }
  function advancing(){
    for(const {round} of runs.values())if(round.phase==="running"||round.phase==="finished"||round.phase==="stopping"&&round.resume)return true;
    return false;
  }
  return {state,dispose,sync,paint,place,activate,suspend,viewChanged,
    advancing,snapshot:()=>snapshotTimers(editor.doc,runs,cleared,Date.now()),
    running:(id:string)=>{const phase=runs.get(id)?.round.phase;return phase==="running"||phase==="finished";},
    hit:(item:TimerObject,world:import("../core/geometry.ts").Point)=>timerHit(item,world,runs.get(item.id)?.round),
    canEdit:(item:TimerObject)=>item.mode==="countdown"&&!runs.has(item.id)
  };
}

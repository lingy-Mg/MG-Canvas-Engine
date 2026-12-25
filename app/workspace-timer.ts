import type {TimerObject} from "../core/timer.ts";
import {boxBounds,worldToScreen,type Camera,type Rect} from "../core/geometry.ts";
import {minute,reading,startRound,updateRound,type Round} from "../features/timer.ts";
import type {Scene} from "../scene/board.ts";
import {timerFace,timerGroup,timerHit,type TimerCommand} from "../scene/timer-layout.ts";
import type {EditorSession} from "../session/editor.ts";
import {language,optionLabel,tr} from "./i18n.ts";
import {propertySection} from "./property-choices.ts";
import {liveProperties} from "./property-draft.ts";
import {propertyWidget} from "./property-view.ts";
import type {WorkspaceUI} from "./react/workspace-ui.ts";
import {synthesizeSound} from "./sound-effects.ts";

export type TimerView={
  item:TimerObject;round?:Round;x:number;y:number;zoom:number;editing:boolean;
  controls:ReturnType<typeof timerFace>["controls"];
  activate:(command:TimerCommand)=>void;
  finish:(seconds?:number,restoreFocus?:boolean)=>void;
};

export function timerProperties(editor:EditorSession,item:TimerObject,enabled:()=>boolean,ui:WorkspaceUI){
  const form=document.createElement("form");form.className="transform";
  const live=liveProperties(editor,form,enabled);
  const grid=propertySection(form,tr("计时设置"));
  grid.classList.add("appearance-fields");
  const mode=propertyWidget(grid,{kind:"select",name:"timer-mode",caption:tr("计时方式"),
    values:[["countdown",tr("倒计时")],["stopwatch",tr("正计时")]]},form).querySelector("select")!;
  const soundField=propertyWidget(grid,{kind:"switch",name:"timer-sound",caption:tr("到时提醒音")},form);
  const sound=soundField.querySelector("input")!;
  function run(command:TimerCommand){
    const view=ui.timer.read();
    if(live.current()&&view?.item.id===item.id)view.activate(command);
  }
  const edit=propertyWidget(grid,{kind:"action",label:tr("设置时长"),run:()=>run("edit")},form) as HTMLButtonElement;
  mode.addEventListener("change",()=>run(mode.value==="countdown"?"countdown":"stopwatch"));
  sound.addEventListener("change",()=>run("sound"));
  function sync(){
    const view=ui.timer.read(),selected=view?.item.id===item.id;
    const current=selected?view.item:item;
    mode.value=current.mode;sound.checked=current.audible;
    mode.disabled=!selected||!!view?.round;
    edit.hidden=soundField.hidden=current.mode!=="countdown";
    sound.disabled=!selected||soundField.hidden;
    edit.disabled=mode.disabled||sound.disabled;
  }
  const release=ui.timer.subscribe(sync);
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

export function boardTimers(editor:EditorSession,ui:WorkspaceUI,canvas:HTMLCanvasElement,signal:AbortSignal,
    repaint:(box:Rect)=>void){
  const runs=new Map<string,{item:TimerObject;round:Round}>();
  const alarm=createAlarm();
  function silent(){
    for(const {item,round} of runs.values())
      if(item.audible&&round.duration!==null&&round.phase!=="finished")return false;
    return true;
  }
  let generation=editor.generation,wake:number|undefined,editing:TimerObject|undefined;
  function schedule(){
    clearTimeout(wake);
    let next=Infinity;
    const now=Date.now();
    for(const {round} of runs.values()){
      if(round.phase!=="running")continue;
      if(round.duration!==null)next=Math.min(next,round.origin+round.duration);
      if(!document.hidden)next=Math.min(next,round.origin+1000*(1+Math.floor(round.elapsed/1000)));
    }
    if(Number.isFinite(next))wake=window.setTimeout(tick,Math.max(0,next-now));
  }
  function tick(){
    const now=Date.now();
    let ring=false;
    for(const run of runs.values()){
      const {item,round}=run;
      if(round.phase!=="running")continue;
      const next=updateRound(round,"tick",now);
      if(next.phase==="finished"&&item.audible&&now-next.deadline<1500)ring=true;
      if(next.phase!==round.phase||reading(round)!==reading(next)){
        run.round=next;
        if(!editor.isHidden(item.id))repaint(boxBounds(item));
      }
    }
    if(ring)alarm.ring(silent);
    schedule();
  }
  function sync(){
    if(generation!==editor.generation){
      generation=editor.generation;
      editing=undefined;runs.clear();alarm.close();ui.timer.set(undefined);clearTimeout(wake);
      return;
    }
    if(editing&&(editor.doc.objects[editing.id]!==editing||!available(editing)))editing=undefined;
    let changed=false;
    for(const [id,run] of runs){
      const item=editor.doc.objects[id];
      if(item?.kind!=="timer"||item.mode!==run.item.mode||item.seconds!==run.item.seconds){
        runs.delete(id);changed=true;
      }else{
        run.item=item;
        if(run.round.phase==="stopping"&&!available(item)){
          run.round=updateRound(run.round,"cancel",Date.now());changed=true;
        }
      }
    }
    if(changed){
      if(silent())alarm.close();
      schedule();
    }
  }
  function available(item:TimerObject){
    return !signal.aborted&&editor.generation===generation&&editor.doc.objects[item.id]===item&&
      editor.selectedIds.length===1&&editor.selection===item.id&&!editor.selectionLocked&&!editor.isHidden(item.id)&&!editor.groupAt(item.id);
  }
  function configure(item:TimerObject,changes:Partial<Pick<TimerObject,"mode"|"seconds"|"audible">>){
    const value={...item,...changes};
    if(item.seconds===value.seconds&&item.mode===value.mode&&item.audible===value.audible)return;
    editor.commitEdit({label:tr("计时设置"),patches:[{op:"putObject",value}]},generation,[item.id]);
  }
  function activate(item:TimerObject,command:TimerCommand){
    if(!available(item)||editor.busy)return;
    const current=runs.get(item.id)?.round;
    if(command==="sound"){
      if(current&&current.phase!=="finished"&&!item.audible)alarm.arm();
      configure(item,{audible:!item.audible});
      if(item.audible&&silent())alarm.close();
      return;
    }
    if(command==="edit"||command==="stopwatch"||command==="countdown"||typeof command==="number"){
      if(current)return;
      if(command==="edit"){
        if(item.mode!=="countdown")return;
        editing=item;repaint(boxBounds(item));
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
      runs.set(item.id,{item,round:startRound(duration,now)});
    }else if(command==="clear"){
      runs.delete(item.id);
      if(silent())alarm.close();
    }else if(current){
      const round=updateRound(current,command,now);
      if(round.phase==="finished"&&current.phase!=="finished"&&item.audible&&now-round.deadline<1500)alarm.ring(silent);
      runs.set(item.id,{item,round});
    }
    schedule();repaint(boxBounds(item));
  }
  function place(camera:Camera,usable:boolean){
    const item=editor.selection?editor.doc.objects[editor.selection]:undefined;
    if(!usable||item?.kind!=="timer"||!available(item)){
      editing=undefined;ui.timer.set(undefined);return;
    }
    const {x,y}=worldToScreen(item.at,camera),zoom=camera.zoom;
    const round=runs.get(item.id)?.round,prev=ui.timer.read();
    if(prev?.item===item&&prev.round===round&&prev.x===x&&prev.y===y&&prev.zoom===zoom&&prev.editing===(editing===item))return;
    ui.timer.set({item,round,x,y,zoom,editing:editing===item,controls:timerFace(item,round,optionLabel).controls,
      activate:command=>activate(item,command),finish:(seconds,restoreFocus=true)=>{
        if(editing!==item||!available(item))return;
        editing=undefined;
        if(seconds!==undefined)configure(item,{seconds});
        repaint(boxBounds(item));if(restoreFocus)canvas.focus({preventScroll:true});
      }});
  }
  function paint(scene:Scene):Scene{
    if(!runs.size&&(editor.doc.schemaVersion!==14||language()!=="en"))return scene;
    return scene.map(group=>{
      const item=editor.doc.objects[group.id],round=runs.get(group.id)?.round;
      if(item?.kind!=="timer"||!round&&language()!=="en")return group;
      const hit=group.picks[0];
      return hit&&"box" in hit?timerGroup({...item,...hit.box},round,optionLabel):group;
    });
  }
  document.addEventListener("visibilitychange",tick,{signal});
  window.addEventListener("pageshow",tick,{signal});
  signal.addEventListener("abort",()=>{clearTimeout(wake);runs.clear();alarm.close();ui.timer.set(undefined);},{once:true});
  return {sync,paint,place,activate,
    hit:(item:TimerObject,world:import("../core/geometry.ts").Point)=>timerHit(item,world,runs.get(item.id)?.round),
    canEdit:(item:TimerObject)=>item.mode==="countdown"&&!runs.has(item.id)
  };
}

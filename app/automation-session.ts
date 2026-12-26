import {tr} from "./i18n.ts";
import {automationNode,type Program} from "../core/automation.ts";
import {isGantt,type BoardDocument,type BoardObject} from "../core/document.ts";
import {automationCommand} from "../features/automation-commands.ts";
import {executeJS,scriptInput,editable,type Clock,type Values} from "../features/automation-runtime.ts";
import {initJSEngine} from "../features/js-engine.ts";
import {parentScope} from "../features/automation-scopes.ts";
import type {WebEvent} from "../features/web-program.ts";
import type {Host} from "./interaction-ui.ts";
import {observeViewportVisibility} from "./viewport-lifecycle.ts";

type Track={
  owner:string|null;program:Program;time:number;duration:number;playing:boolean;
  last:number;speed:number;loop:boolean;state:Values;doc?:BoardDocument;
  snapshot?:ReturnType<typeof scriptInput>;locks?:number;visibility?:number;
};
export function automationSession(host:Host){
  const e=host.editor,tracks=new Map<string|null,Track>(),states=new Map<string|null,Values>();
  const available=(key:string)=>!e.isHidden(key)&&!e.isLocked(key);
  const report=(message:string)=>host.notify(message,true);
  let scheduled=0,shown=false,generation=e.generation,suspended=false;
  function clear(){
    cancelAnimationFrame(scheduled);scheduled=0;tracks.clear();states.clear();
    if(shown)host.animation();shown=false;
  }
  function schedule(refresh=false){
    if(suspended||scheduled||host.signal.aborted)return;
    if(refresh||[...tracks.values()].some(t=>t.playing))scheduled=requestAnimationFrame(paint);
  }
  function paint(now=performance.now()){
    if(scheduled)cancelAnimationFrame(scheduled);scheduled=0;
    if(host.signal.aborted||generation!==e.generation){clear();return;}
    if(suspended)return;
    const doc=e.doc,objects=new Map<string,BoardObject>(),hidden=new Set<string>();
    for(const [scope,t] of tracks)try{
      const p=automationNode(doc,t.owner).program;
      if(!p||p.source!==t.program.source||p.language!==t.program.language){
        tracks.delete(scope);continue;
      }
      if(!t.snapshot||doc!==t.doc||t.locks!==e.lockRevision||t.visibility!==e.visibilityRevision){
        editable(doc,t.owner,available);
        t.snapshot=scriptInput(doc,p,available);
        t.doc=doc;t.locks=e.lockRevision;t.visibility=e.visibilityRevision;
      }
      if(t.playing){
        t.time+=Math.max(0,now-t.last)*t.speed/1000;
        if(t.time>=t.duration){
          if(t.loop)t.time%=t.duration;
          else {t.time=t.duration;t.playing=false;}
        }
      }
      t.last=now;
      const sample=executeJS(doc,t.owner,p,available,{type:"frame",time:t.time,playing:t.playing},t.state,t.snapshot);
      // Only derived geometry is displayed. A frame can never append history,
      // install a new object, change stored variables or run another event.
      for(const [id,value] of sample.fields){
        if(!doc.objects[id]||value.interaction&&!isGantt(value))throw Error(tr("动画帧仅可修改已有的非控件对象 · ")+id);
        if(objects.has(id))throw Error(tr("多个时间轴修改了同一元素 · ")+id);
      }
      for(const [id,value] of sample.fields)objects.set(id,value);
      for(const id of sample.hidden)hidden.add(id);
      t.state=sample.state;states.set(t.owner,t.state);
    }catch(error){tracks.delete(scope);report(String(error));}
    if(objects.size||shown)host.animation(objects.size?{objects,hidden,values:new Map(),displays:new Map(),disabled:new Set()}:undefined);
    shown=!!objects.size;
    schedule();
  }
  function timer(key:string|null,owner:string|null,p:Program|undefined,clock:Clock,state:Values){
    const old=tracks.get(key);
    if(clock.action==="stop"){tracks.delete(key);if(old)states.delete(old.owner);}
    else if(clock.action==="play"&&p){
      tracks.set(key,{owner,program:p,duration:clock.seconds!,speed:clock.speed!,loop:!!clock.loop,
        time:0,last:performance.now(),playing:true,state});
    }else if(old){
      if(clock.action==="seek")old.time=Math.min(old.duration,clock.time!);
      old.last=performance.now();old.playing=clock.action==="resume";
      if(old.owner===owner)old.state=state;
    }
    paint();
  }
  function read(ids?:readonly string[]){
    return [...tracks.values()].filter(t=>!ids||ids.includes(t.owner??"board")).map(t=>({
      id:t.owner??"board",time:Number(t.time.toFixed(3)),duration:t.duration,playing:t.playing,
      state:{},trace:[],redacted:true as const
    }));
  }
  // Init once. Queue consecutive clicks so that an event cannot clobber the
  // preceding event on a cold WASM start or leak into a newly opened document.
  let pending=Promise.resolve();
  function fire(id:string|null,event:string,value?:string,web?:WebEvent,valid?:()=>boolean){
    const requested=e.generation,source=automationNode(e.doc,id).program;
    const actual=async()=>{
      await initJSEngine();
      if(host.signal.aborted||e.generation!==requested||valid&&!valid())return;
      const doc=e.doc,p=automationNode(doc,id).program;
      if(p!==source)throw Error(tr("程序已改变，请重新操作"));
      if(id&&doc.objects[id]?.interaction?.disabled)throw Error(tr("控件已停用"));
      const key=id?parentScope(doc,id)??null:null,track=tracks.get(key);
      const current=states.get(id)??{};
      const result=automationCommand(doc,{op:"runAutomation",id,event,value,time:track?.time??0,playing:track?.playing??false},
        available,current,host.web&&{status:host.web.status,event:web});
      const send=result.web&&host.web?.prepare(result.web);
      if(result.web&&!send)throw Error(tr("请先在画布上加载网页。"));
      if(result.changes.length&&!e.commitEdit({label:tr("运行程序"),patches:result.changes},requested))
        throw Error(tr("无法应用程序结果，请检查锁定或隐藏的对象"));
      send?.();
      const state=result.state??{};
      states.set(id,state);
      if(track?.owner===id)track.state=state;
      if(result.clock)timer(key,id,p,result.clock,state);
      else if(tracks.size)paint();
      return result.report;
    };
    const job=pending.then(actual);
    pending=job.then(()=>{},()=>{});
    return job;
  }
  host.web?.subscribe((id,event,valid)=>{
    const handler=automationNode(e.doc,id).program?.event;
    if((handler==="web"||handler===event.type)&&valid())
      void fire(id,handler,undefined,event,valid).catch(error=>report((error as Error).message));
  },host.signal);
  function handle(id:string,inline?:string){
    const c=e.doc.objects[id]?.interaction,node=automationNode(e.doc,id);
    if(!c)return false;
    const event=c.kind==="button"?"press":"change";
    if(node.program?.event!==event&&!(event==="change"&&node.bindings?.value?.twoWay&&!node.program))return false;
    const value=inline??(["switch","task","checkbox"].includes(c.kind)?String(c.value!=="true"):undefined);
    void fire(id,event,value).catch(error=>report((error as Error).message));
    return true;
  }
  const unsub=e.listen(()=>{
    if(generation!==e.generation){clear();generation=e.generation;}
    else if(tracks.size)schedule(true);
  });
  observeViewportVisibility(hidden=>{
    suspended=hidden;
    if(hidden){cancelAnimationFrame(scheduled);scheduled=0;return;}
    if(!tracks.size&&!shown)return;
    const now=performance.now();
    for(const t of tracks.values())t.last=now;
    schedule(true);
  },host.signal);
  host.signal.addEventListener("abort",()=>{unsub();clear();},{once:true});
  document.addEventListener("keydown",event=>{
    if(event.key==="Escape"&&tracks.size&&!event.defaultPrevented&&!document.querySelector("dialog[open]"))clear();
  },{signal:host.signal});
  return {handle,fire,read,clear};
}

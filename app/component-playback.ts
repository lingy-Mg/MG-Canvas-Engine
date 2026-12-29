import {tr} from "./i18n.ts";
import type {Interaction} from "../core/interactions.ts";
import {prepareTimeline,timelineRoutes,timelineScript,type AnimationFrame} from "../features/interaction-animation.ts";
import {lookup} from "../features/interaction-edits.ts";
import {enabled} from "../features/interaction-values.ts";
import type {Program,Intent} from "../features/interaction-script.ts";
import {runtimeCommit} from "../features/runtime-commit.ts";
import {isComponent} from "../features/components.ts";
import {privateRuntime,runtimeText,type AppEvent} from "../features/interaction-runtime.ts";
import {appendHistory,traceMetadata,type History} from "./runtime-history.ts";
import {compileExtended} from "./interaction-runner.ts";
import {refreshReadout} from "./component-face.ts";
import {btn,dialog,el,type Host} from "./interaction-ui.ts";
import {observeViewportVisibility} from "./viewport-lifecycle.ts";

type Track=ReturnType<typeof prepareTimeline>;
type Instance={
  id:string;config:Interaction;program:Program;track:Track;
  time:number;playing:boolean;started:boolean;frame?:AnimationFrame;last:number;
  generation:symbol;doc:Host["editor"]["doc"];history:History;
};
type Action={key:string;kind:"press"|"reset"|"seek"|"event";value?:string};
type Route={id:string;kind:Action["kind"]};
type Opening={doc:Instance["doc"];queue:Action[]};
const MAX_ACTIVE=32;
const caption=(p:Instance)=>p.playing?tr("暂停"):p.time>=p.track.duration?tr("重新播放"):tr("继续");
const errorText=(err:unknown)=>err instanceof Error?err.message:String(err);

/** An instance is owned by the primary button's stable id. Only a deliberate save
 * from a button event can leave this workspace and enter the document's history. */
export function componentPlayback(host:Host,face:(id:string)=>HTMLElement|undefined,redraw:(id:string)=>void,
                                  controls:ReadonlySet<string>,inspect:()=>void){
  const {editor:e,signal}=host;
  const active=new Map<string,Instance>(),opening=new Map<string,Opening>();
  const errors=new Map<string,{message:string;history?:History}>(),routes=new WeakMap<Interaction,ReturnType<typeof timelineRoutes>>();
  let routed:Map<string,Route[]>|undefined,merged:AnimationFrame|undefined,raf=0,recent:string|undefined;
  let suspended=false;
  const available=(id:string)=>!!e.doc.objects[id]&&!e.isLocked(id)&&!e.isHidden(id)&&!host.covered(id);
  const usable=(id:string,c?:Interaction)=>!!c&&available(id)&&!c.disabled&&!c.settings?.readOnly&&
    c.settings?.feedback!=="loading"&&enabled(lookup(e.doc),id,c);
  const title=(id:string)=>{
    const item=e.doc.objects[id];
    return item?.kind==="shape"&&item.label||id;
  };
  function fail(id:string,err:unknown,history?:History,redacted=active.get(id)?.track.redacted){
    const config=e.doc.objects[id]?.interaction;
    const message=redacted||config&&privateRuntime(config,lookup(e.doc))?tr("含敏感输入的应用执行失败，详细值已隐藏"):runtimeText(errorText(err),320);
    if(errors.size>=MAX_ACTIVE)errors.delete(errors.keys().next().value!);
    errors.set(id,{message,history});
    host.notify(title(id)+" · "+message,true);inspect();
  }
  function record(p:Instance,a:Action,receipt?:AppEvent,error?:unknown,time=p.time){
    if(p.track.redacted)return;
    const alias=a.kind==="event"?p.track.events.get(a.key)??a.key:a.kind;
    const before=p.track.inputs[alias]??e.doc.objects[a.key]?.interaction?.value??"";
    p.history=appendHistory(p.history,{
      doc:e.doc,config:p.config,program:p.program,time,sourceId:a.key,event:alias,
      state:p.track.state,receipt,error,reason:a.kind==="seek"?tr("画面计算失败"):tr("事件执行失败"),
      input:error!==undefined&&a.value!==undefined?{from:runtimeText(before),to:runtimeText(a.value)}:undefined
    });
  }
  function read(ids?:readonly string[]){
    const wanted=ids&&new Set(ids);
    return [...active.values()].filter(p=>!wanted||wanted.has(p.id)).map(({id,track,time,playing,history})=>({
      id,time:Number(time.toFixed(3)),duration:track.duration,playing,
      ...(track.redacted?{state:{},trace:[],redacted:true as const}:{state:{...track.state},trace:traceMetadata(history)})
    }));
  }
  function join(){
    const frames=[...active.values()].flatMap(p=>p.frame?[p.frame]:[]);
    if(frames.length<2)return frames[0];
    const result:AnimationFrame={objects:new Map(),hidden:new Set(),values:new Map(),displays:new Map(),disabled:new Set()};
    for(const frame of frames){
      for(const [id,value] of frame.objects)result.objects.set(id,value);
      for(const [id,value] of frame.values)result.values.set(id,value);
      for(const [id,value] of frame.displays)result.displays.set(id,value);
      for(const id of frame.hidden)result.hidden.add(id);
      for(const id of frame.disabled)result.disabled.add(id);
    }
    return result;
  }
  function sample(p:Instance){
    const frame=p.track.sample(p.time,p.playing),button=e.doc.objects[p.id];
    if(p.started&&p.track.duration&&button.kind==="shape")frame.objects.set(p.id,{...button,label:caption(p)});
    // Reject a conflicting frame before publishing any part of it. A conditional
    // branch may begin drawing a shared object well after startup.
    for(const other of active.values()){
      if(other===p||!other.frame)continue;
      for(const key of frame.objects.keys())if(other.frame.objects.has(key)){
        throw new Error("「"+title(other.id)+tr("」正在使用 ")+title(key)+tr("，请先结束它或改用独立对象"));
      }
    }
    return frame;
  }
  function schedule(){
    if(!raf&&!suspended&&[...active.values()].some(p=>p.playing))raf=requestAnimationFrame(tick);
  }
  function syncControls(){
    for(const p of active.values()){
      if(p.started&&p.track.duration){
        const button=face(p.id)?.querySelector<HTMLButtonElement>(".mc-action"),text=caption(p);
        if(button&&button.textContent!==text){
          button.textContent=text;button.setAttribute("aria-label",text);
        }
      }
      if(!p.track.seek)continue;
      const node=face(p.track.seek),range=node?.querySelector<HTMLInputElement>('input[type="range"]');
      if(range){
        const min=Number(range.min||0),max=Number(range.max||100);
        range.value=String(min+(max-min)*p.time/p.track.duration);
        const output=node?.querySelector("output");
        const text=range.value+(e.doc.objects[p.track.seek]?.interaction?.settings?.unit??"");
        if(output&&output.value!==text)output.value=text;
        if(range.getAttribute("aria-valuetext")!==text)range.setAttribute("aria-valuetext",text);
      }
    }
    if(!merged)return;
    for(const [id,value] of merged.values){
      const node=face(id),bar=node?.querySelector("progress");
      if(!node||!bar)continue;
      if(bar.value===value)continue;
      bar.value=value;
      const amount=node.querySelector<HTMLElement>(".mc-amount"),text=Math.round(value)+"%";
      if(amount){
        const content=amount.querySelector("span")??amount;
        if(content.textContent!==text)content.textContent=text;
        if(amount.style.getPropertyValue("--mc-ratio")&&amount.style.getPropertyValue("--mc-ratio")!==text)
          amount.style.setProperty("--mc-ratio",text);
      }
      const needle=node.querySelector<SVGPathElement>(".mc-gauge path[pathLength]");
      if(needle){
        needle.setAttribute("stroke-dasharray",value+" 100");
        needle.style.visibility=value?"":"hidden";
      }
    }
  }
  function publish(){
    const prev=merged;
    merged=join();host.animation(merged);
    if(signal.aborted)return;
    // Restore controls that left the projection. Ordinary inputs, display variants
    // and disabled states only rebuild when their projected values really change.
    if(prev)for(const [key,o] of prev.objects)
      if(o.interaction&&!merged?.objects.has(key))redraw(key);
    if(merged)for(const [key,o] of merged.objects){
      const next=o.interaction;
      if(!next||next.kind==="progress")continue;
      const old=(prev?.objects.get(key)??e.doc.objects[key])?.interaction;
      if(old?.disabled!==next.disabled){redraw(key);continue;}
      if(old?.value===next.value)continue;
      const node=face(key);
      if(!node)continue;
      if(next.kind==="display"&&isComponent(o)&&refreshReadout(node,o))continue;
      if(next.kind==="range"){
        const field=node.querySelector<HTMLInputElement>('input[type="range"]');
        if(field&&next.value!==undefined&&field.value!==next.value){
          field.value=next.value;
          field.oninput?.call(field,new InputEvent("input"));
        }
      }else redraw(key);
    }
    syncControls();inspect();schedule();
  }
  function finish(id:string){
    opening.delete(id);errors.delete(id);
    if(active.delete(id))publish();
    else inspect();
  }
  function clear(){
    opening.clear();errors.clear();routed=undefined;recent=undefined;
    cancelAnimationFrame(raf);raf=0;
    if(!active.size)return;
    active.clear();publish();
  }
  function tick(now:number){
    raf=0;if(suspended)return;
    let changed=false;
    for(const p of active.values()){
      if(!p.playing)continue;
      if(e.busy){p.last=now;continue;}
      const dt=Math.min(.25,Math.max(0,now-p.last)/1000);
      if(dt<1/36)continue;
      const before=p.time;
      p.last=now;p.time+=dt*p.track.speed;
      if(p.time>=p.track.duration){
        if(p.track.repeat)p.time%=p.track.duration;
        else{p.time=p.track.duration;p.playing=false;}
      }
      try{p.frame=sample(p);}
      catch(err){
        record(p,{kind:"seek",key:p.id},undefined,err);
        p.time=before;p.playing=false;
        try{p.frame=sample(p);}catch{/* Keep the last valid frame if the pause branch also failed. */}
        fail(p.id,err);
      }
      changed=true;
    }
    if(changed)publish();else schedule();
  }
  function reconcile(permissions=false){
    routed=undefined;
    let changed=false;
    for(const id of errors.keys())if(!active.has(id)||!timelineScript(e.doc.objects[id]?.interaction))errors.delete(id);
    for(const p of active.values()){
      if(e.generation!==p.generation||e.doc.objects[p.id]?.interaction!==p.config||!usable(p.id,p.config)){
        active.delete(p.id);changed=true;continue;
      }
      if(!permissions&&p.doc===e.doc)continue;
      const groupChange=p.doc.flowGroups?.members!==e.doc.flowGroups?.members;
      const deps=p.program.dependencies??[];
      const changedSource=deps.some(id=>!available(id)||p.doc.objects[id]?.interaction?.script!==e.doc.objects[id]?.interaction?.script)||
        p.program.libraries?.some(name=>p.doc.scriptLibrary?.[name]!==e.doc.scriptLibrary?.[name]);
      const touched=permissions||groupChange||changedSource||deps.some(id=>p.doc.objects[id]!==e.doc.objects[id])||
        [...p.frame?.objects.keys()??[]].some(id=>p.doc.objects[id]!==e.doc.objects[id])||
        Object.values(p.config.aliases??{}).some(ref=>p.doc.objects[ref.id]!==e.doc.objects[ref.id]);
      p.doc=e.doc;
      if(!touched)continue;
      try{
        if(changedSource)throw new Error(tr("引用的脚本已修改或不可用，应用已停止，请重新运行"));
        const next=prepareTimeline(e.doc,p.config,p.program,available);
        if(next.redacted!==p.track.redacted)throw new Error(tr("输入的隐私设置已变化，应用已停止，请重新运行"));
        if(next.app)next.restore(p.track.state,p.track.trace,p.track.inputs);
        p.track=next;p.frame=sample(p);
      }catch(err){active.delete(p.id);fail(p.id,err);}
      changed=true;
    }
    if(changed)publish();
  }
  function seek(id:string,time:number){
    const p=active.get(id);
    if(!p||!p.track.duration||!Number.isFinite(time)||!usable(id,p.config))return;
    const old={time:p.time,started:p.started,playing:p.playing};
    p.time=Math.max(0,Math.min(p.track.duration,time));p.playing=false;p.started=true;
    try{
      // Pure sampling. Scrubbing and stepping must not replay press, reset or save.
      p.frame=sample(p);errors.delete(id);recent=id;
    }catch(err){
      record(p,{kind:"seek",key:id},undefined,err);
      Object.assign(p,old);fail(id,err);return;
    }
    publish();
  }
  function submit(p:Instance,a:Action){
    const {id,track}=p,control=e.doc.objects[a.key]?.interaction;
    if(!usable(id,p.config)||!usable(a.key,control)||p.frame?.disabled.has(a.key))throw new Error(tr("控件暂不可用"));
    function initiallyDisabled(){
      // No script runs on file open. A first click may reveal an initially
      // disabled control. Publish that frame without running its event handler.
      if(a.kind==="event"&&!p.frame&&p.program.app?.hasDisabled){
        const initial=sample(p);
        if(initial.disabled.has(a.key)){
          p.frame=initial;recent=id;errors.delete(id);
          publish();
          host.notify("「"+title(a.key)+tr("」当前不可用，请先满足应用设置的条件"),true);
          return true;
        }
      }
      return false;
    }
    if(initiallyDisabled())return;
    if(a.kind==="reset"&&!track.app){finish(id);return;}
    const old={time:p.time,started:p.started,playing:p.playing,last:p.last,frame:p.frame};
    const prior={state:track.state,trace:track.trace,inputs:track.inputs};
    let intents:readonly Intent[]=[];
    try{
      function dispatchAction(){
        if(a.kind==="seek"){
          if(track.seek!==a.key)throw new Error(tr("请检查时间轴滑块"));
          const min=control?.min??0,max=control?.max??100;
          if(!(max>min)||!Number.isFinite(Number(a.value)))throw new Error(tr("时间轴范围无效"));
          p.time=Math.min(1,Math.max(0,(Number(a.value)-min)/(max-min)))*track.duration;
          p.playing=false;p.started=true;
        }else if(a.kind==="reset"){
          p.time=0;p.playing=p.started=false;track.dispatch("reset");
        }else if(a.kind==="press"){
          const begin=!p.started||!track.duration||p.time>=track.duration;
          if(begin)p.time=0;
          if(begin&&track.app)intents=track.dispatch("press","",p.time).writes??[];
          if(track.duration){p.started=true;p.playing=!p.playing;p.last=performance.now();}
        }else{
          const alias=track.events.get(a.key);
          if(!alias)throw new Error(tr("事件入口已变化"));
          intents=track.dispatch(alias,a.value??"",p.time,p.playing).writes??[];
        }
      }
      dispatchAction();
      p.frame=sample(p);
      if(intents.length)commitWrites(intents);
      function commitWrites(intents:readonly Intent[]){
        if(a.kind==="seek"||a.kind==="reset"||control?.kind!=="button")throw new Error(tr("仅按钮可保存数据"));
        const tx=runtimeCommit(e.doc,p.config,intents,available);
        if(tx&&!e.commitEdit(tx,p.generation))throw new Error(tr("未能保存数据，请检查当前编辑、锁定或隐藏状态"));
      }
      if(active.get(id)===p){
        if(track.trace!==prior.trace)record(p,a,track.trace.at(-1));
        recent=id;errors.delete(id);
      }
    }catch(err){
      Object.assign(p,old);
      if(track.app)track.restore(prior.state,prior.trace,prior.inputs);
      throw err;
    }
    publish();
  }
  function invoke(id:string,a:Action){
    const c=e.doc.objects[id]?.interaction;
    if(!c||!timelineScript(c)||!usable(id,c)){redraw(a.key);return;}
    const reject=(err:unknown)=>{fail(id,err);redraw(a.key);};
    const send=(p:Instance,event:Action)=>{
      try{submit(p,event);}
      catch(err){
        record(p,event,undefined,err);
        if(!p.frame)active.delete(id);
        fail(id,err,!p.frame?p.history:undefined,p.track.redacted);redraw(event.key);
      }
    };
    const instance=active.get(id);
    if(instance){send(instance,a);return;}
    const prev=opening.get(id);
    if(prev&&prev.doc===e.doc){
      // Preserve discrete taps, coalesce a slider drag during worker startup.
      if(a.kind==="seek"&&prev.queue.at(-1)?.kind==="seek")prev.queue.pop();
      if(prev.queue.length>=64){reject(tr("操作过快，请稍候重试"));return;}
      prev.queue.push(a);return;
    }
    if(a.kind==="reset")return;
    if(active.size+opening.size>=MAX_ACTIVE){reject(tr("当前应用较多，请先结束部分应用"));return;}
    const doc=e.doc,generation=e.generation,request={doc,queue:[a]};
    opening.set(id,request);
    void compileExtended(c,lookup(doc),signal,available).then(program=>{
      if(opening.get(id)!==request||signal.aborted||generation!==e.generation)return;
      if(doc!==e.doc||!usable(id,c))throw new Error(tr("画板已更新，请重试"));
      const track=prepareTimeline(doc,c,program,available);
      const p:Instance={id,config:c,program,track,time:0,playing:false,started:false,last:performance.now(),generation,doc,history:[]};
      active.set(id,p);
      for(const event of request.queue){
        if(active.get(id)!==p)break;
        send(p,event);
      }
    }).catch(err=>{
      if(opening.get(id)===request&&!signal.aborted){
        reject(err);
        for(const event of request.queue)if(event.key!==a.key)redraw(event.key);
      }
    }).finally(()=>{if(opening.get(id)===request)opening.delete(id);});
  }
  function request(id:string,a:Action){
    const control=e.doc.objects[a.key]?.interaction;
    const confirm=control?.kind==="button"&&a.kind!=="reset"&&(control.settings?.confirm||e.doc.objects[id]?.interaction?.settings?.confirm);
    if(!confirm){invoke(id,a);return;}
    const d=dialog(host,tr("确认操作")),doc=e.doc,generation=e.generation;
    d.body.append(el("p",confirm));d.foot.append(btn(tr("取消"),d.close),btn(tr("确定"),()=>{
      if(doc!==e.doc||generation!==e.generation)return d.error(tr("画板已更新，请重试"));
      d.close();invoke(id,a);
    },"primary"));
  }
  async function play(id:string,c:Interaction,preview:boolean){
    if(!timelineScript(c)||!usable(id,c))throw new Error(tr("应用按钮不可用"));
    if(!preview){request(id,{key:id,kind:"press"});return;}
    const doc=e.doc,program=await compileExtended(c,lookup(doc),signal,available);
    if(doc!==e.doc||signal.aborted)return;
    const track=prepareTimeline(doc,c,program,available);
    track.sample(0);if(track.duration)track.sample(track.duration);
    host.notify(track.duration?tr("已检查 ")+track.duration+tr(" 秒的动画，点击画布按钮播放"):tr("已检查应用初始画面，点击画布组件运行"),true);
  }
  function index(){
    // Index declared routes on first use. Opening a board never executes an app.
    const map=new Map<string,Route[]>(),get=lookup(e.doc);
    for(const id of controls){
      const c=e.doc.objects[id]?.interaction;
      if(!c||!timelineScript(c)||!c.aliases)continue;
      // Resolve shared listeners again after every revision. If a source has
      // become unavailable, still intercept previously local input so it cannot
      // fall through into a document edit. Compilation rechecks all providers.
      const external=/\b(?:instance|use)\b/.test(c.script!);
      let r=external?undefined:routes.get(c);
      if(!r){
        try{r=timelineRoutes(c,get,available);}
        catch{r=routes.get(c);}
        if(!r)continue;
        routes.set(c,r);
      }
      function add(key:string,kind:Action["kind"]){
        const list=map.get(key)??[];
        list.push({id,kind});map.set(key,list);
      }
      if(r.seek)add(r.seek,"seek");
      if(r.reset)add(r.reset,"reset");
      for(const key of r.events.keys())add(key,"event");
    }
    return map;
  }
  function intercept(key:string,value?:string,continuous=false){
    const c=e.doc.objects[key]?.interaction;
    if(!c||c.target||c.script||c.command||c.effects?.length||c.trigger)return false;
    const found=(routed??=index()).get(key);
    if(!found?.length)return false;
    if(continuous&&!found.some(r=>r.kind==="seek"))return false;
    const running=found.filter(r=>active.has(r.id));
    const candidates=running.length?running:found.filter(r=>usable(r.id,e.doc.objects[r.id]?.interaction));
    if(candidates.length!==1){
      host.notify(candidates.length?tr("此控件关联多个应用，请先运行其中一个或改用独立控件"):tr("关联应用不可用"),true);
      redraw(key);return true;
    }
    const {id,kind}=candidates[0];
    if(kind==="seek"&&value===undefined)return true;
    request(id,{key,kind,value});return true;
  }
  function info(id:string){
    const p=active.get(id),err=errors.get(id);
    return {track:p?.track,time:p?.time??0,playing:p?.playing??false,error:err?.message,history:p?.history??err?.history};
  }
  signal.addEventListener("abort",clear,{once:true});
  observeViewportVisibility(hidden=>{
    suspended=hidden;
    cancelAnimationFrame(raf);raf=0;
    if(hidden)return;
    for(const p of active.values())p.last=performance.now();
    schedule();
  },signal);
  window.addEventListener("keydown",ev=>{
    if(ev.key!=="Escape"||ev.isComposing||e.busy||document.querySelector("dialog[open]")||
      (ev.target as Element)?.closest?.("textarea,input:not([type=range]),[contenteditable=true]"))return;
    const id=recent&&active.has(recent)?recent:[...active.keys()].at(-1);
    if(id)finish(id);
  },{signal});
  return {play,seek,intercept,syncControls,reconcile,clear,read,info,finish,
    projection:(id:string)=>merged?.objects.get(id),
    reset:(id:string)=>invoke(id,{kind:"reset",key:id})};
}

export type ComponentPlayback=ReturnType<typeof componentPlayback>;

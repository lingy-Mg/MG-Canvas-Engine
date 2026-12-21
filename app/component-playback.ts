import type {Interaction} from "../core/interactions.ts";
import {prepareTimeline,timelineScript,type AnimationFrame} from "../features/interaction-animation.ts";
import {lookup} from "../features/interaction-edits.ts";
import {enabled} from "../features/interaction-values.ts";
import {timelineHeader,tokenize,type Program} from "../features/interaction-script.ts";
import {compileExtended} from "./interaction-runner.ts";
import type {Host} from "./interaction-ui.ts";

/** One transient preview per workbench. The player owns no document objects or history entries. */
export function componentPlayback(host:Host,face:(id:string)=>HTMLElement|undefined,refresh:()=>void,controls:ReadonlySet<string>){
  const {editor:e,signal}=host;
  type Playback={id:string;config:Interaction;program:Program;track:ReturnType<typeof prepareTimeline>;
    time:number;playing:boolean;frame?:AnimationFrame;last:number;generation:number;doc:typeof e.doc};
  let current:Playback|undefined,raf=0,sequence=0;
  let pending:{seek:string;value:string;reset?:string}|undefined;
  const available=(id:string)=>!!e.doc.objects[id]&&!e.isLocked(id)&&!e.isHidden(id)&&!host.covered(id);
  const usable=(id:string,c:Interaction)=>available(id)&&!c.disabled&&!c.settings?.readOnly&&
    c.settings?.feedback!=="loading"&&enabled(lookup(e.doc),id,c);
  function clear(){
    sequence++;pending=undefined;
    if(!current)return;
    cancelAnimationFrame(raf);raf=0;current=undefined;
    host.animation();if(!signal.aborted)refresh();
  }
  function fail(err:unknown){
    clear();host.notify((err as Error).message||"动画预演失败",true);
  }
  function syncControls(previous?:AnimationFrame){
    const p=current;
    if(!p)return;
    const button=face(p.id)?.querySelector<HTMLButtonElement>(".mc-action");
    const caption=p.playing?"暂停":p.time>=p.track.duration?"重新播放":"继续";
    if(button&&button.textContent!==caption){
      button.textContent=caption;button.setAttribute("aria-label",caption);
    }
    if(p.track.seek){
      const node=face(p.track.seek),range=node?.querySelector<HTMLInputElement>('input[type="range"]');
      if(range){
        const min=Number(range.min||0),max=Number(range.max||100);
        range.value=String(min+(max-min)*p.time/p.track.duration);
        const output=node?.querySelector("output");
        const text=range.value+(e.doc.objects[p.track.seek]?.interaction?.settings?.unit??"");
        if(output)output.value=text;
        range.setAttribute("aria-valuetext",text);
      }
    }
    if(p.frame)for(const id of new Set([...p.frame.values.keys(),...previous?.values.keys()??[]])){
      const value=p.frame.values.get(id)??(Number(e.doc.objects[id]?.interaction?.value)||0);
      const node=face(id),bar=node?.querySelector("progress");
      if(!node||!bar)continue;
      bar.value=value;
      const amount=node.querySelector<HTMLElement>(".mc-amount"),text=Math.round(value)+"%";
      if(amount){
        const content=amount.querySelector("span")??amount;
        if(content.textContent!==text)content.textContent=text;
        amount.style.setProperty("--mc-ratio",text);
      }
      node.querySelector(".mc-gauge path[pathLength]")?.setAttribute("stroke-dasharray",value+" 100");
    }
  }
  function paint(){
    const p=current;if(!p)return;
    try{
      const previous=p.frame;
      p.frame=p.track.sample(p.time,p.playing);
      const button=e.doc.objects[p.id];
      if(button.kind==="shape")p.frame.objects.set(p.id,{...button,label:p.playing?"暂停":p.time>=p.track.duration?"重新播放":"继续"});
      host.animation(p.frame);
      syncControls(previous);
      if(p.playing&&!raf&&!document.hidden)raf=requestAnimationFrame(tick);
    }catch(err){fail(err);}
  }
  function tick(now:number){
    raf=0;
    const p=current;
    if(!p?.playing||document.hidden)return;
    // Never catch up a background tab or accumulate time spent editing the canvas.
    const dt=Math.min(.25,Math.max(0,now-p.last)/1000);
    if(e.busy){p.last=now;raf=requestAnimationFrame(tick);return;}
    if(dt<1/36){raf=requestAnimationFrame(tick);return;}
    p.last=now;
    p.time+=dt*p.track.speed;
    if(p.time>=p.track.duration){
      if(p.track.repeat)p.time%=p.track.duration;
      else {p.time=p.track.duration;p.playing=false;}
    }
    paint();
  }
  function reconcile(){
    const p=current;if(!p)return;
    if(e.generation!==p.generation||e.doc.objects[p.id]?.interaction!==p.config||!usable(p.id,p.config)){
      clear();return;
    }
    if(e.doc!==p.doc){
      // Editing geometry should resume at the authored positions. Changes of plain input
      // controls (speed, switches, choices…) can be sampled at the current time.
      if(e.doc.flowGroups?.members!==p.doc.flowGroups?.members||
        Object.values(p.config.aliases??{}).some(ref=>{
          const before=p.doc.objects[ref.id],after=e.doc.objects[ref.id];
          return before!==after&&(!before?.interaction||!after?.interaction);
        })){clear();return;}
      try{p.track=prepareTimeline(e.doc,p.config,p.program,available);p.doc=e.doc;paint();}
      catch(err){fail(err);}
    }
  }
  async function play(id:string,c:Interaction,preview:boolean,fromSlider=false){
    if(!timelineScript(c)||!usable(id,c))throw new Error("时间轴按钮不可用");
    if(current?.id===id&&!preview){
      const p=current;
      if(p.time>=p.track.duration)p.time=0;
      p.playing=!p.playing;p.last=performance.now();paint();return;
    }
    const seq=++sequence,doc=e.doc;
    const program=await compileExtended(c,lookup(doc),signal);
    if(seq!==sequence||doc!==e.doc||signal.aborted||!usable(id,c))return;
    const track=prepareTimeline(doc,c,program,available);
    track.sample(0);track.sample(track.duration);
    if(preview){host.notify("已检查 "+track.duration+" 秒的动画，点击画布按钮播放",true);return;}
    const seek=fromSlider?pending:undefined;
    clear();
    current={id,config:c,program,track,time:0,playing:!seek,generation:e.generation,doc,last:performance.now()};
    if(seek){intercept(seek.seek,seek.value);return;}
    paint();
  }
  // Resolve exclusively owned transport controls on first use. No evaluation on document load.
  function ownerOf(id:string){
    const input=e.doc.objects[id]?.interaction;
    if(!input||!["range","button"].includes(input.kind)||input.target||input.script||input.command||input.effects?.length||input.settings?.confirm)return;
    let match:{id:string;c:Interaction;seek?:string;reset?:string}|undefined;
    for(const key of controls){
      const c=e.doc.objects[key]?.interaction;
      if(!c||!timelineScript(c)||!Object.values(c.aliases??{}).some(ref=>ref.id===id)||!usable(key,c))continue;
      try{
        const header=timelineHeader(tokenize(c.script!),alias=>Object.hasOwn(c.aliases!,alias));
        if(!header)continue;
        const {seek,reset}=header.timeline;
        const refs={seek:seek&&c.aliases?.[seek]?.id,reset:reset&&c.aliases?.[reset]?.id};
        if(refs.seek!==id&&refs.reset!==id)continue;
        if(match)return;
        match={id:key,c,...refs};
      }catch{/* A malformed script is diagnosed by its own play button. */}
    }
    return match;
  }
  function intercept(id:string,value?:string){
    const p=current;
    if(!p){
      if(pending?.reset===id){clear();refresh();return true;}
      if(pending?.seek===id&&value!==undefined){pending.value=value;return true;}
      const owner=ownerOf(id);
      if(!owner)return false;
      if(owner.reset===id)return true;
      if(owner.seek!==id||value===undefined)return false;
      const request=pending={seek:id,value,reset:owner.reset};
      void play(owner.id,owner.c,false,true).catch(fail).finally(()=>{
        if(pending===request){pending=undefined;refresh();}
      });
      return true;
    }
    if(id===p.track.reset){clear();return true;}
    if(id!==p.track.seek||value===undefined)return false;
    const c=e.doc.objects[id]?.interaction;
    const min=c?.min??0,max=c?.max??100;
    if(max>min){
      p.time=Math.min(1,Math.max(0,(Number(value)-min)/(max-min)))*p.track.duration;
      p.playing=false;paint();
    }
    return true;
  }
  signal.addEventListener("abort",clear,{once:true});
  document.addEventListener("visibilitychange",()=>{
    if(!current)return;
    cancelAnimationFrame(raf);raf=0;current.last=performance.now();
    if(!document.hidden)paint();
  },{signal});
  window.addEventListener("keydown",ev=>{
    if(ev.key==="Escape"&&current&&!ev.isComposing&&!e.busy&&!document.querySelector("dialog[open]")&&
      !(ev.target as Element)?.closest?.("textarea,input:not([type=range]),[contenteditable=true]"))clear();
  },{signal});
  return {play,intercept,syncControls,reconcile,clear};
}

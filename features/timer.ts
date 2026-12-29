import {maxTimerSeconds,maxTimerSplits,type TimerProgress,type TimerObject} from "../core/timer.ts";
import type {BoardDocument} from "../core/document.ts";
import {withTimerProgress} from "../core/history.ts";

// A round belongs to one card in one window. Only the displayed reading is
// rounded to whole seconds. The saved card has no timestamps.
export const minute=60_000;
export const maxCountdown=maxTimerSeconds*1000;
export type Round=Readonly<{duration:number|null;elapsed:number;splits?:readonly number[];showEnd?:boolean} & (
  | {phase:"running";origin:number}
  | {phase:"paused"}
  | {phase:"result"}
  | {phase:"stopping";resume:boolean}
  | {phase:"finished";duration:number;deadline:number}
)>;
export type TimerAction="tick"|"pause"|"resume"|"more"|"less"|"stop"|"cancel"|"split"|"when";

// Keep the two entry fields in minutes and seconds, even for durations whose
// running clock is displayed as h:mm:ss.
export function countdownFields(duration:number){
  return {minutes:two(Math.floor(duration/minute)),seconds:two(Math.floor(duration/1000)%60)};
}

export function parseCountdown(text:string){
  const match=/^(\d{1,2})\s*:\s*([0-5]?\d)$/.exec(text.normalize("NFKC").trim());
  return match?countdownFields(Number(match[1])*minute+Number(match[2])*1000):null;
}

export function stepCountdown(minutes:string,seconds:string,unit:"minutes"|"seconds",direction:1|-1){
  const m=Number(minutes),s=Math.min(59,Number(seconds));
  if(unit==="minutes")return countdownFields(Math.min(99,Math.max(0,m+direction))*minute+s*1000);
  return countdownFields(Math.min(maxCountdown,Math.max(0,m*minute+(s+direction)*1000)));
}

export function startRound(duration:number|null,now:number):Round{
  return {phase:"running",duration,elapsed:0,origin:now};
}

export function restoreRound(progress:TimerProgress):Round{
  return {phase:"paused",elapsed:progress.elapsedMs,duration:progress.durationSeconds===undefined?null:progress.durationSeconds*1000,
    ...(progress.splitsMs?{splits:progress.splitsMs}:{})};
}
export function elapsedAt(round:Round,now:number){
  const time=round.phase==="running"?now-round.origin:
    round.phase==="finished"?round.duration+(now-round.deadline):round.elapsed;
  return Math.min(Number.MAX_SAFE_INTEGER,Math.max(round.elapsed,time));
}
export function timerProgress(round:Round,now:number):TimerProgress{
  return {elapsedMs:elapsedAt(round,now),...(round.duration===null?{}:{durationSeconds:round.duration/1000}),
    ...(round.splits?.length?{splitsMs:round.splits}:{})};
}

// Take a single time sample for all cards, including off-screen clocks. Never
// mutate the edit history or consume a pending alarm while preparing a save.
export function snapshotTimers(doc:BoardDocument,runs:ReadonlyMap<string,{item:TimerObject;round:Round}>,
    cleared:ReadonlySet<string>,now:number):BoardDocument{
  const changes=new Map<string,TimerProgress|undefined>();
  for(const [id,{item,round}] of runs){
    if(doc.objects[id]!==item)continue;
    if(item.progress&&round.phase==="paused"&&item.progress.elapsedMs===round.elapsed&&
      item.progress.durationSeconds===(round.duration===null?undefined:round.duration/1000)&&item.progress.splitsMs===round.splits)continue;
    changes.set(id,timerProgress(round,now));
  }
  for(const id of cleared){
    const item=doc.objects[id];
    if(item?.kind!=="timer"||!item.progress||runs.has(id))continue;
    changes.set(id,undefined);
  }
  return withTimerProgress(doc,changes);
}

export function overtime(round:Round){
  return round.duration!==null&&round.elapsed>=round.duration;
}
/** Out of view, only a countdown deadline needs a wake-up. */
export function nextRoundAt(round:Round,visible:boolean){
  if(round.elapsed===Number.MAX_SAFE_INTEGER)return Infinity;
  if(round.phase==="finished")return visible?round.deadline+1000*(1+Math.floor((round.elapsed-round.duration)/1000)):Infinity;
  if(round.phase!=="running")return Infinity;
  const deadline=round.duration===null?Infinity:round.origin+round.duration;
  return visible?Math.min(deadline,round.origin+1000*(1+Math.floor(round.elapsed/1000))):deadline;
}

export function canAdjust({phase,duration,elapsed}:Round,direction:"more"|"less"){
  if(duration===null||phase==="stopping"||elapsed>=duration)return false;
  return direction==="more"?duration+minute<=maxCountdown:duration-elapsed>minute;
}

export function updateRound(round:Round,action:TimerAction,now:number):Round{
  const {phase,duration}=round;
  const elapsed=elapsedAt(round,now);
  if(phase==="finished")return elapsed===round.elapsed?round:{...round,elapsed};
  const {splits,showEnd}=round;
  const base={duration,elapsed,...(splits?{splits}:{}),...(showEnd?{showEnd}:{})};
  // A throttled callback may lose the race to a click after waking the window.
  if(phase==="running"&&duration!==null&&elapsed>=duration)
    return {phase:"finished",duration,elapsed,deadline:round.origin+duration};
  if(phase==="stopping"){
    if(action!=="cancel")return round;
    return round.resume?{...base,phase:"running",origin:now-elapsed}:{...base,phase:"paused"};
  }
  if(action==="resume"&&(phase==="paused"||phase==="result"))
    return duration!==null&&elapsed>=duration?{phase:"finished",duration,elapsed,deadline:now-(elapsed-duration)}:
      {...base,phase:"running",origin:now-elapsed};
  if(phase==="result")return round;
  if(action==="stop")return duration===null?{...base,phase:"result",duration:null}:{...base,phase:"stopping",resume:phase==="running"};
  if(action==="pause"&&phase==="running")return {...base,phase:"paused"};
  const current=phase==="running"?{...round,elapsed}:round;
  return updateRunningOptions(current,action);
}

function updateRunningOptions(current:Round,action:TimerAction):Round{
  const {phase,duration,elapsed,splits,showEnd}=current;
  if(action==="split"&&duration===null&&phase==="running"&&elapsed>(splits?.at(-1)??0)&&(splits?.length??0)<maxTimerSplits)
    return {...current,splits:[...(splits??[]),elapsed]};
  if(action==="when"&&duration!==null&&phase==="running")return {...current,showEnd:!showEnd};
  if((action==="more"||action==="less")&&duration!==null&&canAdjust(current,action))
    return {...current,duration:duration+(action==="more"?minute:-minute)};
  return current;
}

function two(n:number){return String(n).padStart(2,"0");}
export function clockText(seconds:number){
  const hours=Math.floor(seconds/3600);
  return (hours?two(hours)+":":"")+two(Math.floor(seconds/60)%60)+":"+two(seconds%60);
}
export function reading({duration,elapsed}:Round){
  if(duration!==null&&elapsed>=duration+1000)return "+"+clockText(Math.floor((elapsed-duration)/1000));
  return clockText(duration===null?Math.floor(elapsed/1000):Math.ceil((duration-elapsed)/1000));
}

export function splitRows(round:Round){
  const marks=round.splits??[],last=marks.at(-1)??0;
  const ends=round.elapsed>last?[...marks,round.elapsed]:marks;
  return ends.map((end,i)=>({
    total:clockText(Math.floor(end/1000)),
    time:clockText(Math.floor(end/1000)-Math.floor((ends[i-1]??0)/1000)),
    current:i===marks.length&&round.phase!=="result"
  }));
}
export function timerNote(item:TimerObject,round:Round,t=(s:string)=>s){
  const rows=[(item.title??t("本次用时"))+"　"+reading(round)];
  if(round.splits?.length)splitRows(round).forEach(({time},i)=>rows.push(t("第 {n} 段").replace("{n}",String(i+1))+"　"+time));
  return rows.join("\n");
}

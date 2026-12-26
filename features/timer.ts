import {maxTimerSeconds} from "../core/timer.ts";

// A round belongs to one card in one window. Only the displayed reading is
// rounded to whole seconds. The saved card has no timestamps.
export const minute=60_000;
export const maxCountdown=maxTimerSeconds*1000;
export type Round=Readonly<{duration:number|null;elapsed:number} & (
  | {phase:"running";origin:number}
  | {phase:"paused"}
  | {phase:"stopping";resume:boolean}
  | {phase:"finished";duration:number;deadline:number}
)>;
export type TimerAction="tick"|"pause"|"resume"|"more"|"less"|"stop"|"cancel";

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

/** Out of view, only a countdown deadline needs a wake-up. */
export function nextRoundAt(round:Round,visible:boolean){
  if(round.phase!=="running")return Infinity;
  const deadline=round.duration===null?Infinity:round.origin+round.duration;
  return visible?Math.min(deadline,round.origin+1000*(1+Math.floor(round.elapsed/1000))):deadline;
}

export function canAdjust({phase,duration,elapsed}:Round,direction:"more"|"less"){
  if(duration===null||phase==="stopping"||phase==="finished")return false;
  return direction==="more"?duration+minute<=maxCountdown:duration-elapsed>minute;
}

export function updateRound(round:Round,action:TimerAction,now:number):Round{
  const {phase,duration}=round;
  if(phase==="finished")return round;
  const elapsed=phase==="running"?Math.max(round.elapsed,now-round.origin):round.elapsed;
  // A throttled callback may lose the race to a click after waking the window.
  if(phase==="running"&&duration!==null&&elapsed>=duration)
    return {phase:"finished",duration,elapsed:duration,deadline:round.origin+duration};
  if(phase==="stopping"){
    if(action!=="cancel")return round;
    return round.resume?{phase:"running",duration,elapsed,origin:now-elapsed}:{phase:"paused",duration,elapsed};
  }
  if(action==="stop")return {phase:"stopping",duration,elapsed,resume:phase==="running"};
  if(action==="pause"&&phase==="running")return {phase:"paused",duration,elapsed};
  if(action==="resume"&&phase==="paused")return {phase:"running",duration,elapsed,origin:now-elapsed};
  const current=phase==="running"?{...round,elapsed}:round;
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
  return clockText(duration===null?Math.floor(elapsed/1000):Math.ceil((duration-elapsed)/1000));
}

// One round belongs to the window, independent of the open project. All times
// are milliseconds. Only the displayed reading is rounded to whole seconds.
export const minute=60_000;
export const maxCountdown=100*minute-1000;
export type Round=Readonly<{duration:number|null;elapsed:number} & (
  | {phase:"running";origin:number}
  | {phase:"paused"}
  | {phase:"stopping";resume:boolean}
  | {phase:"finished";duration:number;deadline:number}
)>;
export type TimerAction="tick"|"pause"|"resume"|"more"|"less"|"stop"|"cancel";

export function startRound(duration:number|null,now:number):Round{
  return {phase:"running",duration,elapsed:0,origin:now};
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

export function clockText(seconds:number){
  const two=(n:number)=>String(n).padStart(2,"0");
  const hours=Math.floor(seconds/3600);
  return (hours?two(hours)+":":"")+two(Math.floor(seconds/60)%60)+":"+two(seconds%60);
}
export function reading({duration,elapsed}:Round){
  return clockText(duration===null?Math.floor(elapsed/1000):Math.ceil((duration-elapsed)/1000));
}

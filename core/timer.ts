import type {Id} from "./document.ts";
import type {Box} from "./geometry.ts";

// A checkpoint contains relative time only. No file can start a clock or arm an alarm.
export type TimerProgress=Readonly<{elapsedMs:number;durationSeconds?:number;splitsMs?:readonly number[]}>;
export type TimerObject=Box & Readonly<{
  id:Id; kind:"timer"; mode:"countdown"|"stopwatch"; seconds:number; audible:boolean;
  title?:string; progress?:TimerProgress;
}>;
export const maxTimerSeconds=5999;
export const maxTimerSplits=1000;
export const maxTimerTitle=40;
export const timerDefaults={width:352,height:264,rotation:0,mode:"countdown",seconds:600,audible:true} as const;
function validSeconds(n:unknown){
  return typeof n==="number"&&Number.isInteger(n)&&n>=1&&n<=maxTimerSeconds;
}
function validProgress(value:unknown,countdown:boolean){
  if(!value||typeof value!=="object"||Array.isArray(value))return false;
  const p=value as TimerProgress;
  if(!Number.isSafeInteger(p.elapsedMs)||p.elapsedMs<0)return false;
  if(countdown)return validSeconds(p.durationSeconds)&&Object.keys(p).every(k=>k==="elapsedMs"||k==="durationSeconds");
  if(!Object.keys(p).every(k=>k==="elapsedMs"||k==="splitsMs"))return false;
  if(!("splitsMs" in p))return true;
  const splits=p.splitsMs;
  if(!Array.isArray(splits)||splits.length>maxTimerSplits)return false;
  let last=0;
  for(const ms of splits){
    if(!Number.isSafeInteger(ms)||ms<=last||ms>p.elapsedMs)return false;
    last=ms;
  }
  return true;
}
export function validTimer(item:Record<string,unknown>){
  return (item.mode==="countdown"||item.mode==="stopwatch")&&typeof item.audible==="boolean"&&
    validSeconds(item.seconds)&&(!("title" in item)||typeof item.title==="string"&&!!item.title.trim()&&
      item.title.length<=maxTimerTitle&&!/[\r\n]/.test(item.title))&&
    (!("progress" in item)||validProgress(item.progress,item.mode==="countdown"));
}

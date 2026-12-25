import type {Id} from "./document.ts";
import type {Box} from "./geometry.ts";

// The duration is the configured countdown in seconds, retained in stopwatch
// mode as well. A running round has no representation in a board file.
export type TimerObject=Box & Readonly<{
  id:Id; kind:"timer"; mode:"countdown"|"stopwatch"; seconds:number; audible:boolean;
}>;
export const maxTimerSeconds=5999;
export const timerDefaults={width:352,height:264,rotation:0,mode:"countdown",seconds:600,audible:true} as const;
export function validTimer(item:Record<string,unknown>){
  return (item.mode==="countdown"||item.mode==="stopwatch")&&typeof item.audible==="boolean"&&
    typeof item.seconds==="number"&&Number.isInteger(item.seconds)&&item.seconds>=1&&item.seconds<=maxTimerSeconds;
}

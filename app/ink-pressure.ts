import {linearPressure,validPressureCurve,type InkPressureCurve} from "../features/ink-pressure.ts";

export const pressureStorageKey="mg-canvas:ink-pressure:v1";
const presets={
  linear:linearPressure,
  soft:[0,.45,.73,.9,1],
  firm:[0,.1,.27,.55,1],
  contrast:[0,.13,.5,.87,1],
  fixed:[.5,.5,.5,.5,.5],
} as const;
export type PressureMode=keyof typeof presets|"custom";
export type PressureSettings=Readonly<{mode:PressureMode;custom:InkPressureCurve}>;
export const defaultPressure:PressureSettings={mode:"linear",custom:linearPressure};
export const selectedCurve=({mode,custom}:PressureSettings):InkPressureCurve=>mode==="custom"?custom:presets[mode];

function isPressureMode(mode:unknown):mode is PressureMode{
  return typeof mode==="string"&&(mode==="custom"||Object.hasOwn(presets,mode));
}

export function parsePressureSettings(raw:string|null):PressureSettings{
  if(!raw)return defaultPressure;
  try{
    const {mode,custom}=JSON.parse(raw);
    if(isPressureMode(mode)&&validPressureCurve(custom))
      return {mode,custom};
  }catch{/* Ignore unreadable settings. */}
  return defaultPressure;
}
export function loadPressureSettings():PressureSettings{
  try{return parsePressureSettings(window.localStorage.getItem(pressureStorageKey));}
  catch{return defaultPressure;}
}
export function savePressureSettings(settings:PressureSettings):boolean{
  try{window.localStorage.setItem(pressureStorageKey,JSON.stringify(settings));return true;}
  catch{return false;}
}

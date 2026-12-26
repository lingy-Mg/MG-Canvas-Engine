import {isDirectionalMindLayout} from "../core/document.ts";
import type {MindDensity,MindDensitySettings,MindMap} from "../core/document.ts";

// The original spacing belongs to the default profile and to structured layouts.
// An explicit spacing of 10 or 26 in an old project never opts into a new profile.
export const DEFAULT_TOPIC_GAP=17;
export const MIND_PRESETS={
  compact:{spacing:10,first:66,level:33},
  default:{spacing:DEFAULT_TOPIC_GAP},
  loose:{spacing:26,first:154,level:66},
} as const;
export function mindDensity(map:MindMap):MindDensity{
  return isDirectionalMindLayout(map.layout)?map.density?.mode??"default":"default";
}
export function mindSpacing(map:MindMap):number{
  const mode=mindDensity(map);
  return mode==="default"?map.spacing??DEFAULT_TOPIC_GAP:map.density?.[mode]??MIND_PRESETS[mode].spacing;
}
function storeDensity(map:MindMap,density:MindDensitySettings):MindMap{
  if(Object.keys(density).length)return {...map,density};
  const {density:_,...base}=map;
  return base;
}
export function withMindDensity(map:MindMap,value:unknown):MindMap|undefined{
  if(!isDirectionalMindLayout(map.layout)||value!=="default"&&value!=="compact"&&value!=="loose")return;
  if(mindDensity(map)===value)return map;
  const {mode:_,...overrides}=map.density??{};
  return storeDensity(map,value==="default"?overrides:{...overrides,mode:value});
}
export function withMindSpacing(map:MindMap,value:number):MindMap|undefined{
  if(!Number.isFinite(value)||value<4||value>80)return;
  if(mindSpacing(map)===value)return map;
  const mode=mindDensity(map);
  if(mode==="default"){
    if(value!==DEFAULT_TOPIC_GAP)return {...map,spacing:value};
    const {spacing:_,...base}=map;
    return base;
  }
  const settings={...map.density};
  if(value===MIND_PRESETS[mode].spacing)delete settings[mode];
  else settings[mode]=value;
  return storeDensity(map,settings);
}


export const STRUCTURE_CHOICES={
  treeDirection:["right","left"],
  logicDirection:["right","left"],
  bracketDirection:["right","left"],
  orgDirection:["down","up"],
  timelineFlow:["off-axis","horizontal","vertical"],
  timelineScale:["calendar","equal"],
  timelineTicks:["auto","day","week","month","quarter","year"],
  fishboneDirection:["left","right"],
  fishboneFlow:["paired","above","below"],
  gridAlignment:["center","left","right"],
} as const;
type Choice=keyof typeof STRUCTURE_CHOICES;
export type MindStructureOptions=Readonly<Partial<{[Key in Choice]:typeof STRUCTURE_CHOICES[Key][number]}&{gridColumns:number}>>;
export const MAX_MIND_GRID_COLUMNS=12;

export function validStructureOption(key:string,value:unknown):boolean{
  if(key==="gridColumns")return typeof value==="number"&&Number.isInteger(value)&&value>=1&&value<=MAX_MIND_GRID_COLUMNS;
  return Object.hasOwn(STRUCTURE_CHOICES,key)&&(STRUCTURE_CHOICES[key as Choice] as readonly unknown[]).includes(value);
}

export function isMindStructureOptions(value:unknown):value is MindStructureOptions{
  return record(value)&&Object.entries(value).every(([key,setting])=>validStructureOption(key,setting));
}
function record(value:unknown):value is Record<string,unknown>{
  return value!==null&&typeof value==="object"&&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null);
}

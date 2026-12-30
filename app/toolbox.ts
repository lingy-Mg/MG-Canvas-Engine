// Stable command IDs are shared by both layout editors. A launcher can never
// be placed inside itself. The desktop editor accepts individual menu commands
// as well as canvas tools, but not the filename, status or nested application menus.
export const defaultToolbox=["place-table","tool-gantt","tool-calendar","tool-todo","tool-calculator","tool-timer","tool-tier","tool-stickers"] as const;
export const viewActions=["zen","fullscreen","settings"] as const;
export const moreActions:readonly string[]=[...viewActions,"desktop-embed","desktop-always-on-top"];
// Older layouts predate these tools. Keep existing pins and hidden entries.
export function includeTool(box:string[],id:"tool-todo"|"tool-tier"){
  if(box.includes(id))return;
  const after=box.indexOf(id==="tool-todo"?"tool-calendar":"tool-timer");
  box.splice(after<0?box.length:after+1,0,id);
}
export function canBox(id:string){
  return id!=="tool-table"&&(id.startsWith("tool-")||id.startsWith("cmd:")||
    ["place-table","undo","redo","fit","zoom-in","zoom-out","zoom-reset",
      "save","properties","theme","fullscreen","zen","toggle-layers","customize"].includes(id));
}
export function sameOrder(a:readonly string[],b:readonly string[]){
  return a.length===b.length&&a.every((id,i)=>id===b[i]);
}
export type Tray="rail"|"box"|"hidden";
export type Drop={tray:Tray;before?:string};

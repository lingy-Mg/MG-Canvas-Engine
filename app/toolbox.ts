// Stable command IDs are shared by both layout editors. A launcher can never
// be placed inside itself. The desktop editor accepts individual menu commands
// as well as canvas tools, but not the filename, status or nested application menus.
export const defaultToolbox=["place-table","tool-gantt","tool-calendar","tool-todo","tool-calculator","tool-timer","tool-stickers","place-task-gantt","board-gantt"] as const;
// Older layouts predate this tool. Keep existing pins and hidden entries.
export function includeTodo(box:string[]){
  if(box.includes("tool-todo"))return;
  const calendar=box.indexOf("tool-calendar");
  box.splice(calendar<0?box.length:calendar+1,0,"tool-todo");
}
export function canBox(id:string){
  return id!=="tool-table"&&(id.startsWith("tool-")||id.startsWith("cmd:")||
    ["place-table","place-task-gantt","board-gantt","undo","redo","fit","zoom-in","zoom-out","zoom-reset",
      "save","properties","theme","fullscreen","zen","toggle-layers","customize"].includes(id));
}
export function sameOrder(a:readonly string[],b:readonly string[]){
  return a.length===b.length&&a.every((id,i)=>id===b[i]);
}
export type Tray="rail"|"box"|"hidden";
export type Drop={tray:Tray;before?:string};

import type {MenuEntry} from "./react/workspace-ui.ts";
import type {Shortcuts} from "./shortcuts.ts";

// Web invitations are a session surface, including after disconnect. Clipboard
// commands stay available even when grouped with export actions in a submenu.
const unavailable=new Set([
  "desktop-start","desktop-file","desktop-export","save","open","open-project","reopen-local",
  "desktop-open","desktop-save-as","desktop-legacy-open","project-open","project-new","project-print","desktop-rename",
  "board-versions","file-recovery","board-security","practice-start","mind-import-file","import-markdown",
  "tool-image","insert-image","picture-node","node-image","download-attachment","locate-reference","locate-folder",
  "open-other","open-legacy","restore-project","open-original-project","project-picker","markdown-picker","mind-file-picker","image-picker","tier-image-picker","pick-native-project-file",
  "settings","desktop-settings-open","desktop-drafts-open","quick-open","view-options","shortcut-settings",
  "theme-toggle","theme-system","desktop-theme-toggle","drag-snap","frame-debug","frame-rate","wheel-mode",
  "switch-mode","switch-workspace-mode","customize-interface","customize-dock","customize-compact-dock",
]);
export function webGuestBlocked(id:string){
  id=id.replace(/^(?:workbench-command-|cmd:)/,"");
  return unavailable.has(id)||/^(?:project-export|mind-export-|export-selection-|settings-|drawing-theme-|background-|theme-)/.test(id);
}
export function webGuestMenu(entries:readonly MenuEntry[]):MenuEntry[]{
  const result:MenuEntry[]=[];
  for(const item of entries){
    if(webGuestBlocked(item.key))continue;
    if(item.separator&&(!result.length||result.at(-1)?.separator))continue;
    if(!item.children){result.push(item);continue;}
    const children=webGuestMenu(item.children);
    if(children.length)result.push({...item,children});
  }
  if(result.at(-1)?.separator)result.pop();
  return result;
}

export function guardWebGuest(signal:AbortSignal,shortcuts:()=>Shortcuts){
  const capture={capture:true,signal};
  function block(event:Event){event.preventDefault();event.stopImmediatePropagation();}
  window.addEventListener("keydown",event=>{
    if(event.isComposing||event.keyCode===229)return;
    const action=shortcuts().match(event);
    if(action&&webGuestBlocked(action)||
      !action&&(event.ctrlKey||event.metaKey)&&!event.altKey&&["s","o","p","n","/"].includes(event.key.toLowerCase()))block(event);
  },capture);
  window.addEventListener("click",event=>{
    if(event.target instanceof Element&&event.target.closest('input[type=file],a[download]'))block(event);
  },capture);
  for(const name of ["dragover","drop"] as const)window.addEventListener(name,event=>{
    if(event.dataTransfer?.types.includes("Files")){event.dataTransfer.dropEffect="none";block(event);}
  },capture);
}

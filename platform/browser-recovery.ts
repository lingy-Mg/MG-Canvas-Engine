import {WorkspaceRecovery} from "./workspace-recovery.ts";
import {workspaceBackend} from "./workspace-store.ts";
import type {WorkspaceFrame,BackgroundWrite} from "./workspace-store.ts";
import type {BoardVersions} from "./board-versions.ts";

export function prepareBrowserRecovery(host:Window,entry:string,capture:()=>WorkspaceFrame,notify:()=>void,held:()=>boolean,background?:BackgroundWrite,versions?:BoardVersions){
  let journal:Storage|undefined;
  try{journal=host.localStorage;}catch{/* Recovery can still use IndexedDB. */}
  const recovery=new WorkspaceRecovery(entry,journal,capture,notify,held,versions);
  return {recovery,ready:recovery.prepare(workspaceBackend(host,entry,background))};
}

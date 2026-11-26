import { createLiveCommands } from "../platform/live-commands.ts";
import type { BlockReason,LiveReceipt } from "../platform/live-commands.ts";
import { CommandError } from "../features/board-commands.ts";
import type { AssetVault } from "../features/image-assets.ts";
import type { EditorSession } from "../session/editor.ts";
import type { ProjectPackage } from "../platform/project.ts";
import type {CanvasTools} from "../platform/canvas-tools.ts";
import {propertyInputSelector,propertyInputValue,synchronizedPropertyValue} from "./property-draft.ts";
import {authorizedBridgePage,pollBridgePage} from "./bridge-page.ts";

/** Keep unfinished inspector values protected even after keyboard focus leaves that field. */
export function watchInspector(inspector:HTMLElement,signal:AbortSignal) {
  const initial = new WeakMap<Element,string>();
  inspector.addEventListener("focusin", event=>{
    const el = event.target;
    if (el instanceof Element && el.matches(propertyInputSelector) && !initial.has(el)) initial.set(el,propertyInputValue(el));
  },{signal});
  return () => {
    if (Array.from(inspector.querySelectorAll(propertyInputSelector)).some(el=>initial.has(el) &&
      (synchronizedPropertyValue(el)??initial.get(el))!==propertyInputValue(el))) return "INSPECTOR_DRAFT" as const;
    const focused=inspector.ownerDocument.activeElement;
    if (focused?.matches(propertyInputSelector) && inspector.contains(focused)) return "INSPECTOR_FOCUS" as const;
  };
}

type Hooks = {signal?:AbortSignal;editor:EditorSession; tools:CanvasTools; vault:()=>AssetVault; busy:()=>readonly BlockReason[]; focusedTopic:()=>{mapId:string;topicId:string}|undefined;
  open:(project:ProjectPackage,saved:boolean)=>void; hint:(value:string)=>void;
  project:NonNullable<Parameters<typeof createLiveCommands>[0]["project"]>; captureProject:()=>ProjectPackage;
};
export async function attachBridge(hooks:Hooks) {
  await Promise.resolve();
  hooks.signal?.throwIfAborted();
  const page=authorizedBridgePage(),initial=await page.ready;
  await page.saving?.catch(()=>{});
  hooks.signal?.throwIfAborted();
  if(page.receiver)throw new CommandError("CONFLICT","已有编辑器绑定此页面");
  hooks.open(initial.project,initial.saved);
  // The new editor has a new local history. Reject retries against a previous mount's revision.
  page.mounts++;
  const epoch=page.mounts===1?initial.epoch:initial.epoch+".mount"+page.mounts;
  const receipts=new Map<string,LiveReceipt>();
  let generation:symbol|undefined,live:ReturnType<typeof createLiveCommands>|undefined,activation=0;
  function current(){
    if(!live||generation!==hooks.editor.generation){
      generation=hooks.editor.generation;
      const pageEpoch=activation++===0?epoch:epoch+".page"+activation;
      live=createLiveCommands({editor:hooks.editor,vault:hooks.vault(),epoch:pageEpoch,busy:hooks.busy,focusedTopic:hooks.focusedTopic,
        project:hooks.project,receipts,save});
    }
    return live;
  }
  async function save(encoded:string,revision:string){
    hooks.signal?.throwIfAborted();
    const snapshot=hooks.captureProject();
    const saving=page.post("/page/save",{project:encoded,revision,diskRevision:initial.diskRevision}).then(({diskRevision})=>{
      initial.diskRevision=diskRevision;
      if(!page.receiver&&initial.project===snapshot)initial.saved=true;
      return {diskRevision};
    });
    page.saving=saving;
    try{return await saving;}finally{page.saving=undefined;}
  }
  hooks.signal?.addEventListener("abort",()=>{
    // Only immutable project data is retained between mounts, including unsaved edits and their images.
    initial.project=hooks.captureProject();
    initial.saved=!hooks.project.dirty();
    page.receiver=undefined;
  },{once:true});
  page.receiver={
    async dispatch(job){
      try {
        let data;
        if(job.command==="tools/list")data={tools:hooks.tools.listTools()};
        else if(job.command==="tools/call")data=await hooks.tools.callTool(String(job.args?.name??""),job.args?.arguments,hooks.signal);
        else data=await current().request(job.command,job.args,hooks.signal);
        return {ok:true,data};
      }
      catch(error) { return {ok:false,code:error instanceof CommandError?error.code:"INVALID",message:error instanceof Error?error.message:String(error),revision:current().status().revision}; }
    },
    disconnected:()=>hooks.hint("桥接已断开。可导出工程以保留修改。"),
  };
  pollBridgePage(page,initial.epoch);
  return current;
}

import type {BoardDocument} from "../core/document.ts";
import {executeBatch,reject,loadInteractionCommands,interactionSummary} from "../features/board-commands.ts";
import {auditDocument,briefReview} from "../features/canvas-audit.ts";
import {animatedAssetIds,AssetVault,type AssetPayload} from "../features/image-assets.ts";
import {EditorSession} from "../session/editor.ts";
import {readAssetOperations} from "./disk-operations.ts";
import {readProjectInput,type ProjectInput} from "./project-archive.ts";

export async function runDiskBatch(document:BoardDocument,assets:readonly AssetPayload[],raw:unknown,
  readFile:Parameters<typeof readAssetOperations>[1],label?:string){
  if(!Array.isArray(raw)||!raw.length||raw.length>1000)reject("INVALID","A batch requires 1–1000 operations");
  const editor=new EditorSession(document,{offset:{x:0,y:0},zoom:1}),vault=new AssetVault(assets);
  const {operations,assetFiles}=await readAssetOperations(raw,readFile);
  await loadInteractionCommands(operations);
  const {changed,results}=executeBatch(editor,vault,operations,label,{assetFiles});
  return {editor,vault,changed,results};
}

function checkSerializedObjects(document:BoardDocument,expected:BoardDocument){
  if(JSON.stringify(document.automation)!==JSON.stringify(expected.automation))
    reject("INVALID","Programs or variables changed during serialization");
  if(JSON.stringify(document.componentDefinitions)!==JSON.stringify(expected.componentDefinitions))
    reject("INVALID","Component definitions changed during serialization");
  const modules=Object.entries(expected.scriptLibrary??{});
  if(modules.length!==Object.keys(document.scriptLibrary??{}).length||
     modules.some(([key,value])=>document.scriptLibrary?.[key]!==value))
    reject("INVALID","Script library changed during serialization");
  if(document.id!==expected.id||document.order.length!==expected.order.length||
    document.order.some((id,i)=>id!==expected.order[i]||document.objects[id].kind!==expected.objects[id].kind))
    reject("INVALID","Objects changed during serialization");
  let checkedCells=0,controls=0,scripts=0,links=0;
  for(const id of document.order){
    const item=document.objects[id];
    const original=expected.objects[id];
    if(original.interaction||item.interaction){
      if(JSON.stringify(original.interaction)!==JSON.stringify(item.interaction))
        reject("INVALID","Interaction changed during serialization: "+id);
      if(item.interaction)for(const c of [item.interaction,...item.interaction.hotspots??[]]){
        controls++;if(c.script)scripts++;links+=c.links?.length??0;
      }
    }
    if(item.kind!=="table")continue;
    if(original.kind!=="table"||item.cells.length!==original.cells.length||
      item.cells.some((row,r)=>row.length!==original.cells[r].length||row.some((cell,c)=>cell.text!==original.cells[r][c].text)))
      reject("INVALID","Cell text changed during serialization: "+id);
    checkedCells+=item.cells.length*item.cells[0].length;
  }
  return {checkedCells,controls,scripts,links};
}

// Reopen the serialized artifact before publication. Keep original text and media out of tool output.
export async function checkCreatedBoard(input:ProjectInput,expected:BoardDocument,vault:AssetVault,results?:Parameters<typeof interactionSummary>[0]){
  const {document,assets}=await readProjectInput(input);
  const {checkedCells,controls,scripts,links}=checkSerializedObjects(document,expected);
  if(assets.length!==Object.keys(expected.assets).length)reject("INVALID","Asset count changed during serialization");
  for(const {meta,bytes} of assets){
    const source=vault.get(meta.id);
    if(!source||!Object.hasOwn(expected.assets,meta.id)||source.bytes.length!==bytes.length)
      reject("INVALID","Asset changed during serialization: "+meta.id);
    for(let i=0;i<bytes.length;i++)if(bytes[i]!==source.bytes[i])reject("INVALID","Asset changed during serialization: "+meta.id);
  }
  const audit=briefReview(auditDocument(document,{limit:5}));
  return {verified:true,documentId:document.id,objectCount:document.order.length,assetCount:assets.length,
    animatedAssetIds:animatedAssetIds(assets),checkedCells,audit,...(controls?{interactions:{controls,scripts,links}}:{}),...interactionSummary(results)};
}

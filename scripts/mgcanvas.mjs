import { open, readFile } from "node:fs/promises";
import { basename } from "node:path";
import { randomUUID } from "node:crypto";
import { animatedAssetIds, AssetVault } from "../features/image-assets.ts";
import {diskOperations,diskOperationDetails} from "../platform/disk-operations.ts";
import { CommandError, readBoard, reject, scriptTrials } from "../features/board-commands.ts";
import { CONTEXT_FORMAT, readBoardContext } from "../features/board-context.ts";
import {readBoardOutline} from "../features/board-outline.ts";
import {auditDocument} from "../features/canvas-audit.ts";
import { canvasReadSchema,diskAuditSchema,statusReadSchema } from "../platform/canvas-tools.ts";
import { validateToolInput } from "../platform/canvas-tool-input.ts";
import { encodeProject } from "../platform/project.ts";
import {encodeProjectArchive,readProjectInput} from "../platform/project-archive.ts";
import { canvasThemes } from "../platform/theme.ts";
import {checkCreatedBoard,runDiskBatch} from "../platform/disk-batch.ts";
import { startBridge, sessionCall } from "./ai/bridge.mjs";
import { newBoardOutput, newOutput, openOutline, openProject, preview, saveProject } from "./ai/files.mjs";
import { pack, verifyArchive } from "./ai/archive.mjs";
import { renderPng } from "./ai/png.mjs";

const flags={
  help:[], capabilities:["script"], new:["out","id","format","ops"], serve:["file","session","port"],
  audit:["file","session","id","gap","min-font-px","zoom","offset","limit","rev"],
  runtime:["session","id","offset","limit","rev","fields","trace"],replay:["file","ops","rev"],
  inspect:["file","session","id","map","kind"], context:["file","session","id","kind","query","offset","limit","rev"], status:["file","session"],
  outline:["file","session","map","branch","depth","ids","offset","limit","rev"],
  "edit-state":["session","id"], "set-layer":["session","id","rev","locked","visible"],
  apply:["file","session","batch"], save:["session","rev"], undo:["session","rev"], redo:["session","rev"],
  receipt:["session","id"], export:["file","session","out","format"], preview:["file","session","out"],
  png:["file","session","out","id","region","scale","frames"], pack:["file","session","out"], verify:["file"],
};
const exits={USAGE:2,INVALID:2,NOT_FOUND:2,TOO_LARGE:2,STALE:3,CONFLICT:3,ID_CONFLICT:3,BUSY:3,EXISTS:3,
  IO:4,OFFLINE:4,FORBIDDEN:4,RENDER_DEPENDENCY:4,BROWSER_UNAVAILABLE:4,RENDER_FAILED:4,UNKNOWN_OUTCOME:5};
const help={protocol:"mgcanvas-cli/1",usage:"node scripts/mgcanvas.mjs COMMAND --file PATH | --session DESCRIPTOR [options]",
  newWithOperations:"new --out PATH --ops FILE|- builds from one operations array, verifies the serialized project and audits layout. Does not overwrite.",
  replay:"replay --file PATH --ops FILE|- [--rev REV] isolates 1–8 previewScript operations. runtime --session DESCRIPTOR [--id OWNER] [--fields a,b] [--trace true|false] reads active state and recent events. Discover setVariables, setProgram, setJSModule, inspectAutomation, previewAutomation and runAutomation via capabilities --script js. Discover defineComponent, renameComponent, insertComponent, inspectComponents, updateComponent, inspectProgram, setEvent, setParameters, setModule, inspectLibrary, inspectApp, syncAppParameters, instantiateApp, layoutApps via capabilities --script app.",
  commands:flags,operations:diskOperations,read:canvasReadSchema,audit:diskAuditSchema,objectKinds:["shape","connector","mindmap","text","image","attachment","ink","path","table","calendar","gantt","timer","section"],
  outline:"Board directory by default. --map ID|TITLE reads one level; --branch ID|TITLE reads a subtree. --depth N|all, --ids true, --limit N, --offset N, --rev REV. Markdown is in the markdown field.",
  operationDetails:{
    ...diskOperationDetails,
    ids:"New topics accept map-local newId. New downstream objects accept board-level nodeId and connectorId. Omit to allocate; supplied IDs must be valid and unused.",
    batching:"Operations use preceding staged edits. A successful batch is one session undo step. results entries for arrange and the structural commands carry their zero-based operation index; a live replay/receipt returns the original results.",
  },
  context:{format:CONTEXT_FORMAT,usage:"context --file PATH | --session DESCRIPTOR [--id OBJECT_ID] [--kind KIND] [--query TEXT] [--offset N] [--limit N] [--rev REVISION]",
    entries:"Same compact entries as canvas_read detail:context. kind also accepts topic, ganttTask, taskLink, cell, interaction, binding and group. Use nextOffset and the same revision (--rev) for the next page."},
  editState:{read:"edit-state --session DESCRIPTOR [--id ID] returns selectedIds, focusedTopic, selectedTopics, busy, activeDraft, blockingReasons, locked/hidden layers, hiddenBy endpoint IDs and stateRevision. No field values or draft text.",
    write:"set-layer --session DESCRIPTOR --id ID --rev STATE_REVISION --locked true|false OR --visible true|false. One explicit layer, no document write or undo step. Returns affectedIds. Showing a bound line can show its endpoints, matching the UI; visibility never changes locks. Read state after a lost reply.",
    blockers:["INSPECTOR_DRAFT","INSPECTOR_FOCUS","TEXT_EDITOR","MIND_TOPIC_DRAFT","PROPERTY_PREVIEW","POINTER_GESTURE","INK_STROKE","FLOW_EDIT","PATH_DRAFT","PATH_TOOL","IMPORTING","REOPENING","SAVING","EDITOR_BUSY"]},
  geometry:"Integer world coordinates and sizes. Rotations in radians. Nested fields replace one whole field except calendar date labels (holidays), merged by date.",
  targets:{disk:"apply checks the file revision and saves atomically",session:"apply is one undo step in the open page; save writes the attached file"},
  png:{scope:"Whole committed board by default; --id renders that object alone, resolving bound endpoints against the board. Includes locally hidden layers. Drafts and selection overlays are excluded.",
    region:"--region X,Y,WIDTH,HEIGHT renders a world-space rectangle without padding. Use instead of --id.",
    frames:"--frames FILE|- instead of --id/--region/--scale: JSON {owner,times,columns?,maxEdge?,world?,events?,playing?} like canvas_snapshot. One PNG sheet, isolated from current playback.",
    scale:`auto (default) fits in 1600x1200 at up to 1 px/world unit; explicit 0.05–8. Light grid on ${canvasThemes.light.bg}, DPR 1, 24px padding, max 4096px/side and 8388608 pixels. Empty board 256x192.`,
    output:"PNG plus width, height, scale, world bounds, offset, revision and SHA-256. Requires a new --out path."},
  outputs:"new, export, preview, png and pack require a new --out path. Batch accepts a UTF-8 JSON file or - for stdin.",
  projectFormat:"New projects default to ZIP. export --format archive writes ZIP, --format editable writes version 3 JSON, and --format legacy writes version 1 JSON. Disk exports and edits preserve the source encoding by default.",
  batchExample:{operationId:"edit-001",baseRevision:"<revision from inspect>",operations:[{op:"update",id:"flow-submit",fields:{label:"已确认"}}]},
  revisions:"Session operationId is bound to full batch content. receipt returns appliedRevision and current revision. Inspect after a missing reply.",
  requirements:{runtime:"Node >=24.3",preview:"npm run build",png:"npm run build, Python 3, Python playwright and an installed local Chrome/Edge/Chromium (optional absolute MGCANVAS_BROWSER). Offline render; no installation or server.",zip:"python 3 on PATH"},exitCodes:{success:0,...exits}};
// Native Windows PowerShell pipelines may decode stdout with an OEM code page.
function jsonLine(value) {
  return JSON.stringify(value).replace(/[\u007f-\uffff]/g, ch=>"\\u"+ch.charCodeAt(0).toString(16).padStart(4,"0"));
}
const print=data=>console.log(jsonLine({ok:true,...data}));
function parse(argv) {
  const [name="help",...tail]=argv, command=name==="--help"||name==="-h"?"help":name;
  if(!Object.hasOwn(flags,command))reject("USAGE","Unknown command. Run help.");
  const opts=Object.create(null);
  for(let i=0;i<tail.length;i+=2){
    const flag=tail[i],value=tail[i+1],key=flag.slice(2);
    if(!flag.startsWith("--")||!flags[command].includes(key)||!value||value.startsWith("--")||Object.hasOwn(opts,key))
      reject("USAGE","Unexpected, missing or duplicate option: "+flag);
    opts[key]=value;
  }
  return {command,opts};
}
function required(opts,key){return opts[key]??reject("USAGE","Missing --"+key);}
async function jsonInput(path) {
  let raw;
  if(path==="-"){const chunks=[];for await(const c of process.stdin)chunks.push(c);raw=Buffer.concat(chunks).toString("utf8");}
  else raw=await readFile(path,"utf8");
  return JSON.parse(raw.replace(/^\uFEFF/,""));
}
async function batchData(path) {
  const b=await jsonInput(path);
  if(!b || typeof b!=="object" || Array.isArray(b) || typeof b.baseRevision!=="string" ||
    typeof b.operationId!=="string"||!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(b.operationId)||
    !Array.isArray(b.operations)||b.label!==undefined&&typeof b.label!=="string"||
    Object.keys(b).some(k=>!["baseRevision","operationId","operations","label"].includes(k)))
    reject("INVALID","Expected operationId, baseRevision, operations and optional label");
  return b;
}
async function localAsset(_index,path,limit){
  const handle=await open(path,"r");
  try{
    const stat=await handle.stat();
    if(!stat.isFile())reject("INVALID","Expected a regular asset file");
    const {size}=stat;
    if(size>limit)reject("TOO_LARGE","Max 8 MiB per image and 48 MiB total assets");
    const bytes=Buffer.alloc(size+1);
    let offset=0;
    while(offset<bytes.length){
      const {bytesRead}=await handle.read(bytes,offset,bytes.length-offset);
      if(!bytesRead)break;
      offset+=bytesRead;
    }
    if(offset!==size)reject("IO","Asset changed while reading");
    return bytes.subarray(0,size);
  }finally{await handle.close();}
}
async function runOperations(document,assets,raw,label){
  if(Array.isArray(raw)&&raw.some(op=>op?.op==="card"&&op.kind==="markdown"))await import("../platform/cli-formulas.ts");
  return runDiskBatch(document,assets,raw,localAsset,label);
}

async function main() {
  const {command,opts}=parse(process.argv.slice(2));
  const format=opts.format;
  if(format!==undefined&&!["legacy","editable","archive"].includes(format))reject("USAGE","Expected --format archive, editable or legacy");
  if(command==="capabilities"&&opts.script!==undefined){
    const {scriptHelpForTools}=await import("../features/board-commands.ts");
    print({script:await scriptHelpForTools(opts.script)});return;
  }
  if(command==="help"||command==="capabilities"){print(help);return;}
  if(command==="new"){
    const document={schemaVersion:1,id:opts.id??"board-"+randomUUID(),theme:"paper",order:[],objects:{},assets:{}};
    const path=required(opts,"out");
    const initial=opts.ops!==undefined?await runOperations(document,[],await jsonInput(opts.ops),"Create board"):undefined;
    const doc=initial?.editor.doc??document,vault=initial?.vault??new AssetVault();
    const encoded=format===undefined||format==="archive"?await archiveBytes(doc,vault):
      encodeProject(doc,vault,undefined,format);
    const review=initial?await checkCreatedBoard(encoded,doc,vault,initial.results):{};
    const output=await newBoardOutput(path,encoded);
    print({source:"disk",...output,revision:(await openOutline(path)).revision,...review});return;
  }
  if(command==="serve"){
    const bridge=await startBridge(required(opts,"file"),required(opts,"session"),Number(opts.port??0));
    const stop=()=>void bridge.close().then(()=>{process.exitCode=0;});
    process.once("SIGINT",stop);process.once("SIGTERM",stop);
    print({source:"session",url:bridge.url,session:bridge.session});return;
  }
  if(command==="verify"){
    const file=required(opts,"file");
    if(file.toLowerCase().endsWith(".zip"))print({verified:true,...verifyArchive(file)});
    else {
      const {project,revision}=await openProject(file);
      if(project.recoveredVersion!==undefined)reject("INVALID","The primary board is damaged. Export a recovered copy to a new path.");
      print({verified:true,revision,schemaVersion:project.document.schemaVersion,documentId:project.document.id,assets:project.assets.length,animatedAssetIds:animatedAssetIds(project.assets)});
    }
    return;
  }
  if(Boolean(opts.file)===Boolean(opts.session))reject("USAGE","Choose exactly one of --file and --session");
  const disk=opts.file?await (command==="outline"||command==="audit"?openOutline:openProject)(opts.file):undefined, project=disk?.project;
  const source=disk?"disk":"session", revision=disk?.revision;
  const call=(name,args={})=>sessionCall(required(opts,"session"),name,args);
  if(command==="replay"){
    if(opts.rev!==undefined&&opts.rev!==revision)reject("STALE","Disk revision has changed");
    const operations=await jsonInput(required(opts,"ops"));
    if(!Array.isArray(operations)||!operations.length||operations.length>8||operations.some(op=>op?.op!=="previewScript"))
      reject("INVALID","replay requires an array of 1–8 previewScript operations only");
    const {results}=await runOperations(project.document,project.assets,operations);
    print({source,revision,changed:false,...scriptTrials(results)});return;
  }
  if(command==="status"){
    print(disk?{source,revision,documentId:project.document.id,schemaVersion:project.document.schemaVersion,objectCount:project.document.order.length,assetCount:project.assets.length}:await call("status"));return;
  }
  if(command==="edit-state"){print(await call(command,opts.id===undefined?{}:{id:opts.id}));return;}
  if(command==="set-layer"){
    const fields=["locked","visible"].filter(name=>opts[name]!==undefined);
    if(fields.length!==1||!["true","false"].includes(opts[fields[0]]))reject("USAGE","Choose exactly one: --locked true|false or --visible true|false");
    print(await call(command,{id:required(opts,"id"),stateRevision:required(opts,"rev"),[fields[0]]:opts[fields[0]]==="true"}));return;
  }
  if(command==="inspect"){
    const {id,map,kind}=opts, query=Object.fromEntries(Object.entries({id,map,kind}).filter(([,v])=>v!==undefined));
    print(disk?{source,revision,data:readBoard(project.document,query)}:await call("inspect",query));return;
  }
  if(command==="context"||command==="outline"||command==="audit"||command==="runtime"){
    const {id,kind,query,offset,limit,rev,map,branch,depth}=opts;
    if(opts.ids!==undefined&&!["true","false"].includes(opts.ids))reject("USAGE","Expected --ids true or false");
    if(opts.trace!==undefined&&!["true","false"].includes(opts.trace))reject("USAGE","Expected --trace true or false");
    const args=Object.fromEntries(Object.entries({detail:command,ids:id===undefined?undefined:command==="audit"?id.split(","):[id],kind,query,map,branch,
      fields:opts.fields?.split(","),trace:opts.trace===undefined?undefined:opts.trace==="true",
      minGap:opts.gap===undefined?undefined:Number(opts.gap),minFontPx:opts["min-font-px"]===undefined?undefined:Number(opts["min-font-px"]),
      zoom:opts.zoom===undefined?undefined:Number(opts.zoom),
      depth:depth==="all"?Number.MAX_SAFE_INTEGER:depth===undefined?undefined:Number(depth),includeIds:opts.ids===undefined?undefined:opts.ids==="true",baseRevision:rev,
      offset:offset===undefined?undefined:Number(offset),limit:limit===undefined?undefined:Number(limit)}).filter(([,value])=>value!==undefined));
    validateToolInput(command==="audit"?diskAuditSchema:command==="runtime"?statusReadSchema:canvasReadSchema,args);
    if(disk){
      if(rev!==undefined&&rev!==revision){
        const error=new CommandError("STALE","Disk revision has changed. Read the first page again.");error.revision=revision;throw error;
      }
      const read=command==="audit"?auditDocument:command==="outline"?readBoardOutline:readBoardContext;
      print({source,revision,...read(project.document,args,project.title??project.fileName)});
    }else{
      const audit=command==="audit";
      if(audit)delete args.detail;
      const {structuredContent:result}=await call("tools/call",{name:audit?"canvas_audit":"canvas_read",arguments:args});
      if(!result.ok){const error=new CommandError(result.code,result.message);error.revision=result.revision;throw error;}
      print(result);
    }
    return;
  }
  if(command==="apply"){
    const batch=await batchData(required(opts,"batch"));
    if(!disk){print(await call("apply",batch));return;}
    if(batch.baseRevision!==revision)reject("STALE","Disk revision has changed");
    const {editor,vault,changed,results}=await runOperations(project.document,project.assets,batch.operations,batch.label);
    const encoded=changed?(disk.archive?await archiveBytes(editor.doc,vault,project):encodeProject(editor.doc,vault,project,project.encoding)):disk.bytes;
    const next=await saveProject(disk.path,revision,encoded);
    print({source,revision:next,appliedRevision:next,operationId:batch.operationId,changed,results});return;
  }
  if(command==="receipt"){print(await call("receipt",{operationId:required(opts,"id")}));return;}
  if(["undo","redo","save"].includes(command)){print(await call(command,{baseRevision:required(opts,"rev")}));return;}
  const path=required(opts,"out");
  const exportArchive=command==="export"&&(format==="archive"||format===undefined&&disk?.archive);
  const jsonFormat=format==="archive"?undefined:format;
  const names=disk&&command==="preview"?{...project,fileName:basename(opts.file)}:project;
  const snap=disk
    ?{revision,project:exportArchive?undefined:encodeProject(project.document,new AssetVault(project.assets),names,jsonFormat??project.encoding)}
    :await call("snapshot",jsonFormat===undefined?{}:{format:jsonFormat});
  let artifact;
  if(command==="png"){
    if(opts.frames!==undefined){
      if(opts.scale!==undefined||opts.id!==undefined||opts.region!==undefined)reject("INVALID","Use --frames without --id, --region or --scale");
      opts.frames=await jsonInput(opts.frames);
    }
    artifact=await renderPng(path,snap.project,opts);
  }
  else if(command==="pack")artifact=await pack(path,snap.project);
  else if(exportArchive){
    const opened=project??await readProjectInput(snap.project);
    artifact=await newBoardOutput(path,await archiveBytes(opened.document,new AssetVault(opened.assets),opened,
      disk?.archive&&opened.recoveredVersion===undefined?disk.bytes:undefined));
  }else artifact=command==="preview"?await newOutput(path,await preview(snap.project)):await newBoardOutput(path,snap.project);
  print({source,revision:snap.revision,...artifact});
}
async function archiveBytes(document,vault,names,previous){
  return new Uint8Array(await (await encodeProjectArchive(document,vault,names,previous,Date.now())).arrayBuffer());
}
main().catch(error=>{
  let code=error instanceof CommandError?error.code:"IO";
  if(error.name==="DocumentValidationError"||error instanceof SyntaxError||error instanceof TypeError||
    error.name==="InvalidCharacterError"||!error.code && code==="IO")code="INVALID";
  if(error.code==="EEXIST")code="EXISTS";
  console.log(jsonLine({ok:false,code,message:error.stderr?.toString().trim()||error.message,revision:error.revision,issues:error.issues,operationIndex:error.operationIndex,path:error.path}));
  process.exitCode=exits[code]??4;
});

import {arrangeSchema,contentOperationDetails,operationFields} from "../features/board-commands.ts";
import {isRecord,MIND_DENSITIES,MIND_LAYOUTS} from "../core/document.ts";
import {CommandError} from "../features/command-error.ts";
import {MAX_IMAGE_BYTES,MAX_TOTAL_ASSET_BYTES} from "../features/image-assets.ts";

const fields=["assetId","path","value"];
export const diskOperations={...operationFields,addImageFile:fields,addAttachmentFile:fields};
const details={
  ...contentOperationDetails,
  upgradePrograms:{required:[],optional:[],limits:"Explicitly convert all legacy instance and use-button links to local programs. Keep named libraries. One undo.",example:{op:"upgradePrograms"}},
  renameComponent:{required:["name","newName"],limits:"Rename a project library entry without changing placements.",example:{op:"renameComponent",name:"计价器",newName:"商品计价"}},
  setVariables:{required:[],optional:["id","data","defaults","bindings","reset"],limits:"Omit id for board globals. Merge object/group/section data. bindings maps fields to {owner,key,twoWay?}.",example:{op:"setVariables",id:"counter",defaults:{count:0},data:{count:2}}},
  setProgram:{required:["source"],optional:["id","language","event","modules","refs"],limits:"JS/TS function body. Blank clears. Omit id for board program. Imports use ./name. No execution on open.",example:{op:"setProgram",id:"counter",language:"ts",event:"press",source:"const step: number = 3; self.data.count += step"}},
  setJSModule:{required:["name","source"],optional:[],limits:"Board-level JS/TS module. Empty source removes an unused module.",example:{op:"setJSModule",name:"money",source:"export const price = (n:number) => n * 12"}},
  inspectAutomation:{required:[],optional:["id","includeSource","includeValues"],limits:"Scope, members, variable keys, program bindings. Explicitly request values or code.",example:{op:"inspectAutomation",id:"counter"}},
  previewAutomation:{required:[],optional:["id","event","value","time","watch"],limits:"Isolated JS/TS trial. No writes. time in seconds. Watch up to 32 IDs.",example:{op:"previewAutomation",id:"counter",watch:["counter"]}},
  runAutomation:{required:[],optional:["id","event","value","time","watch"],limits:"Run one explicit JS/TS event and commit its document changes atomically. No continuous animation in disk batches.",example:{op:"runAutomation",id:"counter",watch:["counter"]}},
  defineComponent:{required:["id","name"],optional:["members","labels","generic"],limits:"Store an object, group or selection. generic:true captures even scripted buttons as ordinary material. Legacy app buttons can opt into linked definitions. Up to 64 definitions, 1000 members each. Optional labels maps declared parameter keys to display names. Include additional member IDs if necessary.",
    example:{op:"defineComponent",id:"counter",name:"计价器"}},
  insertComponent:{required:["name","newId"],optional:["x","y","linked","parameters"],limits:"Insert from a definition even with no live owner. Independent by default. Opt in with linked:true. x and y together locate the main button.",
    example:{op:"insertComponent",name:"计价器",newId:"counterB",parameters:{step:3},linked:true}},
  inspectComponents:{required:[],optional:["name","includeSource"],limits:"List saved definitions. Specify name for IDs and parameters. includeSource needs a name.",example:{op:"inspectComponents"}},
  updateComponent:{required:["name","source"],optional:[],limits:"Publish complete app() source to a definition and all its linked placements. Validate every placement before writing.",
    example:{op:"updateComponent",name:"计价器",source:"app() state count = 0 on press { set count = count + param.step } frame.value(out,count)"}},
  removeComponent:{required:["name"],optional:[],limits:"Remove a definition only after detaching all placements.",example:{op:"removeComponent",name:"计价器"}},
  detachComponent:{required:["id"],optional:[],limits:"Detach a placement. Keep its code, local parameters and inputs.",example:{op:"detachComponent",id:"counterB"}},
  inspectProgram:{required:["id"],optional:["event","includeSource"],limits:"Read state names, controls, handlers, modules, parameters and clock. Supply event for one body. includeSource returns full effective local source, including for legacy instances.",example:{op:"inspectProgram",id:"counter",event:"press"}},
  setParameters:{required:["id","parameters"],optional:[],limits:"Override existing parameter values without changing the component script or other placements.",example:{op:"setParameters",id:"counter",parameters:{step:5}}},
  setEvent:{required:["id","event","body"],optional:[],limits:"Replace one local event body or create it. Empty body removes it. This detaches the edited placement. Other handlers remain unchanged.",example:{op:"setEvent",id:"counter",event:"press",body:"set count = count + 2"}},
  setModule:{required:["name","source"],optional:[],limits:"Create or update a board-local library module. Use fn and action declarations only, optionally import other modules with use library(\"name\"). 1–48 character name. 64 modules per board.",
    example:{op:"setModule",name:"pricing",source:"fn total(n) = n * 12"}},
  inspectLibrary:{required:[],optional:["name","includeSource"],limits:"List modules and user counts. Supply a name for dependency details, includeSource:true for the code of that module.",
    example:{op:"inspectLibrary",name:"pricing"}},
  removeModule:{required:["name"],optional:[],limits:"Delete an unused library module. Remove references first.",example:{op:"removeModule",name:"pricing"}},
  inspectApp:{required:["id"],optional:["query","offset","limit"],limits:"Report members, bounds and parameter compatibility. Filter by name, kind, ID or alias. Default 12, max 100. Use limit:0 for a concise summary.",
    example:{op:"inspectApp",id:"counter",limit:0}},
  inspectAttachments:{required:["id"],optional:["child","offset","limit"],limits:"List frame.attach links on an application owner, including source lines and editability. Optional child object ID. Offset starts at 0, limit 1–100 (default 16).",
    example:{op:"inspectAttachments",id:"run"}},
  editAttachment:{required:["id","child"],optional:["parent","line","x","y","anchorX","anchorY","remove"],
    limits:"Real object IDs. Set parent,x,y to attach a member to a transformed parent. x,y and anchorX,anchorY are local offsets from parent and child origins respectively (±100000). Update selected offsets only, guarding the existing line. To detach use remove:true with id,child and optional line only.",
    example:{op:"editAttachment",id:"run",child:"flag",parent:"body",x:0,y:-8,anchorX:2,anchorY:4}},
  syncAppParameters:{required:["id"],optional:["repairTypes"],limits:"Fill missing compatible defaults. Only for an instance with a type conflict, repairTypes:true backs up old values as nameLocal and uses the original defaults.",example:{op:"syncAppParameters",id:"second"}},
  layoutApps:{required:["ids"],optional:["layout","columns","gap","align","x","y","avoid"],
    limits:"1–100 IDs of controls or main buttons. Keep their components and groups intact. row, column or grid (default), optional grid columns 1–100, gap 0–2000, align start/center/end. x,y are layout origin. Automatic collision avoidance by default.",
    example:{op:"layoutApps",ids:["counter","second"],layout:"row",gap:28}},
  instantiateApp:{required:["id","newId"],optional:["x","y","members","parameters","linked","direction","gap","avoid"],
    limits:"Omit both coordinates to copy beside the original (direction right/down, gap 0–2000); explicit x,y place the main button exactly unless avoid:true. Include aliases, groups, internal connectors and optional extra member IDs, up to 1000 copied objects per batch. Override existing parameters with matching types. Independent by default. Explicit linked:true saves a definition if missing. Read mapping and groupIds in the receipt.",
    example:{op:"instantiateApp",id:"counter",newId:"second",x:960,y:94}},
  control:{required:["id","x","y","label","config"],optional:["width","height"],limits:"Create a control at top-left integer x,y. Use config version 1 for ordinary controls, 2 for extended scripts. Does not grant permissions.",
    example:{op:"control",id:"sign",label:"签收",x:720,y:100,config:{version:1,kind:"checkbox",target:{id:"map",topicId:"task"},field:"completed"}}},
  configureScript:{required:["id","config"],optional:["group"],limits:"Compile and store one full native script configuration. No execution. Use an existing standalone control as owner. For v2 use object(\"ID\"), cell(\"table\",1,1), or a leading bind(object(\"name\").field). Native trigger:change can watch the local value.",
    example:{op:"configureScript",id:"sign",config:{version:2,kind:"button",command:"script",target:{id:"map",topicId:"task"},script:"task.complete(target)"}}},
  previewScript:{required:["id"],optional:["group","clicked","selection","steps","watch","checksOnly"],limits:"Isolated trial. For app or timeline use watch (1–8 object IDs or whole-object aliases, IDs take priority), steps (1–32, batch 128) with optional time (seconds), playing, event (app: press, reset, control ID or alias), value (string) and expect e.g. {state:{n:2},objects:{caption:{text:'2'}},plannedWrites:0}. Use checksOnly:true with explicit steps and no watch for checkedSteps and plannedWrites without frames. Each step samples after the event. Use @alias in event, watch or expect.objects for instance-local bindings. See tools --script app. Ordinary scripts instead take zero-based clicked {id,row,col} and selection {id,row,col,endRow,endCol}. No writes or host calls.",
    example:{op:"previewScript",id:"sign"}},
  reviewRecords:{required:["id"],optional:["group","offset","limit","choices"],
    limits:"List differing cells, 20 by default, 100 per page. To resolve pass choices [{cell,use,taskGroup?}] using stable cell references, no offset or limit. task refreshes the cell, cell updates a task from a two-way cell.",
    example:{op:"reviewRecords",id:"report",limit:10}},
  mapRecords:{required:["id","action"],optional:["matchBy","row","col","rows","topicId","treeRoot","columnId","task","field","mode","end","keyCol","x","y","template","labels","group","taskGroup"],
    limits:"Zero-based current row,col, optional inclusive end or explicit rows. Use matchBy text/id/note/tags for match. Actions bind/tasks/records/nodes/match/column/tree/unlink/restore/refresh. Default both is bidirectional with task first. push uses cell first, read is a mirror, import/export copy once. Generated records require both or read. Up to 64 new records or 256 links.",
    example:{op:"mapRecords",id:"report",action:"bind",row:1,col:1,task:{id:"map",topicId:"task"},field:"completed",mode:"both"}},
  configureInteraction:{"required":["id","config"],"optional":["group"],"limits":"Replace existing standalone control settings. Other objects may only be targets.","example":{"op":"configureInteraction","id":"box","config":{"version":1,"kind":"checkbox","field":"completed","target":{"id":"map","topicId":"task"}}}},
  inspectInteraction:{"required":["id"],"optional":["topicId","group"],"limits":"Inspect binding slots and validate references. No writes or script execution.","example":{"op":"inspectInteraction","id":"box"}},
  previewInteraction:{"required":["id"],"optional":["input","end","rules","group"],"limits":"Read planned changes without applying. Optional rules simulates ordinary field actions. No scripts.","example":{"op":"previewInteraction","id":"box","rules":true}},
  rebindInteraction:{"required":["id","slot","target"],"optional":["group"],"limits":"Use primary, after, alias.NAME or action.ID from inspectInteraction. Use stable axis keys for table cells.","example":{"op":"rebindInteraction","id":"box","slot":"primary","target":{"id":"map","topicId":"prep"}}},
  triggerInteraction:{"required":["id"],"optional":["input","end","group"],"limits":"Apply one ordinary control. No script or window commands. Disk does not run automatic rules.","example":{"op":"triggerInteraction","id":"box"}},
  setInteractionEnabled:{"required":["id","enabled"],"optional":["group"],"limits":"Persist a control's enabled flag. Does not grant script consent.","example":{"op":"setInteractionEnabled","id":"box","enabled":false}},
  mindmap:{required:["x","y","markdown"],optional:["id","rootId","layout","density"],layout:MIND_LAYOUTS,density:MIND_DENSITIES,limits:"Integer world coordinates for the root. Supply id and rootId when adding topics in the same batch. Density applies to left, right and balanced only."},
  flowchart:{required:[],optional:["mermaid","graph","origin"],limits:"Exactly one of mermaid or graph. Specify origin on a nonempty board. Use the returned nodeIdMap and edgeIdMap."},
  create:{required:["value"],limits:"Complete native object with unused ID. Reuse an existing asset by its assetId. Use inspect --id to see full fields."},
  update:{required:["id","fields"],optional:["group"],limits:"Supply only changed native fields. Nested fields replace the whole old field except calendar date labels (holidays), which merge by YYYY-MM-DD (single-line label up to 32 UTF-16 units, empty string or null clears it). Use note:null to remove a note. Grouped objects need the immediate group ID."},
  remove:{required:["id"],optional:["group"],limits:"Supply the direct parent group ID for members. On disk, explicitly remove or rebind incident connectors in the same batch."},
  cell:{required:["id","row","col","text"],optional:["group"],limits:"Zero-based row and column of a native table. Keeps the cell style. Supply the direct group ID for a grouped table."},
  order:{required:["ids"],limits:"All board object IDs exactly once, bottom to top. Prefer arrange for local changes."},
  theme:{required:["theme"],limits:"Board drawing styles include paper (default), fineline, manuscript, sketch, press, block, mist, blueprint, ink and marker. Tables, Gantt and programmable controls stay unchanged. Workbench light and dark mode are local preferences."},
  arrange:{required:["command","ids"],optional:["group","gap"],inputSchema:arrangeSchema,
      align:"left/center/right/top/middle/bottom: align the selection bounds along one axis. Requires two movable units.",
      size:"same-width/same-height/same-size: match the first selected frame, keeping top left positions. Requires at least two independent unrotated resizable frames. Size limits and image aspect locks apply.",
      stack:"stack-x/stack-y: match both dimensions, align tops/left edges and space evenly in spatial order. An optional nonnegative integer gap replaces the inferred gap (24 if crowded).",
      distribute:"distribute-x/distribute-y: without gap, keep both extremes fixed for at least three units. Set gap >= 0 for a fixed integer gap between at least two units, keeping the first fixed.",
      layers:"front/back/forward/backward: preserve selected layers' internal order; locked and hidden layers form barriers. A legal no-op adds no undo step.",
      selection:"Explicit distinct board object IDs. A normal group pick expands its visible members; optional group scopes all IDs to members of that group. Does not change the page selection. Direct hidden IDs and locked selections are refused.",
      connectors:"Only two free ends count as a geometric unit. Bound endpoints follow shapes; visible manual pins move only when both bound ends move by the same delta. A locked pin change refuses the batch.",
      result:"selectedIds is the resolved selection; changedIds lists resized or translated objects (including changed connector pins) or selected objects whose layer index changed."},
    layoutFlow:{required:["ids"],optional:["group"],ids:"Distinct object IDs. After group expansion, select at least two shape nodes with a visible bound connection. Internal connectors are optional.",
      group:"An ordinary selection includes whole flow groups. An explicit group ID scopes all input IDs to that group.",
      limits:"Uses UI direction, collision, visibility and lock rules. Only node positions change. Manual waypoints, endpoint bindings and layer order survive."},
    moveTopic:{required:["id","topicId","targetId","place"],optional:["side","group"],id:"The mind map containing both topics.",
      topicId:"Root topic of the branch to move, including its descendants.",targetId:"Destination topic in the same map.",
      place:{child:"Append to target children and expand target",before:"Insert before target sibling",after:"Insert after target sibling"},
      side:"Optional left or right for a root-level branch. Balanced layout uses this to choose its side.",
      limits:"Moves the entire subtree within one map. Root moves, sibling placement at the root, self and descendant drops are invalid."},
    addTopic:{required:["id","topicId","relation"],optional:["newId","text","group"],relation:["child","sibling"],
      limits:"Parent or preceding sibling is topicId in map id. A root has no sibling. Expands the parent, uses the UI text limit/default and root branch side rules.",
      result:"topicId (created), parentId, zero-based position, actual text and displayed side"},
    deleteTopic:{required:["id","topicId"],optional:["group"],limits:"Explicit non-root branch only, including all collapsed descendants. Protected targets are refused.",
      result:"parentId and removedIds in tree order"},
    setMapLayout:{required:["id","layout"],optional:["group","density"],layout:MIND_LAYOUTS,density:MIND_DENSITIES,limits:"Density applies to left, right and balanced only. Omit it to preserve the profile.",result:"layout, changed and optional density. Stored branch side preferences are retained."},
    setBranchSide:{required:["id","topicId","side"],optional:["group"],side:["left","right"],limits:"Direct child of the root only. Changing sides in a directional layout enables balanced layout. In a structured layout, it stores the preference for balanced layout. Same side is a no-op.",result:"layout, side and changed"},
    addDownstream:{required:["id"],optional:["nodeId","connectorId","group"],limits:"One visible, unlocked source shape. Supply its current group ID for a member. Uses Tab placement around visible non-connectors, process preset and facing port. New node is ungrouped; no free slot rejects the batch.",
      result:"nodeId, connectorId, node at and bound from/to endpoints"},

  addImageFile:{required:fields,limits:"Disk only. Path relative to the CLI working directory or absolute. Keep the original GIF, WebP or AVIF. Max 8 MiB and 24 MP per image, 48 MiB total assets.",
    example:{op:"addImageFile",path:"demo.gif",assetId:"animation",value:{id:"demo",kind:"image",assetId:"animation",at:{x:0,y:0},width:320,height:180,rotation:0}}},
  addAttachmentFile:{required:fields,limits:"Disk only. Max 48 MiB total assets. Omit name to keep the input filename. Omit width, height and rotation for workbench defaults. Preview depends on extension, frame size and decodable content.",
    example:{op:"addAttachmentFile",path:"notes.pdf",assetId:"original",value:{id:"notes",kind:"attachment",assetId:"original",at:{x:360,y:0}}}},
};

const examples={
  mindmap:{id:"map",rootId:"root",layout:"timeline",x:0,y:0,markdown:"# 交付排期"},
  flowchart:{origin:{x:800,y:0},mermaid:"flowchart LR\nA[准备] --> B[验收]"},
  addTopic:{id:"map",topicId:"root",relation:"child",newId:"task",text:"验收"},
  topic:{id:"map",topicId:"task",fields:{date:"2026-12-20",endDate:"2026-12-24",task:{owner:"小林",progress:40},note:"核对原件"}},
  moveTopic:{id:"map",topicId:"task",targetId:"prep",place:"after"},
  deleteTopic:{id:"map",topicId:"task"},
  setMapLayout:{id:"map",layout:"timeline"},
  setBranchSide:{id:"map",topicId:"task",side:"right"},
  addDownstream:{id:"start",nodeId:"next",connectorId:"link"},
  layoutFlow:{ids:["start","next"]},
  arrange:{command:"distribute-x",ids:["start","next"],gap:48},
  create:{value:{id:"area",kind:"section",at:{x:0,y:0},width:760,height:480,rotation:0,title:"交付",description:"",color:"blue"}},
  update:{id:"notes",group:"media",fields:{width:520,height:410}},
  remove:{id:"notes",group:"media"},
  cell:{id:"table",row:0,col:1,text:"已确认"},
  order:{ids:["area","demo","notes"]},
  theme:{theme:"sketch"},
  addImage:{assetId:"pixel",base64:"R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==",value:{id:"marker",kind:"image",assetId:"pixel",at:{x:0,y:0},width:16,height:16,rotation:0}},
  addAttachment:{assetId:"text-file",base64:"SGVsbG8K",value:{id:"notes",kind:"attachment",assetId:"text-file",name:"notes.txt",at:{x:360,y:0}}},
};
export const diskOperationDetails=Object.fromEntries(Object.entries(details).map(([op,detail])=>
  [op,"example" in detail?detail:{...detail,example:{op,...examples[op as keyof typeof examples]}}]));

/** Only the local disk CLI can turn a path into bytes. The engine receives indexed payloads. */
export async function readAssetOperations(input:unknown,readFile?:(index:number,path:string,limit:number)=>Promise<Uint8Array>){
  const assetFiles=new Map<number,Uint8Array>();
  if(!Array.isArray(input)||input.length>1000)return {operations:input,assetFiles};
  const operations:unknown[]=[];
  let remaining=MAX_TOTAL_ASSET_BYTES;
  for(const [index,item] of input.entries()){
    if(!isRecord(item)||item.op!=="addImageFile"&&item.op!=="addAttachmentFile"){operations.push(item);continue;}
    const image=item.op==="addImageFile";
    try{
      if(!readFile||typeof item.path!=="string"||!item.path||!isRecord(item.value)||typeof item.assetId!=="string"||
        Object.keys(item).some(key=>key!=="op"&&!fields.includes(key)))
        throw new CommandError("INVALID","Expected "+item.op+" with assetId, path and value");
      const limit=image?Math.min(remaining,MAX_IMAGE_BYTES):remaining;
      const bytes=await readFile(index,item.path,limit);
      if(bytes.length>limit)throw new CommandError("TOO_LARGE","Asset exceeds the image or batch limit");
      remaining-=bytes.length;
      assetFiles.set(index,bytes);
      const value=image?item.value:{name:item.path.split(/[\\/]/).pop(),...item.value};
      operations.push({op:image?"addImage":"addAttachment",assetId:item.assetId,value});
    }catch(cause){
      const error=cause instanceof CommandError?cause:new CommandError("IO",String(cause));
      error.operationIndex=index;
      error.path="arguments.operations["+index+"]"+(error.code==="INVALID"?"":".path");
      throw error;
    }
  }
  return {operations,assetFiles};
}

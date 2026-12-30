import {loadInteractionCommands,scriptHelpForTools,interactionSummary} from "../features/board-commands.ts";
import {isRecord,objectById} from "../core/document.ts";
import type {BoardObject} from "../core/document.ts";
import {flowGroupOf} from "../core/flow-groups.ts";
import {DEFAULT_SECTION_TITLE} from "../core/section.ts";
import {sectionContains,sectionContent} from "../features/sections.ts";
import {cellAppearance,rangeBox,rangeEdges,withinTable} from "../features/table.ts";
import {boxBounds,screenToWorld} from "../core/geometry.ts";
import {CommandError,reject} from "../features/board-commands.ts";
import {readBoardContext} from "../features/board-context.ts";
import {readBoardOutline} from "../features/board-outline.ts";
import type {ContextKind,ContextQuery} from "../features/board-context.ts";
import {applyCanvasEdits} from "../features/canvas-tool-edits.ts";
import type {CanvasEdit} from "../features/canvas-tool-edits.ts";
import type {AssetVault} from "../features/image-assets.ts";
import type {DrawGroup} from "../scene/board.ts";
import {fitCanvas} from "./canvas-fit.ts";
import type {CanvasViewport} from "./canvas-fit.ts";
import {auditCanvas,briefReview,proposeRepairs,type ReviewOptions} from "../features/canvas-audit.ts";
import {captureCanvas,mediaSummary,type CanvasDisplay} from "./canvas-observation.ts";
import {captureAppSheet} from "./app-snapshot.ts";
import {SceneProjection} from "../scene/projector.ts";
import type {EditorSession} from "../session/editor.ts";
import {canvasToolDefinitions,canvasToolDirectory,operationSchema} from "../platform/canvas-tools.ts";
import type {CanvasToolPayload,CanvasToolResult,CanvasTools} from "../platform/canvas-tools.ts";
import {validateToolInput} from "../platform/canvas-tool-input.ts";
import type {createLiveCommands} from "../platform/live-commands.ts";
import {drawCanvasFlow} from "../features/canvas-tool-drawing.ts";
import {FlowDrawingError} from "../features/flow-drawing.ts";

type Args=Record<string,unknown>;
type Live=ReturnType<typeof createLiveCommands>;
type ActiveInstance=Readonly<{
  id:string;time:number;duration:number;playing:boolean;
  state:Readonly<Record<string,string|number|boolean|null>>;
  redacted?:boolean;
  trace:readonly {event:string;time:number;changed:readonly string[];sourceId?:string;source?:string;
    changes?:readonly {name:string;line:number;sourceId?:string}[];
    saved?:readonly {id:string;field:string;row?:number;col?:number;topicId?:string}[];
    failure?:{line?:number;reason:string}}[];
}>;
type Hooks={display?:CanvasDisplay;editor:EditorSession;live:()=>Live;vault:()=>AssetVault;scene:SceneProjection;boardTitle?:()=>string;
  runtime?:(ids?:readonly string[])=>readonly ActiveInstance[];
  size:(action?:"view"|"placement")=>CanvasViewport;focusedTopic?:()=>{mapId:string;topicId:string}|undefined};
function title(item:BoardObject):string{
  switch(item.kind){
    case "shape":case "connector":return item.label;
    case "text":return item.text;
    case "mindmap":return item.topics[item.rootId].text;
    case "timer":return item.title??(item.mode==="countdown"?"倒计时 "+item.seconds+" 秒":"正计时");
    case "calendar":return "日历 "+item.month;
    case "gantt":return item.title;
    case "table":return item.cells[0]?.[0]?.text??"";
    case "section":return item.title.trim()||DEFAULT_SECTION_TITLE;
    case "image":return item.assetId;
    case "attachment":return item.name;
    default:return "";
  }
}
function viewport({editor,size}:Hooks,area=size()){
  const {width,height,usableWidth=width,windowWidth,windowHeight,occlusions=[]}=area,{camera}=editor;
  return {width,height,usableWidth,windowWidth,windowHeight,occlusions,unit:"css-px",zoom:camera.zoom,offset:camera.offset,
    bounds:{min:screenToWorld({x:0,y:0},camera),max:screenToWorld({x:usableWidth,y:height},camera)}};
}
function screenText(groups:readonly DrawGroup[],zoom:number){
  return groups.flatMap(group=>{
    let min=Infinity,max=0;
    const add=(size:number)=>{min=Math.min(min,size);max=Math.max(max,size);};
    for(const item of group.items){
      if(item.kind==="nodeLabel"&&item.text)add(item.fontSize);
      else if(item.kind==="text"&&item.text)add(item.size);
      else if(item.kind==="textBlock"&&item.lines.some(Boolean))add(item.fontSize);
      else if(item.kind==="cardText")for(const run of item.layout.glyphs)if(run.text)add(run.size);
    }
    const px=(size:number)=>Math.round(size*zoom*100)/100;
    return max?[{id:group.id,minFontPx:px(min),maxFontPx:px(max)}]:[];
  });
}
const contextOnlyKinds:readonly Exclude<ContextKind,BoardObject["kind"]>[]=[
  "taskLink","ganttTask","topic","cell","group","interaction","binding"
];

// Status has its own options. Validate other reads before touching the scene or
// querying a running program. A local page also omits the board-wide selection.
function validateReadOptions(args:Args){
  if(args.sectionId!==undefined&&(args.ids||args.scope&&args.scope!=="board"))
    reject("INVALID","sectionId requires board scope without ids");
  const local=args.sectionId!==undefined||args.idPrefix!==undefined||args.detail==="bounds";
  if(local&&args.detail!==undefined&&args.detail!=="summary"&&args.detail!=="full"&&args.detail!=="bounds")
    reject("INVALID","sectionId and idPrefix require summary, full or bounds");
  if(args.ops||args.script!==undefined)reject("INVALID","ops and script require detail:status");
  if(args.detail!=="runtime"&&(args.fields!==undefined||args.trace!==undefined))
    reject("INVALID","fields and trace require detail:runtime");
  return local;
}

function read(h:Hooks,args:Args,live:Live){
  const {editor:e,scene}=h,doc=e.doc,selected=e.selectedIds,status=live.status();
  if(args.baseRevision!==undefined&&args.baseRevision!==status.revision)reject("STALE","Document changed. Read the first page again.");
  function statusPage(){
    if(Object.keys(args).some(k=>!["detail","ops","script","baseRevision"].includes(k)))reject("INVALID","status takes only ops, script and baseRevision");
    const ops=args.ops as string[]|undefined;
    const schemas=ops&&Object.fromEntries(ops.map(name=>{
      const schema=operationSchema(name);
      if(!schema)reject("INVALID","Unknown canvas_edit operation: "+name);
      return [name,schema];
    }));
    return {...status,board:{id:doc.id,title:h.boardTitle?.(),objectCount:doc.order.length},blockingReasons:live.blockers(),
      selection:{count:selected.length,ids:selected.slice(0,10),focusedTopic:h.focusedTopic?.()??null},
      zoom:e.camera.zoom,programmingEnabled:e.programmingEnabled,regionRead:true,hasHidden:e.hiddenIds.size>0,
      ...(schemas?{schemas}:{})};
  }
  if(args.detail==="status")return statusPage();
  const local=validateReadOptions(args);
  function runtimePage(){
    if(Object.keys(args).some(k=>!["detail","ids","offset","limit","baseRevision","fields","trace"].includes(k)))
      reject("INVALID","runtime takes only owner ids, offset, limit, baseRevision, fields and trace");
    if(!h.runtime)reject("UNSUPPORTED","This viewer does not expose application state");
    const ids=args.ids as string[]|undefined;
    for(const id of ids??[])if(!objectById(doc,id))reject("NOT_FOUND","Unknown object ID: "+id);
    // Runtime state can change without a document revision. Never start programs on read.
    const rows=h.runtime(ids).filter(({id})=>objectById(doc,id)&&!e.isHidden(id)&&(!ids||ids.includes(id)));
    const offset=(args.offset as number|undefined)??0,limit=Math.min((args.limit as number|undefined)??8,8);
    const fields=args.fields as string[]|undefined;
    const instances=rows.slice(offset,offset+limit).map(({id,time,duration,playing,state,trace,redacted})=>{
      const base={id,time,duration,playing};
      if(redacted)return {...base,redacted:true,state:{},...(args.trace===false?{}:{trace:[]})};
      const values=fields?Object.fromEntries(fields.filter(name=>Object.hasOwn(state,name)).map(name=>[name,state[name]])):state;
      if(args.trace===false)return {...base,state:values};
      const recent=trace.slice(-8);
      return {...base,state:values,trace:args.trace?recent:recent.map(({event,time,changed})=>({event,time,changed}))};
    });
    return {...status,boardId:doc.id,instances,offset,nextOffset:offset+limit<rows.length?offset+limit:null};
  }
  if(args.detail==="runtime")return runtimePage();
  if(args.detail==="outline"){
    if(args.kind||args.query!==undefined||args.ids||args.scope&&args.scope!=="board")reject("INVALID","Use map and branch to filter an outline");
    return {...status,...readBoardOutline(doc,args,h.boardTitle?.())};
  }
  if(["map","branch","depth","includeIds"].some(key=>Object.hasOwn(args,key)))reject("INVALID","Use detail:outline for outline options");
  let pool:readonly string[]|undefined,view:ReturnType<typeof viewport>|undefined;
  if(typeof args.sectionId==="string"){
    const section=objectById(doc,args.sectionId);
    if(section?.kind!=="section"||e.isHidden(section.id))reject("NOT_FOUND","Expected a visible section");
    const area=sectionContent(section);
    pool=scene.query(area).filter(g=>g.id!==section.id&&sectionContains(area,g.bounds)).map(g=>g.id);
  }else if(args.ids!==undefined){
    if(args.scope&&args.scope!=="board")reject("INVALID","Use ids or a selection/viewport scope");
    pool=args.ids as string[];
  }else if(args.scope==="selection")pool=selected;
  else if(args.scope==="viewport")pool=scene.query((view=viewport(h)).bounds).map(g=>g.id);
  function contextPage(){
    if(args.kind==="group"&&args.scope&&args.scope!=="board")reject("INVALID","Use board scope to read groups");
    const page=readBoardContext(doc,{...args as ContextQuery,ids:pool},h.boardTitle?.());
    for(const entry of page.entries){
      if((entry.kind==="image"||entry.kind==="shape")&&typeof entry.assetId==="string")entry.animated=h.vault().isAnimated(entry.assetId);
    }
    return {...status,blockingReasons:live.blockers(),...page};
  }
  if(args.detail==="context")return contextPage();
  return objectPage(pool,view);
  function objectPage(pool:readonly string[]|undefined,view:ReturnType<typeof viewport>|undefined){
    if(contextOnlyKinds.some(kind=>kind===args.kind))
      reject("INVALID","Use detail:context to read topics, cells, groups, bindings or interactions");
    pool??=doc.order;
    if(args.ids!==undefined)for(const id of pool)if(!objectById(doc,id))reject("NOT_FOUND","Unknown object ID: "+id);
    const prefix=args.idPrefix;
    if(typeof prefix==="string")pool=pool.filter(id=>id.startsWith(prefix));
    view??=viewport(h);
    const query=(args.query as string|undefined)?.toLowerCase();
    if(query||args.kind)pool=pool.filter(id=>{
      const item=doc.objects[id];return (!args.kind||item.kind===args.kind)&&(!query||id.toLowerCase().includes(query)||title(item).toLowerCase().includes(query));
    });
    const full=args.detail==="full",offset=(args.offset as number|undefined)??0,limit=Math.min((args.limit as number|undefined)??20,full?10:100);
    const page=pool.slice(offset,offset+limit);
    const objects=page.map(id=>{
      if(args.detail==="bounds")return {id,bounds:scene.group(id)?.bounds};
      const item=doc.objects[id],common={id,kind:item.kind,locked:e.isLocked(id),hidden:e.isHidden(id),group:flowGroupOf(doc,id)??null,bounds:scene.group(id)?.bounds};
      if(full)return {...common,object:item};
      return {...common,label:title(item).slice(0,160),...(item.kind==="connector"?{from:item.from,to:item.to}:{}),
        ...("at" in item?{at:item.at}:{}),...("width" in item?{width:item.width,height:item.height}:{})};
    });
    if(local)return {...status,board:{id:doc.id,objectCount:doc.order.length},blockingReasons:live.blockers(),
      viewport:view,total:pool.length,offset,nextOffset:offset+page.length<pool.length?offset+page.length:null,objects};
    const topics=[];let topicCount=0;
    for(const [mapId,topicIds] of e.selectedTopics){
      topicCount+=topicIds.size;
      if(topics.length<50)for(const topicId of topicIds){topics.push({mapId,topicId});if(topics.length===50)break;}
    }
    return {...status,board:{id:doc.id,title:h.boardTitle?.(),schemaVersion:doc.schemaVersion,objectCount:doc.order.length},
      selection:{count:selected.length,ids:selected.slice(0,100),focusedTopic:h.focusedTopic?.()??null,topicCount,topics},
      blockingReasons:live.blockers(),viewport:view,total:pool.length,offset,nextOffset:offset+page.length<pool.length?offset+page.length:null,objects,
      ...(args.ids||query||args.scope==="viewport"||args.scope==="selection"?{screenText:screenText(page.flatMap(id=>scene.group(id)??[]),view.zoom)}:{})};
  }
}
function tableFocus(h:Hooks,ids:string[]|undefined,args:Args){
  if(ids?.length!==1||args.measureIds)reject("INVALID","cells requires one table ID and no measureIds");
  const table=objectById(h.editor.doc,ids[0]);
  if(!table||table.kind!=="table")reject("INVALID","Expected a native table");
  const {row,col,endRow=row,endCol=col}=args.cells as {row:number;col:number;endRow?:number;endCol?:number};
  const range={anchor:{row,col},focus:{row:endRow,col:endCol}};
  if(!withinTable(table,range.anchor)||!withinTable(table,range.focus))reject("INVALID","Cell range outside table. Row and col start at zero.");
  const bounds=boxBounds(rangeBox(table,range));
  const {top,bottom,left,right}=rangeEdges(table,range);
  let min=Infinity,max=0;
  for(let r=top;r<=bottom;r++)for(let c=left;c<=right;c++){
    const cell=table.cells[r][c];
    if(!cell.text)continue;
    const {fontSize}=cellAppearance(table,cell);
    min=Math.min(min,fontSize);max=Math.max(max,fontSize);
  }
  return {bounds,measure:(zoom:number)=>max?[{id:table.id,minFontPx:Math.round(min*zoom*100)/100,maxFontPx:Math.round(max*zoom*100)/100}]:[]};
}
function view(h:Hooks,args:Args,live:Live){
  const reasons=live.blockers();if(reasons.length)reject("BUSY","Finish the active edit first: "+reasons.join(", "));
  const ids=args.ids as string[]|undefined;
  if(args.action==="locate"&&!ids)reject("INVALID","locate requires explicit object IDs");
  const findGroup=(id:string)=>{
    const group=h.scene.group(id);
    if(!group)reject("NOT_FOUND","Object is missing or hidden: "+id);
    return group;
  };
  const focus=args.cells?tableFocus(h,ids,args):undefined;
  const groups=ids?ids.map(findGroup):h.scene.all();
  const measured=args.measureIds?(args.measureIds as string[]).map(findGroup):ids?groups:[];
  const area=h.size("view"),{width,height,usableWidth=width,occlusions=[]}=area;
  if(args.action==="fit")h.editor.setCamera(focus?fitCanvas([],area,focus.bounds):fitCanvas(groups,area));
  else{
    const bounds=focus?.bounds??h.scene.selectedBounds(ids!)!,zoom=h.editor.camera.zoom;
    const top=Math.max(0,...occlusions.filter(c=>c.edge==="top").map(c=>c.bottom));
    const bottom=Math.min(height,...occlusions.filter(c=>c.edge==="bottom").map(c=>c.top));
    h.editor.setCamera({zoom,offset:{x:usableWidth/2-(bounds.min.x+bounds.max.x)*zoom/2,y:(top+bottom)/2-(bounds.min.y+bounds.max.y)*zoom/2}});
  }
  const zoom=h.editor.camera.zoom;
  return {revision:live.status().revision,viewport:viewport(h,area),
    ...(focus?{cellBounds:focus.bounds,screenText:focus.measure(zoom)}:{screenText:screenText(measured,zoom)})};
}
function audit(h:Hooks,args:Args){
  const review=auditCanvas(h.editor,h.scene,args as ReviewOptions);
  return {...(args.brief?briefReview(review):review),...(args.includeMedia?{media:mediaSummary(h.editor,h.vault(),h.display,args.ids as string[]|undefined)}:{}),
    ...(args.includeGroups?{groups:readBoardContext(h.editor.doc,{kind:"group",limit:40})}:{})};
}
function editCounts(edit:ReturnType<typeof applyCanvasEdits>){
  return {...interactionSummary(edit.results),changed:edit.changed,added:edit.addedIds.length,updated:edit.updatedIds.length,removed:edit.removedIds.length};
}
function plan(h:Hooks,args:Args,retain:(ops:readonly CanvasEdit[])=>string){
  const supplied=args.operations as CanvasEdit[]|undefined,repairIds=args.repairIds as string[]|undefined;
  if(Boolean(supplied)===Boolean(repairIds))reject("INVALID","Supply exactly one of operations or repairIds");
  if(args.trialsOnly){
    if(!supplied?.length||supplied.length>8||supplied.some(operation=>operation.op!=="previewScript")||
        Object.keys(args).some(key=>!["baseRevision","trialsOnly","operations","brief"].includes(key)))
      reject("INVALID","trialsOnly requires 1–8 previewScript operations without layout or retain options");
    const trial=applyCanvasEdits(h.editor.forkForPlan(),h.vault().forkForPlan(),supplied,"AI 脚本预演");
    return {dryRun:true,...editCounts(trial)};
  }
  if(repairIds&&args.ids)reject("INVALID","Use repairIds alone to select repair targets");
  const options={...args as ReviewOptions,...(repairIds?{ids:repairIds}:{})};
  // A focused review may include IDs first created by this very batch.
  const pending=new Set(supplied?.flatMap(op=>op.op==="create"?[op.value.id]:op.op==="control"?[op.id]:[]));
  const before=auditCanvas(h.editor,h.scene,{...options,ids:options.ids?.filter(id=>!pending.has(id)||objectById(h.editor.doc,id))});
  const suggested=repairIds?proposeRepairs(h.editor,h.scene,repairIds,before):undefined;
  const operations=suggested?.operations??supplied!;
  const summarize=(audit:ReturnType<typeof auditCanvas>)=>args.brief?briefReview(audit):audit;
  if(!operations.length)return {dryRun:true,changed:false,before:summarize(before),after:summarize(before),...suggested};
  const fork=h.editor.forkForPlan();
  const preview=applyCanvasEdits(fork,h.vault().forkForPlan(),operations,"AI 预演");
  const scene=new SceneProjection(fork.doc);
  scene.setHidden(fork.hiddenIds);
  const after=auditCanvas(fork,scene,{...options,ids:options.ids?.filter(id=>objectById(fork.doc,id))});
  const outcome=args.brief?editCounts(preview):preview;
  return {dryRun:true,...outcome,...suggested,before:summarize(before),after:summarize(after),
    ...(args.retain&&preview.changed?{planId:retain(operations)}:{})};
}
function recovery(code:string){
  switch(code){
    case "STALE":return "Read the current revision and target IDs. Re-plan on the new revision.";
    case "CONFLICT":return "Check locks, visibility, direct parent group and incident connectors. Do not auto-unlock.";
    case "BUSY":return "Wait for the workbench to finish editing or painting. Preserve drafts.";
    case "NOT_FOUND":return "Confirm the active board and read its current IDs.";
  }
}
function result(payload:CanvasToolPayload):CanvasToolResult{
  // JSON results must not hand mutable references to the page's live receipt, document or camera to callers.
  const text=JSON.stringify(payload);
  return {content:[{type:"text",text}],structuredContent:JSON.parse(text),...(!payload.ok?{isError:true}:{})};
}
export function createCanvasTools(h:Hooks):CanvasTools{
  // Retain only validated inputs, never a fork or uncommitted assets. Applying still
  // goes through the original revision/lock checks, transaction and receipt log.
  const plans=new WeakMap<Live,Map<string,{state:string;expires:number;json:string}>>();
  const state=(live:Live)=>[live.status().revision,h.editor.lockRevision,h.editor.visibilityRevision,h.editor.programmingEnabled,h.editor.deleteConnectedLines].join("/");
  function retained(live:Live){
    let entries=plans.get(live);
    if(!entries){entries=new Map();plans.set(live,entries);}
    const current=state(live),now=Date.now();
    for(const [key,value] of entries)if(value.state!==current||value.expires<=now)entries.delete(key);
    return entries;
  }
  function remember(live:Live,ops:readonly CanvasEdit[]){
    const json=JSON.stringify(ops);
    if(new TextEncoder().encode(json).byteLength>1024*1024)reject("TOO_LARGE","Retained batch exceeds 1 MiB of JSON text. Use a smaller batch.");
    const entries=retained(live),id=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,"0")).join("");
    if(entries.size>=4)entries.delete(entries.keys().next().value!);
    entries.set(id,{state:state(live),expires:Date.now()+300000,json});
    return id;
  }
  async function snapshot(args:Args,live:Live,check:()=>void,signal?:AbortSignal){
  if(!h.display)reject("UNSUPPORTED","No live canvas surface");
  const {baseRevision,region,...sheet}=args;
  if(Object.keys(sheet).some(key=>key!=="maxEdge")){
    if(!h.editor.programmingEnabled)reject("UNSUPPORTED","已关闭「原型设计」，不能执行动画程序");
    if(region!==undefined)reject("INVALID","多帧预演请用 world 指定画板范围，不能混用视口 region");
    const editor=h.editor,doc=editor.doc,stamp=state(live),vault=h.vault();
    const guard=()=>{
      check();
      if(editor.doc!==doc||stamp!==state(live))reject("STALE","Document or visibility changed during preview");
    };
    const data=await captureAppSheet(doc,id=>vault.get(id),sheet,{check:guard,signal,theme:h.display.theme?.(),
      hidden:editor.hiddenIds,available:id=>!editor.isLocked(id)&&!editor.isHidden(id)});
    guard();
      return data;
    }
  const image=await captureCanvas(h.display,args,check);
  return {...image,viewport:viewport(h)};
  }
  return {
    listTools:()=>structuredClone(canvasToolDirectory),
    async callTool(name,raw={},signal){
      let live:Live|undefined;
      try{
        const tool=canvasToolDefinitions.find(t=>t.name===name);if(!tool)reject("NOT_FOUND","Unknown canvas tool: "+name);
        if(signal?.aborted)reject("CANCELLED","The tool call was cancelled");
        live=h.live();
        const args=structuredClone(raw);
        validateToolInput(tool.inputSchema,args);
        if(!isRecord(args))reject("INVALID","Expected an object");
        if(name==="canvas_edit"||name==="canvas_plan")await loadInteractionCommands(args.operations,h.editor.programmingEnabled);
        let data:Record<string,unknown>;
        if(name==="canvas_read"){
          if(args.detail==="status"&&typeof args.script==="string"){
            const script=await scriptHelpForTools(args.script);
            if(signal?.aborted)reject("CANCELLED","The tool call was cancelled");
            if(h.live()!==live)reject("STALE","Workbench changed. Read the board again.");
            data={...read(h,args,live),script};
          }else data=read(h,args,live);
        }
        else if(name==="canvas_view"||name==="canvas_snapshot"||name==="canvas_media"||name==="canvas_audit"||name==="canvas_plan"){
          const {revision}=live.status(),boardId=h.editor.doc.id;
          const check=()=>{
            if(signal?.aborted)reject("CANCELLED","The tool call was cancelled");
            if(h.live()!==live||live!.status().revision!==revision||args.baseRevision!==undefined&&args.baseRevision!==revision)
              reject("STALE","The board or revision changed. Read again.");
            if((name==="canvas_plan"||name==="canvas_snapshot")&&live!.blockers().length)reject("BUSY","Finish the active edit first");
          };
          check();
          if(name==="canvas_view")data=view(h,args,live);
          else if(name==="canvas_snapshot")data=await snapshot(args,live,check,signal);
          else if(name==="canvas_media")data=mediaSummary(h.editor,h.vault(),h.display,args.ids as string[]|undefined,
            args.offset as number|undefined,args.limit as number|undefined);
          else if(name==="canvas_audit")data=audit(h,args);
          else data=plan(h,args,ops=>remember(live!,ops));
          data={...data,revision,boardId};
        }
        else data=await live.mutate(name,args,()=>{
          if(h.live()!==live)reject("STALE","Workbench changed. Read the board again.");
          if(name==="canvas_history")return live!.stepHistory(args.action as "undo"|"redo");
          if(name==="canvas_draw_flow"){
            const {width,height,usableWidth=width}=h.size("placement");
            return drawCanvasFlow(h.editor,h.vault(),args,{scene:h.scene,width:usableWidth,height,camera:h.editor.camera});
          }
          if(Boolean(args.operations)===Boolean(args.planId))reject("INVALID","Supply exactly one of operations or planId");
          let operations=args.operations as CanvasEdit[];
          if(args.planId){
            const plan=retained(live!).get(args.planId as string);
            if(!plan)reject("STALE","Plan expired or the board or layer state changed. Inspect and plan again.");
            operations=JSON.parse(plan.json);
          }
          const outcome=applyCanvasEdits(h.editor,h.vault(),operations,args.label as string|undefined);
          if(outcome.changed)plans.delete(live!);
          return args.brief?editCounts(outcome):outcome;
        },signal);
        return result({ok:true,...data});
      }catch(error){
        const command=error instanceof CommandError?error:undefined,drawing=error instanceof FlowDrawingError?error:undefined;
        return result({ok:false,code:command?.code??"INVALID",message:error instanceof Error?error.message:String(error),
          revision:live?.status().revision,recovery:recovery(command?.code??""),operationIndex:command?.operationIndex,path:command?.path??drawing?.path,line:drawing?.line,column:drawing?.column});
      }
    },
  };
}

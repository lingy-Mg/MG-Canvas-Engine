import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {fitCanvas} from "../app/canvas-fit.ts";
import type {CanvasControl} from "../app/canvas-fit.ts";
import {createCanvasTools} from "../app/canvas-tool-host.ts";
import {exposeCanvasTools} from "../app/canvas-webmcp.ts";
import type {BoardDocument} from "../core/document.ts";
import {zoomAt} from "../core/geometry.ts";
import {AssetVault} from "../features/image-assets.ts";
import {captureClipboard,decodeClipboard,encodeClipboard,pasteClipboard} from "../features/clipboard.ts";
import {shapePreset} from "../features/flow.ts";
import {scriptObjects} from "../features/script-objects.ts";
import {animatedGif} from "./fixtures/images.ts";
import {record,rows} from "./fixtures/tool-result.ts";
import {canvasToolDefinitions,type ToolSchema} from "../platform/canvas-tools.ts";
import {createLiveCommands} from "../platform/live-commands.ts";
import type {BlockReason} from "../platform/live-commands.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {SceneProjection} from "../scene/projector.ts";
import {EditorSession} from "../session/editor.ts";

const blank:BoardDocument={schemaVersion:1,id:"qa",theme:"paper",order:[],objects:{},assets:{}};
const fixture=(name:string)=>decodeProject(readFileSync(new URL("../docs/fixtures/"+name+".mgcanvas",import.meta.url),"utf8"));
function board(project={document:blank,assets:[] as ReturnType<typeof decodeProject>["assets"]},
               runtime?:Parameters<typeof createCanvasTools>[0]["runtime"]){
  const editor=new EditorSession(project.document,{offset:{x:0,y:0},zoom:1}),vault=new AssetVault(project.assets);
  const scene=new SceneProjection(editor.doc),reasons:BlockReason[]=[];
  editor.listen(change=>{scene.update(editor.doc,change);scene.setHidden(editor.hiddenIds);});
  const live=createLiveCommands({editor,vault,epoch:"qa",busy:()=>reasons});
  const tools=createCanvasTools({editor,vault:()=>vault,live:()=>live,scene,runtime,
    size:()=>({width:650,height:872,usableWidth:650,windowWidth:650,windowHeight:950})});
  async function call(name:string,args:Record<string,unknown>={},error?:string){
    const reply=await tools.callTool(name,args),data=reply.structuredContent;
    assert.deepEqual(JSON.parse(reply.content[0].text),data);
    assert.equal(data.ok,!error,JSON.stringify(data));
    if(error){assert.equal(reply.isError,true);assert.equal(data.code,error,JSON.stringify(data));}
    return data;
  }
  return {editor,vault,scene,reasons,tools,call,revision:()=>live.status().revision};
}
const node=(id:string,x=0,y=0)=>({op:"node",id,x,y,label:id});
const edge=(id:string,from:string,to:string)=>({op:"edge",id,from,to});
const update=(id:string,fields:Record<string,unknown>)=>({op:"update",id,fields});
const batch=(baseRevision:string,operationId:string,operations:unknown[])=>({baseRevision,operationId,operations});

test("section reads page only visible content inside the frame and can omit all labels",async()=>{
  const b=board();
  const frame={kind:"section",id:"frame",title:"进度",description:"",at:{x:0,y:0},
    width:800,height:600,rotation:0,color:"slate"};
  await b.call("canvas_edit",batch(b.revision(),"section",[{op:"create",value:frame},
    node("inside",80,100),node("next",80,240),node("hidden",80,380),
    node("header",320,12),node("crossing",795,130),node("outside",900,100)]));
  b.editor.setLayerVisibility(["hidden"],false);
  const status=await b.call("canvas_read",{detail:"status"});
  assert.equal(status.regionRead,true);
  assert.equal(status.hasHidden,true);
  const args={sectionId:"frame",baseRevision:status.revision,limit:1,detail:"bounds"};
  const first=await b.call("canvas_read",args);
  assert.equal(first.total,2);
  assert.deepEqual(Object.keys(rows(first.objects)[0]).sort(),["bounds","id"]);
  assert.equal(first.screenText,undefined);
  assert.equal(first.selection,undefined);
  const prefix=await b.call("canvas_read",{...args,idPrefix:"ne"});
  assert.deepEqual(rows(prefix.objects).map(o=>o.id),["next"]);
  assert.equal((await b.call("canvas_read",{...args,idPrefix:"side"})).total,0);
  const next=await b.call("canvas_read",{...args,offset:first.nextOffset});
  assert.deepEqual([...rows(first.objects),...rows(next.objects)].map(o=>o.id).sort(),["inside","next"]);
  assert.equal(next.nextOffset,null);
  const match=await b.call("canvas_read",{...args,query:"inside",detail:"full"});
  assert.equal(record(rows(match.objects)[0],"object").label,"inside");
  await b.call("canvas_read",{...args,sectionId:"inside"},"NOT_FOUND");
  await b.call("canvas_read",{...args,ids:["outside"]},"INVALID");
  await b.call("canvas_read",{...args,scope:"viewport"},"INVALID");
  await b.call("canvas_read",{...args,detail:"context"},"INVALID");
});

test("read revision and scope checks run before querying active programs",async()=>{
  let requests=0;
  const b=board(undefined,()=>{requests++;return [];});
  const args={detail:"runtime",idPrefix:"progress."};
  await b.call("canvas_read",{...args,baseRevision:"old"},"STALE");
  await b.call("canvas_read",args,"INVALID");
  await b.call("canvas_read",{detail:"runtime",sectionId:"missing"},"INVALID");
  await b.call("canvas_read",{detail:"runtime",ops:["create"]},"INVALID");
  assert.equal(requests,0);
  await b.call("canvas_read",{detail:"runtime",baseRevision:b.revision()});
  assert.equal(requests,1);
});

test("a read-only member can inspect and navigate but cannot edit or undo through live tools",async()=>{
  const b=board();
  await b.call("canvas_edit",batch(b.revision(),"before",[node("a")]));
  const revision=b.revision();
  b.editor.setReadOnly(true);
  const status=await b.call("canvas_read",{detail:"status"});
  assert.equal(status.readOnly,true);
  assert.equal(status.canUndo,false);
  await b.call("canvas_view",{action:"locate",ids:["a"]});
  const edit=batch(revision,"after",[node("b")]);
  await b.call("canvas_edit",edit,"CONFLICT");
  await b.call("canvas_history",{baseRevision:revision,operationId:"undo",action:"undo"},"CONFLICT");
  assert.equal(b.revision(),revision);
  b.editor.setReadOnly(false);
  await b.call("canvas_edit",edit);
});

test("live mind-map creation, layout edits and branch overrides offer the same ten choices and reject retired writes atomically",async()=>{
  const b=board(),catalog=await b.call("canvas_read",{detail:"status",ops:["mindmap","setMapLayout","topic","create","update"]});
  const layouts=["left","right","balanced","tree","logic","org","bracket","grid","fishbone","timeline"];
  const {mindmap,setMapLayout,topic,create,update}=catalog.schemas as Record<string,ToolSchema>;
  for(const schema of [mindmap.properties?.layout,setMapLayout.properties?.layout,topic.properties?.fields.properties?.branchStructure.properties?.layout,
    create.properties?.value.properties?.layout,update.properties?.fields.properties?.layout])assert.deepEqual(schema?.enum,layouts);
  const root={id:"r",text:"主题",collapsed:false,childIds:["a"]},a={id:"a",text:"内容",collapsed:false,childIds:[]};
  const topics={r:root,a};
  const map={kind:"mindmap",id:"map",rootId:"r",origin:{x:0,y:0},layout:"right",topics};
  const seed={op:"create",value:map},before=b.editor.doc;
  for(const layout of ["matrix","tree-table"]){
    const mixed={r:root,a:{...a,branchStructure:{layout}}};
    const invalid=[
      {op:"mindmap",id:"other",x:0,y:0,markdown:"# 示例",layout},
      {op:"create",value:{...map,id:"other",layout}},
      {op:"create",value:{...map,id:"other",topics:mixed}},
      {op:"setMapLayout",id:"map",layout},
      {op:"update",id:"map",fields:{layout}},
      {op:"update",id:"map",fields:{topics:mixed}},
      {op:"topic",id:"map",topicId:"a",fields:{branchStructure:{layout}}},
    ];
    for(const [i,op] of invalid.entries()){
      const operations=[seed,op],baseRevision=b.revision();
      await b.call("canvas_plan",{baseRevision,operations},"INVALID");
      await b.call("canvas_edit",batch(baseRevision,"invalid-"+layout+"-"+i,operations),"INVALID");
      assert.equal(b.editor.doc,before);
    }
  }
  await b.call("canvas_edit",batch(b.revision(),"available",[seed,...layouts.flatMap(layout=>[
    {op:"setMapLayout",id:"map",layout},
    {op:"topic",id:"map",topicId:"a",fields:{branchStructure:{layout}}},
  ])]));
  const saved=b.editor.doc.objects.map;
  assert.ok(saved.kind==="mindmap"&&saved.layout==="timeline"&&saved.topics.a.branchStructure?.layout==="timeline");
});

function errorMessage(reply:Record<string,unknown>){
  assert.ok(typeof reply.message==="string");
  return reply.message;
}

function trialFrames(plan:Record<string,unknown>){
  return rows(rows(plan.scriptTrials)[0].frames);
}

const runtimeExample=(name:string)=>JSON.parse(readFileSync(new URL("../skills/mg-canvas-diagrams/examples/runtime-"+name+".json",import.meta.url),"utf8"));
test("a short MCP patch changes one anchor, preserves the source and is guarded by line, revision and undo",async()=>{
  const b=board();
  const ops=JSON.parse(readFileSync(new URL("../skills/mg-canvas-diagrams/examples/attachment-ops.json",import.meta.url),"utf8"));
  await b.call("canvas_edit",batch(b.revision(),"setup",ops));
  const baseRevision=b.revision(),script=b.editor.doc.objects.run.interaction!.script;
  const inspect={op:"inspectAttachments",id:"run",child:"flag"};
  const query=await b.call("canvas_plan",{baseRevision,operations:[inspect],brief:true});
  const [link]=rows(rows(query.appReports)[0].attachments);
  assert.ok(link.editable&&typeof link.line==="number"&&link.line>0);
  assert.equal(link.anchorX,2);
  const edit={op:"editAttachment",id:"run",child:"flag",line:link.line,anchorX:7};
  const plan=await b.call("canvas_plan",{baseRevision,operations:[edit,inspect],brief:true,retain:true});
  assert.equal(rows(rows(plan.appReports)[1].attachments)[0].anchorX,7);
  assert.equal(b.editor.doc.objects.run.interaction!.script,script);
  for(const op of [{...edit,line:link.line+1},{...edit,anchorX:100001},{...edit,remove:true},{...edit,child:"run"}])
    await b.call("canvas_plan",{baseRevision,operations:[op]},"INVALID");
  await b.call("canvas_edit",{baseRevision,operationId:"align",planId:plan.planId});
  assert.notEqual(b.editor.doc.objects.run.interaction!.script,script);
  await b.call("canvas_edit",batch(baseRevision,"stale",[edit]),"STALE");
  await b.call("canvas_history",{baseRevision:b.revision(),operationId:"undo-align",action:"undo"});
  assert.equal(b.editor.doc.objects.run.interaction!.script,script);
});
test("app trials replay native controls and validate saves without writing, activating or retaining anything",async()=>{
  const b=board();
  const discovered=await b.call("canvas_read",{detail:"status",ops:["previewScript"],script:"app"});
  const properties=record(discovered.schemas,"previewScript","properties");
  assert.ok(properties.steps&&record(discovered.script)["app.save"]);
  await b.call("canvas_edit",batch(b.revision(),"example",runtimeExample("ops")));
  const baseRevision=b.revision(),original=b.editor.doc;
  const plan={baseRevision,trialsOnly:true,operations:runtimeExample("replay")};
  const trial=await b.call("canvas_plan",plan);
  assert.equal(trial.dryRun,true);assert.equal(trial.changed,false);
  assert.ok(!("before" in trial)&&!("after" in trial)&&!("planId" in trial));
  const [result]=rows(trial.scriptTrials),frames=rows(result.frames);
  assert.equal(result.writes,0);assert.equal(result.plannedWrites,1);
  assert.deepEqual(frames.map(f=>record(f.state).count),[0,1,5,5,0]);
  assert.equal(frames[2].event,"qty");assert.equal(record(frames[3].watch,"record").text,"未提交");
  assert.equal(record(frames[4].watch,"publish").disabled,true);
  assert.equal(record(properties.checksOnly).type,"boolean");
  const compact={op:"previewScript",id:"counter",checksOnly:true,steps:plan.operations[0].steps};
  const checks=(await b.call("canvas_plan",{...plan,operations:[compact]})).scriptTrials;
  assert.deepEqual(checks,[{id:"counter",added:0,updated:0,removed:0,writes:0,plannedWrites:1,checkedSteps:5}]);
  for(const operation of [{...compact,watch:["qty"]},{op:"previewScript",id:"counter",checksOnly:true},
    {...compact,checksOnly:"true"}])await b.call("canvas_plan",{...plan,operations:[operation]},"INVALID");
  const broken={...compact,steps:[{event:"press"},{event:"press",expect:{state:{count:7}}}]};
  const failure=await b.call("canvas_plan",{...plan,operations:[broken]},"INVALID");
  assert.match(errorMessage(failure),/steps\[1\].*state.count.*预期 7.*实际 2/);
  const replay=(steps:unknown[])=>({...plan,operations:[{op:"previewScript",id:"counter",steps}]});
  const mismatch=await b.call("canvas_plan",replay([{event:"press"},{event:"press",expect:{state:{count:1}}}]),"INVALID");
  assert.match(errorMessage(mismatch),/steps\[1\].*state.count/);
  for(const request of [replay([{event:"publish"}]),replay([{event:"qty",value:"8"}]),replay([{event:"missing"}]),
    replay([{time:1}]),replay([{event:"press",bogus:true}]),replay([{playing:true}]),replay([{value:"5"}]),
    {...plan,retain:true},{...plan,operations:[node("intruder")]},{...plan,operations:Array(9).fill(plan.operations[0])}])
    await b.call("canvas_plan",request,"INVALID");
  const long=replay(Array(32).fill({event:"press"}));
  await b.call("canvas_plan",{...long,operations:Array(5).fill({...long.operations[0],checksOnly:true})},"TOO_LARGE");
  await b.call("canvas_read",{detail:"runtime"},"UNSUPPORTED");
  assert.equal(b.editor.doc,original);assert.equal(b.revision(),baseRevision);
});

test("timed replay resolves aliases, rejects partial references and samples reset in paused state",async()=>{
  const b=board();
  const source=runtimeExample("ops").slice(0,-1),owner=source.at(-1);
  const script=`app(4, reset=clear)
state started = false
on press { set started = event.playing }
on qty { set started = event.playing }
frame.move(mark, event.time * 10, 0)
if event.playing { frame.text(mark,"播放") } else { frame.text(mark,"暂停") }`;
  owner.config={...owner.config,aliases:{mark:{id:"record"},clear:{id:"clear"},qty:{id:"amount"},
    badge:{id:"meter"},item:{id:"sheet",row:0,col:0}},script};
  const operations=[{op:"table",id:"sheet",x:480,y:288,width:200,cells:[["清单"]]},...source];
  await b.call("canvas_edit",batch(b.revision(),"timer",operations));
  const check={op:"previewScript",id:"counter",watch:["mark","qty","badge"],steps:[
    {event:"press",expect:{state:{started:false},objects:{mark:{x:472,text:"播放"}}}},
    {time:2,event:"amount",value:"3",expect:{state:{started:true},objects:{mark:{x:492},qty:{value:"3"}}}},
    {time:1,playing:false,expect:{objects:{record:{x:482,text:"暂停"}}}},
    {event:"clear",expect:{state:{started:false},objects:{mark:{x:472,text:"暂停"},badge:{value:"0 / 5"}}}}
  ]};
  const dry={baseRevision:b.revision(),trialsOnly:true};
  const result=await b.call("canvas_plan",{...dry,operations:[check]});
  const frames=trialFrames(result);
  assert.equal(frames[3].time,0);assert.equal(frames[3].event,"reset");
  assert.deepEqual(Object.keys(record(frames[1].watch)),["mark","qty","badge"]);
  const partial=await b.call("canvas_plan",{...dry,operations:[{...check,watch:["item"]}]},"INVALID");
  assert.match(errorMessage(partial),/单元格/);
  const legacy={op:"configureScript",id:"counter",config:{...owner.config,script:"timeline(4) frame.move(mark, event.time * 10, 0)"}};
  await b.call("canvas_edit",batch(b.revision(),"legacy",[legacy]));
  const trial={op:"previewScript",id:"counter",watch:["mark"]};
  const plan={baseRevision:b.revision(),trialsOnly:true,operations:[trial]};
  const old=await b.call("canvas_plan",plan);
  assert.deepEqual(trialFrames(old).map(f=>record(f.watch,"mark").x),[472,492,512]);
  const brief=await b.call("canvas_plan",{...plan,operations:[{op:"previewScript",id:"counter",checksOnly:true,
    steps:[{time:2,expect:{objects:{mark:{x:492}}}}]}]});
  const [summary]=rows(brief.scriptTrials);
  assert.equal(summary.checkedSteps,1);assert.ok(!("frames" in summary));
  await b.call("canvas_plan",{...plan,operations:[check]},"INVALID");
});

const reusableExample=()=>JSON.parse(readFileSync(new URL("../skills/mg-canvas-diagrams/examples/reusable-app.json",import.meta.url),"utf8"));
test("library, auto placement, member report and layout stage and undo as one live transaction",async()=>{
  const b=board(),rev=b.revision();
  const operations=JSON.parse(readFileSync(new URL("../skills/mg-canvas-diagrams/examples/library-app.json",import.meta.url),"utf8"));
  const plan=await b.call("canvas_plan",{baseRevision:rev,retain:true,brief:true,operations});
  assert.equal(b.editor.doc.scriptLibrary,undefined);
  assert.equal(rows(plan.scriptTrials)[0].checkedSteps,1);
  const [layout,library,check]=rows(plan.appReports),[module]=rows(library.modules);
  assert.equal(layout.columns,2);
  assert.equal(module.userCount,2);
  assert.equal(module.source,undefined);
  assert.deepEqual(check.libraries,["pricing"]);
  assert.equal(check.memberCount,2);
  assert.deepEqual(check.members,[]);
  assert.equal(record(check.compatibility).valid,true);
  const saved=await b.call("canvas_edit",{baseRevision:rev,operationId:"lib",planId:plan.planId,brief:true});
  assert.deepEqual(saved.appReports,plan.appReports);
  const current=b.revision();
  assert.equal(b.editor.doc.order.length,4);
  const member=await b.call("canvas_plan",{baseRevision:current,operations:[{op:"inspectApp",id:"second",query:"out"},
    {op:"inspectLibrary",name:"pricing",includeSource:true}]});
  const [app,sourceDetails]=rows(member.results);
  assert.equal(rows(app.members)[0].id,record(rows(plan.appCopies)[0].mapping).amount);
  assert.equal(rows(sourceDetails.modules)[0].source,"fn total(n) = n * 12");
  const d=b.editor.doc,source=d.objects.second;
  const legacy=board({document:{...d,objects:{...d.objects,second:{...source,
    interaction:{...source.interaction!,script:"instance(base)",aliases:{...source.interaction!.aliases,base:{id:"counter"}},parameters:{step:"手填",stepLocal:13}}}}},assets:[]});
  const old=legacy.revision();
  await legacy.call("canvas_edit",batch(old,"type-unsafe",[{op:"syncAppParameters",id:"second"}]),"INVALID");
  const fixed=await legacy.call("canvas_edit",batch(old,"type-backup",[{op:"syncAppParameters",id:"second",repairTypes:true}]));
  assert.equal(rows(rows(fixed.results)[0].backups)[0].backup,"stepLocal2");
  assert.deepEqual(legacy.editor.doc.objects.second.interaction!.parameters,{step:1,stepLocal:13,stepLocal2:"手填"});
  await b.call("canvas_edit",batch(current,"bad-module",[{op:"removeModule",name:"pricing"}]),"INVALID");
  assert.equal(b.revision(),current);
  await b.call("canvas_history",{action:"undo",baseRevision:current,operationId:"undo-lib"});
  assert.equal(b.editor.doc.order.length,0);
  assert.equal(b.editor.doc.scriptLibrary,undefined);
});
test("instantiateApp stages deterministic local groups, retains mapping and previews new members before one undo",async()=>{
  const b=board(),ops=reusableExample();
  const discovery=await b.call("canvas_read",{detail:"status",ops:["instantiateApp"],script:"app"});
  const script=record(discovery.script);
  assert.ok(script["app.use"]&&script["app.instance"]&&record(discovery.schemas,"instantiateApp","properties").linked);
  await b.call("canvas_edit",batch(b.revision(),"source",[...ops.slice(0,3),node("extra",0,234),
    {op:"groupObjects",groupId:"original",members:["result","counter"]}]));
  const baseRevision=b.revision(),initial=b.editor.doc;
  const operations=[{...ops[3],members:["extra"]},ops[6]];
  const plan=await b.call("canvas_plan",{baseRevision,operations,retain:true,brief:true});
  assert.equal(b.editor.doc,initial);assert.equal(plan.copyCount,1);
  const [copy]=rows(plan.appCopies),mapping=record(copy.mapping);
  assert.ok(typeof copy.group==="string");
  assert.equal(mapping.counter,"second");assert.ok(mapping.extra&&mapping.result);
  assert.ok(!mapping.rules);assert.deepEqual(copy.groupIds,[copy.group]);assert.notEqual(copy.group,"original");
  assert.equal(rows(plan.scriptTrials)[0].checkedSteps,1);
  const request={baseRevision,operationId:"apply-copy",planId:plan.planId,brief:true};
  const edit=await b.call("canvas_edit",request);
  assert.deepEqual(edit.appCopies,plan.appCopies);
  assert.equal((await b.call("canvas_edit",request)).replayed,true);
  const doc=b.editor.doc;
  assert.equal(doc.order.length,initial.order.length+3);
  assert.deepEqual(doc.flowGroups!.members.original,initial.flowGroups!.members.original);
  assert.deepEqual(doc.flowGroups!.members[copy.group],[mapping.result,"second"]);
  const second=doc.objects.second;
  assert.ok(second.kind==="shape"&&second.interaction?.aliases);
  assert.deepEqual(second.at,{x:472,y:88});
  assert.equal(second.interaction.aliases.output.id,mapping.result);
  await b.call("canvas_plan",{baseRevision:b.revision(),operations:[{...ops[6],group:"original"}]},"CONFLICT");
  await b.call("canvas_history",{baseRevision:b.revision(),operationId:"undo-copy",action:"undo"});
  assert.deepEqual(b.editor.doc,initial);
});

test("instantiateApp caps copied members across the batch and rolls earlier copies back",async()=>{
  const b=board(),ops=reusableExample();
  const extras=Array.from({length:499},(_,i)=>node("extra"+i,0,500+i*100));
  await b.call("canvas_edit",batch(b.revision(),"large-source",[...ops.slice(0,3),...extras]));
  const original=b.editor.doc,baseRevision=b.revision(),members=extras.map(o=>o.id);
  const overflow=await b.call("canvas_edit",batch(baseRevision,"too-many",[{...ops[3],members},{...ops[4],members}]),"TOO_LARGE");
  assert.equal(overflow.operationIndex,1);assert.equal(b.editor.doc,original);assert.equal(b.revision(),baseRevision);
});

test("linked application code follows provider changes but retains local values and rejects lost or cyclic dependencies",async()=>{
  const b=board(),ops=reusableExample();
  // Load an actual old-format provider chain. New copies never create this syntax.
  const legacy={...ops[2],id:"second",x:472,config:{...ops[2].config,script:"instance(base)",
    aliases:{base:{id:"counter"},output:{id:"resultB"}},parameters:{step:2}}};
  await b.call("canvas_edit",batch(b.revision(),"apps",[...ops.slice(0,3),{...ops[1],id:"resultB",x:472},legacy,...ops.slice(4)]));
  const read=async(id:string)=>rows((await b.call("canvas_plan",{baseRevision:b.revision(),operations:[{op:"inspectInteraction",id}]})).results)[0];
  assert.deepEqual((await read("second")).dependencies,["counter","rules"]);
  assert.equal((await read("third")).dependencies,undefined);
  const source=ops[0].config;
  await b.call("canvas_edit",batch(b.revision(),"new-formula",[{op:"configureScript",id:"rules",
    config:{...source,script:source.script.replace("count + n","count + n + 3")}}]));
  const trials=["counter","second","third"].map(id=>({op:"previewScript",id,steps:[{event:"press"}]}));
  const replay=await b.call("canvas_plan",{baseRevision:b.revision(),operations:trials,trialsOnly:true});
  assert.deepEqual(rows(replay.scriptTrials).map(t=>record(rows(t.frames)[0].state).count),[4,5,3]);
  const before=b.editor.doc,baseRevision=b.revision();
  const circular={op:"configureScript",id:"rules",config:{...source,aliases:{loop:{id:"counter"}},script:"app() use loop state count = 0"}};
  const receipt=await b.call("canvas_edit",batch(baseRevision,"bad-cycle",[node("temporary"),circular]),"INVALID");
  assert.match(errorMessage(receipt),/循环/);
  await b.call("canvas_plan",{baseRevision,operations:[{op:"rebindInteraction",id:"counter",slot:"alias.common",target:{id:"counter"}}]},"INVALID");
  for(const change of [{parameters:{step:"3"}},{parameters:{missing:2}},{members:["absent"]},{members:["result","result"]},{x:0.5}]){
    const bad={...ops[3],newId:"another",...change};
    await b.call("canvas_edit",batch(baseRevision,"bad"+Object.keys(change).join(""),[node("temporary"),bad]),"INVALID");
  }
  assert.equal(b.editor.doc,before);assert.equal(b.revision(),baseRevision);
  await b.call("canvas_edit",batch(baseRevision,"lock-library",[{op:"setLocked",ids:["rules"],locked:true}]));
  const blocked=await read("second");
  assert.equal(blocked.valid,false);assert.ok(Array.isArray(blocked.issues));assert.match(blocked.issues.join(" "),/锁定/);
  await b.call("canvas_plan",{baseRevision:b.revision(),operations:[trials[1]],trialsOnly:true},"INVALID");
  await b.call("canvas_plan",{baseRevision:b.revision(),operations:[{...ops[3],newId:"blocked"}]},"INVALID");
  await b.call("canvas_plan",{baseRevision:b.revision(),operations:[trials[2]],trialsOnly:true});
  // Replacing the old use clause also removes its stale provider alias.
  const detached={...ops[2].config,script:"app() state count = 0 on press { set count = 8 } frame.value(output,count)"};
  await b.call("canvas_edit",batch(b.revision(),"detach-source",[{op:"configureScript",id:"counter",config:detached}]));
  assert.equal(b.editor.doc.objects.counter.interaction?.aliases?.common,undefined);
  const next=await b.call("canvas_plan",{baseRevision:b.revision(),operations:[trials[1]],trialsOnly:true});
  assert.equal(record(trialFrames(next)[0].state).count,8);
});

test("explicit @aliases select the instance's own controls even when a source object ID is identical",async()=>{
  const b=board();
  await b.call("canvas_edit",batch(b.revision(),"pair",[...runtimeExample("ops"),
    {op:"instantiateApp",id:"counter",newId:"another",x:984,y:94}]));
  const plan={baseRevision:b.revision(),trialsOnly:true},trial={op:"previewScript",id:"another",
    watch:["meter","@meter","@qty"],steps:[
      {event:"@qty",value:"3",expect:{objects:{"@meter":{value:60},meter:{value:"0"},"@badge":{value:"3 / 5"}}}},
      {event:"@publish",expect:{plannedWrites:1}},
      {event:"@clear",expect:{state:{count:0}}}
    ]};
  const [frame]=trialFrames(await b.call("canvas_plan",{...plan,operations:[trial]}));
  assert.equal(record(frame.watch,"@meter").value,60);assert.equal(record(frame.watch,"meter").value,"0");
  assert.equal(record(frame.watch,"@qty").value,"3");assert.equal(frame.event,"qty");
  for(const event of ["@unknown","@meter","@press","@@qty"]){
    await b.call("canvas_plan",{...plan,operations:[{...trial,steps:[{event}]}]},"INVALID");
  }
});

test("runtime is paged live state, never the last preview or a saved document value",async()=>{
  let count=7,reads=0;
  const b=board(undefined,ids=>{
    reads++;
    return (ids??["counter","clear"]).map(id=>({id,time:0,duration:0,playing:false,state:{count,unit:5},redacted:id==="clear",
      trace:Array.from({length:10},(_,i)=>({event:"press",time:i,changed:["count"],changes:[{name:"count",line:4,sourceId:"rules"}]}))}));
  });
  await b.call("canvas_edit",batch(b.revision(),"example",runtimeExample("ops")));
  const baseRevision=b.revision(),query={detail:"runtime",baseRevision};
  const first=await b.call("canvas_read",{...query,limit:1});
  const [instance]=rows(first.instances),trace=rows(instance.trace);
  assert.equal(first.nextOffset,1);assert.equal(record(instance.state).count,7);
  assert.equal(trace.length,8);assert.equal(trace[0].time,2);
  assert.ok(!("changes" in trace[0]));
  const [second]=rows((await b.call("canvas_read",{...query,offset:1,trace:true})).instances);
  assert.equal(second.id,"clear");assert.equal(second.redacted,true);assert.deepEqual(second.state,{});
  assert.deepEqual(second.trace,[]);
  count++;
  const last=await b.call("canvas_read",{...query,ids:["counter"],fields:["count"],trace:false});
  const instances=rows(last.instances);
  assert.equal(instances.length,1);assert.equal(record(instances[0].state).count,8);
  assert.ok(!("trace" in instances[0]));assert.deepEqual(instances[0].state,{count:8});
  const [detailed]=rows((await b.call("canvas_read",{...query,trace:true,limit:1})).instances);
  assert.deepEqual(rows(detailed.trace)[0].changes,[{name:"count",line:4,sourceId:"rules"}]);
  await b.call("canvas_read",{...query,fields:[]},"INVALID");
  await b.call("canvas_read",{detail:"context",trace:true},"INVALID");
  await b.call("canvas_read",{...query,ids:["missing"]},"NOT_FOUND");
  await b.call("canvas_read",{...query,kind:"interaction"},"INVALID");
  await b.call("canvas_read",{...query,baseRevision:"old"},"STALE");
  assert.equal(reads,4);assert.equal(b.revision(),baseRevision);
});

test("compact discovery still exposes exact targeted schemas and enforces them before dry run or write",async()=>{
  const b=board(),catalog=b.tools.listTools(),baseRevision=b.revision();
  assert.ok(JSON.stringify(catalog).length<JSON.stringify(canvasToolDefinitions).length/3);
  const strict=canvasToolDefinitions.find(t=>t.name==="canvas_edit")!.inputSchema.properties!.operations.items!.oneOf!;
  for(const name of ["canvas_edit","canvas_plan"]){
    const operations=catalog.find(t=>t.name===name)!.inputSchema.properties!.operations;
    assert.deepEqual(operations.items!.properties!.op.enum,strict.map(s=>s.properties!.op.const));
  }
  const info=await b.call("canvas_read",{detail:"status",ops:["table","cell"]});
  assert.equal(info.revision,baseRevision);assert.ok(!("objects" in info));
  assert.equal(info.programmingEnabled,true);
  assert.deepEqual(info.schemas,Object.fromEntries(["table","cell"].map(op=>[op,strict.find(s=>s.properties!.op.const===op)])));
  for(const args of [{ops:["table"]},{detail:"status",ids:["x"]},{detail:"status",ops:["tableFile"]},
    {detail:"status",ops:["a","b","c","d","e","f"]}])await b.call("canvas_read",args,"INVALID");
  const operations=[{...node("test"),typo:1}];
  for(const name of ["canvas_plan","canvas_edit"]){
    const error=await b.call(name,{baseRevision,operations,...(name==="canvas_edit"?{operationId:"bad"}:{})},"INVALID");
    assert.equal(error.path,"arguments.operations[0].typo");
  }
  assert.equal(b.revision(),baseRevision);
});

test("a live stack uses the first frame, a fixed gap and staged geometry without changing the selection",async()=>{
  const b=board();
  await b.call("canvas_edit",batch(b.revision(),"seed",[node("a",40,0),node("b",10,100),node("c",90,300)]));
  b.editor.select("c");
  const before=b.editor.doc,baseRevision=b.revision();
  const operations=[update("b",{width:200,height:80}),{op:"arrange",command:"stack-y",ids:["b","c","a"],gap:32}];
  const preview=await b.call("canvas_plan",{baseRevision,operations,retain:true});
  assert.equal(b.editor.doc,before);
  await b.call("canvas_edit",{baseRevision,operationId:"stack",planId:preview.planId});
  const boxes=["a","b","c"].map(id=>b.editor.doc.objects[id]);
  for(const box of boxes){assert.ok(box.kind==="shape");assert.equal(box.width,200);assert.equal(box.height,80);}
  assert.deepEqual(boxes.map(o=>o.kind==="shape"&&o.at),[{x:10,y:0},{x:10,y:112},{x:10,y:224}]);
  assert.equal(b.editor.selection,"c");b.editor.undo();assert.equal(b.editor.doc,before);
});

test("retained preview is isolated, committed once with a compact receipt and safe to replay after undo",async()=>{
  const b=board(),baseRevision=b.revision(),operations=[node("a"),node("b",50)];
  const preview=await b.call("canvas_plan",{baseRevision,operations,brief:true,retain:true});
  assert.equal(preview.added,2);assert.ok(!("addedIds" in preview));
  assert.equal(typeof preview.planId,"string");
  const after=preview.after as {issues:object[]};
  assert.ok(after.issues.length&&!Object.hasOwn(after.issues[0],"hint"));
  assert.deepEqual(b.editor.doc.order,[]);
  const write={baseRevision,operationId:"once",planId:preview.planId,brief:true};
  await board().call("canvas_edit",write,"STALE");
  await b.call("canvas_edit",{...write,operations},"INVALID");
  operations[0].id="changed";
  const receipt=await b.call("canvas_edit",write);
  assert.deepEqual(b.editor.doc.order,["a","b"]);
  assert.equal(receipt.added,2);assert.equal(receipt.replayed,false);assert.ok(!("results" in receipt));
  const audit=await b.call("canvas_audit",{brief:true});
  assert.deepEqual(audit.issues,after.issues);
  await b.call("canvas_edit",{...write,planId:"other"},"ID_CONFLICT");
  b.editor.undo();
  assert.equal((await b.call("canvas_edit",write)).replayed,true);
  assert.deepEqual(b.editor.doc.order,[]);
});

test("plans expire on layer changes, retention limit and timeout, without mutating the board",async t=>{
  const b=board();
  await b.call("canvas_edit",batch(b.revision(),"seed",[node("a")]));
  const baseRevision=b.revision();
  const retain=async()=> (await b.call("canvas_plan",{baseRevision,operations:[node("b",220)],retain:true})).planId;
  const stale=(planId:unknown)=>b.call("canvas_edit",{baseRevision,operationId:"commit",planId},"STALE");
  const locked=await retain();b.editor.setLayerLocks(["a"],true);await stale(locked);
  const hidden=await retain();b.editor.setLayerVisibility(["a"],false);await stale(hidden);
  const first=await retain();for(let i=0;i<4;i++)await retain();await stale(first);
  const last=await retain(),now=Date.now();
  t.mock.method(Date,"now",()=>now+300001);
  await stale(last);
  assert.equal(b.revision(),baseRevision);
  assert.deepEqual(b.editor.doc.order,["a"]);
});

test("audit focuses neighboring content, ignores background plates and proposes a verified repair without a write",async()=>{
  const b=board();
  const items=[node("a"),node("b",70),node("bg",-50),update("bg",{width:600,height:300,label:""})];
  await b.call("canvas_edit",batch(b.revision(),"seed",items));
  const baseRevision=b.revision(),history=b.editor.history,camera=b.editor.camera;
  const check=await b.call("canvas_audit",{ids:["b"],minGap:16,includeMedia:true,includeGroups:true});
  assert.deepEqual(check.counts,{OVERLAP:1});
  const preview=await b.call("canvas_plan",{baseRevision,repairIds:["b"],minGap:16});
  assert.equal(preview.dryRun,true);
  assert.deepEqual((preview.after as {counts:object}).counts,{});
  assert.equal(b.editor.history,history);assert.equal(b.editor.camera,camera);assert.equal(b.revision(),baseRevision);
  assert.ok(Array.isArray(preview.operations)&&preview.operations.length===1&&preview.operations[0].id==="b");
  await b.call("canvas_edit",batch(baseRevision,"resolve",preview.operations));
  assert.equal((await b.call("canvas_audit",{minGap:16})).total,0);
  await b.call("canvas_plan",{baseRevision,repairIds:["b"]},"STALE");
  await b.call("canvas_view",{baseRevision,action:"fit"},"STALE");
  await b.call("canvas_snapshot",{baseRevision},"STALE");
  b.editor.undo();assert.equal(b.editor.doc,history.doc);
});

test("plan validates the native batch with session protections, cannot consume receipts or leak staged assets",async()=>{
  const b=board();
  await b.call("canvas_edit",batch(b.revision(),"seed",[node("a"),node("b",140)]));
  b.editor.setLayerVisibility(["b"],false);
  b.editor.setLayerLocks(["a"],true);
  const baseRevision=b.revision(),history=b.editor.history;
  for(const id of ["a","b"])await b.call("canvas_plan",{baseRevision,operations:[update(id,{label:"禁止"})]},"CONFLICT");
  await b.call("canvas_plan",{baseRevision},"INVALID");
  await b.call("canvas_plan",{baseRevision,repairIds:["a"],operations:[node("c")]},"INVALID");
  const blocked=await b.call("canvas_plan",{baseRevision,repairIds:["a","b"]});
  assert.deepEqual(blocked.operations,[]);
  assert.equal((blocked.skipped as unknown[]).length,2);
  const image={op:"addImage",assetId:"gif",base64:animatedGif,value:{kind:"image",id:"photo",assetId:"gif",at:{x:480,y:0},width:160,height:120,rotation:0}};
  const preview=await b.call("canvas_plan",{baseRevision,operations:[image]});
  assert.deepEqual(preview.addedIds,["photo"]);
  assert.deepEqual(b.vault.assetIds(),[]);
  assert.equal(b.editor.history,history);
  b.reasons.push("TEXT_EDITOR");
  await b.call("canvas_plan",{baseRevision,operations:[image]},"BUSY");
  b.reasons.length=0;
  await b.call("canvas_edit",batch(baseRevision,"commit",[image]));
  const media=await b.call("canvas_media",{ids:["photo"]});
  assert.deepEqual(media.entries,[{kind:"image",id:"photo",assetId:"gif",hidden:false,animated:true,state:"unknown"}]);
  await b.call("canvas_snapshot",{},"UNSUPPORTED");
});

test("audit reports clipped text, small type, preview eligibility and insufficient spacing, then checks a bounded fix",async()=>{
  const b=board();
  const file={op:"addAttachment",assetId:"doc",base64:"SGVsbG8=",value:{kind:"attachment",name:"sample.pdf",id:"pdf",assetId:"doc",at:{x:550,y:0},width:272,height:54}};
  const text={op:"create",value:{id:"fixed",kind:"text",at:{x:20,y:200},width:200,height:14,rotation:0,
    text:"第一行\n第二行",heightMode:"fixed",fontSize:18,align:"left",color:"#15396A"}};
  await b.call("canvas_edit",batch(b.revision(),"content",[file,text,{...node("p"),width:100},{...node("q",106),width:100}]));
  const audit=await b.call("canvas_audit",{zoom:.5,limit:2});
  assert.equal(audit.truncated,true);
  const counts=audit.counts as Record<string,number>;
  assert.equal(counts.COMPACT_PREVIEW,1);assert.equal(counts.TEXT_OVERFLOW,1);assert.equal(counts.TIGHT_GAP,1);assert.ok(counts.SMALL_TEXT>0);
  const media=await b.call("canvas_media",{});
  assert.equal((media.entries as {state:string}[])[0].state,"compact");
  const preview=await b.call("canvas_plan",{baseRevision:b.revision(),repairIds:["pdf","fixed"],minFontPx:0});
  assert.equal((preview.after as {total:number}).total,0);
  assert.equal((preview.operations as object[]).length,2);
  await b.call("canvas_audit",{ids:["absent"]},"NOT_FOUND");
});

test("report tables fit styled cells, preserve existing space, and preview repairs without changing history",async()=>{
  const b=board(),op={op:"table",id:"grid",x:15,y:5,width:380,columnWeights:[1,3],rowHeights:[60,32],
    style:{align:"left",fontSize:16},headerStyle:{background:"#17324D",color:"#FFFFFF",fontWeight:700},
    cells:[["编号",{text:"复现条件",style:{align:"center"}}],["M01","第一行\n第二行\n第三行"]]};
  const create=await b.call("canvas_edit",batch(b.revision(),"seed",[op]));
  const grid=b.editor.doc.objects.grid;
  assert.ok(grid.kind==="table");
  assert.deepEqual(grid.columnWeights,[1,3]);
  assert.deepEqual(grid.rowWeights,[60,76]);
  assert.deepEqual(grid.cells[0][1].style,{...op.headerStyle,align:"center"});
  assert.equal((create.results as {height:number}[])[0].height,136);
  assert.equal((await b.call("canvas_audit")).total,0);
  const cell={op:"cell",id:"grid",row:1,col:1,text:"一\n二\n三\n四\n五"};
  await b.call("canvas_edit",batch(b.revision(),"clip",[cell]));
  const baseRevision=b.revision(),history=b.editor.history;
  const repair=await b.call("canvas_plan",{baseRevision,repairIds:["grid"]});
  assert.deepEqual(repair.operations,[{op:"fitTableRows",id:"grid"}]);
  assert.equal((repair.after as {total:number}).total,0);
  assert.equal(b.editor.history,history);
  const resized=await b.call("canvas_edit",batch(baseRevision,"fix",repair.operations as object[]));
  assert.equal((resized.results as {height:number}[])[0].height,180);
  const noop=await b.call("canvas_edit",batch(b.revision(),"again",repair.operations as object[]));
  assert.equal(noop.changed,false);
  b.editor.undo();
  assert.equal((await b.call("canvas_audit")).total,1);
  const failed=await b.call("canvas_edit",batch(b.revision(),"bad",[node("lost"),{...op,id:"invalid",cells:[["ok"],["a","b"]]}]),"INVALID");
  assert.equal(failed.operationIndex,1);
  assert.equal(b.editor.doc.objects.lost,undefined);
  for(const [i,bad] of [{columnWeights:[1,0]},{rowHeights:[42]},{minRowHeight:10},{style:{fill:"#FFFFFF"}},
      {cells:[[{text:"x",fontWeight:700}]]},{cells:[[123]]}].entries())
    await b.call("canvas_edit",batch(b.revision(),"invalid"+i,[{...op,id:"invalid",...bad}]),"INVALID");
  await b.call("canvas_edit",batch(b.revision(),"group",[node("tag",500),{op:"groupObjects",groupId:"pair",members:["grid","tag"]}]));
  const fit={op:"fitTableRows",id:"grid"};
  await b.call("canvas_plan",{baseRevision:b.revision(),operations:[fit]},"CONFLICT");
  const scoped={...fit,group:"pair"};
  await b.call("canvas_edit",batch(b.revision(),"scope",[scoped]));
  b.editor.setLayerLocks(["grid"],true);
  await b.call("canvas_plan",{baseRevision:b.revision(),operations:[scoped]},"CONFLICT");
});

test("cell range fit uses weighted, rotated geometry and leaves selection and document alone",async()=>{
  const b=board(),table={op:"table",id:"scores",x:20,y:10,columnWeights:[1,3],width:800,rowHeights:[80,120],
    cells:[["A","B"],["C",{text:"D",style:{fontSize:24}}]]};
  await b.call("canvas_edit",batch(b.revision(),"start",[table,update("scores",{rotation:Math.PI/2})]));
  const baseRevision=b.revision(),selection=b.editor.selectedIds;
  const args={baseRevision,action:"fit",ids:["scores"],cells:{row:1,col:1}};
  const fit=await b.call("canvas_view",args);
  const {min,max}=fit.cellBounds as {min:{x:number;y:number};max:{x:number;y:number}};
  assert.ok(Math.abs(max.x-min.x-120)<1e-6&&Math.abs(max.y-min.y-600)<1e-6);
  const px=Math.round(24*b.editor.camera.zoom*100)/100;
  assert.deepEqual(fit.screenText,[{id:"scores",minFontPx:px,maxFontPx:px}]);
  const zoom=b.editor.camera.zoom;
  const located=await b.call("canvas_view",{...args,action:"locate",cells:{row:1,col:1,endRow:0,endCol:0}});
  assert.equal(b.editor.camera.zoom,zoom);
  assert.ok((located.screenText as {minFontPx:number}[])[0].minFontPx<px);
  const camera=b.editor.camera;
  for(const invalid of [{cells:{row:2,col:0}},{ids:undefined},{measureIds:["scores"]}]){
    await b.call("canvas_view",JSON.parse(JSON.stringify({...args,...invalid})),"INVALID");
    assert.equal(b.editor.camera,camera);
  }
  assert.deepEqual(b.editor.selectedIds,selection);
  assert.equal(b.revision(),baseRevision);
});

test("audit pages surface late clipping ahead of dense header gaps and reject stale reads",async()=>{
  const b=board(),headers=Array.from({length:6},(_,i)=>({...node("h"+i,i*102),width:100,height:45}));
  const table={op:"create",value:{id:"late",kind:"table",at:{x:0,y:100},width:340,height:20,rotation:0,cells:[[{text:"一\n二\n三"}]]}};
  await b.call("canvas_edit",batch(b.revision(),"make",[...headers,table]));
  const baseRevision=b.revision(),first=await b.call("canvas_audit",{limit:2,baseRevision});
  assert.deepEqual(first.counts,{TEXT_OVERFLOW:1,TIGHT_GAP:5});
  assert.equal((first.issues as {code:string}[])[0].code,"TEXT_OVERFLOW");
  const issues=[...first.issues as object[]];
  let offset=first.nextOffset;
  while(offset!==null){
    const page=await b.call("canvas_audit",{limit:2,baseRevision,offset});
    issues.push(...page.issues as object[]);
    offset=page.nextOffset;
  }
  assert.deepEqual(issues,(await b.call("canvas_audit")).issues);
  await b.call("canvas_edit",batch(baseRevision,"change",[{op:"fitTableRows",id:"late"}]));
  await b.call("canvas_audit",{baseRevision,offset:first.nextOffset},"STALE");
});

test("setGroupLocked expands descendants and implicit connectors and remains one history step",async()=>{
  const b=board(),edit=(id:string,ops:object[],error?:string)=>b.call("canvas_edit",batch(b.revision(),id,ops),error);
  await edit("seed",[node("a"),node("b",220),node("c",430),edge("wire","a","b"),
    {op:"groupObjects",groupId:"pair",members:["a","b"]},{op:"groupObjects",groupId:"all",members:["pair","c"]}]);
  const lock={op:"setGroupLocked",groupId:"all",locked:true};
  await edit("mixed",[lock,node("d")],"INVALID");
  await edit("missing",[{...lock,groupId:"gone"}],"NOT_FOUND");
  await edit("lock",[lock]);
  assert.deepEqual(new Set(b.editor.doc.layerLocks?.ids),new Set(["a","b","c","wire"]));
  await edit("conflict",[{op:"transformGroup",groupId:"pair",dx:5}],"CONFLICT");
  await edit("unlock",[{...lock,locked:false}]);
  assert.equal(b.editor.lockCount,0);
  b.editor.undo();assert.equal(b.editor.lockCount,4);
  b.editor.undo();assert.equal(b.editor.lockCount,0);
});

test("live group reads distinguish direct members and implicit wires, preserve siblings and enforce project locks",async()=>{
  const b=board();
  const edit=(id:string,ops:unknown[],error?:string)=>b.call("canvas_edit",batch(b.revision(),id,ops),error);
  const group=async(id:string)=>{
    const result=await b.call("canvas_read",{detail:"context",kind:"group",ids:[id]});
    assert.ok(Array.isArray(result.entries)&&result.entries.length===1);
    return result.entries[0];
  };
  await edit("setup",[node("a"),node("b",250),edge("wire","a","b"),node("c",550),node("d",820),
    {op:"groups",members:{pair:["a","b"],other:["c","d"]}},
    {op:"groupObjects",groupId:"page",members:["pair","other"]}]);
  assert.deepEqual(await group("pair"),{kind:"group",id:"pair",group:"page",members:["a","b"],objectIds:["a","b","wire"],lockedIds:[]});
  assert.deepEqual((await group("page")).objectIds,["a","b","wire","c","d"]);
  const lock={op:"setLocked",ids:(await group("pair")).objectIds,locked:true};
  await edit("lock",[lock]);
  assert.deepEqual((await group("page")).lockedIds,lock.ids);
  const history=b.editor.history;
  await edit("invalid-locked",[{op:"transformGroup",groupId:"page",degrees:15}],"CONFLICT");
  await edit("locked-dissolve",[{op:"ungroup",groupId:"page"}],"CONFLICT");
  await edit("combined",[lock,node("unused")],"INVALID");
  await edit("bad-group",[{op:"groups",members:{group:["a","a"]}}],"INVALID");
  assert.equal(b.editor.history,history);
  await edit("unlock",[{...lock,locked:false}]);
  await edit("dissolve",[{op:"ungroup",groupId:"page"}]);
  assert.deepEqual(b.editor.doc.flowGroups?.members,{pair:["a","b"],other:["c","d"]});
  await b.call("canvas_history",{baseRevision:b.revision(),operationId:"undo-dissolve",action:"undo"});
  assert.deepEqual((await group("page")).members,["pair","other"]);
});

test("live grouped topic and cell edits expose the parent, clear dates and notes and retain undo",async()=>{
  const b=board(),edit=(id:string,ops:unknown[],error?:string)=>b.call("canvas_edit",batch(b.revision(),id,ops),error);
  const table={kind:"table",id:"tab",at:{x:0,y:400},width:240,height:72,rotation:0,cells:[[{text:"状态"}]]};
  await edit("seed",[{op:"mindmap",id:"map",rootId:"root",layout:"timeline",x:0,y:0,markdown:"# 上线"},
    {op:"create",value:table},{op:"groupObjects",groupId:"tasks",members:["map","tab"]}]);
  const add={op:"addTopic",id:"map",topicId:"root",newId:"launch",relation:"child",text:"发布"};
  await edit("no-parent",[add],"CONFLICT");
  const topic={op:"topic",id:"map",topicId:"launch",group:"tasks",fields:{date:"2026-12-22",endDate:"2026-12-26",note:"试点",appearance:{align:"left"}}};
  await edit("date",[{...add,group:"tasks"},topic,{op:"cell",id:"tab",group:"tasks",row:0,col:0,text:"通过"}]);
  for(const kind of ["topic","cell"]){
    const rows=(await b.call("canvas_read",{detail:"context",kind})).entries as Record<string,unknown>[];
    assert.ok(rows.length&&rows.every(row=>row.group==="tasks"));
    if(kind==="topic")assert.ok(rows.some(row=>row.date==="2026-12-22"&&row.endDate==="2026-12-26"));
  }
  const before=b.editor.doc;
  await edit("bad-date",[{...topic,fields:{date:false}}],"INVALID");
  await edit("backwards",[{...topic,fields:{endDate:"2026-12-21"}}],"INVALID");
  await edit("missing-start",[{...topic,fields:{date:null,endDate:"2026-12-27"}}],"INVALID");
  await edit("milestone",[{...topic,fields:{endDate:null}}]);
  const point=b.editor.doc.objects.map;
  assert.ok(point.kind==="mindmap"&&point.topics.launch.date==="2026-12-22"&&!("endDate" in point.topics.launch));
  b.editor.undo();
  await edit("clear",[{...topic,fields:{date:null,note:null}}]);
  const map=b.editor.doc.objects.map;
  assert.ok(map.kind==="mindmap"&&!("date" in map.topics.launch)&&!("endDate" in map.topics.launch)&&!("note" in map.topics.launch));
  assert.equal(map.topics.launch.appearance?.align,"left");
  b.editor.undo();assert.deepEqual(b.editor.doc,before);
});

test("live charts can be created without maps, inspected by task, patched and rescheduled in one undo",async()=>{
  const b=board(),edit=(id:string,ops:unknown[],error?:string)=>b.call("canvas_edit",batch(b.revision(),id,ops),error);
  await edit("new-gantt",[{op:"create",value:{id:"delivery",kind:"gantt",title:"项目进度",at:{x:20,y:10},width:1080,height:228,rotation:0,
    tasks:[{id:"prepare",text:"准备",date:"2027-01-02"},{id:"run",text:"发布",date:"2027-01-03",predecessors:["prepare"]}]}}]);
  const before=b.editor.doc,patch={op:"ganttTask",id:"delivery",taskId:"prepare",fields:{progress:50,endDate:"2027-01-04"}};
  await edit("bad-gantt",[patch,{...patch,fields:{predecessors:["run"]}}],"INVALID");assert.equal(b.editor.doc,before);
  await edit("shift-gantt",[patch,{op:"resolveGanttDependencies",id:"delivery",preview:false}]);
  const rows=(await b.call("canvas_read",{detail:"context",kind:"ganttTask",ids:["delivery"]})).entries as Record<string,unknown>[];
  assert.equal(rows[0].progress,50);assert.equal(rows[1].date,"2027-01-05");
  b.editor.undo();assert.deepEqual(b.editor.doc,before);
});

test("live task binding previews, synchronizes and detaches in the same undo model",async()=>{
  const b=board(fixture("Task-Links")),edit=(id:string,ops:unknown[],error?:string)=>b.call("canvas_edit",batch(b.revision(),id,ops),error);
  const before=b.editor.doc,link={op:"taskLink",action:"bind",id:"schedule",key:"invite",targetId:"plan",targetKey:"invite",keep:"source"};
  await edit("invalid-link",[link,{...link,keep:"invalid"}],"INVALID");
  assert.equal(b.editor.doc,before);
  await edit("new-link",[link,{op:"taskLink",action:"complete",id:"plan",key:"invite",completed:true}]);
  const read=async()=> (await b.call("canvas_read",{detail:"context",kind:"taskLink",query:"嘉宾邀请"})).entries as Record<string,unknown>[];
  const rows=await read();assert.equal(rows.length,2);
  assert(rows.every(r=>r.progress===100&&r.linkId===rows[0].linkId&&r.owner==="程欢"));
  await edit("remove-link",[{op:"taskLink",action:"detach",id:"plan",key:"invite"}]);
  assert.equal((await read()).length,0);
  b.editor.undo();assert.deepEqual(await read(),rows);b.editor.undo();assert.deepEqual(b.editor.doc,before);
});

test("Gantt task data is visible in context, validated in batches, and cleared separately from dates",async()=>{
  const b=board(),edit=(id:string,ops:unknown[],error?:string)=>b.call("canvas_edit",batch(b.revision(),id,ops),error);
  const topic=(topicId:string,task:unknown)=>({op:"topic",id:"plan",topicId,fields:{task}});
  const task={owner:"陈夏",progress:45,predecessors:["prepare"]};
  await edit("gantt",[{op:"mindmap",id:"plan",rootId:"root",x:0,y:0,markdown:"# 项目"},
    ...["prepare","open"].map(newId=>({op:"addTopic",id:"plan",topicId:"root",relation:"child",newId,text:newId})),
    {op:"topic",id:"plan",topicId:"prepare",fields:{date:"2027-01-03"}},
    {op:"topic",id:"plan",topicId:"open",fields:{date:"2027-01-02",task}}]);
  const read=async()=>((await b.call("canvas_read",{detail:"context",kind:"topic",ids:["plan"]})).entries as Record<string,unknown>[]).at(-1)!;
  assert.deepEqual((await read()).task,task);
  const before=b.editor.doc;
  for(const [i,invalid] of [{progress:100},{owner:" "},{predecessors:["open"]},{predecessors:["missing"]}].entries()){
    await edit("invalid-gantt-"+i,[topic("open",{...task,progress:20}),topic("prepare",invalid)],"INVALID");
    assert.equal(b.editor.doc,before);
  }
  const resolve={op:"resolveTopicDependencies",id:"plan"};
  await edit("require-preview",[resolve],"INVALID");
  const preview=await edit("preview-dependencies",[{...resolve,preview:true}]);
  assert.equal(preview.changed,false);assert.equal(b.editor.doc,before);
  assert.equal((preview.results as {count:number}[])[0].count,1);
  await edit("shift-dependencies",[{...resolve,preview:false}]);
  assert.equal((await read()).date,"2027-01-04");b.editor.undo();
  await edit("remove-task",[topic("open",null)]);
  assert.equal((await read()).task,undefined);assert.equal((await read()).date,"2027-01-02");
  b.editor.undo();assert.deepEqual((await read()).task,task);
});

test("live media use original bytes only, keep file frames and survive redo",async()=>{
  const b=board(),edit=(id:string,ops:unknown[],error?:string)=>b.call("canvas_edit",batch(b.revision(),id,ops),error);
  const picture={op:"addImage",assetId:"gif",base64:animatedGif,value:{id:"photo",kind:"image",assetId:"gif",at:{x:0,y:0},width:80,height:64,rotation:0}};
  const file={op:"addAttachment",assetId:"file",base64:"SGVsbG8K",value:{id:"readme",kind:"attachment",assetId:"file",name:"说明.txt",at:{x:140,y:0}}};
  await edit("path",[{...file,op:"addAttachmentFile",path:"secret.txt"}],"INVALID");
  await edit("rollback",[picture,{...file,base64:"!"}],"INVALID");
  assert.deepEqual(b.vault.assetIds(),[]);
  await edit("assets",[picture,file]);
  const {entries}=await b.call("canvas_read",{detail:"context"});
  assert.ok(Array.isArray(entries)&&entries.length===2);
  assert.equal(entries[0].animated,true);
  assert.equal(entries[1].previewFormat,"txt");assert.equal(entries[1].previewFrame,true);
  b.editor.undo();assert.equal(b.editor.doc.order.length,0);b.editor.redo();
  assert.equal(Buffer.from(b.vault.get("gif")!.bytes).toString("base64"),animatedGif);
  assert.equal(Buffer.from(b.vault.get("file")!.bytes).toString(),"Hello\n");
});

test("canvas_edit can pin a connector to an object or another line and rejects invalid positions atomically",async()=>{
  const b=board();
  const pin={kind:"anchor",objectId:"note",relative:{x:.25,y:0}};
  const branch={kind:"anchor",objectId:"main",along:.4};
  await b.call("canvas_edit",batch(b.revision(),"pin",[
    node("start"),node("finish",600),{op:"card",id:"note",x:260,y:180,text:"说明",kind:"sticky"},
    edge("main","start","finish"),edge("side","start","finish"),
    update("main",{to:pin}),update("side",{from:branch})
  ]));
  const before=b.editor.doc;
  const {main,side}=before.objects;
  assert(main.kind==="connector"&&side.kind==="connector");
  assert.deepEqual(main.to,pin);assert.deepEqual(side.from,branch);
  for(const [index,to] of [{...pin,relative:{x:1.1,y:0}},{...pin,portId:"north"},{...branch,objectId:"side"}].entries()){
    await b.call("canvas_edit",batch(b.revision(),"invalid-"+index,[update("note",{label:"修改"}),update("main",{to})]),"INVALID");
    assert.equal(b.editor.doc,before);
  }
  const baseRevision=b.revision(),operations=[{op:"remove",id:"note"}];
  const plan=await b.call("canvas_plan",{baseRevision,operations,retain:true});
  assert.deepEqual(new Set(plan.removedIds as string[]),new Set(["note","main","side"]));
  assert.strictEqual(b.editor.doc,before);
  b.editor.deleteConnectedLines=false;
  await b.call("canvas_edit",{baseRevision,operationId:"stale-removal",planId:plan.planId},"STALE");
  const keep=await b.call("canvas_plan",{baseRevision,operations,retain:true});
  assert.deepEqual(keep.removedIds,["note"]);assert.deepEqual(keep.updatedIds,["main"]);
  await b.call("canvas_edit",{baseRevision,operationId:"detach",planId:keep.planId});
  const detached=b.editor.doc.objects.main;
  assert(detached.kind==="connector"&&detached.to.kind==="free");
  assert.deepEqual(b.editor.doc.objects.side,side);
});

test("canvas_edit creates calculator cards with preserved source and validates the card kind and title",async()=>{
  const b=board(),op={op:"card",id:"budget",kind:"calculator",title:"预算",text:"人数 = 30\n人数 * 50",x:50,y:60};
  const revision=b.revision();
  for(const [i,invalid] of [{...op,width:335},{...op,kind:"sticky"},{...op,title:"a\nb"}].entries()){
    await b.call("canvas_edit",batch(revision,"bad-calculator-"+i,[invalid]),"INVALID");
    assert.equal(b.revision(),revision);
  }
  await b.call("canvas_edit",batch(revision,"add-calculator",[op]));
  const card=b.editor.doc.objects.budget;
  assert.ok(card.kind==="shape"&&card.content?.kind==="calculator");
  assert.equal(card.content.title,op.title);assert.equal(card.label,op.text);
});

test("canvas_edit creates link and formula cards and completes folded branches with one undo",async()=>{
  const b=board(),operations=JSON.parse(readFileSync(new URL("../skills/mg-canvas-diagrams/examples/review-ops.json",import.meta.url),"utf8"));
  const done={op:"setTopicCompletion",id:"review",topicId:"qa",completed:true};
  operations.splice(4,0,{op:"topic",id:"review",topicId:"qa",fields:{collapsed:true}});
  const result=await b.call("canvas_edit",batch(b.revision(),"review",[...operations,edge("link-metric","link","metric")]));
  const {link,metric}=b.editor.doc.objects;
  assert.ok(link.kind==="shape"&&metric.kind==="shape");
  assert.equal(link.content?.kind,"sticky");assert.equal(link.fill,"transparent");assert.equal(link.strokeWidth,0);
  assert.equal(metric.content?.kind,"markdown");assert.match(metric.label,/\\frac/);
  const read=async()=> (await b.call("canvas_read",{detail:"context",kind:"topic",ids:["review"]})).entries as Record<string,unknown>[];
  const entries=await read();
  assert.deepEqual(entries.map(row=>[row.topicId,row.completed]),[["root",false],["qa",true],["reopen",true],["docs",false]]);
  assert.equal(entries[1].collapsed,true);assert.equal(entries[2].date,"2026-12-16");assert.equal(entries[2].hasNote,true);
  const revision=b.revision();
  assert.equal((await b.call("canvas_edit",batch(revision,"repeat",[done]))).changed,false);
  assert.equal(b.revision(),revision);
  for(const [index,invalid] of [{...done,completed:"false"},{...operations.at(-1),id:"bad",width:110},
    {...operations.at(-1),id:"bad",fill:"transparent"},{op:"topic",id:"review",topicId:"qa",fields:{date:"2026-02-30"}}].entries()){
    await b.call("canvas_edit",batch(revision,"invalid-"+index,[{...done,completed:false},invalid]),"INVALID");
    assert.equal(b.revision(),revision);
  }
  await b.call("canvas_edit",batch(revision,"reopen",[{...done,completed:false}]));
  assert.ok((await read()).every(row=>!row.completed));
  await b.call("canvas_history",{operationId:"undo-open",baseRevision:b.revision(),action:"undo"});
  assert.deepEqual(await read(),entries);
  await b.call("canvas_history",{operationId:"undo-all",baseRevision:b.revision(),action:"undo"});
  assert.deepEqual(b.editor.doc.order,[]);
  assert.ok(result.changed);
});

test("desktop tools create a Markdown mind map, page folded branches and edit them in one undo step",async()=>{
  const b=board(),create=batch(b.revision(),"from-md",[{op:"mindmap",id:"map",rootId:"root",x:0,y:0,markdown:"# 需求\n\n- 审批\n  - 待办\n- 权限"}]);
  const first=await b.call("canvas_edit",create);
  const directory=await b.call("canvas_read",{detail:"outline"});
  assert.match(String(directory.markdown),/需求 · 审批 \/ 权限/);
  const shallow=await b.call("canvas_read",{detail:"outline",map:"需求"});
  assert.equal(shallow.markdown,"# 需求\n\n- 审批\n- 权限\n");
  const args={detail:"outline",map:"map",branch:"审批",limit:1,includeIds:true};
  const selected=await b.call("canvas_read",args);
  const parent=String(selected.markdown).match(/\[([^\]]+)\]/)![1];
  assert.equal(selected.nextOffset,1);
  const next=await b.call("canvas_read",{...args,offset:1,baseRevision:first.revision});
  assert.match(String(next.markdown),/待办/);
  await b.call("canvas_edit",batch(b.revision(),"edit-tree",[
    {op:"addTopic",id:"map",topicId:"root",newId:"record",relation:"child",text:"记录"},
    {op:"moveTopic",id:"map",topicId:"record",targetId:parent,place:"child"},
    {op:"topic",id:"map",topicId:parent,fields:{collapsed:true}},
  ]));
  assert.match(String((await b.call("canvas_read",{detail:"outline",map:"map",branch:parent})).markdown),/- 待办\n- 记录/);
  await b.call("canvas_read",{...args,baseRevision:first.revision},"STALE");
  await b.call("canvas_history",{operationId:"undo-tree",baseRevision:b.revision(),action:"undo"});
  assert.equal((await b.call("canvas_read",{detail:"outline",map:"需求"})).markdown,shallow.markdown);
});

test("revealing a new map preserves its drop position unless tools, a panel or the dock actually cover it",()=>{
  const groups=[{id:"map",items:[],picks:[],bounds:{min:{x:0,y:0},max:{x:400,y:360}}}];
  const top:CanvasControl={id:"tools",edge:"top",left:0,right:760,top:6,bottom:82};
  const dock:CanvasControl={id:"dock",edge:"bottom",left:20,right:740,top:322,bottom:390};
  const view={width:760,height:400,occlusions:[top,dock]};
  const down={offset:{x:50,y:94},zoom:.5};
  assert.deepEqual(fitCanvas(groups,view,undefined,down),down);
  const shifted=fitCanvas(groups,{...view,safeInsets:{left:210,top:0,right:0,bottom:0}},undefined,down);
  assert.deepEqual(shifted,{zoom:.5,offset:{x:218,y:94}});
  const fitted=fitCanvas(groups,view,undefined,{zoom:1,offset:{x:60,y:0}});
  assert.ok(fitted.zoom<1&&fitted.offset.y>=90&&fitted.offset.y+360*fitted.zoom<=314);
});

test("camera fit translates clear of the dock at the original zoom and shrinks only between overlapping controls",()=>{
  const groups=[{id:"column",items:[],picks:[],bounds:{min:{x:0,y:0},max:{x:100,y:480}}}];
  const canvas={width:650,height:640},original=fitCanvas(groups,canvas);
  const dock:CanvasControl={id:"dock",edge:"bottom",left:10,right:640,top:549,bottom:630};
  const top:CanvasControl={id:"zoom",edge:"top",left:0,right:80,top:10,bottom:140};
  const fit=(occlusions:CanvasControl[])=>fitCanvas(groups,{...canvas,occlusions});
  const shifted=fit([top,dock]);
  assert.equal(shifted.zoom,original.zoom);
  assert.equal(shifted.offset.y+480*shifted.zoom,dock.top-8);
  assert.deepEqual(fit([top,{...dock,right:80}]),original);
  const beside=fit([{...top,left:330,right:640},dock]);
  assert.equal(beside.zoom,original.zoom);
  assert.ok(beside.offset.x+100*beside.zoom<=330-8);
  assert.ok(beside.offset.x+100*beside.zoom>330-9);
  const constrained=fit([{...top,right:650},dock]);
  assert.ok(constrained.offset.y>=top.bottom+8);
  assert.ok(constrained.offset.y+480*constrained.zoom<=dock.top-8);
  assert.ok(Math.abs(constrained.zoom-(dock.top-top.bottom-16)/480)<.001);
});

test("return to content frames a lone draft, an empty board and objects beyond the manual zoom floor",()=>{
  const view={width:650,height:641};
  assert.deepEqual(fitCanvas([],view),{offset:{x:325,y:320.5},zoom:1});
  const draft={min:{x:44000,y:-48000},max:{x:44100,y:-47940}};
  const draftFit=fitCanvas([],view,draft);
  assert.equal(draftFit.offset.x+44050*draftFit.zoom,325);
  assert.equal(draftFit.offset.y-47970*draftFit.zoom,320.5);
  const far=[0,30000].map(x=>({id:String(x),items:[],picks:[],bounds:{min:{x,y:0},max:{x:x+100,y:60}}}));
  const wide=fitCanvas(far,view);
  assert.ok(wide.zoom>0&&wide.zoom<.05);
  assert.ok(wide.offset.x>0&&wide.offset.x+30100*wide.zoom<650);
  assert.equal(zoomAt(wide,{x:325,y:320},wide.zoom*1.25).zoom,wide.zoom*1.25);
  assert.equal(zoomAt(wide,{x:325,y:320},wide.zoom/2).zoom,wide.zoom);
  assert.equal(zoomAt(draftFit,{x:325,y:320},.01).zoom,.05);
});

test("camera fit accounts for an asymmetrical system safe area and floating history",()=>{
  const view={width:844,height:390,safeInsets:{left:48,top:24,right:0,bottom:22}};
  assert.deepEqual(fitCanvas([],view),{offset:{x:446,y:196},zoom:1});
  const groups=[{id:"board",items:[],picks:[],bounds:{min:{x:0,y:0},max:{x:920,y:290}}}];
  const history:CanvasControl={id:"phone-history",edge:"bottom",left:720,right:832,top:278,bottom:324};
  const fit=fitCanvas(groups,{...view,occlusions:[history]});
  assert.equal(fit.offset.x+460*fit.zoom,446);
  assert.ok(fit.offset.x>=48&&fit.offset.x+920*fit.zoom<=844);
  assert.ok(fit.offset.y>=24&&fit.offset.y+290*fit.zoom<=history.top-8);
});

test("session snapshots and disk saves carry the open project's name after an edit",async()=>{
  const p=fixture("MG-Canvas-Edit-Lifecycle"),b=board(p),names={title:p.title,fileName:"Lifecycle.mgcanvas"};
  const saved:string[]=[];
  const live=createLiveCommands({editor:b.editor,vault:b.vault,epoch:"named",busy:()=>false,names,
    save:async bytes=>{saved.push(bytes);return {diskRevision:"saved"};}});
  await b.call("canvas_edit",batch(b.revision(),"annotate",[update("change-note",{text:"测试副本"})]));
  const snapshot=await live.request("snapshot");
  await live.request("save",{baseRevision:snapshot.revision});
  assert.equal(saved[0],snapshot.project);
  const project=decodeProject(saved[0]);assert.equal(project.title,"MG Canvas 编辑流程");assert.equal(project.fileName,names.fileName);
});

test("live editable export can convert projects while saves retain the open file encoding",async()=>{
  const p=fixture("Meeting-Room-Mobile-QA"),b=board(p),saved:string[]=[];
  const live=createLiveCommands({editor:b.editor,vault:b.vault,encoding:"editable",epoch:"editable",busy:()=>false,names:p,
    save:async bytes=>{saved.push(bytes);return {diskRevision:"saved"};}});
  const legacy=await live.request("snapshot",{format:"legacy"}),context=await live.request("snapshot");
  assert.equal(JSON.parse(legacy.project as string).version,1);
  assert.equal(JSON.parse(context.project as string).version,3);
  assert.deepEqual(decodeProject(context.project as string),{...decodeProject(legacy.project as string),encoding:"editable"});
  await live.request("save",{baseRevision:context.revision});
  assert.equal(saved[0],context.project);
});

test("page catalog, bounded read, visible scope and query text measurements share the native projection",async()=>{
  const b=board(),catalog=b.tools.listTools();
  assert.deepEqual(catalog.map(tool=>tool.name),["canvas_read","canvas_edit","canvas_draw_flow","canvas_history","canvas_view","canvas_snapshot","canvas_media","canvas_audit","canvas_plan"]);
  catalog[0].description="changed";assert.notEqual(b.tools.listTools()[0].description,"changed");
  await b.call("canvas_pages",{},"NOT_FOUND");
  await b.call("canvas_switch_page",{index:1},"NOT_FOUND");
  const ops=Array.from({length:110},(_,i)=>({...node("item"+i,i*180),label:i<12?"撤销 "+i:"别的对象"}));
  await b.call("canvas_edit",batch(b.revision(),"setup",ops));
  const first=await b.call("canvas_read",{limit:2});
  assert.equal(first.total,110);assert.equal(first.nextOffset,2);assert.equal(first.screenText,undefined);
  const full=await b.call("canvas_read",{detail:"full",limit:100});assert.equal(full.nextOffset,10);
  const search=await b.call("canvas_read",{query:"撤销",limit:8});
  assert.equal(search.total,12);assert.equal(search.nextOffset,8);
  assert.deepEqual(search.screenText,(search.objects as {id:string}[]).map(({id})=>({id,minFontPx:13,maxFontPx:13})));
  const next=await b.call("canvas_read",{query:"撤销",offset:8});
  assert.equal((next.screenText as unknown[]).length,4);
  b.editor.select("item0");b.editor.setLayerVisibility(["item1"],false);
  assert.deepEqual((await b.call("canvas_read",{scope:"selection"})).screenText,[{id:"item0",minFontPx:13,maxFontPx:13}]);
  const visible=(await b.call("canvas_read",{scope:"viewport"})).objects as {id:string}[];
  assert.ok(visible.length>0&&visible.length<6);assert.ok(!visible.some(o=>o.id==="item1"));
  const camera=b.editor.camera;
  await b.call("canvas_view",{action:"fit",ids:["item0"],measureIds:["missing"]},"NOT_FOUND");
  assert.equal(b.editor.camera,camera);
  await b.call("canvas_edit",batch(b.revision(),"size-labels",[
    {...node("large",120,350),labelFontSize:22},{...edge("caption","item0","large"),label:"说明",labelFontSize:18}]));
  assert.deepEqual((await b.call("canvas_read",{ids:["large","caption"]})).screenText,
    [{id:"large",minFontPx:22,maxFontPx:22},{id:"caption",minFontPx:18,maxFontPx:18}]);
});

test("context locates folded topics, card text and table cells, then edits exact targets in one undo step",async()=>{
  const p=fixture("Meeting-Room-Mobile-QA"),doc=p.document,map=doc.objects["mind-booking"],shape=doc.objects["flow-submit"];
  assert.ok(map.kind==="mindmap"&&shape.kind==="shape");
  const table={kind:"table",id:"table",at:{x:200,y:900},width:180,height:64,rotation:0,
    cells:[[{text:"设备"},{text:"每周 ".repeat(200)+"检查 [A] 门锁",style:{fontWeight:700}}]]} as const;
  const card={...shape,id:"brief",label:"说明 ".repeat(200)+"Cafe\u0301 操作指南",content:{kind:"markdown",fontSize:16}} as const;
  const b=board({...p,document:{...doc,schemaVersion:6,order:[...doc.order,table.id,card.id],objects:{...doc.objects,table,brief:card,
    [map.id]:{...map,topics:{...map.topics,[map.rootId]:{...map.topics[map.rootId],collapsed:true}}}}}});
  const revision=b.revision(),before=b.editor.doc;
  const topicArgs={detail:"context",kind:"topic",ids:[map.id],limit:1};
  const first=await b.call("canvas_read",topicArgs);
  assert.equal(first.format,"mgcanvas-context/1");assert.equal(first.nextOffset,1);
  assert.deepEqual(first.entries,[{kind:"topic",id:map.id,topicId:map.rootId,parentId:null,depth:0,position:0,collapsed:true,completed:false,childCount:2,text:"会议室预约"}]);
  const second=await b.call("canvas_read",{...topicArgs,baseRevision:revision,offset:first.nextOffset});
  assert.equal(second.nextOffset,2);
  const found=await b.call("canvas_read",{detail:"context",kind:"topic",query:"门口屏幕"});
  const target=(found.entries as {id:string;topicId:string;parentId:string;position:number}[])[0];
  assert.equal(target.topicId,"topic-display");assert.equal(target.parentId,map.rootId);assert.equal(target.position,1);
  const cell=await b.call("canvas_read",{detail:"context",kind:"cell",query:"[a] 门锁"});
  const [hit]=cell.entries as {id:string;row:number;col:number;text:string;textTruncated?:boolean}[];
  assert.deepEqual([hit.id,hit.row,hit.col,hit.textTruncated],[table.id,0,1,true]);
  assert.ok(hit.text.length<=512&&hit.text.includes("[A] 门锁"));
  const markdown=await b.call("canvas_read",{detail:"context",query:"CAFÉ 操作"});
  const [excerpt]=markdown.entries as {contentKind:string;text:string}[];
  assert.equal(excerpt.contentKind,"markdown");assert.match(excerpt.text,/Café 操作指南/);
  await b.call("canvas_read",{kind:"cell"},"INVALID");
  await b.call("canvas_read",{detail:"context",ids:[table.id,"missing"],limit:1},"NOT_FOUND");
  assert.deepEqual((await b.call("canvas_read",{detail:"context",scope:"selection"})).entries,[]);

  const rename={op:"topic",id:target.id,topicId:target.topicId,fields:{text:"已验证的屏幕"}};
  const setCell={op:"cell",id:hit.id,row:hit.row,col:hit.col,text:"每月检查门锁"};
  const invalid=await b.call("canvas_edit",batch(revision,"invalid-cell",[rename,{...setCell,col:2}]),"INVALID");
  assert.equal(invalid.operationIndex,1);assert.equal(b.editor.doc,before);
  await b.call("canvas_edit",batch(revision,"invalid-toggle",[{...rename,fields:{collapsed:"false"}}]),"INVALID");
  b.editor.setLayerLocks([table.id],true);
  await b.call("canvas_edit",batch(revision,"protected-context",[rename,setCell]),"CONFLICT");
  assert.equal(b.editor.doc,before);
  b.editor.setLayerLocks([table.id],false);
  const edit=await b.call("canvas_edit",batch(revision,"context-edit",[rename,setCell]));
  assert.deepEqual(edit.updatedIds,[map.id,table.id]);
  const next=b.editor.doc.objects[table.id];assert.ok(next.kind==="table");
  assert.deepEqual(next.cells[0][1],{text:setCell.text,style:table.cells[0][1].style});
  assert.match(JSON.stringify((await b.call("canvas_read",{...topicArgs,query:rename.fields.text})).entries),/已验证的屏幕/);
  assert.equal(b.editor.history.past.length,1);
  await b.call("canvas_read",{...topicArgs,baseRevision:revision,offset:first.nextOffset},"STALE");
  assert.equal((await b.call("canvas_edit",batch(b.revision(),"cell-noop",[setCell]))).changed,false);
  await b.call("canvas_history",{baseRevision:b.revision(),operationId:"undo-context",action:"undo"});
  assert.equal(b.editor.doc,before);
});

test("one batch creates native bindings and one history step, guarded retries cannot repeat a later undo",async()=>{
  const b=board(),start=b.editor.doc;
  const args=batch(b.revision(),"three",[edge("line","A","B"),node("A",10,-40),node("B",260,30)]);
  const [one,two]=await Promise.all([b.call("canvas_edit",args),b.call("canvas_edit",args)]);
  assert.notEqual(one.replayed,two.replayed);assert.equal(one.appliedRevision,two.appliedRevision);
  await b.call("canvas_edit",{...args,operations:[node("different")]},"ID_CONFLICT");
  assert.equal(b.editor.history.past.length,1);assert.ok(!b.editor.doc.objects.different);
  assert.equal(b.editor.history.past.length,1);
  const line=b.editor.doc.objects.line;assert.ok(line.kind==="connector");
  assert.deepEqual(line.from,{kind:"anchor",objectId:"A",portId:"east"});assert.deepEqual(line.to,{kind:"anchor",objectId:"B",portId:"west"});
  await b.call("canvas_edit",{...args,operations:[node("C")]},"ID_CONFLICT");
  await b.call("canvas_edit",batch(args.baseRevision,"stale",[node("late")]),"STALE");
  const undo={baseRevision:b.revision(),operationId:"undo",action:"undo"};
  await b.call("canvas_history",undo);assert.equal(b.editor.doc,start);
  await b.call("canvas_history",{baseRevision:b.revision(),operationId:"redo",action:"redo"});
  assert.equal((await b.call("canvas_history",undo)).replayed,true);assert.equal(b.editor.doc.objects.line,line);
  const move=batch(b.revision(),"move",[update("A",{at:{x:99,y:101},label:"moved"})]);
  await b.call("canvas_edit",move);assert.deepEqual(b.editor.doc.objects.line.to,line.to);
  const removed=await b.call("canvas_edit",batch(b.revision(),"remove",[{op:"remove",id:"A"}]));
  assert.deepEqual(new Set(removed.removedIds as string[]),new Set(["A","line"]));
  assert(!b.editor.doc.objects.line);
  assert.equal(b.editor.doc.objects.B.id,"B");
  await b.call("canvas_history",{baseRevision:b.revision(),operationId:"restore",action:"undo"});
  assert.deepEqual(b.editor.doc.objects.line,line);
});

test("bad operations, locked and busy editors, aborted and stale in-flight work preserve prior state",async()=>{
  const b=board(fixture("Meeting-Room-Mobile-QA")),doc=b.editor.doc,start=b.revision();
  const first=update("flow-submit",{label:"must not appear"});
  for(const [bad,code] of [[node("fraction",1.2),"INVALID"],[edge("line","unknown","flow-review"),"NOT_FOUND"],
    [update("flow-review",{nonsense:true}),"INVALID"],[update("flow-review",{width:2.5}),"INVALID"],
    [update("flow-review",{at:{x:2.3,y:0}}),"INVALID"]] as const){
    const out=await b.call("canvas_edit",batch(start,"retry",[first,bad]),code);
    assert.equal(out.operationIndex,1);assert.equal(b.editor.doc,doc);assert.equal(b.revision(),start);
  }
  b.editor.setLayerLocks(["flow-review"],true);
  const locked=await b.call("canvas_edit",batch(start,"retry",[first,update("flow-review",{label:"protected"})]),"CONFLICT");
  assert.equal(locked.operationIndex,1);assert.equal(b.editor.doc,doc);
  b.editor.setLayerLocks(["flow-review"],false);b.reasons.push("TEXT_EDITOR");
  await b.call("canvas_edit",batch(start,"retry",[first]),"BUSY");
  assert.deepEqual((await b.call("canvas_read")).blockingReasons,["TEXT_EDITOR"]);
  b.reasons.length=0;
  const controller=new AbortController();
  const cancelled=b.tools.callTool("canvas_edit",batch(start,"retry",[first]),controller.signal);controller.abort();
  assert.equal((await cancelled).structuredContent.code,"CANCELLED");assert.equal(b.editor.doc,doc);
  const accepted=await b.call("canvas_edit",batch(start,"retry",[first]));assert.equal(accepted.changed,true);
  const current=b.revision(),race=b.tools.callTool("canvas_edit",batch(current,"race",[node("new")]));
  b.editor.undo();
  assert.equal((await race).structuredContent.code,"STALE");assert.equal(b.editor.doc,doc);
  const reopened=b.tools.callTool("canvas_edit",batch(b.revision(),"swap",[node("lost")]));
  b.editor.open(blank,true);assert.equal((await reopened).structuredContent.code,"STALE");assert.deepEqual(b.editor.doc.order,[]);
});

test("local Mermaid IDs are unique per drawing and stable on retry, with actual editable nodes and anchored edges",async()=>{
  const b=board(fixture("Meeting-Room-Mobile-QA")),original=b.editor.doc;
  const mermaid="flowchart LR\n  A[提交] -->|审核| B{批准}";
  const a={baseRevision:b.revision(),operationId:"flow1",mermaid},first=await b.call("canvas_draw_flow",a);
  const second=await b.call("canvas_draw_flow",{...a,baseRevision:b.revision(),operationId:"flow2"});
  const replay=await b.call("canvas_draw_flow",a);
  assert.deepEqual(replay.nodeIdMap,first.nodeIdMap);assert.deepEqual(replay.edgeIds,first.edgeIds);
  assert.equal(replay.appliedRevision,first.revision);assert.equal(replay.replayed,true);assert.equal(b.editor.history.past.length,2);
  const ids1=first.nodeIdMap as Record<string,string>,ids2=second.nodeIdMap as Record<string,string>;
  assert.notEqual(ids1.A,ids2.A);assert.notEqual(ids1.B,ids2.B);
  for(const id of original.order)assert.equal(b.editor.doc.objects[id],original.objects[id]);
  for(const [plan,ids] of [[first,ids1],[second,ids2]] as const){
    const line=b.editor.doc.objects[(plan.edgeIds as string[])[0]];
    assert.ok(line.kind==="connector"&&line.from.kind==="anchor"&&line.to.kind==="anchor");
    assert.equal(line.from.objectId,ids.A);assert.equal(line.to.objectId,ids.B);
  }
  const box1=b.scene.selectedBounds(first.addedIds as string[])!,box2=b.scene.selectedBounds(second.addedIds as string[])!;
  assert.ok(box1.max.x<box2.min.x||box2.max.x<box1.min.x||box1.max.y<box2.min.y||box2.max.y<box1.min.y);
  await b.call("canvas_edit",batch(b.revision(),"rename",[update(ids2.A,{label:"改名"})]));
  const labels=(await b.call("canvas_read",{ids:[ids1.A,ids2.A]})).objects as {label:string}[];
  assert.deepEqual(labels.map(o=>o.label),["提交","改名"]);
  const graph={nodes:[{id:"graph1",shape:"stadium"}],edges:[]};
  const graphPlan=await b.call("canvas_draw_flow",{baseRevision:b.revision(),operationId:"fromgraph",graph});
  assert.deepEqual(graphPlan.nodeIds,["graph1"]);
  const before=b.editor.doc;
  const collision=await b.call("canvas_draw_flow",{baseRevision:b.revision(),operationId:"collision",graph},"CONFLICT");
  assert.equal(collision.path,"graph.nodes[0].id");
  await b.call("canvas_draw_flow",{baseRevision:b.revision(),operationId:"ambiguous",graph,mermaid},"INVALID");
  const syntax=await b.call("canvas_draw_flow",{baseRevision:b.revision(),operationId:"syntax",mermaid:"flowchart TB\nA ~~> B"},"INVALID");
  assert.equal(syntax.line,2);assert.ok(typeof syntax.column==="number");assert.equal(syntax.path,"mermaid");
  assert.equal(b.editor.doc,before);
});

test("document validation attributes dotted IDs and errors in staged edits to their originating operation",async()=>{
  const b=board();
  await b.call("canvas_edit",batch(b.revision(),"create",[node("step",0),node("step.verify",250),node("other",540)]));
  const original=b.editor.doc;
  const invalid=update("step.verify",{unexpected:true}),valid=update("step",{label:"should roll back"});
  for(const tail of [[valid],[valid,{op:"remove",id:"other"}]]){
    const data=await b.call("canvas_edit",batch(b.revision(),"failed",[invalid,...tail]),"INVALID");
    assert.equal(data.operationIndex,0);assert.equal(data.path,"objects.step.verify.unexpected");assert.equal(b.editor.doc,original);
  }
});

test("native partitions retain existing groups, editable titles, bound crossing edges and one-step history",async()=>{
  const b=board(fixture("M5X-Flow-Groups")),original=b.editor.doc,oldGroups=original.flowGroups!.members;
  const mermaid=["flowchart TD","subgraph ui[交互层]","A[输入] --> B[提交]","end",
    "subgraph db[存储层]","C[保存] --> D[恢复]","end","B -->|写入| C"].join("\n");
  const args={baseRevision:b.revision(),operationId:"grouped",mermaid};
  const out=await b.call("canvas_draw_flow",args);
  type MappedGroup={localId:string;id:string;titleId:string;nodeIds:string[]};
  const [ui,db]=out.groups as MappedGroup[],ids=out.nodeIdMap as Record<string,string>;
  assert.deepEqual(out.groupIdMap,{ui:ui.id,db:db.id});assert.deepEqual(ui.nodeIds,[ids.A,ids.B]);
  assert.deepEqual(db.nodeIds,[ids.C,ids.D]);assert.deepEqual(out.nodeIds,[ids.A,ids.B,ids.C,ids.D]);
  assert.deepEqual(b.editor.doc.flowGroups?.members,{...oldGroups,[ui.id]:[ui.titleId,ids.A,ids.B],[db.id]:[db.titleId,ids.C,ids.D]});
  const part=await b.call("canvas_read",{ids:[ui.titleId,db.titleId,ids.A,ids.C]});
  assert.deepEqual((part.objects as {label:string;group:string}[]).map(o=>[o.label,o.group]),
    [["交互层",ui.id],["存储层",db.id],["输入",ui.id],["保存",db.id]]);
  const lines=(await b.call("canvas_read",{ids:out.edgeIds})).objects as {label:string;group:string|null;from:{objectId:string};to:{objectId:string}}[];
  const cross=lines.find(o=>o.label==="写入")!;
  assert.deepEqual([cross.group,cross.from.objectId,cross.to.objectId],[null,ids.B,ids.C]);
  assert.deepEqual((await b.call("canvas_draw_flow",args)).groups,out.groups);
  assert.equal(b.editor.history.past.length,1);
  await b.call("canvas_history",{baseRevision:b.revision(),operationId:"undo-group",action:"undo"});
  assert.equal(b.editor.doc,original);
  await b.call("canvas_history",{baseRevision:b.revision(),operationId:"redo-group",action:"redo"});
  await b.call("canvas_edit",batch(b.revision(),"rename-title",[{...update(ui.titleId,{label:"客户端"}),group:ui.id}]));
  const title=b.editor.doc.objects[ui.titleId];
  assert(title.kind==="shape");assert.equal(title.label,"客户端");
  const graph={nodes:[{id:"new-a"}],edges:[],groups:[{id:"fresh-group",label:"附注",nodeIds:["new-a"]}]};
  const other=await b.call("canvas_draw_flow",{baseRevision:b.revision(),operationId:"grouped-json",graph});
  const [g]=other.groups as MappedGroup[];
  assert.equal(g.id,"fresh-group");assert.deepEqual(b.editor.doc.flowGroups?.members[g.id],[g.titleId,"new-a"]);
  assert.deepEqual(b.editor.doc.flowGroups?.members[ui.id],[ui.titleId,ids.A,ids.B]);
  const reject=await b.call("canvas_draw_flow",{baseRevision:b.revision(),operationId:"bad-group",graph:{
    nodes:[{id:"n"}],edges:[],groups:[{id:"group-intake",nodeIds:["n"]}]}},"CONFLICT");
  assert.equal(reject.path,"graph.groups[0].id");assert.ok(!b.editor.doc.objects.n);
  const unchanged=b.editor.doc;b.editor.setLayerLocks([ui.titleId],true);
  const locked=await b.call("canvas_edit",batch(b.revision(),"protected-group",[
    update("standalone",{label:"roll back"}),{op:"remove",id:ids.A,group:ui.id}]),"CONFLICT");
  assert.equal(locked.operationIndex,1);assert.equal(b.editor.doc,unchanged);
});

test("automatic placement uses an interior gap, respects explicit world coordinates and keeps flow direction",async()=>{
  const b=board();
  await b.call("canvas_edit",batch(b.revision(),"far-apart",[node("left",-900,0),node("right",900,0)]));
  const original=b.scene.selectedBounds(["left","right"])!;
  const graph={direction:"LR",nodes:[{id:"one"},{id:"two"}],edges:[{from:"one",to:"two"}]};
  const placed=await b.call("canvas_draw_flow",{baseRevision:b.revision(),operationId:"fill",graph});
  const box=b.scene.selectedBounds(placed.addedIds as string[])!;
  assert.ok(box.min.x>b.scene.group("left")!.bounds.max.x&&box.max.x<b.scene.group("right")!.bounds.min.x);
  assert.equal(b.scene.selectedBounds(b.editor.doc.order)!.min.x,original.min.x);
  assert.ok(b.scene.group("two")!.bounds.min.x>b.scene.group("one")!.bounds.max.x);
  const origin={x:-900,y:0},drawn=await b.call("canvas_draw_flow",{baseRevision:b.revision(),operationId:"manual",
    graph:{nodes:[{id:"specific"}],edges:[]},origin});
  const specific=b.editor.doc.objects.specific;
  assert(specific.kind==="shape");assert.deepEqual(drawn.origin,origin);assert.deepEqual(specific.at,origin);
});

test("document WebMCP discovery and the local fallback execute the shared tools; disposal respects bfcache",async()=>{
  const b=board(),host=new EventTarget() as Window,definitions=new Map<string,{execute:Function;signal:AbortSignal}>();
  const doc={modelContext:{registerTool(tool:{name:string;execute:Function},options:{signal:AbortSignal}){
    definitions.set(tool.name,{execute:tool.execute,signal:options.signal});
  }}} as unknown as Document;
  await exposeCanvasTools(host,doc,b.tools);
  assert.deepEqual([...definitions.keys()],canvasToolDefinitions.map(d=>d.name));
  const read=definitions.get("canvas_read")!;
  assert.deepEqual(await read.execute({}), (await b.tools.callTool("canvas_read")).structuredContent);
  assert.equal((await read.execute({unknown:true})).code,"INVALID");
  host.dispatchEvent(Object.assign(new Event("pagehide"),{persisted:true}));assert.equal(read.signal.aborted,false);
  host.dispatchEvent(new Event("pagehide"));assert.equal(read.signal.aborted,true);
  const fallback=new EventTarget() as Window;
  await exposeCanvasTools(fallback,{} as Document,b.tools);
  assert.equal((fallback as unknown as {mgCanvasTools:unknown}).mgCanvasTools,b.tools);
});

test("a replaced viewport cancels old page calls and in-flight edits and releases its WebMCP registrations",async()=>{
  const first=board(),second=board(),host=new EventTarget() as Window&{mgCanvasTools?:typeof first.tools};
  let finishRegistration!:()=>void;
  const registered:{name:string;signal:AbortSignal}[]=[];
  const delayed={modelContext:{registerTool(tool:{name:string},{signal}:{signal:AbortSignal}){
    registered.push({name:tool.name,signal});
    return new Promise<void>(done=>{finishRegistration=done;});
  }}} as unknown as Document;
  const oldLife=new AbortController(),newLife=new AbortController();
  const exposing=exposeCanvasTools(host,delayed,first.tools,oldLife.signal);
  const old=host.mgCanvasTools!;
  const args=batch(first.revision(),"stale-edit",[node("stale")]);
  const edit=old.callTool("canvas_edit",args);
  await exposeCanvasTools(host,{} as Document,second.tools,newLife.signal);
  const replacement=host.mgCanvasTools!;
  // Clean up out of order as well as during registration.
  oldLife.abort();finishRegistration();await exposing;
  assert.equal((await edit).structuredContent.code,"CANCELLED");
  assert.equal((await old.callTool("canvas_edit",args)).structuredContent.code,"CANCELLED");
  assert.deepEqual(first.editor.doc.order,[]);assert.deepEqual(second.editor.doc.order,[]);
  assert.equal(registered.length,1);assert.ok(registered[0].signal.aborted);
  assert.equal(host.mgCanvasTools,replacement);assert.ok((await replacement.callTool("canvas_read")).structuredContent.ok);
  const caller=new AbortController();caller.abort();
  assert.equal((await replacement.callTool("canvas_read",{},caller.signal)).structuredContent.code,"CANCELLED");
  newLife.abort();assert.equal(host.mgCanvasTools,undefined);
});

test("AI authors a linked report, rehearses a script without running it and commits only configuration",async()=>{
  const b=board(),baseRevision=b.revision(),initial=b.editor.doc;
  const operations=JSON.parse(readFileSync("skills/mg-canvas-diagrams/examples/interactive-ops.json","utf8"));
  const help=await b.call("canvas_read",{detail:"status",script:"table.bind",ops:["control","configureScript","mapRecords"]});
  assert.deepEqual(Object.keys(help.script as object),["table.bind"]);
  const styles=await b.call("canvas_read",{detail:"status",script:"variants.select"});
  assert.match((styles.script as {select:string}).select,/combobox.*tree.*cascader/);
  await b.call("canvas_read",{detail:"status",script:"variants.unknown"},"INVALID");
  await b.call("canvas_read",{detail:"status",script:"bad.command"},"INVALID");
  await b.call("canvas_read",{detail:"full",script:"table"},"INVALID");
  const draft=await b.call("canvas_plan",{baseRevision,operations,brief:true,retain:true});
  assert.equal(b.editor.doc,initial);
  assert.deepEqual(draft.scriptTrials,[{id:"sign",added:3,updated:2,removed:0,writes:3}]);
  const write={baseRevision,operationId:"interactive",planId:draft.planId};
  await b.call("canvas_edit",write);
  assert.equal((await b.call("canvas_edit",write)).replayed,true);
  await b.call("canvas_plan",{baseRevision:b.revision(),trialsOnly:true,
    operations:[{op:"previewScript",id:"sign",checksOnly:true,steps:[{}]}]},"INVALID");
  const doc=b.editor.doc;
  assert.equal(doc.schemaVersion,10);assert.equal(doc.order.length,10);
  const map=doc.objects.release;
  assert.ok(map.kind==="mindmap");
  assert.equal(map.topics.mobile.work?.progress,30);
  assert.equal(map.topics.mobile.work?.owner,"林清");
  assert.equal(map.topics.mobile.date,"2027-01-11");
  assert.ok(!map.topics.mobile.completed);
  assert.equal(doc.objects.report.interaction?.links?.length,12);
  assert.equal(doc.objects.sign.interaction?.outputs,undefined);
  const page=await b.call("canvas_read",{detail:"context",kind:"interaction",limit:2});
  assert.equal(page.nextOffset,2);
  const bindings=await b.call("canvas_read",{detail:"context",kind:"binding",query:"owner",limit:1});
  assert.equal(bindings.nextOffset,1);
  assert.ok(Array.isArray(bindings.entries)&&bindings.entries[0].both&&bindings.entries[0].task.topicId==="mobile");
  assert.equal(bindings.entries[0].row,1);assert.equal(bindings.entries[0].col,1);
  const find=await b.call("canvas_read",{detail:"context",kind:"interaction",query:"签收"});
  assert.equal((find.entries as {script:boolean}[])[0].script,true);
  assert.ok(!JSON.stringify(find).includes("shape.create"));
  const info=await b.call("canvas_plan",{baseRevision:b.revision(),operations:[{op:"previewScript",id:"sign"}]});
  assert.ok(Array.isArray(info.results)&&info.results[0].applied===false&&info.results[0].changes[0].to==="true");
  await b.call("canvas_edit",batch(b.revision(),"forbidden",[{op:"triggerInteraction",id:"sign"}]),"INVALID");
  assert.equal(doc,b.editor.doc);b.editor.undo();assert.equal(b.editor.doc,initial);
});

test("MCP only offers text for single-line values and rejects new legacy controls atomically",async()=>{
  const b=board(),baseRevision=b.revision();
  const help=await b.call("canvas_read",{detail:"status",script:"controls"});
  const kinds=(help.script as {controls:string}).controls.split(", ");
  assert.ok(kinds.includes("text")&&!kinds.includes("variable"));
  await b.call("canvas_read",{detail:"status",script:"variants.variable"},"INVALID");
  const id="draft",config={kind:"variable",version:1,value:"v1"};
  const input={op:"control",id,x:0,y:0,label:"版本草稿",config:{...config,kind:"text"}};
  const program=(kind:string)=>({...input,config:{version:2,kind:"button",command:"script",
    script:'let field = control.create("'+kind+'", "版本号", 0, 80)'}});
  const trial={op:"previewScript",id};
  const batches=[
    [{...input,config}],
    [input,{op:"configureInteraction",id,config}],
    [input,{op:"configureScript",id,config:{...config,version:2,trigger:"change",script:'require(true,"ok")'}}],
    [{op:"create",value:{...shapePreset("process",{x:0,y:0},id),interaction:config}}],
    [program("variable"),trial]
  ];
  for(const [i,operations] of batches.entries()){
    await b.call("canvas_edit",batch(baseRevision,"invalid-"+i,operations),"INVALID");
    assert.equal(b.revision(),baseRevision);assert.deepEqual(b.editor.doc.order,[]);
  }
  const plan=await b.call("canvas_plan",{baseRevision,operations:[program("text"),trial]});
  assert.ok(Array.isArray(plan.results)&&plan.results.at(-1).added===1);
});

test("legacy variable IDs, bindings and values survive MCP edits, undo, save and clipboard",async()=>{
  const id="old",config={kind:"variable",version:1,value:"v1"} as const;
  const old={...shapePreset("process",{x:0,y:0},id),interaction:config};
  const b=board({document:{...blank,schemaVersion:9,order:[id],objects:{old}},assets:[]});
  const before=b.editor.doc;
  await b.call("canvas_edit",batch(b.revision(),"revise",[
    {op:"configureInteraction",id,config:{...config,settings:{variant:"filled"}}},
    {op:"triggerInteraction",id,input:"v2"},
    {op:"control",id:"echo",x:0,y:80,label:"版本",config:{version:2,kind:"display",script:'bind(object("共享变量01").value)'}}
  ]));
  b.editor.undo();assert.equal(b.editor.doc,before);b.editor.redo();
  const doc=decodeProject(encodeProject(b.editor.doc,b.vault)).document;
  assert.deepEqual(scriptObjects(doc).resolve("共享变量01"),{id});
  assert.deepEqual(doc.objects.old.interaction,{...config,value:"v2",settings:{variant:"filled"}});
  assert.deepEqual(doc.objects.echo.interaction?.target,{id});
  const copy=captureClipboard(doc,[id,"echo"],b.vault)!;
  assert.ok(pasteClipboard(b.editor,b.vault,decodeClipboard(encodeClipboard(copy))!));
  const pasted=b.editor.selectedIds.map(key=>b.editor.doc.objects[key]);
  const field=pasted.find(o=>o.interaction?.kind==="variable")!;
  assert.notEqual(field.id,id);assert.equal(field.interaction?.value,"v2");
  assert.equal(pasted.find(o=>o.interaction?.kind==="display")!.interaction?.target?.id,field.id);
});

test("script trials validate the staged board and cannot grant privileges or bypass a protected layer",async()=>{
  const b=board(),start=b.revision();
  const control={op:"control",id:"btn",x:400,y:20,label:"送审",config:{kind:"button",command:"script",version:2,
    aliases:{source:{id:"source"}},script:'let step = shape.create("复核", 20, 240)\nlet edge = link.create(source, step, "送审")'}};
  const trial={op:"previewScript",id:"btn"};
  const run=await b.call("canvas_edit",batch(start,"create",[node("source"),control,trial]));
  assert.ok(Array.isArray(run.results)&&run.results.at(-1).added===2);
  assert.deepEqual(b.editor.doc.order,["source","btn"]);
  const config=(script:string)=>({op:"configureScript",id:"btn",config:{...control.config,script}});
  const baseRevision=b.revision(),initial=b.editor.doc;
  await b.call("canvas_edit",batch(baseRevision,"invalid",[node("before"),config("task.complete(missing)")]),"INVALID");
  const confirm=await b.call("canvas_plan",{baseRevision,operations:[config('board.request("export.png")'),trial]});
  assert.ok(Array.isArray(confirm.results)&&confirm.results.at(-1).requiresConfirmation);
  await b.call("canvas_edit",batch(baseRevision,"failed",[config('require(false, "条件不符")'),trial]),"INVALID");
  b.editor.setLayerLocks(["source"],true);
  await b.call("canvas_plan",{baseRevision,operations:[trial]},"INVALID");
  assert.equal(b.editor.doc,initial);
});

test("only standalone components can own actions and trial scripts with explicit cell selections",async()=>{
  const b=board();
  const script='let hit = table.clicked(grid)\nlet area = table.selection(grid)\nlet n = range.count(area)\ncell.set(hit, n)';
  const entry={id:"counter"};
  const config={version:2,kind:"button",command:"script",aliases:{grid:{id:"grid"}},script};
  await b.call("canvas_edit",batch(b.revision(),"create-entry",[
    {op:"table",id:"grid",x:0,y:180,width:400,cells:[["甲","乙"],["丙","丁"]]},
    {op:"mindmap",id:"map",rootId:"root",x:0,y:0,markdown:"# 清点"},
    node("flow"),{op:"control",...entry,x:20,y:50,label:"清点",config}
  ]));
  const doc=b.editor.doc,baseRevision=b.revision(),trial={op:"previewScript",...entry};
  const clicked={id:"grid",row:1,col:0},selection={id:"grid",row:0,col:0,endRow:0,endCol:1};
  for(const op of [trial,{...trial,clicked,selection:{...selection,endRow:5}},
    {op:"configureScript",id:"map",topicId:"root",config:{...config,kind:"hotspot",sourceTopic:"root"}},
    {op:"configureScript",id:"flow",config},{op:"configureInteraction",id:"flow",config:{version:1,kind:"checkbox"}},
    {op:"control",id:"spot",x:1,y:2,label:"热点",config:{...config,kind:"hotspot"}}])
    await b.call("canvas_plan",{baseRevision,operations:[op]},"INVALID");
  const plan=await b.call("canvas_plan",{baseRevision,operations:[{...trial,clicked,selection}]});
  assert.ok(Array.isArray(plan.results)&&plan.results[0].changes[0].to==="2");
  assert.equal(b.editor.doc,doc);
});

test("automatic script rehearsals use simulated changes without authorizing future events",async()=>{
  const b=board(),baseRevision=b.revision();
  const actions=[node("memo"),{op:"control",id:"task",label:"交付",x:0,y:100,config:{kind:"task",version:1,task:{}}},
    {op:"control",id:"monitor",label:"完成",x:0,y:200,config:{version:2,kind:"checkbox",field:"completed",target:{id:"task"},
      trigger:"change",aliases:{msg:{id:"memo"}},parameters:{ready:"完成"},script:'if event.value { content.set(msg, param.ready) }'}},
    {op:"previewScript",id:"monitor"}];
  const result=await b.call("canvas_edit",batch(baseRevision,"seed",actions));
  assert.ok(Array.isArray(result.results)&&result.results.at(-1).changes[0].to==="完成");
  assert.equal(Reflect.get(b.editor.doc.objects.memo,"label"),"memo");
  assert.equal(b.editor.doc.objects.task.interaction?.task?.completed,undefined);
});

test("ticket matching and selective review use stable keys, reject lost choices and preserve other differences",async()=>{
  const b=board(),id="grid",review={op:"reviewRecords",id};
  const items=async()=>{
    const result=await b.call("canvas_plan",{baseRevision:b.revision(),operations:[review]});
    assert.ok(Array.isArray(result.results));return result.results[0].items;
  };
  const check={op:"mapRecords",id,action:"match",task:{id:"map",topicId:"root"},row:1,col:1,field:"text",keyCol:0,matchBy:"note"};
  await b.call("canvas_edit",batch(b.revision(),"tickets",[
    {op:"mindmap",id:"map",rootId:"root",x:800,y:0,markdown:"# 项目"},
    ...["a","b"].flatMap((topicId,index)=>[
      {op:"addTopic",id:"map",topicId:"root",relation:"child",newId:topicId,text:"回归"},
      {op:"topic",id:"map",topicId,fields:{note:"00"+(index+1)}}]),
    {op:"table",id,x:0,y:200,width:400,cells:[["工单","任务"],["002",""],["001",""]]},check,
    {op:"cell",id,row:1,col:1,text:"验收"},{op:"cell",id,row:2,col:1,text:"上线"}
  ]));
  const before=b.editor.doc,prior=await items();
  assert.equal(prior.length,2);
  assert.equal(prior[0].task.topicId,"b");assert.equal(prior[0].expected,"回归");
  const choice={cell:prior[0].cell,use:"cell"};
  await b.call("canvas_edit",batch(b.revision(),"duplicate",[{...review,choices:[choice,choice]}]),"INVALID");
  assert.equal(b.editor.doc,before);
  await b.call("canvas_edit",batch(b.revision(),"fix-one",[{...review,choices:[choice]}]));
  const map=b.editor.doc.objects.map;
  assert.ok(map.kind==="mindmap"&&map.topics.b.text==="验收");
  assert.equal((await items()).length,1);
  await b.call("canvas_edit",batch(b.revision(),"resolved",[{...review,choices:[choice]}]),"INVALID");
  await b.call("canvas_edit",batch(b.revision(),"fix-two",[{...review,choices:[{cell:prior[1].cell,use:"task"}]}]));
  assert.equal((await items()).length,0);
  b.editor.undo();b.editor.undo();assert.equal(b.editor.doc,before);
});

test("record generation, push and restore preserve the source and reject a broken column atomically",async()=>{
  const b=board();
  const table={op:"table",id:"grid",x:0,y:200,width:400,cells:[["名称","执行人"],["验收","甲"],["交付","乙"]]};
  const mapping={op:"mapRecords",id:"grid",row:1,col:0,rows:[1,2],action:"tasks",task:{id:"map",topicId:"root"}};
  const owner={op:"mapRecords",id:"grid",action:"column",row:1,col:1,keyCol:0,field:"owner",mode:"push"};
  const result=await b.call("canvas_edit",batch(b.revision(),"seed",[
    {op:"mindmap",id:"map",rootId:"root",x:800,y:0,markdown:"# 项目"},table,mapping,owner]));
  const doc=b.editor.doc;
  assert.ok(Array.isArray(result.results)&&result.results.at(-2).created.length===2);
  assert.equal(doc.objects.grid.interaction?.links?.length,4);
  const map=doc.objects.map;assert.ok(map.kind==="mindmap");
  assert.deepEqual(map.topics.root.childIds.map(id=>map.topics[id].work?.owner),["甲","乙"]);
  await b.call("canvas_edit",batch(b.revision(),"duplicate",[{...mapping,rows:[1,1]}]),"INVALID");
  await b.call("canvas_edit",batch(b.revision(),"bad",[node("extra"),{...owner,keyCol:9}]),"INVALID");
  assert.equal(b.editor.doc,doc);
  await b.call("canvas_edit",batch(b.revision(),"restore",[{op:"mapRecords",id:"grid",row:1,col:1,action:"restore"}]));
  assert.equal(b.editor.doc.objects.grid.interaction?.links?.length,3);
  b.editor.undo();assert.equal(b.editor.doc,doc);
});

test("interaction tools query, preview and rebind stable slots in an atomic replayable batch",async()=>{
  const b=board(),start=b.revision(),id="box";
  const config={version:1,kind:"button",command:"set",field:"text",value:"完成",target:{id:"a"}};
  await b.call("canvas_edit",batch(start,"create",[node("a"),node("b",250),{op:"control",id,x:500,y:0,label:"测试",config:{version:1,kind:"button"}},{op:"configureInteraction",id,config}]));
  const baseRevision=b.revision(),before=b.editor.doc;
  const info=await b.call("canvas_plan",{baseRevision,operations:[{op:"inspectInteraction",id},{op:"previewInteraction",id}]});
  assert(Array.isArray(info.results)&&info.results.length===2);
  assert.equal(info.results[0].slots.primary.id,"a");assert.equal(info.results[1].changes[0].to,"完成");
  assert.equal(b.editor.doc,before);assert.equal(b.revision(),baseRevision);
  const rebind={op:"rebindInteraction",id,slot:"primary",target:{id:"b"}};
  await b.call("canvas_edit",batch(baseRevision,"bad",[rebind,{...rebind,slot:"action.missing"}]),"INVALID");
  assert.equal(b.editor.doc,before);
  const input=batch(baseRevision,"fire",[rebind,{op:"triggerInteraction",id},{op:"setInteractionEnabled",id,enabled:false}]);
  await b.call("canvas_edit",input);await b.call("canvas_edit",input);
  assert.equal(Reflect.get(b.editor.doc.objects.b,"label"),"完成");
  assert.equal(Reflect.get(b.editor.doc.objects.a,"label"),"a");
  assert(b.editor.doc.objects.box.interaction?.disabled);
  b.editor.undo();assert.equal(b.editor.doc,before);
});

test("a task board can stage object creation, linking, updates, a cell write and removal as one protected edit",async()=>{
  const b=board(fixture("Interaction-Tasks")),baseRevision=b.revision(),initial=b.editor.doc;
  const operations=[
    {...node("review",370,530),label:"复核"},edge("next","result","review"),
    update("result",{label:"已提交"}),{op:"cell",id:"report",row:0,col:1,text:"复核中"},{op:"remove",id:"again"}
  ];
  const preview=await b.call("canvas_plan",{baseRevision,operations,retain:true});
  assert.equal(b.editor.doc,initial);assert.equal(b.editor.history.past.length,0);
  const submit={baseRevision,operationId:"review-batch",planId:preview.planId};
  await b.call("canvas_edit",submit);
  const doc=b.editor.doc,link=doc.objects.next,grid=doc.objects.report,status=doc.objects.result;
  assert(link.kind==="connector"&&link.to.kind==="anchor"&&link.to.objectId==="review");
  assert(grid.kind==="table"&&grid.cells[0][1].text==="复核中");
  assert(status.kind==="shape"&&status.label==="已提交");
  assert(!doc.objects.again);assert.equal(b.editor.history.past.length,1);
  assert.equal((await b.call("canvas_edit",submit)).replayed,true);
  assert.equal(b.editor.doc,doc);
  b.editor.undo();assert.deepEqual(b.editor.doc,initial);
  b.editor.redo();assert.deepEqual(b.editor.doc,doc);
  b.editor.undo();b.editor.setLayerLocks(["again"],true);
  const before=b.editor.history;
  await b.call("canvas_plan",{baseRevision:b.revision(),operations},"CONFLICT");
  await b.call("canvas_edit",batch(b.revision(),"blocked-batch",operations),"CONFLICT");
  assert.equal(b.editor.history,before);
});

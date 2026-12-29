import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {expectObject} from "./fixtures/board-object.ts";
import {rows as reportRows} from "./fixtures/tool-result.ts";
import {cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import {fileURLToPath} from "node:url";
import {marked} from "marked";
import {AssetVault} from "../features/image-assets.ts";
import {newCard} from "../features/card-content.ts";
import {shapePreset} from "../features/flow.ts";
import {readProjectInput, encodeProjectArchive} from "../platform/project-archive.ts";
import {decodeProject, encodeProject} from "../platform/project.ts";
import {animatedGif,animatedWebp,animatedAvif,png} from "./fixtures/images.ts";
import {canvasToolDefinitions} from "../platform/canvas-tools.ts";
import {validateToolInput} from "../platform/canvas-tool-input.ts";
import {runDiskTool} from "../app/desktop-disk-tools.ts";
import {DocumentValidationError,isRecord} from "../core/document.ts";

const examples = fileURLToPath(new URL("../skills/mg-canvas-diagrams/examples/", import.meta.url));
const attachment = Buffer.from([3, 17, 255, 0]);
test("disk operation catalogs, examples, live schemas and the skill index stay in sync",async()=>{
  const {report}=await runDiskTool("tools",{},new Uint8Array());
  const node=JSON.parse(spawnSync(process.execPath,["scripts/mgcanvas.mjs","capabilities"],{encoding:"utf8",windowsHide:true}).stdout);
  assert.deepEqual(report.operations,node.operations);
  const schema=canvasToolDefinitions.find(t=>t.name==="canvas_edit")!.inputSchema;
  const live=schema.properties!.operations.items!.oneOf!.map(s=>s.properties!.op.const!);
  const index=readFileSync(join(examples,"../references/operations.md"),"utf8");
  const layouts=["left","right","balanced","tree","logic","org","bracket","grid","fishbone","timeline"];
  assert.deepEqual(node.operationDetails.mindmap.layout,layouts);
  assert.deepEqual(node.operationDetails.setMapLayout.layout,layouts);
  assert.deepEqual(node.operationDetails.topic.branchStructure.layout,layouts);
  const help=run("mgcanvas.py","new","--help");
  assert.equal(help.status,0);
  assert.ok(help.stdout.includes(layouts.join(",")));
  assert.doesNotMatch(help.stdout,/matrix|tree-table/);
  assert.doesNotMatch(readFileSync(join(examples,"../references/mindmap.md"),"utf8"),/matrix|tree-table|树型表格|矩阵图/);
  for(const op of Object.keys(node.operations)){
    const details=node.operationDetails[op];
    assert(isRecord(report.operationDetails));
    assert.deepEqual(details,report.operationDetails[op]);
    assert(isRecord(details)&&isRecord(details.example)&&Array.isArray(details.required));
    assert(details.optional===undefined||Array.isArray(details.optional));
    assert.equal(details.example.op,op);
    assert.deepEqual([...details.required,...details.optional??[]].sort(),[...node.operations[op]].sort(),op);
    for(const field of details.required)assert.ok(Object.hasOwn(details.example,field),op+"."+field);
    for(const field of Object.keys(details.example))assert.ok(field==="op"||node.operations[op].includes(field),op+"."+field);
    assert.ok(index.includes("`"+op+"`"),op);
    if(!["addImageFile","addAttachmentFile","flowchart"].includes(op)){
      assert.ok(live.includes(op),op);
      validateToolInput(schema,{baseRevision:"revision",operationId:"sample",operations:[details.example]});
    }
  }
  for(const op of [...live,...canvasToolDefinitions.map(t=>t.name)])assert.ok(index.includes("`"+op+"`"),op);
  const [example,drawing]=[...index.matchAll(/```json\r?\n([\s\S]+?)```/g)].map(match=>JSON.parse(match[1]));
  const initial=await runDiskTool("new",{},new Uint8Array());
  const sample=await runDiskTool("apply",{arguments:{operationId:"example",baseRevision:"rev",operations:example}},await initial.output!.bytes());
  const {document}=await readProjectInput(sample.output!);
  assert.ok(document.objects.list.kind==="table"&&document.objects.list.cells[1][1].text==="齐全");
  const shapes=await runDiskTool("apply",{arguments:{operationId:"drawing",baseRevision:"rev",operations:drawing}},await initial.output!.bytes());
  assert.deepEqual((await readProjectInput(shapes.output!)).document.order,["start","target","delivery","check"]);
});

test("every advertised disk example runs against its prerequisite objects and survives reopening",async()=>{
  const {report}=await runDiskTool("tools",{},new Uint8Array());
  const details=report.operationDetails as Record<string,{example:Record<string,unknown>}>;
  const exercised=new Set<string>();
  const operation=(name:string)=>{exercised.add(name);return details[name].example;};
  const empty=await (await runDiskTool("new",{},new Uint8Array())).output!.bytes();
  async function apply(steps:(string|Record<string,unknown>)[],input=empty){
    const operations=steps.map(step=>typeof step==="string"?operation(step):step);
    const {output}=await runDiskTool("apply",{arguments:{operationId:"example",baseRevision:"rev",operations}},input,
      async i=>operations[i].op==="addImageFile"?Buffer.from(animatedGif,"base64"):attachment);
    const bytes=await output!.bytes();
    assert.equal((await runDiskTool("verify",{},bytes)).report.verified,true);
    return bytes;
  }
  const media=await apply(["create","addImageFile","addAttachmentFile","order","groupObjects","update","transformGroup"]);
  await apply(["setGroupLocked"],media);
  await apply(["ungroup"],media);
  await apply(["remove"],media);
  const cards=await apply(["card",{...details.card.example,id:"picture",x:320},"groups","addImage","addAttachment","theme"]);
  await apply(["setLocked"],cards);
  const map=await apply(["mindmap","addTopic",{...details.addTopic.example,newId:"prep",text:"准备"},
    "moveTopic","topic","setBranchSide","setTopicCompletion","setMapLayout","resolveTopicDependencies"]);
  await apply([{op:"control",id:"box",x:0,y:0,label:"勾选",config:{kind:"checkbox",version:1}},"configureInteraction","inspectInteraction","previewInteraction","rebindInteraction","triggerInteraction","setInteractionEnabled"],map);
  await apply(["table","control","mapRecords","reviewRecords","configureScript","previewScript"],map);
  await apply([...JSON.parse(readFileSync(join(examples,"runtime-ops.json"),"utf8")),"instantiateApp","layoutApps","inspectApp","syncAppParameters"]);
  const anchored=JSON.parse(readFileSync(join(examples,"attachment-ops.json"),"utf8"));
  assert.deepEqual(anchored.slice(-2),[operation("editAttachment"),operation("inspectAttachments")]);
  const bytes=await apply(anchored);
  const inspection=await runDiskTool("apply",{arguments:{operationId:"inspect",baseRevision:"rev",
    operations:[details.inspectAttachments.example]}},bytes);
  assert.equal(inspection.report.changed,false);
  assert.equal(inspection.output,undefined);
  const [summary]=reportRows(inspection.report.results);
  assert.equal(reportRows(summary.attachments)[0].anchorY,4);
  const request=JSON.parse(readFileSync(join(examples,"attachment-frames.json"),"utf8"));
  validateToolInput(canvasToolDefinitions.find(t=>t.name==="canvas_snapshot")!.inputSchema,request);
  const counter=JSON.parse(readFileSync(join(examples,"library-app.json"),"utf8")).slice(0,3);
  await apply([...counter,"defineComponent","insertComponent","inspectComponents","inspectProgram","updateComponent",
    "detachComponent","setParameters","setEvent","removeComponent","upgradePrograms"]);
  const demo=await apply(JSON.parse(readFileSync(join(examples,"component-studio.json"),"utf8")));
  const board=(await readProjectInput(demo)).document;
  assert.equal(board.componentDefinitions?.["计价器"].labels?.price,"单价");
  assert.equal(board.objects.orderB.interaction?.parameters?.price,15);
  assert.equal(board.objects.counter.interaction?.parameters?.price,12);
  await apply([...counter,"defineComponent","renameComponent"]);
  await apply([...counter,"setVariables","setJSModule","setProgram","inspectAutomation","previewAutomation","runAutomation"]);
  const withLibrary=await apply(["setModule","inspectLibrary"]);
  assert.equal((await readProjectInput(withLibrary)).document.scriptLibrary?.pricing,"fn total(n) = n * 12");
  const removed=await apply(["removeModule"],withLibrary);
  assert.equal((await readProjectInput(removed)).document.scriptLibrary,undefined);
  const noChange=await runDiskTool("apply",{arguments:{operationId:"noop",baseRevision:"rev",
    operations:[operation("setModule"),operation("removeModule")]}},empty);
  assert.equal(noChange.report.changed,false);
  assert.equal(noChange.output,undefined);
  await apply(["deleteTopic"],map);
  await apply([{op:"create",value:{id:"schedule",kind:"gantt",title:"交付安排",at:{x:0,y:0},width:1040,height:228,rotation:0,
    tasks:[{id:"shelves",text:"书架制作与进场"},{id:"check",text:"验收",date:"2026-12-26",predecessors:["shelves"]}]}},
    "ganttTask","resolveGanttDependencies",{op:"create",value:{kind:"calendar",id:"month",at:{x:0,y:600},width:840,height:620,
      rotation:0,month:"2026-12",weekStart:1,weekends:true,lines:2,accent:"#ff6000",entries:{}}},"taskLink"]);
  await apply(["flowchart"]);
  await apply(["table","fitTableRows"]);
  await apply([{op:"create",value:shapePreset("process",{x:0,y:0},"start")},"addDownstream","arrange","layoutFlow"]);
  await apply([{op:"create",value:{id:"table",kind:"table",at:{x:0,y:0},width:300,height:60,rotation:0,
    cells:[[{text:"任务"},{text:"状态"}]]}},"cell"]);
  assert.deepEqual([...exercised].sort(),Object.keys(details).sort());
});

test("skill creates a grouped GIF and CSV, locks the expanded group, checks frames and extracts unchanged originals",t=>{
  const folder=mkdtempSync(join(tmpdir(),"mg-media-"));
  t.after(()=>rmSync(folder,{recursive:true,force:true}));
  const board=join(folder,"交付.mgcanvas"),batch=join(folder,"ops.json"),gif=Buffer.from(animatedGif,"base64"),csv=Buffer.from("项目,状态\n复查,完成");
  const sample=JSON.parse(readFileSync(join(examples,"media-ops.json"),"utf8"));
  for(const op of sample)if(op.path)op.path=join(folder,op.path);
  writeFileSync(join(folder,"demo.gif"),gif);
  writeFileSync(join(folder,"清单.csv"),csv);
  writeFileSync(batch,JSON.stringify(sample));
  const tool=(...args:string[])=>run("mgcanvas.py","--repo",join(examples,"../../.."),...args);
  const invoke=(...args:string[])=>{
    const result=tool(...args);
    assert.equal(result.status,0,result.stderr);
    return JSON.parse(result.stdout);
  };
  assert.equal(invoke("tools","--op","addAttachmentFile").attachmentImport,"path");
  const created=invoke("new",board,"--ops",batch);
  const group=invoke("inspect",board,"--kind","group","--query","materials","--rev",created.revision).entries[0];
  assert.deepEqual(group.members,["illustration","notes"]);
  assert.deepEqual(group.objectIds,["caption","demo","notes"]);
  const row=invoke("inspect",board,"--kind","attachment").entries[0];
  assert.deepEqual([row.text,row.group,row.width,row.height,row.previewFormat,row.previewFrame],["清单.csv","materials",528,418,"csv",true]);
  writeFileSync(batch,JSON.stringify([{op:"setLocked",ids:group.objectIds,locked:true}]));
  const locked=invoke("apply",board,"--rev",created.revision,"--ops",batch);
  const layers=tool("read",board,"--layers");
  assert.equal(layers.status,0,layers.stderr);
  assert.match(layers.stdout,/group \[materials\] · illustration, notes/);
  assert.match(layers.stdout,/image \[demo\] · savedLock/);
  const verify=invoke("verify",board);
  assert.equal(verify.revision,locked.revision);
  assert.deepEqual(verify.animatedAssetIds,["animation"]);
  const before=readFileSync(board);
  writeFileSync(batch,JSON.stringify([{op:"ungroup",groupId:"materials"}]));
  assert.equal(tool("apply",board,"--rev",locked.revision,"--ops",batch).status,3);
  assert.deepEqual(readFileSync(board),before);
  for(const [asset,data] of [["original",csv],["animation",gif]] as const){
    const path=join(folder,asset);
    assert.equal(tool("read",board,"--asset",asset,"--out",path).status,0);
    assert.deepEqual(readFileSync(path),data);
  }
});

test("Windows disk imports preserve media, distinguish still GIFs and report preview eligibility without promising decoding",async()=>{
  const bytes=await (await runDiskTool("new",{},new Uint8Array())).output!.bytes();
  const files=[animatedGif,animatedWebp,animatedAvif,"R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=="].map(data=>Buffer.from(data,"base64"));
  const operations:Record<string,unknown>[]=files.map((_,i)=>({op:"addImageFile",path:"photo"+i,assetId:"pic"+i,
    value:{id:"obj"+i,kind:"image",assetId:"pic"+i,at:{x:i*200,y:0},width:160,height:128,rotation:0}}));
  for(const [i,path] of ["文件.PDF","text.txt","other.zip"].entries()){
    operations.push({op:"addAttachmentFile",path,assetId:"file"+i,value:{id:"doc"+i,kind:"attachment",assetId:"file"+i,at:{x:0,y:300},...(i===1?{height:54}:{})}});
    files.push(attachment);
  }
  const apply=()=>runDiskTool("apply",{arguments:{baseRevision:"rev",operationId:"media",operations}},bytes,async i=>files[i]);
  const output=await (await apply()).output!.bytes();
  const verified=(await runDiskTool("verify",{},output)).report;
  assert.deepEqual(verified.animatedAssetIds,["pic0","pic1","pic2"]);
  const attachments=(await runDiskTool("read",{arguments:{detail:"context",kind:"attachment"}},output)).report.entries as Record<string,unknown>[];
  assert.deepEqual(attachments.map(a=>[a.previewFormat,a.previewFrame]),[["pdf",true],["txt",false],[null,false]]);
  for(const [index,asset] of (await readProjectInput(output)).assets.entries())assert.deepEqual(Buffer.from(asset.bytes),files[index]);
  const last=operations.at(-1)!;
  for(const value of [{...last.value as object,name:"../bad.pdf"},{...last.value as object,assetId:"wrong"},{...last.value as object,kind:"image"}]){
    operations[operations.length-1]={...last,value};
    await assert.rejects(apply(),{code:"INVALID",operationIndex:6});
  }
});

async function boardFiles() {
  const seed = JSON.parse(readFileSync(join(examples, "mixed-layout.mgcanvas"), "utf8"));
  const find = (id: string) => seed.objects.find((item: {id: string}) => item.id === id);
  Object.assign(find("notify"), {assetId:"asset:photo",note:"把回归记录附在归档单中。"});
  find("notify-link").note = "确认门禁上线后再归档。";
  const schedule = find("release-map").topics;
  schedule.find((topic: {id: string}) => topic.id === "schedule").collapsed = true;
  schedule.find((topic: {id: string}) => topic.id === "pilot").endDate = "2026-12-06";
  schedule.find((topic: {id: string}) => topic.id === "pilot").note = `${"试点期间每天核对设备运行情况。".repeat(8)}\n\n验收凭据：签字后的联调记录。`;
  seed.objects.push(
    {id: "photo", kind: "image", at: {x: 200, y: 10}, width: 80, height: 50, assetId: "asset:photo"},
    {id: "file", kind: "attachment", at: {x: 20, y: 20}, name: "巡检记录.bin", assetId: "asset:file"},
  );
  seed.assets = [
    {id: "asset:photo", mime: "image/png", pixelWidth: 8, pixelHeight: 5, base64: png},
    {id: "asset:file", mime: "application/octet-stream", byteLength: attachment.length, base64: attachment.toString("base64")},
  ];
  const {document, assets} = decodeProject(JSON.stringify(seed));
  const vault = new AssetVault(assets);
  const names = {title: seed.title};
  return {
    archive: Buffer.from(await (await encodeProjectArchive(document, vault, names)).bytes()),
    editable: Buffer.from(encodeProject(document, vault, names, "editable")),
    legacy: Buffer.from(encodeProject(document, vault, names, "legacy")),
  };
}

function runPython(...args: string[]) {
  const python = process.platform === "win32" ? "python" : "python3";
  const result = spawnSync(python, ["-B", "-X", "utf8", ...args], {encoding: "utf8", windowsHide: true});
  if (result.error) throw result.error;
  return result;
}

test("skill reads component names, labels and placement counts without disclosing values or scripts",()=>{
  const invoke=(name:string,...flags:string[])=>runPython(join(examples,"mgcanvas.py"),"read",
    fileURLToPath(new URL("../docs/fixtures/"+name+"-09.mgcanvas",import.meta.url)),"--components",...flags);
  const report=invoke("Counter");
  assert.equal(report.status,0,report.stderr);
  assert.deepEqual(JSON.parse(report.stdout),{components:[{name:"计价器",parameters:{step:"每次增加数量",price:"单价"},
    memberCount:44,linkedCount:2}],total:1,nextOffset:null});
  assert.deepEqual(JSON.parse(invoke("Counter","--offset","1").stdout).components,[]);
  assert.equal(JSON.parse(invoke("Dawn").stdout).total,0);
});

test("standalone skill uses the web workbench for offline, archive and mixed-project previews",async t=>{
  const folder=mkdtempSync(join(tmpdir(),"mg-workspace-"));
  t.after(()=>rmSync(folder,{recursive:true,force:true}));
  const skill=join(folder,"mg-canvas-diagrams");
  for(const file of ["examples/inline-board.py","examples/project_file.py","assets/workspace.html.gz"])
    cpSync(join(examples,"..",file),join(skill,file));
  const invoke=(...args:string[])=>runPython(join(skill,"examples/inline-board.py"),...args);
  const mixed=JSON.parse(readFileSync(join(examples,"architecture.mgcanvas"),"utf8"));
  mixed.objects[6].label="</script><script>unexpected()</script>";
  for(let i=0;i<1000;i++)mixed.objects.push({
    kind:"shape",id:"service-"+i,at:{x:i%40*200,y:600+Math.floor(i/40)*100},label:"服务 "+i,
  });
  for(const layout of ["right","balanced"]){
    const topics=[{id:"root",text:"系统依赖"},...Array.from({length:300},(_,i)=>({
      id:"t"+i,text:"依赖项 "+i,parentId:i<10?"root":"t"+(i%10),
    }))];
    mixed.objects.push({id:layout,kind:"mindmap",origin:{x:8500,y:layout==="right"?0:15000},layout,topics});
  }
  const data=await boardFiles();
  for(const [id,bytes] of Object.entries({...data,mixed:Buffer.from(JSON.stringify(mixed))})){
    const input=join(folder,id+".mgcanvas"),out=join(folder,id+".html");
    writeFileSync(input,bytes);
    const render=invoke("render",input,"--out",out);
    assert.equal(render.status,0,render.stderr);
    assert.equal(realpathSync.native(JSON.parse(render.stdout).path),realpathSync.native(out));
    const html=readFileSync(out,"utf8");
    assert.ok(html.includes("data-mgcanvas-editor")&&!html.includes("<script>unexpected()"));
    const payload=html.match(/<script id="mgcanvas-embed" type="application\/json">([^<]+)<\/script>/)?.[1];
    assert.ok(payload);
    const decoded=decodeProject(payload);
    if(id==="mixed")assert.deepEqual(JSON.parse(payload),mixed);
    else{
      assert.equal(decoded.assets.length,2);
      assert.deepEqual(decoded.document.order,decodeProject(data.editable.toString()).document.order);
    }
    assert.notEqual(invoke("render",input,"--out",out).status,0);
    assert.deepEqual(readFileSync(input),bytes);
  }
});

test("MCP Apps streams a large board and restricts save as to a new sibling project",t=>{
  const folder=mkdtempSync(join(tmpdir(),"mg-mcp-"));
  t.after(()=>rmSync(folder,{recursive:true,force:true}));
  const check=runPython("-c",`
import sys, runpy, json
from base64 import b64decode, b64encode
from pathlib import Path
sys.path.insert(0,sys.argv[1])
mod=runpy.run_path(str(Path(sys.argv[1])/"inline-board.py"))
boards=mod["Boards"]()
def call(method,**args):
    return mod["respond"](boards,"tools/call",{"name":method,"arguments":args})
folder=Path(sys.argv[2])
original=folder/"original.mgcanvas"
board=json.loads((Path(sys.argv[1])/"architecture.mgcanvas").read_bytes())
board["objects"] += [{"id":"service-"+str(i),"kind":"shape","label":"服务 "+str(i),"at":{"x":i,"y":0}} for i in range(6000)]
data=mod["encode"](board).encode()
original.write_bytes(data)
assert call("show_board",path="relative.mgcanvas")["isError"]
assert call("show_board",path=str(Path(sys.argv[1])/"project_file.py"))["isError"]
ticket=call("show_board",path=str(original))["structuredContent"]["ticket"]
assert call("board_read",ticket="unknown",offset=0)["isError"]
part=mod["CHUNK"]
assert len(data)>part*2
actual=b"".join(b64decode(call("board_read",ticket=ticket,offset=i)["structuredContent"]["data"])
    for i in range(0,len(data),part))
assert data==actual
board["objects"][-1]["label"]="改名"
data=mod["encode"](board).encode()
def send(i,name="original"):
    return call("board_save_copy",ticket=ticket,name=name,size=len(data),offset=i,upload="copy",
                data=b64encode(data[i:i+part]).decode())
for name in ("../escape","CON","D:invalid","/tmp/test"):
    assert send(0,name)["isError"]
assert send(part)["isError"]
assert "received" in send(0)["structuredContent"]
assert send(part*2)["isError"]
assert list(folder.iterdir())==[original]
for i in range(0,len(data),part):
    result=send(i)
assert Path(result["structuredContent"]["path"]).name=="original (2).mgcanvas"
assert original.read_bytes()==actual
`,examples,folder);
  assert.equal(check.status,0,check.stderr);
  const output=decodeProject(readFileSync(join(folder,"original (2).mgcanvas"),"utf8"));
  const last=output.document.objects["service-5999"];
  assert.ok(last.kind==="shape"&&last.label==="改名");
});

test("report example round-trips exact table data, page boundaries and layout checks across disk engines",async t=>{
  const folder=mkdtempSync(join(tmpdir(),"mg-report-"));
  t.after(()=>rmSync(folder,{recursive:true,force:true}));
  const path=join(folder,"报告.mgcanvas"),batch=join(folder,"ops.json");
  const guide=readFileSync(join(examples,"../references/reports.md"),"utf8");
  const example=guide.split("## 可直接创建的操作数组")[1]?.split("\n## ")[0];
  assert.ok(example,"Missing self-contained table example");
  const operations=JSON.parse(example.split("```json")[1].split("```")[0]);
  const invoke=(...args:string[])=>{
    const p=run("mgcanvas.py","--repo",join(examples,"../../.."),...args);
    assert.equal(p.status,0,p.stderr);
    return JSON.parse(p.stdout);
  };
  writeFileSync(batch,JSON.stringify(operations));
  invoke("new",path,"--ops",batch);
  const tables=invoke("read",path,"--tables");
  assert.deepEqual(tables.tables.issues,[["编号","复现条件","处理建议"],["M01","窄屏\n默认字号","允许标题换行"],["T01","遥控器返回","恢复原焦点"]]);
  assert.equal(invoke("tools").audit,true);
  const audit=invoke("audit",path,"--id","issues","--gap","0");
  assert.equal(audit.total,0);
  const bytes=readFileSync(path);
  const local=await runDiskTool("read",{arguments:{detail:"audit",ids:["issues"],minGap:0}},bytes);
  assert.deepEqual(local.report.issues,audit.issues);
  assert.equal(local.report.scanned,1);
  assert.equal(local.output,undefined);
  for(const format of ["editable","legacy"]){
    const out=join(folder,format+".mgcanvas");
    const p=spawnSync(process.execPath,["scripts/mgcanvas.mjs","export","--file",path,"--format",format,"--out",out],{encoding:"utf8",windowsHide:true});
    assert.equal(p.status,0,p.stdout+p.stderr);
    assert.deepEqual(invoke("read",out,"--tables"),tables);
  }
  const extra={op:"table",id:"extra",width:200,x:0,y:900,cells:[["next"]]};
  writeFileSync(batch,JSON.stringify([extra]));
  invoke("apply",path,"--rev",audit.revision,"--ops",batch);
  assert.equal(invoke("read",path,"--tables","--limit","1").nextOffset,1);
  assert.deepEqual(invoke("read",path,"--tables","--offset","1").tables,{extra:[["next"]]});
});

test("Windows disk new --ops reopens the new archive with verified cell text and media",async()=>{
  const {report}=await runDiskTool("tools",{},new Uint8Array());
  assert.equal(report.newWithOperations,true);
  const table={op:"table",id:"report",width:420,x:0,y:0,cells:[["编号","复现"],["01","重试"]]};
  const image={op:"addImageFile",path:"a.gif",assetId:"gif",value:{kind:"image",assetId:"gif",id:"photo",
    at:{x:600,y:0},width:200,height:120,rotation:0}};
  const bytes=Buffer.from(animatedGif,"base64");
  const created=await runDiskTool("new",{arguments:{id:"checked",operations:[table,image]}},new Uint8Array(),
    async index=>{assert.equal(index,1);return bytes;});
  assert.equal(created.report.verified,true);assert.equal(created.report.checkedCells,4);
  assert.deepEqual(created.report.animatedAssetIds,["gif"]);
  assert.deepEqual(Buffer.from((await readProjectInput(created.output!)).assets[0].bytes),bytes);
  await assert.rejects(runDiskTool("new",{arguments:{operations:[]}},new Uint8Array()),/1–1000/);
});

test("reusable apps retain local aliases, parameter overrides and code linkage after disk reopen",async t=>{
  const folder=mkdtempSync(join(tmpdir(),"mg-application-"));
  t.after(()=>rmSync(folder,{recursive:true,force:true}));
  const path=join(folder,"验收台.mgcanvas"),ops=join(examples,"reusable-app.json");
  const invoke=(...args:string[])=>{
    const result=run("mgcanvas.py","--repo",join(examples,"../../.."),...args);
    assert.equal(result.status,0,result.stderr);return JSON.parse(result.stdout);
  };
  const tools=invoke("tools","--op","instantiateApp");
  assert.ok(tools.operations.instantiateApp.includes("parameters"));
  const created=invoke("new",path,"--ops",ops,"--check");
  assert.equal(created.audit.total,0);assert.equal(created.copyCount,2);assert.equal(created.trialCount,3);
  const [linked,local]=created.appCopies;
  assert.equal(linked.newId,"second");assert.equal(local.newId,"third");
  const input=readFileSync(path),doc=(await readProjectInput(input)).document;
  assert.equal(doc.order.length,7);assert.equal(doc.objects.second.interaction?.parameters?.step,2);
  assert.match(doc.objects.second.interaction!.script!,/^app\(/);
  assert.ok(doc.componentDefinitions?.[doc.objects.second.interaction!.definition!]);
  assert.equal(doc.objects.second.interaction!.aliases!.output.id,linked.mapping.result);
  assert.equal(doc.objects.third.interaction!.aliases!.output.id,local.mapping.result);
  assert.doesNotMatch(doc.objects.third.interaction!.script!,/\b(?:use|instance)\b/);
  const replay=join(folder,"应用回放.json");
  writeFileSync(replay,JSON.stringify(JSON.parse(readFileSync(ops,"utf8")).slice(-3)));
  const checks=invoke("replay",path,"--rev",created.revision,"--ops",replay);
  assert.deepEqual(reportRows(checks.scriptTrials).map(t=>t.checkedSteps),[1,1,1]);
  const receipt=await runDiskTool("apply",{arguments:{operationId:"copy",baseRevision:created.revision,operations:[
    {op:"instantiateApp",id:"second",newId:"fourth",parameters:{step:4},x:944,y:88},
    {op:"previewScript",id:"fourth",watch:["fourth"],steps:[{event:"press",expect:{state:{count:4}}}]}
  ]}},input);
  const after=(await readProjectInput(await receipt.output!.bytes())).document;
  assert.equal(after.order.length,9);
  const [createdCopy,preview]=reportRows(receipt.report.results),[frame]=reportRows(preview.frames);
  assert(isRecord(frame.watch)&&isRecord(frame.watch.fourth)&&isRecord(createdCopy.mapping));
  assert.equal(frame.watch.fourth.text,"登记 4 件");
  assert.equal(expectObject(after.objects.fourth,"shape").label,"登记 {param.step} 件");
  assert.equal(after.objects.fourth.interaction!.aliases!.output.id,createdCopy.mapping[linked.mapping.result]);
  assert.deepEqual(readFileSync(path),input);
});

test("runtime example runs on the native disk bridge and Python CLI with identical read-only outcomes",async t=>{
  const folder=mkdtempSync(join(tmpdir(),"mg-runtime-"));
  t.after(()=>rmSync(folder,{recursive:true,force:true}));
  const path=join(folder,"计数.mgcanvas"),ops=join(examples,"runtime-ops.json"),testFile=join(examples,"runtime-replay.json");
  const execute=(...args:string[])=>run("mgcanvas.py","--repo",join(examples,"../../.."),...args);
  const invoke=(...args:string[])=>{
    const result=execute(...args);
    assert.equal(result.status,0,result.stderr);return JSON.parse(result.stdout);
  };
  assert.equal(invoke("tools").replay,true);
  assert.ok(invoke("tools","--script","app").script["app.replay"]);
  const created=invoke("new",path,"--ops",ops,"--check");
  assert.equal(created.scriptTrials[0].frames[0].state.count,1);
  const input=readFileSync(path);
  const replay=invoke("replay",path,"--rev",created.revision,"--ops",testFile);
  assert.equal(replay.changed,false);assert.equal(replay.trialCount,1);assert.equal(replay.revision,created.revision);
  const [trial]=replay.scriptTrials;
  assert.equal(trial.plannedWrites,1);assert.equal(trial.writes,0);assert.equal(trial.frames[3].watch.record.text,"未提交");
  const directory=await runDiskTool("tools",{},new Uint8Array());
  assert(isRecord(directory.report.scriptCommands));
  assert.ok(directory.report.scriptCommands["app.replay"]);
  const native=await runDiskTool("apply",{arguments:{operationId:"test",baseRevision:created.revision,
    operations:JSON.parse(readFileSync(testFile,"utf8"))}},input);
  assert.equal(native.output,undefined);assert.equal(native.report.changed,false);
  const [nativeTrial]=reportRows(native.report.results);
  assert.deepEqual(nativeTrial.frames,trial.frames);
  assert.equal(nativeTrial.plannedWrites,trial.plannedWrites);
  const checks=join(folder,"checks.json");
  const operations=JSON.parse(readFileSync(testFile,"utf8"));
  delete operations[0].watch;operations[0].checksOnly=true;
  writeFileSync(checks,JSON.stringify(operations));
  const compact=invoke("replay",path,"--ops",checks);
  assert.deepEqual(compact.scriptTrials,[{id:"counter",added:0,updated:0,removed:0,writes:0,checkedSteps:5,plannedWrites:1}]);
  const result=await runDiskTool("apply",{arguments:{operationId:"checks",baseRevision:created.revision,operations}},input);
  const [checked]=reportRows(result.report.results);
  assert.equal(result.output,undefined);assert.equal(checked.checkedSteps,5);
  assert.ok(!("frames" in checked));
  assert.match(execute("replay",path,"--rev","old","--ops",testFile).stderr,/STALE/);
  assert.match(execute("replay",path,"--ops",ops).stderr,/previewScript/);
  assert.equal(invoke("verify",path).revision,created.revision);
  assert.deepEqual(readFileSync(path),input);
});

test("the interactive skill example reopens with all bindings, reports simulated writes and discovers only the requested commands",async t=>{
  const folder=mkdtempSync(join(tmpdir(),"mg-linked-"));
  t.after(()=>rmSync(folder,{recursive:true,force:true}));
  const path=join(folder,"验收.mgcanvas");
  const invoke=(...args:string[])=>{
    const result=run("mgcanvas.py","--repo",join(examples,"../../.."),...args);
    assert.equal(result.status,0,result.stderr);return JSON.parse(result.stdout);
  };
  const help=invoke("tools","--script","task");
  assert.ok(help.script["task.complete"]&&help.script["task.create"]&&!help.script["shape.create"]);
  const created=invoke("new",path,"--ops",join(examples,"interactive-ops.json"),"--check");
  assert.deepEqual(created.interactions,{controls:7,scripts:1,links:12});
  assert.equal(created.scriptTrials[0].added,3);assert.equal(created.audit.total,0);
  const doc=(await readProjectInput(readFileSync(path))).document;
  assert.equal(doc.objects.report.interaction?.links?.length,12);
  assert.equal(doc.objects.sign.interaction?.retain,"reuse");
  assert.equal(doc.order.length,10);
  const found=invoke("inspect",path,"--kind","interaction","--query","签收","--rev",created.revision);
  assert.deepEqual(found.entries.map((r:{id:string})=>r.id),["sign"]);
  const trial=join(folder,"preview.json");
  writeFileSync(trial,JSON.stringify([{op:"previewScript",id:"sign"}]));
  const before=readFileSync(path);
  const result=invoke("apply",path,"--rev",created.revision,"--ops",trial);
  assert.equal(result.changed,false);assert.equal(result.results[0].applied,false);
  assert.deepEqual(readFileSync(path),before);
});

test("checked creation expands CSV/TSV once, preserves literal text, and rejects ambiguous or ragged input",async t=>{
  const folder=mkdtempSync(join(tmpdir(),"mg-tablefile-"));
  t.after(()=>rmSync(folder,{recursive:true,force:true}));
  const path=join(folder,"table.mgcanvas"),batch=join(folder,"ops.json"),csv=join(folder,"report.csv"),tsv=join(folder,"report.tsv");
  const table={op:"tableFile",id:"report",x:0,y:0,width:500,path:csv};
  const tool=(...args:string[])=>run("mgcanvas.py","--repo",join(examples,"../../.."),...args);
  const create=()=>tool("new",path,"--ops",batch,"--check");
  writeFileSync(csv,'\uFEFF编号,说明\r\n001,"第一,行\n第二行"');
  writeFileSync(tsv,"=1+1\t001");
  writeFileSync(batch,JSON.stringify([table,{...table,id:"second",x:600,path:tsv}]));
  const result=create();assert.equal(result.status,0,result.stderr);
  const checked=JSON.parse(result.stdout);
  assert.equal(checked.checkedCells,6);assert.equal(checked.verified,true);
  assert.equal(checked.audit.total,0);assert.ok(!result.stdout.includes("第二行"));
  const doc=(await readProjectInput(readFileSync(path))).document;
  for(const [id,expected] of [["report",[["编号","说明"],["001","第一,行\n第二行"]]],["second",[["=1+1","001"]]]] as const){
    const item=doc.objects[id];assert.ok(item.kind==="table");
    assert.deepEqual(item.cells.map(row=>row.map(c=>c.text)),expected);
  }
  const meta=JSON.parse(tool("tools","--op","tableFile").stdout);
  assert.ok(meta.details.required.includes("path")&&!meta.operations.tableFile.includes("cells"));
  const output=join(folder,"bad.mgcanvas");
  writeFileSync(csv,"a,b\nc");
  for(const op of [table,{...table,cells:[["x"]]},{...table,path:batch}]){
    writeFileSync(batch,JSON.stringify([op]));
    const failure=tool("new",output,"--ops",batch,"--check");
    assert.notEqual(failure.status,0);assert.match(failure.stderr,/operations\[0\].tableFile/);assert.equal(existsSync(output),false);
  }
});

test("live review refuses new collisions, different cells and partial audits even when totals drop",()=>{
  const check=runPython("-c",`
import runpy,sys
safe=runpy.run_path(sys.argv[1])["safe_improvement"]
def report(*issues):
    return dict(issues=issues,total=len(issues),truncated=False,incomplete=False)
collision=dict(code="OVERLAP",ids=["a","b"])
overflow=dict(code="TEXT_OVERFLOW",ids=["t"],cell=dict(row=1,col=0))
before=report(collision,overflow)
assert safe(before,report(dict(code="OVERLAP",ids=["b","a"])))
assert not safe(before,report(dict(code="OVERLAP",ids=["a","c"])))
assert not safe(before,report(dict(overflow,cell=dict(row=2,col=0))))
assert not safe(before,before)
assert not safe(before,dict(report(),truncated=True))
assert not safe(dict(before,incomplete=True),report())
`,join(examples,"review-live.py"));
  assert.equal(check.status,0,check.stderr);
});

function run(script: string, ...args: string[]) {
  return runPython(join(examples, script), ...args);
}

test("the skill packs Web sources, lists relative dependencies and wires the portable two-way example",async t=>{
  const folder=mkdtempSync(join(tmpdir(),"mg-web-skill-"));
  t.after(()=>rmSync(folder,{recursive:true,force:true}));
  const tool=(...args:string[])=>{
    const result=run("mgcanvas.py","--repo",join(examples,"../../.."),...args);
    assert.equal(result.status,0,result.stderr);return result.stdout;
  };
  const site=join(examples,"web-site"),page=join(site,"guide/index.html");
  for(const [kind,args] of [
    ["url",["--url","https://example.org/"]],
    ["html",["--html",page]],
    ["project",["--project",site,"--entry","guide/index.html"]]
  ] as const){
    const path=join(folder,kind+".mgcanvas");
    const result=run("web-component.py",...args,"--out",path);
    assert.equal(result.status,0,result.stderr);
    const {document,assets}=await readProjectInput(readFileSync(path));
    const web=document.objects.page;
    assert.ok(web.kind==="attachment"&&web.web?.kind===kind);
    assert.equal(assets.length,kind==="project"?4:1);
    assert.notEqual(run("web-component.py",...args,"--out",path).status,0);
    if(kind!=="project")continue;
    assert.match(tool("read",path,"--ids"),/guide\/index\.html · 4 个文件 \[page\]/);
    const refs=tool("read",path,"--assets");
    assert.match(refs,/Web 入口 guide\/index\.html/);
    assert.match(refs,/Web 资源 route\/index\.html/);
    assert.doesNotMatch(refs,/无对象引用/);
    const {revision}=JSON.parse(tool("verify",path));
    const report=JSON.parse(tool("apply",path,"--rev",revision,"--ops",join(examples,"web-events.json")));
    assert.equal(report.results.at(-1).webActions,1);
    const saved=(await readProjectInput(readFileSync(path))).document;
    const example=(await readProjectInput(readFileSync(join(examples,"web-events.mgcanvas")))).document;
    assert.deepEqual(saved.automation,example.automation);
    assert.equal(saved.automation?.nodes?.page.program?.event,"web");
    assert.equal(saved.automation?.nodes?.add.program?.refs?.Web01,"page");
    assert.equal(saved.scriptObjects?.ids.page,"Web01");
  }
  for(const args of [["--url","file:///private"],["--url","https://user:pass@example.org/"],
    ["--project",site],["--project",site,"--entry","../guide/index.html"]]){
    const out=join(folder,"invalid.mgcanvas");
    assert.notEqual(run("web-component.py",...args,"--out",out).status,0);
    assert(!existsSync(out));
  }
});

test("the portable skill resolves its own examples and references without a repository", () => {
  const root = new URL("../skills/mg-canvas-diagrams/", import.meta.url);
  const pages = new Set([new URL("SKILL.md", root).href]);
  for (const page of pages) {
    const source = readFileSync(new URL(page), "utf8");
    marked.walkTokens(marked.lexer(source), token => {
      if ((token.type !== "link" && token.type !== "image") || /^https?:/.test(token.href)) return;
      const link = new URL(token.href, page);
      link.hash = "";
      assert.ok(link.href.startsWith(root.href) && existsSync(link), page + " → " + token.href);
      if (link.pathname.endsWith(".md")) pages.add(link.href);
    });
  }
});

test("the linked plan keeps ordinary notes, labels and stable calendar keys separate through rescheduling", t => {
  const folder = mkdtempSync(join(tmpdir(), "mg-skill-schedule-"));
  t.after(() => rmSync(folder, {recursive: true, force: true}));
  const file = join(folder, "书市.mgcanvas");
  const cli = (...args: string[]) => {
    const result = run("mgcanvas.py", "--repo", join(examples, "../../.."), ...args);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  const calendar = (...args: string[]) => cli("read", file, "--calendar", "month", ...args);
  const created = cli("new", file, "--ops", join(examples, "linked-plan.json"), "--check");
  assert.ok(created.verified && !created.audit.incomplete);
  const linked = cli("inspect", file, "--kind", "taskLink", "--rev", created.revision);
  const links = reportRows(linked.entries);
  assert.deepEqual(links.map(row => row.host).sort(), ["calendar", "gantt", "mindmap", "shape"]);
  const first = calendar("--month", "2026-12", "--limit", "1");
  assert.equal(first.total, 2);
  assert.equal(first.nextOffset, 1);
  const day = first.days[0], task = day.tasks[0];
  assert.ok(task.linkId && task.key);
  assert.ok(links.every(row => row.linkId === task.linkId && row.progress === 60));
  assert.equal(calendar("--offset", "1").days[1].entries, "复盘书市");
  assert.equal(calendar("--month", "2026-11").total, 0);
  for (const flags of [["--month", "2026-12"], ["--calendar", "plan"], ["--calendar", "month", "--month", "2026-13"]])
    assert.notEqual(run("mgcanvas.py", "read", file, ...flags).status, 0);

  const guide = readFileSync(join(examples, "../references/gantt.md"), "utf8");
  const steps = [...guide.matchAll(/```json\r?\n([\s\S]+?)```/g)].map(m => JSON.parse(m[1]));
  const apply = (operations: unknown[], rev: string) => {
    const ops = join(folder, "ops.json");
    writeFileSync(ops, JSON.stringify(operations));
    return cli("apply", file, "--rev", rev, "--ops", ops);
  };
  const moved = apply(steps[0], linked.revision);
  const trial = apply(steps[1], moved.revision);
  assert.equal(trial.changed, false);
  assert.equal(trial.revision, moved.revision);
  assert.equal(trial.results[0].count, 2);
  const saved = apply(steps[2], trial.revision);
  assert.equal(cli("verify", file).revision, saved.revision);
  const rows = reportRows(cli("inspect", file, "--kind", "ganttTask").entries);
  assert.deepEqual(rows.map(row => row.date), ["2026-12-12", "2026-12-17", "2026-12-18"]);
  assert.equal(rows[2].endDate, "2026-12-20");
  assert.ok(reportRows(cli("inspect", file, "--kind", "taskLink").entries).every(row =>
    row.linkId === task.linkId && row.date === "2026-12-12" && row.endDate === "2026-12-16"));
  const days = calendar().days;
  assert.deepEqual(days[0], {date:"2026-12-10", entries:"✓ 🔵 核对名单", holiday:"筹备会", tasks:[]});
  assert.deepEqual(days[1].tasks, [{...task, endDate:"2026-12-16"}]);
  assert.equal(days[3].entries, "复盘书市");
});

test("raw create and asset lookup preserve pure pictures in a tier list",async t=>{
  const folder=mkdtempSync(join(tmpdir(),"mg-skill-tier-"));
  t.after(()=>rmSync(folder,{recursive:true,force:true}));
  const seed=readFileSync(join(examples,"field-note.mgcanvas"));
  const card=newCard("tier",{x:500,y:0});
  const media=[{path:"photo",name:"动线.svg",assetId:"route",width:288,height:68}];
  const ranking={tiers:[{name:"夯",color:"#ff8177",items:[{text:"",image:"photo",size:120}]}],pool:[]};
  const value={...card,id:"ranking",content:{...card.content,media,ranking}};
  const {output}=await runDiskTool("apply",{arguments:{operationId:"tier",baseRevision:"rev",operations:[{op:"create",value}]}},seed);
  const file=join(folder,"榜单.mgcanvas"),bytes=await output!.bytes();
  writeFileSync(file,bytes);
  const listing=run("mgcanvas.py","read",file,"--assets");
  assert.equal(listing.status,0,listing.stderr);
  assert.match(listing.stdout,/route .*ranking · 榜单 photo/);
  const saved=(await readProjectInput(bytes)).document.objects.ranking;
  assert(saved.kind==="shape");
  assert.deepEqual(saved.content?.ranking,ranking);
});

test("asset lookup finds Markdown media in all formats and in unplaced project components", async t => {
  const folder = mkdtempSync(join(tmpdir(), "mg-skill-markdown-"));
  t.after(() => rmSync(folder, {recursive: true, force: true}));
  const seed = readFileSync(join(examples, "field-note.mgcanvas"));
  const {document, assets} = await readProjectInput(seed), vault = new AssetVault(assets);
  const archive = await (await encodeProjectArchive(document, vault)).bytes();
  const file = join(folder, "note.mgcanvas");
  const read = (...args: string[]) => {
    const result = run("mgcanvas.py", "read", file, ...args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  for (const content of [archive, seed, encodeProject(document, vault, undefined, "legacy")]) {
    writeFileSync(file, content);
    const listing = read("--assets");
    assert.match(listing, /route .*directions .*图\/动线.svg/);
    assert.match(listing, /guide-text .*directions .*路线.txt/);
    assert.doesNotMatch(listing, /无对象引用|签到台/);
  }
  const out = join(folder, "路线.txt");
  read("--asset", "guide-text", "--out", out);
  assert.equal(readFileSync(out, "utf8"), "入口 → 签到台 → 主会场\n");
  const {output} = await runDiskTool("apply", {arguments: {operationId:"keep", baseRevision:"rev", operations:[
    {op:"defineComponent", id:"directions", name:"入场说明", generic:true},
    {op:"remove", id:"directions"},
  ]}}, archive);
  const copy = await output!.bytes();
  assert.equal((await readProjectInput(copy)).document.order.length, 0);
  writeFileSync(file, copy);
  const listing = read("--assets");
  assert.match(listing, /route .*组件 入场说明/);
  assert.match(listing, /guide-text .*组件 入场说明/);
});

test("the lightweight outline includes owners and partial progress from interaction work fields", t => {
  const folder = mkdtempSync(join(tmpdir(), "mg-skill-work-"));
  t.after(() => rmSync(folder, {recursive: true, force: true}));
  const file = join(folder, "work.mgcanvas");
  const seed = {format:"mg-canvas.project", version:3, id:"test", objects:[
    {id:"plan", kind:"mindmap", origin:{x:0,y:0}, topics:[
      {id:"root", text:"书市"},
      {id:"send", parentId:"root", text:"寄出邀请", work:{owner:"程欢",stage:"active",progress:35}},
    ]},
  ]};
  const {document} = decodeProject(JSON.stringify(seed));
  assert.equal(document.schemaVersion, 9);
  writeFileSync(file, JSON.stringify(seed));
  const result = run("mgcanvas.py", "read", file, "--map", "plan", "--tasks");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /程欢 · 35% · 寄出邀请/);
});

test("the skill creates an editable review board and queries effective branch status via the source CLI", t => {
  const folder = mkdtempSync(join(tmpdir(), "mg-skill-review-"));
  t.after(() => rmSync(folder, {recursive: true, force: true}));
  const file = join(folder, "review.mgcanvas"), ops = join(examples,"review-ops.json");
  const invoke = (...args:string[]) => {
    const result=run("mgcanvas.py","--repo",join(examples,"../../.."),...args);
    assert.equal(result.status,0,result.stderr);
    return JSON.parse(result.stdout);
  };
  assert.equal(invoke("tools","--op","card").details.example.kind,"sticky");
  const created=invoke("new",file,"--ops",ops);
  const outline=run("mgcanvas.py","read",file,"--map","review","--tasks","--depth","1");
  assert.equal(outline.status,0,outline.stderr);
  assert.match(outline.stdout,/\[x\] 功能验收/);
  assert.match(outline.stdout,/\[ \] 更新手册/);
  assert.doesNotMatch(outline.stdout,/重开工程/);
  const status=invoke("inspect",file,"--kind","topic","--query","验收","--rev",created.revision);
  assert.deepEqual(reportRows(status.entries).map(({topicId,completed})=>[topicId,completed]),[["qa",true]]);
  assert.equal(invoke("inspect",file,"--id","link").objects[0].object.strokeWidth,0);
  const edit=join(folder,"edit.json");
  writeFileSync(edit,JSON.stringify([{op:"setTopicCompletion",id:"review",topicId:"qa",completed:false}]));
  const reopened=invoke("apply",file,"--rev",status.revision,"--ops",edit);
  assert.equal(invoke("verify",file).revision,reopened.revision);
  assert.ok(reportRows(invoke("inspect",file,"--kind","topic").entries).every(row=>!row.completed));
  const invalid=join(folder,"invalid.mgcanvas");
  assert.notEqual(run("mgcanvas.py","--repo",join(examples,"../../.."),"new",invalid,"--ops",edit).status,0);
  assert.ok(!existsSync(invalid));
});

test("the source CLI creates and verifies a Gantt plan and reads dependency IDs and progress",t=>{
  const folder=mkdtempSync(join(tmpdir(),"mg-skill-gantt-"));
  t.after(()=>rmSync(folder,{recursive:true,force:true}));
  const file=join(folder,"gantt.mgcanvas"),ops=join(folder,"ops.json");
  const invoke=(...args:string[])=>{
    const result=run("mgcanvas.py","--repo",join(examples,"../../.."),...args);
    assert.equal(result.status,0,result.stderr);return result.stdout;
  };
  const task={owner:"陈夏",progress:40,predecessors:["brief"]};
  writeFileSync(ops,JSON.stringify([{op:"mindmap",id:"plan",rootId:"root",x:0,y:0,markdown:"# 设计"},
    ...["brief","poster"].map(newId=>({op:"addTopic",id:"plan",topicId:"root",newId,relation:"child",text:newId})),
    {op:"topic",id:"plan",topicId:"poster",fields:{date:"2027-01-02",endDate:"2027-01-08",task}}]));
  const initial=JSON.parse(invoke("new",file,"--ops",ops));
  assert.match(invoke("read",file,"--map","plan","--tasks","--ids"),/2027-01-02 至 2027-01-08 · 陈夏 · 40% · 前置 brief · poster/);
  assert.deepEqual(JSON.parse(invoke("inspect",file,"--kind","topic","--query","poster")).entries[0].task,task);
  assert.equal(JSON.parse(invoke("verify",file)).revision,initial.revision);
});

test("desktop disk tools expose the same card and completion operations and reopen the skill example",async()=>{
  const operations=JSON.parse(readFileSync(join(examples,"review-ops.json"),"utf8"));
  const {report}=await runDiskTool("tools",{},new Uint8Array());
  assert(isRecord(report.operations)&&isRecord(report.operationDetails));
  for(const op of ["card","setTopicCompletion"])assert.ok(Object.hasOwn(report.operations,op)&&Object.hasOwn(report.operationDetails,op));
  const fresh=await runDiskTool("new",{},new Uint8Array());
  const {output}=await runDiskTool("apply",{arguments:{baseRevision:"test",operationId:"review",operations}},await fresh.output!.bytes());
  const bytes=await output!.bytes();
  const {document}=await readProjectInput(bytes);
  const {link,metric}=document.objects;
  assert.ok(link.kind==="shape"&&link.content?.kind==="sticky"&&link.fill==="transparent"&&link.strokeWidth===0);
  assert.ok(metric.kind==="shape"&&metric.content?.kind==="markdown"&&metric.label.includes("\\frac"));
  const state=await runDiskTool("read",{arguments:{detail:"context",kind:"topic",query:"验收"}},bytes);
  assert.equal((state.report.entries as {completed:boolean}[])[0].completed,true);
});

test("the portable skill prefers its own CLI unless only the desktop CLI supports native regions", t => {
  const folder = mkdtempSync(join(tmpdir(), "mg-skill-cli-"));
  t.after(() => rmSync(folder, {recursive: true, force: true}));
  const check = `
import sys
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, sys.argv[1])
import mgcanvas

root = Path(sys.argv[2])
bundled = root / "bin" / "mgcanvas.exe"
bundled.parent.mkdir()
bundled.touch()
desktop = root / "desktop" / "mgcanvas.exe"
with patch.object(mgcanvas, "HERE", root / "examples"), \\
        patch.object(mgcanvas, "supports_files", return_value=True), \\
        patch.object(mgcanvas, "desktop_cli_candidates", side_effect=lambda: iter([str(desktop)])):
    with patch.object(mgcanvas, "png_usage", return_value="mgcanvas png --file PATH"):
        assert Path(mgcanvas.installed_cli()) == bundled
    with patch.object(mgcanvas, "png_usage", side_effect=lambda path: "mgcanvas png --region X,Y,W,H" if Path(path) == desktop else ""):
        assert Path(mgcanvas.installed_cli()) == desktop
    assert mgcanvas.preferred_source() is None
    config = root / "local-repo.txt"
    config.write_text(".", encoding="utf-8")
    try:
        mgcanvas.preferred_source()
        raise AssertionError("unexpected cwd-based source")
    except ValueError:
        pass
    repo = Path(sys.argv[1]).resolve().parents[2]
    config.write_text(str(repo), encoding="utf-8-sig")
    assert Path(mgcanvas.preferred_source()) == repo
`;
  const result = runPython("-c", check, examples, folder);
  assert.equal(result.status, 0, result.stderr);
});

test("skill verification checks both CLI builds and reports a desktop rejection", t => {
  const folder = mkdtempSync(join(tmpdir(), "mg-skill-verify-"));
  t.after(() => rmSync(folder, {recursive: true, force: true}));
  const check = `
import io
import json
import sys
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from subprocess import CompletedProcess
from unittest.mock import patch

sys.path.insert(0, sys.argv[1])
import mgcanvas

root = Path(sys.argv[2])
bundled = root / "bin" / "mgcanvas.exe"
bundled.parent.mkdir()
bundled.touch()
desktop = root / "installed" / "mgcanvas.exe"
board = root / "notes.mgcanvas"
verified_by = []

def child(command, **options):
    assert command[1:] == ["verify", "--file", str(board)]
    cli = Path(command[0])
    verified_by.append(cli)
    incompatible = cli == desktop and not desktop_supports_notes
    report = ({"ok": False, "code": "INVALID", "message": "objects.issue-01: invalid shape geometry or style"}
              if incompatible else {"ok": True, "verified": True})
    return CompletedProcess(command, 2 if incompatible else 0, json.dumps(report).encode())

def verify(*flags):
    verified_by.clear()
    output, errors = io.StringIO(), io.StringIO()
    with patch.object(sys, "argv", ["mgcanvas.py", *flags, "verify", str(board)]), \\
            redirect_stdout(output), redirect_stderr(errors):
        try:
            code = mgcanvas.main()
        except SystemExit as error:
            code = error.code
    return code, json.loads(errors.getvalue() if code else output.getvalue())

with patch.dict(mgcanvas.os.environ, {}, clear=True), \\
        patch.object(mgcanvas, "HERE", root / "examples"), \\
        patch.object(mgcanvas, "supports_files", return_value=True), \\
        patch.object(mgcanvas, "png_usage", return_value="mgcanvas png --region X,Y,W,H"), \\
        patch.object(mgcanvas, "desktop_cli_candidates", side_effect=lambda: iter([str(desktop)])), \\
        patch.object(mgcanvas.subprocess, "run", side_effect=child):
    desktop_supports_notes = False
    code, failure = verify()
    assert code == 2 and failure["code"] == "INVALID"
    assert failure["validator"] == failure["desktopCli"] == str(desktop)
    assert failure["verifiedBy"] == str(bundled) and failure["desktopCompatible"] is False
    assert verified_by == [bundled, desktop]
    code, explicit = verify("--cli", str(bundled))
    assert code == 0 and explicit["desktopCli"] is None
    assert verified_by == [bundled]

    desktop_supports_notes = True
    code, report = verify()
    assert code == 0 and report["verified"]
    assert report["validator"] == str(bundled) and report["desktopCli"] == str(desktop)
    assert verified_by == [bundled, desktop]

    with patch.object(mgcanvas, "installed_cli", return_value=str(desktop)):
        code, report = verify()
        assert code == 0 and report["desktopCli"] == str(desktop)
        assert verified_by == [desktop]
`;
  const result = runPython("-c", check, examples, folder);
  assert.equal(result.status, 0, result.stderr);
});

test("skill uses native path batches and falls back to one bounded Base64 batch", t => {
  const folder=mkdtempSync(join(tmpdir(),"mg-skill-local-image-"));
  t.after(()=>rmSync(folder,{recursive:true,force:true}));
  const check=`
import base64
from pathlib import Path
import sys
from unittest.mock import patch

sys.path.insert(0, sys.argv[1])
import mgcanvas

path = Path(sys.argv[2]) / "图片.png"
op = {"op":"addImageFile", "path":str(path), "assetId":"image", "value":{"id":"photo"}}
order = {"op":"order", "ids":["photo"]}
batch = {"baseRevision":"rev", "operationId":"op", "operations":[op, order]}
with patch.object(mgcanvas, "operation_catalog", return_value={"addImageFile":mgcanvas.FILE_IMAGE_FIELDS}):
    assert mgcanvas.image_batch(["new-cli"], True, batch) == (batch, "path")

path.write_bytes(b"original image bytes")
with patch.object(mgcanvas, "operation_catalog", return_value={"addImage":[]}):
    translated, mode = mgcanvas.image_batch(["old-cli"], True, batch)
    command = translated["operations"][0]
    assert mode == "base64" and command["op"] == "addImage" and "path" not in command
    assert base64.b64decode(command["base64"]) == path.read_bytes()
    assert translated["operations"][1] == order and batch["operations"][0] == op
    assert translated["baseRevision"] == "rev" and translated["operationId"] == "op"
    path.write_bytes(b"x" * 450000)
    try:
        mgcanvas.image_batch(["old-cli"], True, {**batch, "operations":[op, op, order]})
        raise AssertionError("oversized legacy batch accepted")
    except ValueError as error:
        assert "1 MiB" in str(error)

with patch.object(mgcanvas, "invoke", return_value={"usage":["mgcanvas png --region X,Y,W,H"]}), \\
        patch.object(mgcanvas, "find_spec", return_value=None):
    assert mgcanvas.region_mode("new-cli") == "native"
with patch.object(mgcanvas, "invoke", return_value={"usage":["mgcanvas png --file PATH"]}), \\
        patch.object(mgcanvas, "find_spec", return_value=object()):
    assert mgcanvas.region_mode("old-cli") == "crop"
`;
  const result=runPython("-c",check,examples,folder);
  assert.equal(result.status,0,result.stderr);
});

test("skill searches element notes with editable IDs and keeps multiline text across project encodings", async t => {
  const folder = mkdtempSync(join(tmpdir(), "mg-skill-notes-"));
  t.after(() => rmSync(folder, {recursive: true, force: true}));
  for (const [format, bytes] of Object.entries(await boardFiles())) {
    const path = join(folder, format + ".mgcanvas");
    writeFileSync(path, bytes);
    const notes = (...args: string[]) => {
      const result = run("mgcanvas.py", "read", path, "--notes", ...args);
      assert.equal(result.status, 0, result.stderr);
      return result.stdout.replaceAll("\r\n", "\n");
    };
    const preview = notes("--query", "验收凭据");
    assert.match(preview, /门禁上线计划 \[release-map\] \/ 试点联调 \[pilot\].*…/);
    assert.doesNotMatch(preview, /签字后的联调记录|\[notify/);
    assert.match(notes("--query", "PILOT", "--full"), /\n\n    验收凭据：签字后的联调记录。\n/);
    assert.match(notes("--limit", "1"), /连线 \[notify-link\].*\n\n… 续读 --offset 1/);
    assert.match(notes("--offset", "2"), /^- 归档门禁验收结果 \[notify\] · 把回归记录附在归档单中。\n$/);
  }
});

test("skill reads the directory, a single branch and referenced media across archive and both JSON encodings", async t => {
  const folder = mkdtempSync(join(tmpdir(), "mg-skill-"));
  t.after(() => rmSync(folder, {recursive: true, force: true}));
  for (const [format, bytes] of Object.entries(await boardFiles())) {
    const path = join(folder, format + ".mgcanvas");
    writeFileSync(path, bytes);
    const read = (...args: string[]) => {
      const result = run("read-board.py", path, ...args);
      assert.equal(result.status, 0, result.stderr);
      return result.stdout.replaceAll("\r\n", "\n");
    };
    assert.match(read(), /门禁上线计划 · 上线排期 \/ 验收分工/);
    assert.equal(read("--map", "门禁上线计划"), "# 门禁上线计划\n\n- 上线排期\n- 验收分工\n");
    assert.equal(read("--map", "release-map", "--branch", "上线排期"), "# 上线排期\n\n- 本地部署\n- 试点联调\n- 正式上线\n");
    const selection = ["--map", "release-map", "--branch", "schedule", "--ids"];
    const tasks = read(...selection, "--tasks", "--limit", "2");
    assert.match(tasks, /^# \[ \] 上线排期 \[schedule\]/);
    assert.match(tasks, /- \[x\] 2026-12-01 · 本地部署 \[prep\]/);
    assert.match(read(...selection, "--tasks", "--offset", "2"), /^- \[ \] 2026-12-04 至 2026-12-06 · 试点联调 \[pilot\]/);
    assert.match(read(...selection, "--limit", "2"), /\[prep\]\n\n… 续读 --offset 2/);
    assert.equal(read(...selection, "--offset", "2"), "- 试点联调 [pilot]\n- 正式上线 [launch]\n");
    const inventory = read("--assets");
    assert.match(inventory, /asset:file · application\/octet-stream · 4 B · file 巡检记录.bin/);
    assert.match(inventory, /asset:photo · image\/png · 8×5 · notify 归档门禁验收结果, photo/);
    assert(!inventory.includes(png));
    const extracted = join(folder, format + ".bin");
    read("--asset", "asset:file", "--out", extracted);
    assert.deepEqual(readFileSync(extracted), attachment);

    const copy = join(folder, format + "-copy.mgcanvas");
    const append = () => run("append-map-copy.py", "--source", path, "--out", copy, "--id", "new-map", "--x", "800", "--y", "100");
    const result = append();
    assert.equal(result.status, 0, result.stderr);
    const saved = readFileSync(copy);
    const source = await readProjectInput(bytes);
    const reopened = await readProjectInput(saved);
    assert.equal(reopened.encoding, source.encoding);
    assert.equal(reopened.title, source.title);
    assert.deepEqual(reopened.assets, source.assets);
    assert.deepEqual(reopened.document.order, [...source.document.order, "new-map"]);
    for (const id of source.document.order) assert.deepEqual(reopened.document.objects[id], source.document.objects[id]);
    assert.equal(reopened.document.objects["new-map"].kind, "mindmap");
    assert.notEqual(append().status, 0);
    assert.deepEqual(readFileSync(copy), saved);
    assert.deepEqual(readFileSync(path), bytes);
  }
});

test("an outline and a targeted extraction do not open unrelated ZIP resources", async t => {
  const folder = mkdtempSync(join(tmpdir(), "mg-skill-crc-"));
  t.after(() => rmSync(folder, {recursive: true, force: true}));
  const {archive} = await boardFiles();
  const nameLength = archive.readUInt16LE(26);
  const filename = archive.toString("utf8", 30, 30 + nameLength);
  const corruptId = decodeURIComponent(filename.slice("assets/".length, -".bin".length));
  const goodId = corruptId === "asset:photo" ? "asset:file" : "asset:photo";
  archive[30 + nameLength + archive.readUInt16LE(28)] ^= 1;
  const outline = await runDiskTool("read", {arguments:{map:"release-map", branch:"schedule"}}, archive);
  assert.match(JSON.stringify(outline.report), /试点联调/);
  await assert.rejects(runDiskTool("verify", {}, archive));
  const path = join(folder, "corrupt.mgcanvas");
  writeFileSync(path, archive);
  assert.equal(run("read-board.py", path, "--map", "release-map").status, 0);
  assert.match(run("read-board.py", path, "--notes").stdout, /试点联调 \[pilot\]/);
  assert.equal(run("read-board.py", path, "--assets").status, 0);
  const out = join(folder, "good.bin");
  assert.equal(run("read-board.py", path, "--asset", goodId, "--out", out).status, 0);
  assert.deepEqual(readFileSync(out), goodId === "asset:file" ? attachment : Buffer.from(png, "base64"));
  const bad = join(folder, "bad.bin");
  assert.notEqual(run("read-board.py", path, "--asset", corruptId, "--out", bad).status, 0);
  assert(!existsSync(bad));
  const copy = join(folder, "copy.mgcanvas");
  assert.notEqual(run("append-map-copy.py", "--source", path, "--out", copy, "--x", "0", "--y", "0").status, 0);
  assert(!existsSync(copy));
});

test("the packaged file engine reopens edits with the original image and attachment in every encoding", async () => {
  const formats = await boardFiles();
  for (const bytes of Object.values(formats)) {
    const before = await readProjectInput(bytes);
    const {output} = await runDiskTool("apply", {arguments:{
      operationId:"file-test",baseRevision:"test",operations:[{op:"topic",id:"release-map",topicId:"prep",fields:{text:"完成部署"}}],
    }}, bytes);
    assert.ok(output);
    const saved = await readProjectInput(output);
    assert.deepEqual(saved.assets, before.assets);
    assert.equal(saved.encoding, before.encoding);
    const full = await runDiskTool("read",{arguments:{detail:"full",ids:["notify-link"]}},await output.bytes());
    assert.deepEqual(full.report,{objects:[{id:"notify-link",object:before.document.objects["notify-link"]}]});
  }
});

test("disk verification identifies element note requirements and malformed fields by object ID", async () => {
  const {archive,editable}=await boardFiles();
  const {report}=await runDiskTool("verify",{},archive);
  assert.deepEqual((report.requirements as {features:unknown}).features,[{
    feature:"elementNotes",count:3,paths:["objects.notify-link.note","objects.release-map.topics.pilot.note","objects.notify.note"],
  }]);
  const data=JSON.parse(editable.toString("utf8"));
  const row=data.objects.find((item:{id:string})=>item.id==="notify");
  Object.assign(row,{note:123,notePreview:"unknown"});
  await assert.rejects(runDiskTool("verify",{},Buffer.from(JSON.stringify(data))),error=>{
    assert.ok(error instanceof DocumentValidationError);
    assert.deepEqual(error.issues.slice(0,2).map(issue=>issue.path),["objects.notify.notePreview","objects.notify.note"]);
    return true;
  });
});

test("disk batches import local image bytes through the same atomic transaction", async () => {
  const {archive}=await boardFiles();
  const assetId="asset:local",id="local-image",image=Buffer.from(png,"base64");
  const operation={op:"addImageFile",assetId,path:"素材/截图.png",value:{id,kind:"image",assetId,at:{x:-20,y:0},width:80,height:50,rotation:0}};
  const options={arguments:{operationId:"local-image",baseRevision:"test",operations:[operation]}};
  const {output}=await runDiskTool("apply",options,archive,async index=>{
    assert.equal(index,0);
    return image;
  });
  assert.ok(output);
  const decoded=await readProjectInput(await output.bytes());
  assert.deepEqual(decoded.document.objects[id],operation.value);
  assert.deepEqual(Buffer.from(decoded.assets.find(asset=>asset.meta.id===assetId)!.bytes),image);
  await assert.rejects(runDiskTool("apply",options,archive),/addImageFile/);
  await assert.rejects(runDiskTool("apply",options,archive,async()=>new Uint8Array([0,1,2])),/图片|image/i);
});

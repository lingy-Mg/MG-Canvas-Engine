import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmdirSync, unlinkSync, readdirSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { AssetVault } from "../features/image-assets.ts";
import { commitBatch, executeBatch } from "../features/board-commands.ts";
import { arrangeCommands, arrangeSelection, matchesSize } from "../features/arrange.ts";
import { decodeProject, encodeProject } from "../platform/project.ts";
import {readProjectInput} from "../platform/project-archive.ts";
import {projectDownload,readProjectForOpen} from "../app/project-transfer.ts";
import { EditorSession } from "../session/editor.ts";
import { createLiveCommands } from "../platform/live-commands.ts";
import { layoutSelectedFlow } from "../features/flow-layout.ts";
import { getMap, moveTopic } from "../features/mindmap.ts";
import { SceneProjection } from "../scene/projector.ts";

const cli=fileURLToPath(new URL("../scripts/mgcanvas.mjs",import.meta.url));
const fixture=(name:string)=>readFileSync(new URL("../docs/fixtures/"+name+".mgcanvas",import.meta.url),"utf8");
const initial=fixture("Meeting-Room-Mobile-QA");
function run(args:string[],expected=0,input?:object) {
  const result=spawnSync(process.execPath,[cli,...args],{encoding:"utf8",input:input&&JSON.stringify(input),windowsHide:true});
  assert.equal(result.status,expected,result.stdout+result.stderr);
  assert.doesNotMatch(result.stdout,/[^\x00-\x7f]/,"JSON must survive native Windows pipeline decoding");
  return JSON.parse(result.stdout);
}
const update=(label:string)=>({op:"update",id:"flow-submit",fields:{label}});
const topic=(text:string)=>({op:"topic",id:"mind-booking",topicId:"topic-root",fields:{text}});
const batch=(revision:string,operations:unknown[],operationId="first")=>({baseRevision:revision,operationId,operations});
test("disk CLI refuses protected snapshots before reading the board or changing the file",t=>{
  const dir=temp(t),file=join(dir,"sealed.mgcanvas");
  const sealed=Buffer.from([137,77,71,67,69,13,10,26,1,1,1,0]);
  writeFileSync(file,sealed);
  for(const command of ["inspect","verify"]){
    const result=run([command,"--file",file],4);
    assert.equal(result.code,"FORBIDDEN");
    assert.equal(result.revision,undefined);
  }
  assert.deepEqual(readFileSync(file),sealed);
  assert.deepEqual(readdirSync(dir),["sealed.mgcanvas"]);
});
test("new --ops verifies serialized tables and original asset bytes before publishing a new board",async t=>{
  const dir=temp(t),file=join(dir,"checked.mgcanvas"),source=join(dir,"data.csv");
  const args=["new","--out",file,"--ops","-"];
  const table={op:"table",id:"report",width:420,x:0,y:0,cells:[["编号","复现"],["01","重试"]]};
  assert.equal(run(args,3,[table,table]).code,"CONFLICT");
  assert.deepEqual(readdirSync(dir),[]);
  writeFileSync(source,"编号,复现\n01,重试");
  const ops=[table,{op:"addAttachmentFile",assetId:"data",path:source,
    value:{kind:"attachment",id:"file",assetId:"data",name:"data.csv",width:320,height:200,at:{x:0,y:400}}}];
  for(const format of ["archive","legacy","editable"]){
    const created=run([...args,"--format",format],0,ops);
    assert.deepEqual([created.verified,created.checkedCells,created.objectCount,created.assetCount],[true,4,2,1]);
    assert.deepEqual(created.audit.counts,{SMALL_TEXT:1});
    assert.deepEqual(created.audit.issues[0].ids,["file"]);
    assert.equal(run(["verify","--file",file]).revision,created.revision);
    const saved=readFileSync(file);
    assert.deepEqual(readFileSync(join(dir,"checked.mgcanvas-history",created.backup)),saved);
    assert.deepEqual(Buffer.from((await readProjectInput(saved)).assets[0].bytes),readFileSync(source));
    assert.equal(run(args,3,[table]).code,"EXISTS");
    assert.deepEqual(readFileSync(file),saved);
    unlinkSync(file);
  }
});

test("disk audit is read-only, catches wrapped cells and checks revisions across repairs",t=>{
  const file=join(temp(t),"report.mgcanvas"),start=run(["new","--out",file]);
  const table={op:"table",id:"items",width:480,x:0,y:0,cells:[["编号","复现条件"],["TV","焦点"]],columnWeights:[1,3]};
  const edit={op:"cell",id:"items",row:1,col:1,text:"第一行\n第二行\n第三行"};
  const written=run(["apply","--file",file,"--batch","-"],0,batch(start.revision,[table,edit]));
  const args=["audit","--file",file,"--gap","0","--id","items","--zoom","1","--min-font-px","12"];
  const bytes=readFileSync(file);
  const review=run([...args,"--rev",written.revision]);
  assert.deepEqual(review.counts,{TEXT_OVERFLOW:1});
  assert.deepEqual(review.issues[0].cell,{row:1,col:1});
  assert.deepEqual(readFileSync(file),bytes);
  run(["apply","--file",file,"--batch","-"],0,batch(review.revision,[{op:"fitTableRows",id:"items"}]));
  assert.equal(run([...args,"--rev",written.revision],3).code,"STALE");
  assert.equal(run(args).total,0);
  assert.equal(run([...args,"--offset","-1"],2).code,"INVALID");
});

test("disk edits a standalone chart by local task ID, previews the cascade and keeps failed batches atomic",t=>{
  const file=join(temp(t),"schedule.mgcanvas"),apply=["apply","--file",file,"--batch","-"];
  writeFileSync(file,fixture("Canvas-Gantt"));
  const context=run(["context","--file",file,"--kind","ganttTask","--query","书架"]);
  assert.equal(context.entries[0].taskId,"shelves");
  const shift={op:"resolveGanttDependencies",id:"schedule"};
  const move={op:"ganttTask",id:"schedule",taskId:"shelves",fields:{date:"2026-12-21",endDate:"2026-12-27"}};
  const updated=run(apply,0,batch(context.revision,[move])),before=readFileSync(file);
  const preview=run(apply,0,batch(updated.revision,[{...shift,preview:true}],"preview"));
  assert(!preview.changed);assert.equal(preview.results[0].count,4);
  run(apply,2,batch(updated.revision,[{...shift,preview:false},{...move,fields:{predecessors:["stock"]}}],"invalid"));
  assert.deepEqual(readFileSync(file),before);
  const saved=run(apply,0,batch(updated.revision,[{...shift,preview:false}],"confirm"));
  assert(saved.changed);assert.deepEqual(saved.results[0].changes,preview.results[0].changes);
  const chart=decodeProject(readFileSync(file,"utf8")).document.objects.schedule;
  assert(chart.kind==="gantt"&&chart.tasks.find(t=>t.id==="open")!.date==="2027-01-05");
});

test("disk task links share a stable key and support reversible completion without scripts",t=>{
  const file=join(temp(t),"links.mgcanvas"),apply=["apply","--file",file,"--batch","-"];
  writeFileSync(file,fixture("Task-Links"));
  const inspect=()=>run(["context","--file",file,"--kind","taskLink","--query","嘉宾邀请"]);
  const start=inspect(),base={op:"taskLink",id:"plan",key:"invite"};
  assert.equal(start.entries.length,0);
  const saved=run(apply,0,batch(start.revision,[{...base,action:"calendar",targetId:"month",day:"2026-12-10"},
    {...base,action:"complete",completed:true}]));
  const next=inspect();
  assert.equal(next.revision,saved.revision);assert.equal(next.entries.length,2);
  assert.equal(next.entries[0].linkId,next.entries[1].linkId);
  assert(next.entries.every((m:{progress:number})=>m.progress===100));
  const calendar=next.entries.find((m:{id:string})=>m.id==="month");
  run(apply,0,batch(saved.revision,[{op:"taskLink",id:"month",key:calendar.key,action:"complete",completed:false}],"reopen"));
  assert(inspect().entries.every((m:{progress:number})=>m.progress===0));
});

test("disk Gantt dependency preview is read-only and confirmed shifts share UI rules and preserve encoding",t=>{
  const file=join(temp(t),"opening.mgcanvas"),apply=["apply","--file",file,"--batch","-"];
  writeFileSync(file,fixture("Gantt-Opening"));
  const start=run(["inspect","--file",file,"--id","opening"]);
  const shift={op:"resolveTopicDependencies",id:"opening"};
  const move={op:"topic",id:"opening",topicId:"shelves",fields:{date:"2026-12-21",endDate:"2026-12-27"}};
  const updated=run(apply,0,batch(start.revision,[move])),before=readFileSync(file);
  const preview=run(apply,0,batch(updated.revision,[{...shift,preview:true}],"preview"));
  assert(!preview.changed);assert.equal(preview.revision,updated.revision);
  assert.equal(preview.results[0].count,4);assert.equal(preview.results[0].changes.at(-1).after.date,"2027-01-05");
  const overflow={...move,fields:{date:"9999-12-31",endDate:null}};
  run(apply,2,batch(updated.revision,[overflow,{...shift,preview:false}],"overflow"));
  assert.deepEqual(readFileSync(file),before);
  const saved=run(apply,0,batch(updated.revision,[{...shift,preview:false}],"confirm"));
  assert(saved.changed);assert.deepEqual(saved.results[0].changes,preview.results[0].changes);
  const reopened=decodeProject(readFileSync(file,"utf8")),map=reopened.document.objects.opening;
  assert.equal(reopened.encoding,"editable");
  assert(map.kind==="mindmap"&&map.topics.open.date==="2027-01-05"&&map.topics.shelves.task?.progress===35);
});

test("disk commands build a mixed board from Markdown and Mermaid and keep a failed edit atomic",t=>{
  const file=join(temp(t),"mixed.mgcanvas"),start=run(["new","--out",file]);
  const ops=[{op:"mindmap",id:"ideas",x:0,y:0,markdown:"# 交付\n\n- 编制\n  - 验收"},
    {op:"flowchart",origin:{x:800,y:0},mermaid:"flowchart LR\nA[准备] --> B[完成]"}];
  const saved=run(["apply","--file",file,"--batch","-"],0,batch(start.revision,ops));
  const flow=saved.results[1];
  const line=run(["inspect","--file",file,"--id",flow.edgeIds[0]]).data;
  assert.equal(line.from.objectId,flow.nodeIdMap.A);assert.equal(line.to.objectId,flow.nodeIdMap.B);
  const outline=["outline","--file",file,"--map","交付","--branch","编制"];
  assert.equal(run(outline).markdown,"# 编制\n\n- 验收\n");
  const before=readFileSync(file);
  run(["apply","--file",file,"--batch","-"],2,batch(saved.revision,[{op:"update",id:flow.nodeIdMap.B,fields:{label:"已改"}},{op:"mindmap",x:0,y:0,markdown:" "}]));
  assert.deepEqual(readFileSync(file),before);
  assert.equal(run([...outline,"--rev",start.revision],3).code,"STALE");
});
function removeTestFiles(dir:string){
  for(const item of readdirSync(dir,{withFileTypes:true})){
    const path=join(dir,item.name);
    if(item.isDirectory()&&item.name.endsWith(".mgcanvas-history")){
      for(const name of readdirSync(path))unlinkSync(join(path,name));
      rmdirSync(path);
    }else unlinkSync(path);
  }
  rmdirSync(dir);
}
function temp(t:{after:(cb:()=>void)=>void}){
  const dir=mkdtempSync(join(tmpdir(),"mgcanvas-cli-test-"));
  t.after(()=>removeTestFiles(dir));
  return dir;
}
test("disk CLI keeps the newest save, its predecessors and a time anchor, and refuses an unsafe write",async t=>{
  const {openProject,saveProject}=await import("../scripts/ai/files.mjs");
  const dir=temp(t),file=join(dir,"example.mgcanvas"),history=join(dir,"example.mgcanvas-history");
  writeFileSync(file,initial);
  writeFileSync(history,"unrelated");
  let revision=(await openProject(file)).revision;
  const version=(title:string)=>JSON.stringify({...JSON.parse(initial),title});
  await assert.rejects(saveProject(file,revision,version("one")));
  assert.equal(readFileSync(file,"utf8"),initial);
  assert.equal(readFileSync(history,"utf8"),"unrelated");
  unlinkSync(history);
  for(const name of ["one","two","three"])revision=await saveProject(file,revision,version(name));
  assert.deepEqual(readdirSync(history).sort().map(name=>readFileSync(join(history,name),"utf8")),[initial,version("one"),version("two"),version("three")]);
  assert.equal(readFileSync(file,"utf8"),version("three"));
  writeFileSync(join(dir,"example.mgcanvas-recovery"),"pending");
  await assert.rejects(saveProject(file,revision,version("four")),/恢复记录/);
  assert.equal(readFileSync(file,"utf8"),version("three"));
  assert.equal(readdirSync(history).length,4);
});
test("disk operations reject removed layouts without creating or changing files",t=>{
  const dir=temp(t),file=join(dir,"layouts.mgcanvas");
  const root={id:"r",text:"主题",collapsed:false,childIds:["a"]},a={id:"a",text:"内容",collapsed:false,childIds:[]};
  const topics={r:root,a};
  const map={id:"map",kind:"mindmap",rootId:"r",layout:"right",origin:{x:0,y:0},topics};
  const seed={op:"create",value:map};
  const project={format:"mg-canvas.project",version:1,assets:{},document:{
    id:"legacy",theme:"paper",schemaVersion:1,order:["map"],objects:{map},assets:{},
  }};
  assert.deepEqual(decodeProject(JSON.stringify(project)).document.objects.map,map);
  for(const layout of ["matrix","tree-table"]){
    const oldTopics={r:root,a:{...a,branchStructure:{layout}}};
    for(const op of [
      {op:"mindmap",id:"other",x:0,y:0,markdown:"# 示例",layout},
      {op:"create",value:{...map,id:"other",layout}},
      {op:"create",value:{...map,id:"other",topics:oldTopics}},
      {op:"setMapLayout",id:"map",layout},
      {op:"update",id:"map",fields:{layout}},
      {op:"update",id:"map",fields:{topics:oldTopics}},
      {op:"topic",id:"map",topicId:"a",fields:{branchStructure:{layout}}},
    ]){
      const failed=run(["new","--out",file,"--ops","-"],2,[seed,op]);
      assert.equal(failed.code,"INVALID");
      assert.deepEqual(readdirSync(dir),[]);
    }
    for(const metadata of [{mindLayouts:{map:layout}},{topicBranchStructures:{map:{a:{layout}}}}]){
      const source=JSON.stringify({...project,...metadata});
      writeFileSync(file,source);
      assert.equal(run(["inspect","--file",file],2).code,"INVALID");
      assert.equal(readFileSync(file,"utf8"),source);
      unlinkSync(file);
    }
  }
  assert.throws(()=>decodeProject(JSON.stringify({...project,topicStructureData:{map:{a:{cells:{owner:"设备组"}}}}})),/脑图表格/);
});
test("disk CLI rejects partial, fractional and stale batches; saved edits retain image bytes and bindings",t=>{
  const dir=temp(t),file=join(dir,"board.mgcanvas");writeFileSync(file,initial);
  const inspect=["inspect","--file",file], apply=["apply","--file",file,"--batch","-"];
  const before=run(inspect);
  assert.equal(before.data.objects["flow-submit"].label,"提交预约");
  assert.equal(run([...inspect,"--map","mind-booking"]).data.topics[0].parent,null);
  for(const invalid of [{op:"update",id:"flow-submit",fields:{width:13.5}},{op:"remove",id:"flow-submit"},{op:"unrecognized"}]){
    run(apply,2,batch(before.revision,[topic("must roll back"),invalid]));
    assert.equal(readFileSync(file,"utf8"),initial);
  }
  const after=run(apply,0,batch(before.revision,[update("approved"),topic("edited tree")]));
  assert.notEqual(after.revision,before.revision);
  assert.equal(run([...inspect,"--id","flow-submit"]).data.label,"approved");
  assert.equal(run([...inspect,"--map","mind-booking"]).data.topics[0].text,"edited tree");
  assert.deepEqual(run([...inspect,"--kind","connector"]).data,before.data.order.map((id:string)=>before.data.objects[id]).filter((v:{kind:string})=>v.kind==="connector"));
  const changed=readFileSync(file,"utf8");
  const saved=JSON.parse(changed);
  assert.equal(saved.version,1);
  assert.equal(saved.document.id,before.data.id);
  assert.deepEqual(decodeProject(changed).assets,decodeProject(initial).assets);
  assert.equal(run(apply,3,batch(before.revision,[update("stale")],"late")).code,"STALE");
  assert.equal(readFileSync(file,"utf8"),changed);
  assert.equal(run(apply,0,batch(after.revision,[update("approved")],"noop")).revision,after.revision);
  assert.equal(run(["export","--file",file,"--out",file],3).code,"EXISTS");
});
test("disk CLI bypasses a proven crashed same-project lock while preserving live and unknown locks",{timeout:15000},async t=>{
  const dir=mkdtempSync(join(tmpdir(),"mgcanvas-cli-lock-test-")),file=join(dir,"locked.mgcanvas");
  writeFileSync(file,initial);
  const lock=realpathSync.native(file)+".mgcanvas.lock";
  const revision=run(["inspect","--file",file]).revision,apply=["apply","--file",file,"--batch","-"];
  const edit=batch(revision,[update("saved after a crash")]);
  const child=spawn(process.execPath,["--input-type=module","-e",`
    import { mkdirSync, writeFileSync, realpathSync } from "node:fs";
    import { hostname } from "node:os";
    import { randomUUID } from "node:crypto";
    import { join } from "node:path";
    const file=realpathSync.native(process.argv[1]),directory=file+".mgcanvas.lock",token=randomUUID();
    mkdirSync(directory);
    writeFileSync(join(directory,"owner-"+token+".json"),JSON.stringify({format:"mgcanvas-cli-lock/1",host:hostname(),file,token,pid:process.pid}));
    writeFileSync(join(directory,"stage-"+token+".tmp"),"partially written project");
    console.log(token);
    setInterval(()=>{},1000);
  `,file],{windowsHide:true});
  const stopped=once(child,"exit");
  t.after(async()=>{
    if(child.exitCode===null&&child.signalCode===null){child.kill();await stopped;}
    try{for(const name of readdirSync(lock))unlinkSync(join(lock,name));rmdirSync(lock);}
    catch{try{unlinkSync(lock);}catch{}}
    removeTestFiles(dir);
  });
  const token=await Promise.race([
    once(child.stdout,"data").then(([data])=>String(data).trim()),
    stopped.then(()=>{throw new Error("Lock owner exited before publishing its marker");}),
  ]);
  assert.equal(run(apply,3,edit).code,"BUSY");
  assert.equal(readFileSync(file,"utf8"),initial);
  assert.equal(readFileSync(join(lock,"stage-"+token+".tmp"),"utf8"),"partially written project");
  child.kill();
  await stopped;
  writeFileSync(join(lock,"user-notes.txt"),"keep this");
  try{assert.equal(run(apply,3,edit).code,"BUSY");}
  finally{
    assert.equal(readFileSync(join(lock,"user-notes.txt"),"utf8"),"keep this");
    unlinkSync(join(lock,"user-notes.txt"));
  }
  assert.ok(run(apply,0,edit).ok);
  assert.deepEqual(readdirSync(dir).sort(),["locked.mgcanvas","locked.mgcanvas-history"]);
  const after=run(["inspect","--file",file]).revision;
  const legacy=JSON.stringify({pid:child.pid,time:"2001-01-01T00:00:00Z"});
  writeFileSync(lock,legacy);
  assert.equal(run(apply,3,batch(after,[update("must stay saved")])).code,"BUSY");
  assert.equal(readFileSync(lock,"utf8"),legacy);
  unlinkSync(lock);
  mkdirSync(lock);
  assert.equal(run(apply,3,batch(after,[update("unknown directory")])).code,"BUSY");
  rmdirSync(lock);
});
test("legacy raw snapshots, path, cubic and group projects reopen through CLI export",t=>{
  const dir=temp(t),file=join(dir,"source.mgcanvas"),raw=JSON.parse(initial).document;
  delete raw.objects["qa-picture"];raw.order=raw.order.filter((id:string)=>id!=="qa-picture");raw.assets={};
  raw.objects["flow-submit"].at.x=-4.6;writeFileSync(file,JSON.stringify(raw));
  assert.equal(run(["inspect","--file",file,"--id","flow-submit"]).data.at.x,-5);
  for(const name of ["M5R-Vector-Paths","M5S-Cubic-Paths","M5X-Flow-Groups","MG-Canvas-Edit-Lifecycle"]){
    writeFileSync(file,fixture(name));const out=join(dir,name+".mgcanvas");
    run(["export","--file",file,"--out",out]);assert.deepEqual(decodeProject(readFileSync(out,"utf8")),decodeProject(fixture(name)));
  }
});
test("CLI creates and converts editable project files and keeps their encoding on a revision-checked write",t=>{
  const dir=temp(t),legacy=join(dir,"old.mgcanvas"),file=join(dir,"readable.mgcanvas"),copy=join(dir,"compatible.mgcanvas");
  writeFileSync(legacy,initial);
  run(["export","--file",legacy,"--format","editable","--out",file]);
  assert.equal(readFileSync(legacy,"utf8"),initial);
  const text=readFileSync(file,"utf8"),raw=JSON.parse(text);
  assert.equal(raw.version,3);assert.ok(Array.isArray(raw.objects));
  const read=run(["inspect","--file",file]);
  assert.deepEqual(read.data,decodeProject(initial).document);
  const batchArgs=["apply","--file",file,"--batch","-"];
  const edit=run(batchArgs,0,batch(read.revision,[update("易读工程已更新"),topic("预约看板")]));
  assert.equal(JSON.parse(readFileSync(file,"utf8")).version,3);
  assert.equal(run(batchArgs,3,batch(read.revision,[update("旧修订")],"stale")).code,"STALE");
  assert.equal(run(batchArgs,0,batch(edit.revision,[update("易读工程已更新")],"no-op")).revision,edit.revision);
  run(["export","--file",file,"--format","legacy","--out",copy]);
  assert.equal(JSON.parse(readFileSync(copy,"utf8")).version,1);
  assert.deepEqual(decodeProject(readFileSync(file,"utf8")),{...decodeProject(readFileSync(copy,"utf8")),encoding:"editable"});

  const blank=join(dir,"blank.mgcanvas");
  run(["new","--format","editable","--out",blank,"--id","new-board"]);
  assert.deepEqual(JSON.parse(readFileSync(blank,"utf8")),{format:"mg-canvas.project",version:3,id:"new-board",objects:[]});
  assert.ok(run(["verify","--file",blank]).verified);
});
test("CLI creates ZIP projects and retains original assets when editing a ZIP export",async t=>{
  const dir=temp(t),legacy=join(dir,"old.mgcanvas"),file=join(dir,"zipped.mgcanvas"),blank=join(dir,"blank.mgcanvas");
  writeFileSync(legacy,initial);
  run(["new","--out",blank,"--id","new-archive"]);
  assert.equal((await readProjectInput(readFileSync(blank))).document.id,"new-archive");
  assert.equal(readFileSync(blank).subarray(0,4).toString(),"PK\x03\x04");
  run(["export","--file",legacy,"--format","archive","--out",file]);
  const old=await readProjectInput(readFileSync(file)),verified=run(["verify","--file",file]);
  const changed=run(["apply","--file",file,"--batch","-"],0,batch(verified.revision,[update("ZIP 工程已更新")]));
  const raw=readFileSync(file),reopened=await readProjectInput(raw);
  assert.equal(raw.subarray(0,4).toString(),"PK\x03\x04");
  const submitted=reopened.document.objects["flow-submit"];
  assert.equal(submitted.kind,"shape");
  assert.equal(submitted.label,"ZIP 工程已更新");
  assert.deepEqual(reopened.assets,old.assets);
  assert.equal(run(["verify","--file",file]).revision,changed.revision);
});
test("disk context pages resolve semantic edits while preserving original images and connector bindings on reopen",t=>{
  const file=join(temp(t),"context.mgcanvas"),p=decodeProject(initial),doc=p.document;
  const table={kind:"table",id:"sheet",at:{x:100,y:700},width:180,height:90,rotation:0,
    cells:[[{text:"区域"}],[{text:"门口屏幕"}]]} as const;
  const source=encodeProject({...doc,schemaVersion:6,order:[...doc.order,table.id],objects:{...doc.objects,[table.id]:table}},new AssetVault(p.assets),p);
  writeFileSync(file,source);
  const context=["context","--file",file];
  const hit=run([...context,"--query","门口屏幕","--limit","1"]);
  assert.equal(hit.format,"mgcanvas-context/1");assert.equal(hit.nextOffset,1);
  assert.deepEqual(hit.entries,[{kind:"topic",id:"mind-booking",topicId:"topic-display",parentId:"topic-root",depth:1,position:1,collapsed:false,completed:false,childCount:0,text:"门口屏幕"}]);
  const next=[...context,"--query","门口屏幕","--limit","1","--offset",String(hit.nextOffset),"--rev",hit.revision];
  assert.deepEqual(run(next).entries,[{kind:"cell",id:table.id,row:1,col:0,text:"门口屏幕"}]);
  assert.equal(run([...context,"--limit","101"],2).code,"INVALID");
  assert.equal(run([...context,"--id","missing"],2).code,"NOT_FOUND");
  assert.equal(readFileSync(file,"utf8"),source);

  const edit=run(["apply","--file",file,"--batch","-"],0,batch(hit.revision,[
    {op:"topic",id:"mind-booking",topicId:"topic-display",fields:{text:"门口看板"}},
    {op:"cell",id:table.id,row:1,col:0,text:"门口看板"},
  ]));
  assert.equal(run(next,3).code,"STALE");
  const changed=run([...context,"--query","门口看板","--rev",edit.revision]);
  assert.deepEqual(changed.entries.map((entry:{kind:string})=>entry.kind),["topic","cell"]);
  const links=run([...context,"--kind","connector"]).entries;
  const link=doc.order.map(id=>doc.objects[id]).find(item=>item.kind==="connector")!;
  assert.deepEqual([links[0].from,links[0].to],[link.from,link.to]);
  assert.deepEqual(decodeProject(readFileSync(file,"utf8")).assets,p.assets);
});
test("simultaneous conditional saves from independent CLI processes produce one winner",async t=>{
  const file=join(temp(t),"race.mgcanvas");writeFileSync(file,initial);
  const revision=run(["status","--file",file]).revision;
  function writer(label:string):Promise<{ok:boolean;code?:string;label:string}>{
    return new Promise((done,fail)=>{
      const child=spawn(process.execPath,[cli,"apply","--file",file,"--batch","-"],{windowsHide:true});
      let stdout="";child.stdout.on("data",chunk=>stdout+=chunk);child.on("error",fail);
      child.on("close",()=>{try{done({...JSON.parse(stdout),label});}catch(error){fail(error);}});
      child.stdin.end(JSON.stringify(batch(revision,[update(label)],label)));
    });
  }
  const replies=await Promise.all([writer("first"),writer("second")]);
  const winners=replies.filter(r=>r.ok);assert.equal(winners.length,1);
  assert.ok(["BUSY","STALE"].includes(replies.find(r=>!r.ok)!.code!));
  assert.equal(run(["inspect","--file",file,"--id","flow-submit"]).data.label,winners[0].label);
});
test("new image bytes and locked edits roll back, successful image survives undo and redo",()=>{
  const p=decodeProject(initial),editor=new EditorSession(p.document,{offset:{x:0,y:0},zoom:1}),vault=new AssetVault(p.assets);
  const picture=editor.doc.objects["qa-picture"],base64=JSON.parse(initial).assets["asset-1"];
  const image={op:"addImage",assetId:"second-asset",base64,value:{...picture,id:"second-picture",assetId:"second-asset"}};
  assert.throws(()=>commitBatch(editor,vault,[image,{...image,value:{...image.value,id:"third-picture"}}]));
  assert.deepEqual(vault.assetIds(),["asset-1"]);assert.equal(editor.history.revision,0);
  commitBatch(editor,vault,[image]);editor.undo();assert.ok(vault.get("second-asset"));editor.redo();
  const saved=decodeProject(encodeProject(editor.doc,vault));assert.deepEqual(saved.assets[0].bytes,saved.assets[1].bytes);
  editor.setLayerLocks(["flow-submit"],true);
  assert.throws(()=>commitBatch(editor,vault,[topic("rolled back"),update("locked")]),{code:"CONFLICT"});
  assert.deepEqual(editor.doc.objects["mind-booking"],p.document.objects["mind-booking"]);
  commitBatch(editor,vault,[{op:"remove",id:"second-picture"}]);
  assert.ok(!Object.hasOwn(editor.doc.assets,"second-asset"));assert.ok(vault.get("second-asset"));
  editor.undo();assert.ok(Object.hasOwn(editor.doc.assets,"second-asset"));
});

test("a restarted session has a new revision namespace and no receipt for a previous write",async()=>{
  const p=decodeProject(initial),editor=new EditorSession(p.document,{offset:{x:0,y:0},zoom:1}),vault=new AssetVault(p.assets);
  const connect=(epoch:string)=>createLiveCommands({editor,vault,epoch,busy:()=>false,save:async()=>({diskRevision:"saved"})});
  const live=connect("original"), command=batch(live.status().revision,[update("first page")]);
  const reply=await live.request("apply",command);
  editor.open(p.document,true);
  const next=connect("restarted");
  assert.equal((await next.request("receipt",{operationId:"first"})).known,false);
  await assert.rejects(next.request("apply",command),{code:"STALE"});
  assert.notEqual(next.status().revision,reply.appliedRevision);
  assert.equal(editor.history.revision,0);
});

test("object creation, styles, free connectors, ink, order and groups use the document version and history",()=>{
  const p=decodeProject(initial),editor=new EditorSession(p.document,{offset:{x:0,y:0},zoom:1}),vault=new AssetVault(p.assets);
  const a="flow-submit",b="flow-review";
  const ink={kind:"ink",id:"pen",brushVersion:1,at:{x:3,y:2},baseWidth:5,color:"#215b9d",samples:[[0,0,.13],[8,4,.82]]};
  const wire={kind:"connector",id:"wire",from:{kind:"free",point:{x:1,y:2}},to:{kind:"free",point:{x:19,y:20}},routing:"straight",waypoints:[],label:"free",arrow:"end",stroke:"#151515"};
  commitBatch(editor,vault,[{op:"create",value:ink},{op:"create",value:wire},{op:"order",ids:["wire",...p.document.order,"pen"]},
    {op:"update",id:"qa-label",fields:{fontSize:17}},{op:"groups",members:{review:[a,b]}},{op:"theme",theme:"paper"}]);
  assert.equal(editor.doc.schemaVersion,5);assert.equal(editor.doc.flowGroups?.baseVersion,2);
  assert.equal(editor.doc.order[0],"wire");assert.equal(editor.history.past.length,1);
  assert.throws(()=>commitBatch(editor,vault,[update("member")]),{code:"CONFLICT"});
  commitBatch(editor,vault,[{...update("member"),group:"review"}]);
  editor.undo();editor.undo();assert.deepEqual(editor.doc,p.document);
});

test("saved locks and nested groups validate explicit IDs and guard disk batches atomically",()=>{
  const p=decodeProject(initial),editor=new EditorSession(p.document,{offset:{x:0,y:0},zoom:1}),v=new AssetVault(p.assets);
  const groups={op:"groups",members:{nodes:["flow-submit","flow-review"],pair:["nodes","qa-label"]}};
  const lock={op:"setLocked",ids:["qa-label","flow-submit"],locked:true};
  assert(commitBatch(editor,v,[groups]));assert(commitBatch(editor,v,[lock]));
  const history=editor.history;
  assert(!commitBatch(editor,v,[lock]));
  for(const bad of [{...lock,ids:[]},{...lock,ids:["missing"]},{...lock,ids:["qa-label","qa-label"]},{...lock,locked:"true"}])
    assert.throws(()=>commitBatch(editor,v,[bad]));
  assert.throws(()=>commitBatch(editor,v,[lock,{op:"theme",theme:"blue"}]));
  assert.throws(()=>commitBatch(editor,v,[{op:"theme",theme:"blue"},{op:"update",id:"qa-label",group:"pair",fields:{fontSize:17}}]),{code:"CONFLICT"});
  assert.equal(editor.history,history);
  assert(commitBatch(editor,v,[{...lock,locked:false}]));
  assert(commitBatch(editor,v,[{op:"update",id:"qa-label",group:"pair",fields:{fontSize:17}}]));
});

const layoutGroup = {op:"layoutFlow",ids:["a","b"]};
test("fixed gaps, subgroup edits and relative transforms use the canvas geometry and never partially edit a protected group",()=>{
  const project=decodeProject(initial),e=new EditorSession(project.document,{zoom:1,offset:{x:0,y:0}}),vault=new AssetVault(project.assets);
  const run=(...ops:object[])=>executeBatch(e,vault,ops);
  const ids=["flow-submit","flow-review"],arrange={op:"arrange",command:"distribute-x",ids,gap:42};
  run(arrange);
  const [a,b]=ids.map(id=>e.doc.objects[id]);
  assert.ok(a.kind==="shape"&&b.kind==="shape");
  assert.equal(b.at.x-a.at.x-a.width,42);
  for(const gap of [-1,.5,"4"])assert.throws(()=>run({...arrange,gap}),{code:"INVALID"});
  const form={op:"groupObjects",groupId:"pair",members:ids};
  run(form,{op:"groupObjects",groupId:"page",members:["pair","qa-label"]});
  const before=e.doc,transform={op:"transformGroup",groupId:"pair",scale:2,degrees:90,dx:40,dy:-15};
  run(transform);
  const turned=e.doc.objects[a.id];
  assert.ok(turned.kind==="shape");
  assert.equal(turned.rotation,Math.PI/2);assert.equal(turned.width,2*a.width);
  assert.deepEqual(e.doc.objects["qa-label"],before.objects["qa-label"]);
  assert.deepEqual(decodeProject(encodeProject(e.doc,vault)).document,JSON.parse(JSON.stringify(e.doc)));
  e.undo();assert.deepEqual(e.doc,before);
  run({op:"transformGroup",groupId:"pair",dx:20});
  const moved=e.doc.objects[a.id];
  assert.ok(moved.kind==="shape");
  assert.equal(moved.at.x,a.at.x+20);
  e.setLayerVisibility([b.id],false);
  const previous=e.history;
  assert.throws(()=>run({op:"theme",theme:"new"},transform),{code:"CONFLICT"});
  assert.throws(()=>run({...transform,scale:-2}),{code:"INVALID"});
  assert.throws(()=>run({...form,groupId:"bad",members:[a.id,"qa-label"]}),{code:"CONFLICT"});
  assert.equal(e.history,previous);
  e.setLayerVisibility([b.id],true);
  run({op:"ungroup",groupId:"pair"},{...update("已进入父组"),group:"page"},form,{...update("已重组"),group:"pair"});
  const regrouped=e.doc.objects[a.id];
  assert.ok(regrouped.kind==="shape");
  assert.equal(regrouped.label,"已重组");
});
const moveBranch = {op:"moveTopic",id:"mind-booking",topicId:"topic-booking",targetId:"topic-display",place:"child"};
function treeFixture() {
  const wire=JSON.parse(fixture("M5AG-Layer-Locks"));
  const topics=wire.document.objects["mind-booking"].topics;
  topics["topic-booking"].childIds=["detail"];
  topics.detail={id:"detail",text:"保留这个后代",childIds:["leaf"],collapsed:false};
  topics.leaf={id:"leaf",text:"叶子",childIds:[],collapsed:false,appearance:{fill:"#aabbcc"}};
  topics["topic-display"].collapsed=true;
  return JSON.stringify(wire);
}

test("disk CLI runs the UI flow layout and subtree move, then reopens equal group, routing, tree and asset data",t=>{
  const details=run(["capabilities"]).operationDetails;
  assert.deepEqual(details.layoutFlow.required,["ids"]);assert.deepEqual(details.moveTopic.required,["id","topicId","targetId","place"]);
  const file=join(temp(t),"layout.mgcanvas"),source=treeFixture();writeFileSync(file,source);
  const sourceProject=decodeProject(source), expected=new EditorSession(sourceProject.document,{zoom:1,offset:{x:0,y:0}});
  expected.select("a");
  assert.equal(layoutSelectedFlow(expected,new SceneProjection(expected.doc)).state,"applied");
  assert.ok(moveTopic(expected,{mapId:"mind-booking",topicId:"topic-booking"},{target:"topic-display",place:"child"}));
  const apply=["apply","--file",file,"--batch","-"], before=run(["inspect","--file",file]);
  const invalid={...moveBranch,targetId:"leaf"};
  assert.equal(run(apply,2,batch(before.revision,[layoutGroup,invalid])).code,"INVALID");
  assert.equal(readFileSync(file,"utf8"),source);
  const after=run(apply,0,batch(before.revision,[layoutGroup,moveBranch]));
  const saved=readFileSync(file,"utf8"), actual=decodeProject(saved);
  assert.deepEqual(JSON.parse(saved),JSON.parse(encodeProject(expected.doc,new AssetVault(sourceProject.assets))));
  for(const id of ["internal","cross","review-link"])assert.deepEqual(actual.document.objects[id],sourceProject.document.objects[id]);
  assert.deepEqual(actual.document.flowGroups,sourceProject.document.flowGroups);
  assert.deepEqual(actual.assets,sourceProject.assets);
  const rows: {id:string;parent:string|null;depth:number;collapsed:boolean}[]=run(["inspect","--file",file,"--map","mind-booking"]).data.topics;
  assert.equal(rows.find(r=>r.id==="topic-booking")?.parent,"topic-display");
  assert.equal(rows.find(r=>r.id==="leaf")?.depth,4);
  assert.equal(rows.find(r=>r.id==="topic-display")?.collapsed,false);
  assert.equal(run(apply,0,batch(after.revision,[layoutGroup,moveBranch],"noop")).changed,false);
  assert.equal(readFileSync(file,"utf8"),saved);
  for(const bad of [{...moveBranch,topicId:"topic-root"},invalid,{...moveBranch,targetId:"topic-root",place:"before"},
    {...moveBranch,targetId:"other-map-only"},{...moveBranch,place:"next"},{...moveBranch,side:"top"},
    {...layoutGroup,ids:["a","a"]},{...layoutGroup,ids:["unknown"]}]){
    run(apply,2,batch(after.revision,[bad],"invalid"));assert.equal(readFileSync(file,"utf8"),saved);
  }
});

test("each native command is one undo step and uses page locks, group scope and sibling order",()=>{
  const p=decodeProject(treeFixture()),e=new EditorSession(p.document,{zoom:1,offset:{x:0,y:0}}),vault=new AssetVault(p.assets);
  const original=e.doc;e.select("qa-picture");const selection=e.selectedIds;
  e.setLayerLocks(["target"],true);
  assert.throws(()=>commitBatch(e,vault,[layoutGroup]),{code:"CONFLICT"});
  assert.equal(e.doc,original);
  const inside={...layoutGroup,group:"group-intake"};
  assert.ok(commitBatch(e,vault,[inside]));assert.equal(e.history.revision,1);
  assert.deepEqual(e.selectedIds,selection);assert.equal(e.doc.objects.target,original.objects.target);
  e.undo();assert.equal(e.doc,original);e.redo();const placed=e.doc;
  assert.ok(commitBatch(e,vault,[moveBranch]));e.undo();assert.equal(e.doc,placed);e.redo();
  assert.equal(getMap(e,"mind-booking")?.topics["topic-display"].childIds[0],"topic-booking");
  const next={...moveBranch,targetId:"topic-display",place:"before",side:"left"};
  assert.ok(commitBatch(e,vault,[next]));
  const map=getMap(e,"mind-booking");assert.ok(map);
  assert.deepEqual(map.topics[map.rootId].childIds,["topic-booking","topic-display"]);
  assert.equal(map.topics["topic-booking"].side,"left");assert.deepEqual(map.topics.detail.childIds,["leaf"]);
  assert.equal(commitBatch(e,vault,[next]),false);
  assert.ok(commitBatch(e,vault,[{...next,place:"after"}]));
  assert.deepEqual(getMap(e,"mind-booking")?.topics["topic-root"].childIds,["topic-display","topic-booking"]);
  e.setLayerVisibility(["mind-booking"],false);
  assert.throws(()=>commitBatch(e,vault,[moveBranch]),{code:"CONFLICT"});
});

test("derived operations use staged obstacles and preceding tree changes and publish only the completed batch",()=>{
  const p=decodeProject(initial),e=new EditorSession(p.document,{zoom:1,offset:{x:0,y:0}}),vault=new AssetVault(p.assets),original=e.doc;
  const flow={op:"layoutFlow",ids:["flow-submit","flow-review"]};
  assert.throws(()=>commitBatch(e,vault,[flow]),{code:"CONFLICT"});
  const clear={op:"update",id:"mind-booking",fields:{origin:{x:320,y:-80}}};
  const cycle={...moveBranch,topicId:"topic-display",targetId:"topic-booking"};
  assert.throws(()=>commitBatch(e,vault,[clear,flow,moveBranch,cycle]),{code:"INVALID"});
  assert.equal(e.doc,original);assert.equal(e.history.revision,0);
  assert.ok(commitBatch(e,vault,[clear,flow,moveBranch]));assert.equal(e.history.past.length,1);
  const moved=e.doc,node=moved.objects["flow-review"];assert.ok(node.kind==="shape");assert.deepEqual(node.at,{x:-35,y:-127});
  e.undo();assert.equal(e.doc,original);e.redo();assert.equal(e.doc,moved);
});

const arrange=(command:string,ids:string[],group?:string)=>({op:"arrange",command,ids,...(group?{group}:{})});
const camera={offset:{x:0,y:0},zoom:1};
test("all native disk arrangements match the page command and retain image bytes on reopen",t=>{
  const caps=run(["capabilities"]),schema=caps.operationDetails.arrange.inputSchema;
  assert.deepEqual(caps.operations.arrange,["command","ids","group","gap"]);
  assert.deepEqual(schema.required,["op","command","ids"]);assert.equal(schema.additionalProperties,false);
  assert.deepEqual(new Set(schema.properties.command.enum),new Set(["left","center","right","top","middle","bottom","distribute-x","distribute-y","front","back","forward","backward",
    "same-width","same-height","same-size","stack-x","stack-y"]));
  const source=fixture("M5AG-Layer-Locks"),project=decodeProject(source),file=join(temp(t),"arrange.mgcanvas");
  const ids=["qa-picture","open-path","sample-ink","standalone"];
  for(const command of arrangeCommands){
    const selected=matchesSize(command)?["qa-picture","standalone"]:ids;
    const ui=new EditorSession(project.document,camera);
    selected.forEach((id,i)=>ui.select(id,i>0));
    const changed=arrangeSelection(ui,command);
    writeFileSync(file,source);
    const captured=run(["status","--file",file]);
    const result=run(["apply","--file",file,"--batch","-"],0,batch(captured.revision,[arrange(command,selected)]));
    assert.equal(result.changed,changed,command);
    assert.equal(result.results[0].changed,changed);assert.deepEqual(result.results[0].selectedIds,[...ui.selectedIds]);
    const reopened=decodeProject(readFileSync(file,"utf8"));
    assert.deepEqual(JSON.parse(readFileSync(file,"utf8")),JSON.parse(encodeProject(ui.doc,new AssetVault(project.assets))),command);
    assert.deepEqual(reopened.assets,project.assets);
  }
  writeFileSync(file,source);
  let current=run(["status","--file",file]).revision;
  const layerToFront=arrange("front",["qa-picture"]);
  current=run(["apply","--file",file,"--batch","-"],0,batch(current,[layerToFront])).revision;
  const atFront=readFileSync(file);
  const repeated=run(["apply","--file",file,"--batch","-"],0,batch(current,[layerToFront]));
  assert.equal(repeated.changed,false);assert.equal(repeated.revision,current);
  assert.deepEqual(repeated.results[0].changedIds,[]);assert.deepEqual(readFileSync(file),atFront);
  const saved=readFileSync(file),rev=run(["status","--file",file]).revision;
  for(const [bad,code,exit] of [
    [arrange("diagonal",ids),"INVALID",2],[arrange("top",[]),"INVALID",2],[arrange("left",["a","a"]),"INVALID",2],
    [arrange("left",["absent","a"]),"NOT_FOUND",2],[arrange("distribute-x",["a","b"]),"CONFLICT",3],
    [arrange("top",["a","outside"],"group-intake"),"CONFLICT",3],
    [arrange("same-width",ids),"CONFLICT",3],[{...arrange("same-size",ids),gap:4},"INVALID",2],
    [{...arrange("front",ids),all:true},"INVALID",2],
  ] as const){
    const reply=run(["apply","--file",file,"--batch","-"],exit,batch(rev,[{op:"update",id:"standalone",fields:{label:"rollback"}},bad]));
    assert.equal(reply.code,code);assert.deepEqual(readFileSync(file),saved);
  }
});
test("arrange reads staged group membership, movement and order without taking over the page selection",()=>{
  const p=decodeProject(initial),vault=new AssetVault(p.assets),e=new EditorSession(p.document,camera);
  e.select("qa-picture");const before=e.doc,first=before.objects["flow-submit"];assert.ok(first.kind==="shape");
  const r=executeBatch(e,vault,[
    {op:"create",value:{...first,id:"new",at:{x:-410,y:-95}}},
    {op:"groups",members:{group:["flow-submit","flow-review"]}},
    arrange("left",["new","flow-review"]),arrange("bottom",["flow-review","flow-submit"],"group"),
    arrange("back",["new"]),arrange("forward",["new"]),
    {op:"update",id:"new",fields:{label:"retained"}},
  ]);
  assert.equal(e.history.past.length,1);assert.deepEqual(e.selectedIds,["qa-picture"]);
  assert.deepEqual(new Set(r.results[0].selectedIds as string[]),new Set(["new","flow-review","flow-submit","flow-first"]));
  assert.deepEqual(r.results.map(row=>row.index),[2,3,4,5]);assert.equal(e.doc.order[1],"new");
  for(const id of ["flow-submit","flow-review"]){const item=e.doc.objects[id];assert.ok(item.kind==="shape");assert.equal(item.at.x,-410);assert.equal(item.at.y,-37);}
  const applied=e.doc;e.undo();assert.equal(e.doc,before);e.redo();assert.equal(e.doc,applied);
  assert.equal(executeBatch(e,vault,[arrange("bottom",["flow-submit","flow-review"],"group")]).changed,false);
  assert.equal(e.history.past.length,1);
});
test("native arrange matches visible group selection and refuses protected stack barriers before publishing earlier edits",()=>{
  const p=decodeProject(fixture("M5AG-Layer-Locks")),e=new EditorSession(p.document,camera),ui=new EditorSession(p.document,camera),vault=new AssetVault(p.assets);
  for(const model of [e,ui])model.setLayerVisibility(["b"],false);
  ui.select("a");ui.select("standalone",true);
  const before=e.doc;
  assert.throws(()=>executeBatch(e,vault,[arrange("front",["b"])]),{code:"CONFLICT"});
  e.setLayerLocks(["qa-picture"],true);
  const prior={op:"update",id:"standalone",fields:{label:"do not publish"}};
  assert.throws(()=>executeBatch(e,vault,[prior,arrange("front",["standalone"])]),{code:"CONFLICT"});
  e.setLayerLocks(["qa-picture"],false);e.setLayerVisibility(["qa-label"],false);
  assert.throws(()=>executeBatch(e,vault,[prior,arrange("front",["standalone"])]),{code:"CONFLICT"});
  e.setLayerVisibility(["qa-label"],true);
  e.setLayerLocks(["target"],true);
  assert.throws(()=>executeBatch(e,vault,[prior,arrange("left",["a","standalone"])]),{code:"CONFLICT"});
  assert.equal(e.doc,before);assert.equal(e.history.revision,0);
  e.setLayerLocks(["target"],false);
  const r=executeBatch(e,vault,[arrange("left",["a","standalone"])]);
  assert.equal(r.changed,arrangeSelection(ui,"left"));
  assert.deepEqual(r.results[0].selectedIds,ui.selectedIds);
  assert.deepEqual(e.doc,ui.doc);assert.deepEqual(e.doc.objects.b,before.objects.b);
});
test("native align moves free wires and equal-delta bound bends; an unselected locked wire refuses the entire batch",()=>{
  const wire=JSON.parse(initial),items=wire.document.objects;
  items["flow-display"].at.x=-355;
  Object.assign(items["flow-first"],{routing:"orthogonal",waypoints:[{x:-126,y:-60}]});
  items.free={...items["flow-first"],id:"free",from:{kind:"free",point:{x:5,y:170}},to:{kind:"free",point:{x:65,y:170}},waypoints:[{x:45,y:186}]};
  wire.document.order.push("free");
  const p=decodeProject(JSON.stringify(wire)),e=new EditorSession(p.document,camera),vault=new AssetVault(p.assets),before=e.doc;
  const ids=["flow-submit","flow-review","flow-display","free"];
  e.setLayerLocks(["flow-first"],true);
  assert.throws(()=>executeBatch(e,vault,[update("must roll back"),arrange("left",ids)]),{code:"CONFLICT"});
  assert.equal(e.doc,before);e.setLayerLocks(["flow-first"],false);
  const r=executeBatch(e,vault,[arrange("left",ids)]);
  assert.ok((r.results[0].changedIds as string[]).includes("flow-first"));
  const line=e.doc.objects["flow-first"],free=e.doc.objects.free;assert.ok(line.kind==="connector"&&free.kind==="connector");
  assert.deepEqual(line.waypoints,[{x:-276,y:-60}]);assert.deepEqual(line.from,items["flow-first"].from);assert.deepEqual(line.to,items["flow-first"].to);
  assert.deepEqual(free.from,{kind:"free",point:{x:-355,y:170}});
  assert.deepEqual(free.to,{kind:"free",point:{x:-295,y:170}});
  assert.deepEqual(free.waypoints,[{x:-315,y:186}]);
  assert.equal(e.history.past.length,1);e.undo();assert.equal(e.doc,before);
});



test("project transfer fallback keeps immutable document, BOM input, encoding and image bytes",async()=>{
  const signal=new AbortController().signal;
  const source=await readProjectForOpen("\ufeff"+initial,signal);
  const editor=new EditorSession(source.document,{offset:{x:0,y:0},zoom:1});
  editor.openValidated(source.document,true);
  assert.strictEqual(editor.doc,source.document);
  assert(Object.isFrozen(editor.doc.objects[editor.doc.order[0]]));
  const blob=await projectDownload(editor.doc,new AssetVault(source.assets),source,"editable",signal);
  const reopened=await readProjectForOpen(await blob.text(),signal);
  assert.equal(reopened.encoding,"editable");
  assert.deepEqual(reopened.document.order,source.document.order);
  assert.deepEqual(reopened.assets,source.assets);
  const abort=new AbortController();abort.abort();
  await assert.rejects(readProjectForOpen(initial,abort.signal),{name:"AbortError"});
});

test("live interaction inspection and preview stay read-only and reject script execution",async()=>{
  const {document,assets}=decodeProject(fixture("Interaction-Launch"));
  const editor=new EditorSession(document,{offset:{x:0,y:0},zoom:1}),vault=new AssetVault(assets);
  const live=createLiveCommands({editor,vault,epoch:"links",busy:()=>false,save:async()=>({diskRevision:"saved"})});
  const baseRevision=live.status().revision,before=editor.doc;
  const data=await live.request("apply",{baseRevision,operationId:"inspect",operations:[{op:"inspectInteraction",id:"complete"}]});
  assert.equal(data.changed,false);
  assert.equal((data.results as {script:boolean}[])[0].script,true);
  await assert.rejects(live.request("apply",{baseRevision,operationId:"try",operations:[{op:"triggerInteraction",id:"complete"}]}),/脚本/);
  assert.equal(editor.doc,before);assert.equal(live.status().revision,baseRevision);
});

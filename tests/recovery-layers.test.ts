import assert from "node:assert/strict";
import test,{type TestContext} from "node:test";
import {mkdtemp,mkdir,readdir,readFile,rename,rm,unlink,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {AssetVault} from "../features/image-assets.ts";
import {encodeProject} from "../platform/project.ts";
import {encodeProjectArchive,listProjectVersions,readProjectVersion,readValidatedProjectInput} from "../platform/project-archive.ts";
import {backUpBoard,checkBackups,restoreBackup} from "../scripts/board-backup.mjs";
import {historyFolder,preserve,retained,rotate,versions} from "../scripts/ai/project-history.mjs";
import {newBoardOutput,openProject,saveProject} from "../scripts/ai/files.mjs";

const fixtures=fileURLToPath(new URL("../docs/fixtures/",import.meta.url));
const input=()=>readFile(join(fixtures,"Meeting-Room-Mobile-QA.mgcanvas"));
const renamed=(source:Buffer,title:string)=>Buffer.from(JSON.stringify({...JSON.parse(source.toString()),title}));
async function directory(t:TestContext){
  const root=await mkdtemp(join(tmpdir(),"mg-recovery-"));
  t.after(()=>rm(root,{recursive:true,force:true}));
  return root;
}

test("every shipped fixture survives all three encoders with identical content and original bytes",async()=>{
  const names=(await readdir(fixtures)).filter(name=>name.endsWith(".mgcanvas"));
  assert.ok(names.length);
  for(const name of names){
    const project=await readValidatedProjectInput(await readFile(join(fixtures,name)));
    const doc=project.document,vault=new AssetVault(project.assets);
    for(const format of ["archive","legacy","editable"] as const){
      const bytes=format==="archive"?await encodeProjectArchive(doc,vault,project):encodeProject(doc,vault,project,format);
      const read=await readValidatedProjectInput(bytes),label=name+" "+format;
      assert.deepEqual(structuredClone(read.document),structuredClone(doc),label);
      assert.deepEqual(read.assets,project.assets,label);
      assert.deepEqual([read.title,read.fileName,read.view],[project.title,project.fileName,project.view],label);
    }
  }
});

test("disk editing rotates the embedded versions even when a caller supplies only the new document",async t=>{
  const file=join(await directory(t),"three.mgcanvas");
  const original=await input(),project=await readValidatedProjectInput(original);
  const archive=await encodeProjectArchive(project.document,new AssetVault(project.assets),{title:"first"});
  await newBoardOutput(file,await archive.arrayBuffer());
  for(const title of ["second","third","fourth"]){
    await saveProject(file,(await openProject(file)).revision,renamed(original,title));
  }
  const bytes=await readFile(file);
  assert.deepEqual((await listProjectVersions(bytes)).map(v=>v.title),["fourth","third","second"]);
  assert.deepEqual((await readProjectVersion(bytes,2)).assets,project.assets);
  assert.ok((await versions(historyFolder(file))).length>=3);
});

test("rapid saves preserve the newest three revisions, hourly anchors and the day's first snapshot",()=>{
  const entries=Array.from({length:24},(_,i)=>({time:BigInt(i)*600000n,hash:String(i)})).reverse();
  const kept=retained(entries);
  assert.deepEqual(entries.filter(item=>kept.has(item)).map(item=>item.hash),["23","22","21","18","12","0"]);
  entries[0].hash="0";
  const reverted=retained(entries);
  assert.ok(reverted.has(entries.at(-1))&&reverted.has(entries[0]));
});

test("repeated saves of a valid empty board retain the pre-clear document until populated again",async t=>{
  const root=await directory(t),file=join(root,"board.mgcanvas"),folder=historyFolder(file);
  const original=await input(),before=renamed(original,"last populated");
  await newBoardOutput(file,original);
  const save=async (bytes:Buffer|string)=>saveProject(file,(await openProject(file)).revision,bytes);
  await save(before);
  const populated=(await versions(folder))[0];
  const empty={schemaVersion:1 as const,id:"board",theme:"paper",objects:{},assets:{},order:[]};
  for(let i=0;i<9;i++)await save(encodeProject(empty,new AssetVault(),{title:"empty "+i}));
  assert.equal((await openProject(file)).project.document.order.length,0);
  assert.deepEqual(await readFile(populated.path),before);
  const marker="keep-v1-"+populated.hash+".ref";
  assert.ok((await readdir(folder)).includes(marker));
  await assert.rejects(saveProject(populated.path,(await openProject(populated.path)).revision,original),/历史副本/);
  await restoreBackup(folder,join(root,"restored.mgcanvas"),populated.name);
  assert.deepEqual(await readFile(join(root,"restored.mgcanvas")),before);
  await save(original);
  assert.ok(!(await readdir(folder)).includes(marker));
});

test("after deletion of both the board and local history, skip torn and logically invalid independent backups",async t=>{
  const root=await directory(t),file=join(root,"计划.mgcanvas"),elsewhere=join(root,"独立存储");
  await mkdir(elsewhere);
  const initial=await input();
  await newBoardOutput(file,initial);
  const first=await backUpBoard(file,elsewhere);
  assert.equal((await backUpBoard(file,elsewhere)).version,first.version);
  const updated=renamed(initial,"latest");
  await saveProject(file,(await openProject(file)).revision,updated);
  const second=await backUpBoard(file,elsewhere);
  await unlink(file);
  await rename(historyFolder(file),join(root,"offline"));
  await writeFile(join(second.folder,second.version),updated.subarray(0,20));
  const invalid=JSON.parse(initial.toString());
  invalid.document.scriptObjects={last:{unknown:2},ids:{}};
  await preserve(first.folder,Buffer.from(JSON.stringify(invalid)));
  assert.deepEqual((await checkBackups(first.folder)).map(item=>item.ok),[false,false,true]);
  await assert.rejects(restoreBackup(first.folder,file,second.version));
  const result=await restoreBackup(first.folder,file);
  assert.equal(result.skipped.length,2);
  assert.equal(result.version,first.version);
  assert.deepEqual(await readFile(file),initial);
  await assert.rejects(restoreBackup(first.folder,file),{code:"EEXIST"});
  assert.deepEqual(await readFile(file),initial);
});

test("rotating verified copies does not delete edited files, live drafts or unrelated files",async t=>{
  const folder=await directory(t),initial=await input();
  const edited=await preserve(folder,initial);
  const draft=await preserve(folder,renamed(initial,"draft"));
  await writeFile(draft.path+"-recovery","pending");
  await writeFile(edited.path,"edited by user");
  const other=join(folder,"other.mgcanvas");
  await writeFile(other,"unrelated");
  let latest;
  for(let i=0;i<12;i++)latest=await preserve(folder,renamed(initial,String(i)));
  await rotate(folder,latest);
  assert.equal(await readFile(edited.path,"utf8"),"edited by user");
  assert.equal(await readFile(other,"utf8"),"unrelated");
  assert.deepEqual(await readFile(draft.path),renamed(initial,"draft"));
  assert.ok((await versions(folder)).length<=8);
});

test("bad input or a disconnected backup destination leaves the last good copy untouched",async t=>{
  const root=await directory(t),file=join(root,"board.mgcanvas"),target=join(root,"drive");
  await mkdir(target);
  const original=await input();
  await writeFile(file,original);
  const good=await backUpBoard(file,target);
  await writeFile(file,"truncated");
  await assert.rejects(backUpBoard(file,target));
  await assert.rejects(backUpBoard(file,join(root,"not-mounted")));
  assert.deepEqual(await readFile(join(good.folder,good.version)),original);
  assert.equal((await versions(good.folder)).length,1);
  await preserve(good.folder,Buffer.from([137,77,71,67,69,13,10,26,1]));
  await assert.rejects(restoreBackup(good.folder,join(root,"copy.mgcanvas")),/加密备份/);
});

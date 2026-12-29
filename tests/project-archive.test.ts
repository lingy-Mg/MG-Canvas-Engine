import {test} from "node:test";
import assert from "node:assert/strict";
import {BlobReader,BlobWriter,TextReader,Uint8ArrayReader,Uint8ArrayWriter,ZipReader,ZipWriter} from "@zip.js/zip.js/lib/zip-core-custom.js";
import {demo} from "../app/demo.ts";
import {archiveForOpen,encodeVersion,projectDownload,projectManifestDownload,verifyVersion} from "../app/project-transfer.ts";
import {readRecoverableProjectInput,readValidatedProjectInput} from "../platform/project-archive.ts";
import {createValidatedHistory} from "../core/history.ts";
import type {ValidatedDocument} from "../core/document.ts";
import {attachBoardThumbnail} from "../app/board-thumbnail.ts";
import {commitCanvasFiles} from "../features/attachments.ts";
import type {ImagePlacementSize} from "../features/standalone.ts";
import {captureClipboard,decodeClipboard,encodeClipboard,pasteClipboard} from "../features/clipboard.ts";
import {deleteBoardSelection} from "../features/flow.ts";
import {LargeAssetImports} from "../app/picture-imports.ts";
import {AssetCapacityError,AssetVault,checkAssetSize,MAX_BOARD_ASSET_BYTES,MAX_IMAGE_BYTES,MAX_TOTAL_ASSET_BYTES} from "../features/image-assets.ts";
import {decodeBase64,encodeProject,encodeValidatedProject} from "../platform/project.ts";
import {MAX_PROJECT_ARCHIVE_BYTES} from "../platform/project-format.ts";
import {isEncryptedProject} from "../platform/project-format.ts";
import {encodeProjectArchive,listProjectVersions,projectArchiveWire,PROJECT_TRANSFER_CHUNK,readProjectInput,readProjectStructure,readProjectVersion,readStartupArchive,writeProjectArchive,writeProjectManifest} from "../platform/project-archive.ts";
import {EditorSession} from "../session/editor.ts";
import {png} from "./fixtures/images.ts";
import {largeBoard} from "./fixtures/large-board.ts";

const camera={offset:{x:0,y:0},zoom:1},raw=Uint8Array.of(0,1,255,50);
test("locked containers are not opened as legacy JSON, thumbnails, or structure-only projects",async()=>{
  const bytes=Uint8Array.of(0x89,77,71,67,69,13,10,26,1,1,1,0);
  assert.ok(isEncryptedProject(bytes));
  assert.ok(!isEncryptedProject(bytes.subarray(0,7)));
  for(const pending of [readProjectStructure(bytes),readProjectInput(bytes),readProjectInput(new Blob([bytes]))]){
    await assert.rejects(pending,/加密画板/);
  }
});
function fixture(imageSize?:ImagePlacementSize){
  const editor=new EditorSession(demo,camera),vault=new AssetVault();
  const files=[{name:"巡检记录.xlsx",bytes:raw},{name:"空.txt",bytes:new Uint8Array()},
    {name:"图.png",bytes:decodeBase64(png,1024),image:{mime:"image/png" as const,pixelWidth:8,pixelHeight:5}}];
  assert(commitCanvasFiles(editor,vault,files,{x:100,y:50},editor.generation,imageSize));
  return {editor,vault,files};
}

test("legacy JSON cannot save more UTF-8 bytes than the binary reader accepts",()=>{
  // A single repeated value reaches the limit without constructing a large scene.
  const title="中".repeat(Math.ceil(MAX_PROJECT_ARCHIVE_BYTES/3));
  assert.throws(()=>encodeProject(demo,new AssetVault(),{title},"legacy"),/项目过大/);
});

test("no encoder trusts a history marker when final numbering cannot reopen",async()=>{
  // Simulate a derived field added after transaction validation, including worker and ZIP tail paths.
  const bad={...demo,scriptObjects:{last:{unknown:1},ids:{}}} as unknown as ValidatedDocument;
  const {doc}=createValidatedHistory(bad),vault=new AssetVault(),signal=new AbortController().signal;
  for(const encoding of ["legacy","editable"] as const){
    assert.throws(()=>encodeProject(doc,vault,{},encoding),/编程对象/);
    assert.throws(()=>encodeValidatedProject(bad,new Map(),{},encoding),/编程对象/);
    await assert.rejects(projectDownload(doc,vault,{},encoding,signal),/编程对象/);
  }
  await assert.rejects(writeProjectArchive(doc,new Map()),/编程对象/);
  await assert.rejects(writeProjectManifest(doc),/编程对象/);
  await assert.rejects(projectDownload(doc,vault,{},"archive",signal),/编程对象/);
  await assert.rejects(projectManifestDownload(doc,{},signal),/编程对象/);
});

test("mismatched originals are rejected before a ZIP or JSON is handed to storage",async()=>{
  const {editor,vault}=fixture();
  const doc=editor.doc as ValidatedDocument,captured=new Map(vault.capture(doc));
  const file=Object.values(doc.assets).find(item=>"byteLength" in item&&item.byteLength===raw.length)!;
  captured.set(file.id,raw.slice(1));
  await assert.rejects(writeProjectArchive(doc,captured),/附件数据/);
  for(const encoding of ["legacy","editable"] as const)
    assert.throws(()=>encodeValidatedProject(doc,captured,{},encoding),/附件数据/);
});

test("a torn UTF-8 sequence in a JSON label is never saved as a replacement character",async()=>{
  const text=encodeProject(demo,new AssetVault(),{title:"原件"});
  const bytes=Buffer.from(text);
  bytes[bytes.indexOf("原件")+1]=0xff;
  for(const input of [bytes,new Blob([bytes])])await assert.rejects(readProjectInput(input),TypeError);
});

test("a changed original during ZIP packing fails verification even with a valid header and CRC",async()=>{
  const {editor,vault}=fixture();
  const originals=new Map(vault.capture(editor.doc));
  const file=Object.values(editor.doc.assets).find(item=>"byteLength" in item&&item.byteLength===raw.length)!;
  const get=originals.get.bind(originals);
  let reads=0;
  originals.get=id=>id===file.id&&++reads>1?raw.slice().reverse():get(id);
  await assert.rejects(writeProjectArchive(editor.doc,originals),/清单或资源/);
});

test("ZIP keeps the manifest separate from original files, and older JSON remains readable",async()=>{
  const {editor,vault,files}=fixture(),names={title:"带附件的流程"};
  const image=editor.doc.objects[editor.selectedIds[2]];
  assert(image.kind==="image");
  assert.deepEqual([image.width,image.height],[64,40]);
  const blob=await encodeProjectArchive(editor.doc,vault,names);
  const expected=Uint8Array.from(await blob.bytes());
  assert.deepEqual(expected.slice(0,4),Uint8Array.of(80,75,3,4));
  assert.deepEqual(await (await encodeProjectArchive(editor.doc,vault,names)).bytes(),expected);
  const zip=new ZipReader(new BlobReader(blob),{useWebWorkers:false});
  try{
    const entries=await zip.getEntries();
    assert.equal(entries.length,5);
    assert.equal(entries.at(-1)!.filename,"board.json");
    assert.equal(entries.at(-1)!.compressionMethod,8);
    assert.equal(entries.at(-2)!.filename,"history/0.json");
    assert.equal(entries.at(-2)!.compressionMethod,8);
    assert(entries.slice(0,-2).every(entry=>entry.compressionMethod===0));
    const board=entries.at(-1)!;assert(!board.directory);
    const manifest=await board.getData(new Uint8ArrayWriter());
    assert(!new TextDecoder().decode(manifest).includes("base64"));
    const mirror=entries.at(-2)!;assert(!mirror.directory&&mirror.offset!==board.offset);
    assert.deepEqual(await mirror.getData(new Uint8ArrayWriter()),manifest);
  }finally{await zip.close();}
  const padded=new Uint8Array(expected.length+9);
  padded.set(expected,3);
  for(const input of [blob,padded.subarray(3,3+expected.length),await projectArchiveWire(blob),encodeProject(editor.doc,vault,names)]){
    const project=await readProjectInput(input);
    assert.deepEqual(project.document,JSON.parse(JSON.stringify(editor.doc)));
    assert.equal(project.title,names.title);assert.equal(project.assets.length,3);
    assert.deepEqual(project.assets.map(asset=>asset.bytes),files.map(item=>item.bytes));
  }
});

test("a startup ZIP presents the manifest first, then checks the same original bytes before publishing",async()=>{
  const {editor,vault}=fixture();
  const payload=new Uint8Array(PROJECT_TRANSFER_CHUNK+200000).fill(123);
  payload.fill(90,PROJECT_TRANSFER_CHUNK);
  assert(commitCanvasFiles(editor,vault,[{name:"large.bin",bytes:payload}],{x:50,y:50},editor.generation));
  const view={center:{x:-150,y:110},zoom:1.15};
  const archive=await attachBoardThumbnail(await encodeProjectArchive(editor.doc,vault,{view}),png);
  const cut=payload.length-65536,tail=archive.slice(cut);
  const events:string[]=[];
  const part=(source:Blob,offset:number)=>source.slice(offset,Math.min(offset+PROJECT_TRANSFER_CHUNK,cut));
  const opened=await readStartupArchive(tail,cut,async offset=>{
    events.push("originals-"+offset);
    return part(archive,offset);
  },(doc,firstView)=>{
    events.push("preview");
    assert.deepEqual(firstView,view);
    assert.deepEqual(doc,JSON.parse(JSON.stringify(editor.doc)));
  });
  assert.deepEqual(events,["preview","originals-0","originals-"+PROJECT_TRANSFER_CHUNK]);
  const expected=await readProjectInput(archive);
  assert.deepEqual(opened,expected);
  // The native check covers only the stored originals, never the compressed manifest.
  let deliveries=0;
  const trusted=await readStartupArchive(tail,cut,async()=>{
    deliveries++;
    return archive.slice(0,cut).arrayBuffer();
  },()=>{},undefined,true);
  assert.equal(deliveries,1);
  await assert.rejects(readStartupArchive(tail,cut,async()=>new ArrayBuffer(cut-1),()=>{},undefined,true));
  assert.deepEqual(trusted,expected);
  const manifestCRC=await tail.bytes();
  const directory=Buffer.from(manifestCRC).lastIndexOf("PK\x01\x02");
  assert(directory>0);
  manifestCRC[directory+16]^=1;
  const rescued=await readStartupArchive(new Blob([manifestCRC]),cut,async offset=>part(archive,offset),()=>{},undefined,true);
  assert.deepEqual(rescued,{...expected,recoveredVersion:0});
  const second=Buffer.from(manifestCRC).lastIndexOf("PK\x01\x02",directory-1);
  assert(second>0);
  manifestCRC[second+16]^=1;
  await assert.rejects(readStartupArchive(new Blob([manifestCRC]),cut,async offset=>part(archive,offset),()=>{},undefined,true));
  const taken=AssetVault.takeProjectAssets(opened.assets);
  assert.deepEqual(taken.capture(opened.document),vault.capture(editor.doc));
  assert.equal(opened.assets.at(-1)!.bytes.byteLength,0);
  const reopened=await readProjectInput(await encodeProjectArchive(opened.document,taken,{view:opened.view}));
  assert.deepEqual(reopened,expected);

  const corrupt=await archive.slice(0,cut).bytes();
  corrupt[cut-1]^=1;
  const damaged=new Blob([corrupt]);
  await assert.rejects(readStartupArchive(tail,cut,async offset=>part(damaged,offset),()=>{}));
  await assert.rejects(readStartupArchive(tail,cut,async offset=>part(archive.slice(0,cut-1),offset),()=>{}));
  const controller=new AbortController();
  await assert.rejects(readStartupArchive(tail,cut,async offset=>part(archive,offset),()=>controller.abort(),controller.signal),
    {name:"AbortError"});
});

test("a Windows preview leaves ZIP documents and attachments readable without adding entries",async()=>{
  const {editor,vault,files}=fixture();
  const blob=await encodeProjectArchive(editor.doc,vault);
  const preview=await attachBoardThumbnail(blob,png);
  assert.equal(await preview.slice(blob.size).text(),"MGCANVAS-PNG/1:"+png);
  assert.equal(await attachBoardThumbnail(preview,png),preview);
  assert.equal(await attachBoardThumbnail(blob,"x".repeat(65536)),blob);
  for(const input of [preview,await preview.bytes(),await projectArchiveWire(preview)]){
    const reopened=await readProjectInput(input);
    assert.deepEqual(reopened.document,JSON.parse(JSON.stringify(editor.doc)));
    assert.deepEqual(reopened.assets.map(a=>a.bytes),files.map(f=>f.bytes));
  }
});

test("the same asset snapshot can be retried after transferring bytes and releasing vault entries",()=>{
  const {editor,vault,files}=fixture();
  const capture=vault.captureSnapshot(editor.doc),first=capture();
  const transferred=structuredClone(first,{transfer:[...first.values()].map(bytes=>bytes.buffer)});
  vault.retain(new Set());
  assert.equal(vault.assetIds().length,0);
  assert.deepEqual([...transferred.values()],files.map(item=>item.bytes));
  transferred.values().next().value![0]^=0xff;
  assert.deepEqual([...capture().values()],files.map(item=>item.bytes));
});

test("the fast Base64 reader keeps the archive wire compact",()=>{
  assert.deepEqual(decodeBase64("AQ==",1),Uint8Array.of(1));
  for(const malformed of ["A Q=","AQ==    ","A Q = =\n","AA=A","AQ==AAAA","AB-_","A==="]){
    assert.throws(()=>decodeBase64(malformed,64),/资源编码不完整/);
  }
});

test("file paste, cross-board copy and deletion preserve original bytes and atomic history",()=>{
  const {editor,vault}=fixture("original"),selected=[...editor.selectedIds],before=editor.doc;
  const image=before.objects[selected[2]];
  assert(image.kind==="image");
  assert.deepEqual([image.width,image.height],[8,5]);
  assert.equal(editor.history.past.length,1);
  editor.undo();assert.deepEqual(editor.doc,demo);
  editor.redo();assert.deepEqual(editor.doc,before);
  const clipboard=decodeClipboard(encodeClipboard(captureClipboard(editor.doc,selected,vault)!))!;
  const target=new EditorSession(demo,camera),files=new AssetVault();
  assert(pasteClipboard(target,files,clipboard));
  const item=target.doc.objects[target.selectedIds[0]];assert(item.kind==="attachment");assert(item.assetId);
  assert.equal(item.name,"巡检记录.xlsx");assert.deepEqual(files.get(item.assetId)?.bytes,raw);
  assert(deleteBoardSelection(target));assert.equal(Object.keys(target.doc.assets).length,0);
  target.undo();assert.deepEqual(files.get(item.assetId)?.bytes,raw);
});

test("ZIP open rejects unfamiliar entries, a missing asset, and corrupt original bytes",async()=>{
  const {editor,vault}=fixture();
  const source=await encodeProjectArchive(editor.doc,vault);
  const corrupt=await source.bytes();
  // Resources are stored first. Flip a byte in the first local entry's payload.
  const header=new DataView(corrupt.buffer,corrupt.byteOffset,30);
  corrupt[30+header.getUint16(26,true)+header.getUint16(28,true)]^=0x80;
  const corruptBlob=new Blob([corrupt]);
  for(const input of [corrupt,corruptBlob,await projectArchiveWire(corruptBlob)])await assert.rejects(readProjectInput(input));
  assert.deepEqual((await readProjectStructure(corrupt)).document,JSON.parse(JSON.stringify(editor.doc)));
  for(const extra of [undefined,"../unexpected.bin"]){
    const zip=new ZipWriter(new BlobWriter(),{useWebWorkers:false});
    await zip.add("board.json",new TextReader(JSON.stringify({format:"mg-canvas.archive",version:1,document:editor.doc})));
    if(extra)await zip.add(extra,new TextReader("unlisted"));
    await assert.rejects(readProjectInput(await zip.close()),/清单或资源|Unsafe filename/);
  }
});

async function corruptEntries(source:Blob,...names:string[]){
  const zip=new ZipReader(new BlobReader(source),{useWebWorkers:false});
  const bytes=await source.bytes();
  try{
    const entries=await zip.getEntries();
    for(const name of names){
      const entry=entries.find(item=>item.filename===name);
      assert(entry&&entry.compressedSize>0,name);
      const header=new DataView(bytes.buffer,entry.offset,30);
      const start=entry.offset+30+header.getUint16(26,true)+header.getUint16(28,true);
      bytes[start+Math.floor(entry.compressedSize/2)]^=0x40;
    }
  }finally{await zip.close();}
  return new Blob([bytes]);
}

test("the archive keeps three versions including current, without rotating an unchanged CLI rewrite",async()=>{
  const {editor,vault}=fixture();
  const write=(title:string,when:number,previous?:Blob)=>encodeProjectArchive(editor.doc,vault,{title},previous,when);
  const first=await write("first",1);
  const mirror=await readProjectInput(await corruptEntries(first,"board.json"));
  assert.equal(mirror.recoveredVersion,0);
  assert.equal(mirror.title,"first");
  const second=await write("second",2,first),third=await write("third",3,second),fourth=await write("fourth",4,third);
  const identical=await write("fourth",5,fourth);
  assert.deepEqual(await identical.bytes(),await fourth.bytes());
  const rearranged=Object.fromEntries(Object.entries(editor.doc).reverse()) as typeof editor.doc;
  const same=await encodeProjectArchive(rearranged,vault,{title:"fourth"},identical,6);
  assert.deepEqual(await same.bytes(),await fourth.bytes());
  for(const input of [fourth,await fourth.bytes(),await projectArchiveWire(fourth)]){
    assert.deepEqual((await listProjectVersions(input)).map(v=>[v.index,v.title,v.savedAt]),[[0,"fourth",4],[1,"third",3],[2,"second",2]]);
    const restored=await readProjectVersion(input,2);
    assert.equal(restored.title,"second");
    assert.deepEqual(restored.assets,mirror.assets);
  }
  await assert.rejects(readProjectVersion(fourth,3),/版本不存在/);
  await assert.rejects(readProjectVersion(first,1));
  const foreign=await encodeProjectArchive({...editor.doc,id:"other"},vault,{},fourth);
  assert.equal((await listProjectVersions(foreign)).length,1);
});

test("large mirror and primary have independent streams, CRC checks and frozen published objects",async()=>{
  const {document:doc}=largeBoard(2400);
  const first=await writeProjectArchive(doc,new Map(),{title:"earlier"});
  const second=await writeProjectArchive(doc,new Map(),{title:"newer"},undefined,first);
  const reader=new ZipReader(new BlobReader(second),{useWebWorkers:false});
  try{
    const entries=await reader.getEntries();
    const [mirror,main]=entries.slice(-2);
    assert(!mirror.directory&&!main.directory);
    assert(mirror.uncompressedSize>64*1024);
    assert.equal(mirror.compressionMethod,8);
    assert.equal(main.compressionMethod,8);
    assert(mirror.offset+mirror.compressedSize<main.offset);
    assert.deepEqual(await mirror.getData(new Uint8ArrayWriter(),{checkSignature:true}),
      await main.getData(new Uint8ArrayWriter(),{checkSignature:true}));
  }finally{await reader.close();}
  assert(await verifyVersion(second));
  const badMain=await corruptEntries(second,"board.json");
  assert(!await verifyVersion(badMain));
  const current=await readValidatedProjectInput(badMain);
  assert.equal(current.recoveredVersion,0);
  assert.equal(current.title,"newer");
  assert.deepEqual(current.document.order,doc.order);
  const shape=current.document.objects["s-0"];
  assert(shape.kind==="shape"&&Object.isFrozen(shape.at));
  const both=await corruptEntries(badMain,"history/0.json");
  const previous=await readValidatedProjectInput(both);
  assert.equal(previous.recoveredVersion,1);
  assert.equal(previous.title,"earlier");
  assert(Object.isFrozen(previous.document.objects["s-0"]));
});

test("background version encoding is stable and recovery re-encoding never consumes originals",async()=>{
  const {editor,vault}=fixture(),doc=editor.doc;
  const capture=vault.captureSnapshot(doc),frame={doc,vault,camera,names:{title:"版本"}};
  const signal=new AbortController().signal;
  const first=await encodeVersion(frame,capture);
  const project=await readValidatedProjectInput(first);
  vault.retain(new Set());
  assert.deepEqual(await (await encodeVersion(frame,capture)).bytes(),await first.bytes());
  assert.equal((await listProjectVersions(first))[0].savedAt,undefined);
  const copied=await archiveForOpen(project,{title:"copy"},signal,first);
  for(const version of [0,1]){
    const reopened=await readProjectVersion(copied,version);
    assert.deepEqual(reopened.assets,project.assets);
    assert.deepEqual(new AssetVault(reopened.assets).capture(reopened.document),capture());
  }
  await assert.rejects(archiveForOpen(project,{},AbortSignal.abort()),{name:"AbortError"});
});

test("sharing never confuses different byte offsets, renamed resources, or a changed trailing byte",async()=>{
  const size=4099;
  function snapshot(ids:string[],values:number[]){
    const assets=new Map<string,Uint8Array>(),metas:Record<string,{id:string;mime:"application/octet-stream";byteLength:number}>={};
    for(const [i,id] of ids.entries()){
      const bytes=new Uint8Array(size+i+1).subarray(i+1);
      bytes[size-1]=values[i];
      assets.set(id,bytes);
      metas[id]={id,mime:"application/octet-stream",byteLength:size};
    }
    return {doc:{...demo,assets:metas},assets};
  }
  const snapshots=[snapshot(["a","b","d"],[1,2,3]),snapshot(["a","c","d"],[1,3,2]),snapshot(["a","c","d"],[4,3,2])];
  let archive:Blob|undefined;
  for(const {doc,assets} of snapshots)archive=await writeProjectArchive(doc,assets,{},undefined,archive);
  for(const [index,expected] of snapshots.reverse().entries()){
    const saved=await readProjectVersion(archive!,index);
    assert.deepEqual(new AssetVault(saved.assets).capture(saved.document),expected.assets);
  }
  const reader=new ZipReader(new BlobReader(archive!),{useWebWorkers:false});
  try{assert.equal((await reader.getEntries()).filter(f=>f.filename.endsWith(".bin")).length,4);}
  finally{await reader.close();}
});

test("a damaged manifest falls back independently through mirror and validated previous generations",async()=>{
  const vault=new AssetVault();
  const a=await encodeProjectArchive(demo,vault,{title:"oldest"},undefined,11);
  const b=await encodeProjectArchive(demo,vault,{title:"previous"},a,12);
  const c=await encodeProjectArchive(demo,vault,{title:"current"},b,13);
  const broken=await corruptEntries(c,"board.json");
  assert.equal((await listProjectVersions(broken))[0].recovered,true);
  assert.equal((await readProjectVersion(broken,0)).recoveredVersion,0);
  const fallback=await corruptEntries(broken,"history/0.json");
  assert.equal((await readProjectInput(fallback)).recoveredVersion,1);
  await assert.rejects(readProjectVersion(fallback,0));
  const older=await corruptEntries(fallback,"history/1.json");
  const result=await readProjectInput(older);
  assert.equal(result.recoveredVersion,2);
  assert.equal(result.title,"oldest");
  assert.deepEqual((await listProjectVersions(older)).map(v=>v.unavailable),[true,true,undefined]);
  const repaired=await encodeProjectArchive(demo,vault,{title:"new"},older);
  assert.match(repaired.historyWarning!,/损坏/);
  assert.equal((await readProjectInput(repaired)).historyWarning,repaired.historyWarning);
  assert.equal((await readProjectVersion(repaired,1)).title,"oldest");
  await assert.rejects(readProjectInput(await corruptEntries(older,"history/2.json")));
});

test("interactive recovery saves recent edits despite a repeated numbering bug in both current manifests",async()=>{
  const invalid={...demo,scriptObjects:{ids:{},last:{unknown:1}}};
  const manifest=(title:string,document:unknown)=>JSON.stringify({format:"mg-canvas.archive",version:1,title,document,
    historyCount:2,historyAssets:0});
  const current=manifest("latest",invalid),previous=JSON.stringify({format:"mg-canvas.archive",version:1,
    title:"previous",document:demo,assetEntries:{}});
  const damaged=async(source:string,older=previous)=>{
    const writer=new ZipWriter(new BlobWriter(),{useWebWorkers:false});
    await writer.add("board.json",new TextReader(source));
    await writer.add("history/0.json",new TextReader(source));
    await writer.add("history/1.json",new TextReader(older));
    return writer.close();
  };
  for(const text of [current,current.slice(0,-1)+",}"]){
    const source=await damaged(text);
    assert.equal((await readValidatedProjectInput(source)).title,"previous");
    for(const data of [source,await source.bytes(),await projectArchiveWire(source)]){
      const copy=await readRecoverableProjectInput(data);
      assert.equal(copy.title,"latest");
      assert.ok(copy.rescueIssues?.some(issue=>issue.path.includes("scriptObjects")));
      assert.deepEqual(copy.document.order,demo.order);
      const archive=await encodeProjectArchive(copy.document,new AssetVault(copy.assets),copy,source);
      const reopened=await readValidatedProjectInput(archive);
      assert.equal(reopened.rescueIssues,undefined);
      assert.equal(reopened.recoveredVersion,undefined);
      assert.deepEqual(reopened.document,copy.document);
      assert.equal((await readProjectVersion(archive,1)).title,"previous");
    }
  }
  const unknown=await damaged(manifest("future",{...demo,schemaVersion:9999}));
  assert.equal((await readRecoverableProjectInput(unknown)).title,"previous");
  const noCompleteVersion=await damaged("{",JSON.stringify({...JSON.parse(previous),document:invalid}));
  await assert.rejects(readValidatedProjectInput(noCompleteVersion));
  const earlier=await readRecoverableProjectInput(noCompleteVersion);
  assert.equal(earlier.title,"previous");
  assert.equal(earlier.recoveredVersion,1);
  assert.deepEqual(earlier.document.order,demo.order);
  assert.ok(earlier.rescueIssues?.some(issue=>issue.path==="scriptObjects"));
  const aborted=AbortSignal.abort();
  await assert.rejects(readRecoverableProjectInput(unknown,aborted),{name:"AbortError"});
});

test("a missing or corrupt ZIP attachment only affects its owners, including a late startup read",async()=>{
  const {editor,vault}=fixture(),original=await encodeProjectArchive(editor.doc,vault);
  const attachment=editor.doc.objects[editor.selectedIds[0]];
  assert.equal(attachment.kind,"attachment");
  const key=attachment.assetId;assert(key);
  const damaged=await corruptEntries(original,"assets/"+encodeURIComponent(key)+".bin");
  await assert.rejects(readValidatedProjectInput(damaged));
  const cut=Math.floor(damaged.size/2),previews:ValidatedDocument[]=[];
  let attempts=0;
  await assert.rejects(readStartupArchive(original.slice(cut),cut,()=>original.slice(0,cut).arrayBuffer(),
    ()=>{attempts++;throw new Error("view replaced");},undefined,false,true),/view replaced/);
  assert.equal(attempts,1);
  for(const repaired of [await readRecoverableProjectInput(damaged),
    await readStartupArchive(damaged.slice(cut),cut,()=>damaged.slice(0,cut).arrayBuffer(),doc=>previews.push(doc),undefined,false,true)]){
    assert.deepEqual(repaired.document.order,editor.doc.order);
    assert.ok(repaired.rescueIssues?.some(i=>i.objectId===attachment.id&&i.placeholder));
    assert.equal(repaired.assets.length,2);
    for(const item of repaired.assets)assert.deepEqual(item.bytes,vault.get(item.meta.id)!.bytes);
    const copy=await encodeProjectArchive(repaired.document,new AssetVault(repaired.assets));
    assert.deepEqual((await readValidatedProjectInput(copy)).document,repaired.document);
  }
  assert.equal(previews.at(-1)?.objects[attachment.id].kind,"shape");
});

test("a changed or deleted attachment retains old bytes and shared originals occupy only one entry",async()=>{
  const {editor,vault}=fixture();
  const doc=editor.doc,originals=vault.capture(doc);
  const id=Object.values(doc.assets).find(meta=>"byteLength" in meta&&meta.byteLength===raw.length)!.id;
  const first=await writeProjectArchive(doc,originals);
  const changed=new Map(originals);changed.set(id,raw.slice().reverse());
  const second=await writeProjectArchive(doc,changed,{},undefined,first);
  const broken=await corruptEntries(second,"assets/"+encodeURIComponent(id)+".bin");
  const restored=await readProjectInput(broken);
  assert.equal(restored.recoveredVersion,1);
  assert.deepEqual(restored.assets.find(a=>a.meta.id===id)?.bytes,raw);
  const previews:string[]=[];
  const split=Math.floor(broken.size/2);
  const startup=await readStartupArchive(broken.slice(split),split,()=>broken.slice(0,split).arrayBuffer(),doc=>previews.push(doc.id));
  assert.equal(startup.recoveredVersion,1);assert.deepEqual(previews,[doc.id]);
  assert(deleteBoardSelection(editor));
  const third=await writeProjectArchive(editor.doc,new Map(),{},undefined,second);
  const zip=new ZipReader(new BlobReader(third),{useWebWorkers:false});
  try{
    const entries=await zip.getEntries();
    assert.equal(entries.filter(e=>e.filename.startsWith("history/assets/")).length,4);
    assert(!entries.some(e=>e.filename.startsWith("assets/")));
  }finally{await zip.close();}
  assert.equal((await readProjectInput(third)).assets.length,0);
  for(const [i,expected] of [[1,changed],[2,originals]] as const){
    const version=await readProjectVersion(third,i);
    assert.deepEqual(new AssetVault(version.assets).capture(version.document),expected);
  }
  const damaged=await corruptEntries(third,"history/assets/0.bin");
  assert.equal((await readProjectInput(damaged)).recoveredVersion,undefined);
  assert.equal((await listProjectVersions(damaged))[1].unavailable,true);
  await assert.rejects(readProjectVersion(damaged,1));
  assert.equal((await readProjectVersion(damaged,2)).assets.length,3);
});

test("an oversized history drops the oldest resources and reports the reduction after reopening",async()=>{
  const {editor,vault}=fixture(),doc=editor.doc;
  const file=Object.values(doc.assets).find(meta=>"byteLength" in meta&&meta.byteLength===raw.length)!;
  const resized=(byteLength:number)=>({...doc,assets:{...doc.assets,[file.id]:{...file,byteLength}}});
  const assets=new Map(vault.capture(doc)),previous=new ZipWriter(new BlobWriter(),{useWebWorkers:false});
  const previousSize=47*1024*1024,currentSize=26*1024*1024;
  for(const [id,bytes] of assets){
    const data=id===file.id?new Uint8Array(previousSize):bytes;
    await previous.add("assets/"+encodeURIComponent(id)+".bin",new Uint8ArrayReader(data),{level:6});
  }
  await previous.add("board.json",new TextReader(JSON.stringify({format:"mg-canvas.archive",version:1,document:resized(previousSize)})));
  assets.set(file.id,new Uint8Array(currentSize));
  const saved=await writeProjectArchive(resized(currentSize),assets,{},undefined,await previous.close());
  assert.match(saved.historyWarning!,/容量/);
  const reopened=await readProjectInput(saved);
  assert.equal(reopened.historyWarning,saved.historyWarning);
  assert.equal(reopened.assets.find(item=>item.meta.id===file.id)?.bytes.length,currentSize);
  assert.equal((await listProjectVersions(saved)).length,1);
});

test("large original images share consent with cumulative storage and survive an archive above 72 MiB",async()=>{
  const {editor,vault}=fixture(),before=editor.doc,revision=editor.history.revision;
  const seed=vault.byteLength,seen:string[]=[];
  const imports=new LargeAssetImports(vault,async reason=>{seen.push(reason);return seen.length>1;});
  const at={x:0,y:0},current=()=>true;
  const insert=(files:Parameters<typeof commitCanvasFiles>[2])=>imports.run(current,()=>
    commitCanvasFiles(editor,vault,files,at,editor.generation));
  const attachment={name:"full.bin",bytes:new Uint8Array(MAX_TOTAL_ASSET_BYTES-seed)};
  assert(await insert([attachment]));
  assert.equal(vault.byteLength,MAX_TOTAL_ASSET_BYTES);
  assert(await insert([attachment]));
  assert.deepEqual(seen,[]); // identical bytes cost nothing
  const extra={name:"extra.bin",bytes:Uint8Array.of(1)};
  const full=editor.doc;
  assert.equal(await insert([extra]),undefined);
  assert.equal(editor.doc,full);
  assert.equal(editor.history.revision,revision+2);
  assert.equal(vault.byteLength,MAX_TOTAL_ASSET_BYTES);
  assert(!vault.largeAssets);
  const picture={name:"large.svg",bytes:new TextEncoder().encode(
    '<svg xmlns="http://www.w3.org/2000/svg" width="6500" height="4000"/>'+" ".repeat(MAX_IMAGE_BYTES)),
    image:{mime:"image/svg+xml" as const,pixelWidth:6500,pixelHeight:4000}};
  assert(await insert([extra,picture]));
  assert(await insert([{name:"extra2.bin",bytes:new Uint8Array(17*1024*1024)}]));
  assert.deepEqual(seen,["total","total"]);
  assert.equal(editor.history.revision,revision+4);
  const archive=await projectDownload(editor.doc,vault,{},"archive",new AbortController().signal);
  assert(archive.size>72*1024*1024);
  const opened=await readValidatedProjectInput(archive);
  assert.equal(opened.largeAssets,true);
  const restored=AssetVault.takeProjectAssets(opened.assets);
  assert.equal(restored.byteLength,vault.byteLength);
  const photo=Object.values(opened.document.assets).find(meta=>meta.mime==="image/svg+xml")!;
  assert.deepEqual(restored.get(photo.id)?.bytes,picture.bytes);
  assert.throws(()=>checkAssetSize(MAX_BOARD_ASSET_BYTES+1),/192 MiB/);
  const ordinary=new AssetVault();
  assert.throws(()=>ordinary.add({meta:photo,bytes:picture.bytes}),AssetCapacityError);
  assert.equal(editor.doc.order.length,before.order.length+5);
});

test("a legacy ZIP or JSON can seed history without changing the old project",async()=>{
  const vault=new AssetVault(),zip=new ZipWriter(new BlobWriter(),{useWebWorkers:false});
  await zip.add("board.json",new TextReader(JSON.stringify({format:"mg-canvas.archive",version:1,document:demo,title:"old"})));
  for(const previous of [await zip.close(),encodeProject(demo,vault,{title:"old"})]){
    assert.equal((await listProjectVersions(previous)).length,1);
    const current=await encodeProjectArchive(demo,vault,{title:"latest"},previous,20);
    assert.equal((await readProjectVersion(current,1)).title,"old");
    assert.equal((await readProjectVersion(previous,0)).title,"old");
  }
});

import {test} from "node:test";
import assert from "node:assert/strict";
import {BlobReader,BlobWriter,TextReader,Uint8ArrayWriter,ZipReader,ZipWriter} from "@zip.js/zip.js/lib/zip-core-custom.js";
import {demo} from "../app/demo.ts";
import {projectDownload,projectManifestDownload} from "../app/project-transfer.ts";
import {createValidatedHistory} from "../core/history.ts";
import type {ValidatedDocument} from "../core/document.ts";
import {attachBoardThumbnail} from "../app/board-thumbnail.ts";
import {commitCanvasFiles} from "../features/attachments.ts";
import type {ImagePlacementSize} from "../features/standalone.ts";
import {captureClipboard,decodeClipboard,encodeClipboard,pasteClipboard} from "../features/clipboard.ts";
import {deleteBoardSelection} from "../features/flow.ts";
import {AssetVault} from "../features/image-assets.ts";
import {decodeBase64,encodeProject,encodeValidatedProject} from "../platform/project.ts";
import {MAX_PROJECT_ARCHIVE_BYTES} from "../platform/project-format.ts";
import {isEncryptedProject} from "../platform/project-format.ts";
import {encodeProjectArchive,projectArchiveWire,PROJECT_TRANSFER_CHUNK,readProjectInput,readProjectStructure,readStartupArchive,writeProjectArchive,writeProjectManifest} from "../platform/project-archive.ts";
import {EditorSession} from "../session/editor.ts";
import {png} from "./fixtures/images.ts";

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
    assert.equal(entries.length,4);
    assert.equal(entries.at(-1)!.filename,"board.json");
    assert.equal(entries.at(-1)!.compressionMethod,8);
    assert(entries.slice(0,-1).every(entry=>entry.compressionMethod===0));
    const board=entries.at(-1)!;assert(!board.directory);
    const manifest=await board.getData(new Uint8ArrayWriter());
    assert(!new TextDecoder().decode(manifest).includes("base64"));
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
  const item=target.doc.objects[target.selectedIds[0]];assert(item.kind==="attachment");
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

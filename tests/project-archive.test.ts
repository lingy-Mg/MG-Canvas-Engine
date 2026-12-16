import {test} from "node:test";
import assert from "node:assert/strict";
import {BlobReader,BlobWriter,TextReader,Uint8ArrayWriter,ZipReader,ZipWriter} from "@zip.js/zip.js/lib/zip-core-custom.js";
import {demo} from "../app/demo.ts";
import {attachBoardThumbnail} from "../app/board-thumbnail.ts";
import {commitCanvasFiles} from "../features/attachments.ts";
import type {ImagePlacementSize} from "../features/standalone.ts";
import {captureClipboard,decodeClipboard,encodeClipboard,pasteClipboard} from "../features/clipboard.ts";
import {deleteBoardSelection} from "../features/flow.ts";
import {AssetVault} from "../features/image-assets.ts";
import {decodeBase64,encodeProject} from "../platform/project.ts";
import {encodeProjectArchive,projectArchiveWire,readProjectInput,readProjectStructure} from "../platform/project-archive.ts";
import {EditorSession} from "../session/editor.ts";
import {png} from "./fixtures/images.ts";

const camera={offset:{x:0,y:0},zoom:1},raw=Uint8Array.of(0,1,255,50);
function fixture(imageSize?:ImagePlacementSize){
  const editor=new EditorSession(demo,camera),vault=new AssetVault();
  const files=[{name:"巡检记录.xlsx",bytes:raw},{name:"空.txt",bytes:new Uint8Array()},
    {name:"图.png",bytes:Uint8Array.from(Buffer.from(png,"base64")),image:{mime:"image/png" as const,pixelWidth:8,pixelHeight:5}}];
  assert(commitCanvasFiles(editor,vault,files,{x:100,y:50},editor.generation,imageSize));
  return {editor,vault,files};
}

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

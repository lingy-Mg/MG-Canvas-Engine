import {test} from "node:test";
import assert from "node:assert/strict";
import type {TFile} from "obsidian";
import type {BoardObject} from "../core/document.ts";
import {AssetVault} from "../features/image-assets.ts";
import {encodeProjectArchive,readValidatedProjectInput} from "../platform/project-archive.ts";
import {exportCanvas,exportCanvasBundle,importCanvas} from "../obsidian-plugin/convert.ts";
import {planMedia} from "../obsidian-plugin/canvas-media.ts";
import {canvasDestination,saveCanvasCopy} from "../obsidian-plugin/src/canvas-export.ts";
import {png} from "./fixtures/images.ts";

const encode=(s:string)=>new TextEncoder().encode(s);
const image=Uint8Array.from(Buffer.from(png,"base64"));
const header=encode("%PDF-1.7\n%%EOF\n");
const picture={id:"picture",mime:"image/png",pixelWidth:8,pixelHeight:5} as const;
const box={at:{x:15,y:30},width:180,height:130,rotation:0};
async function snapshot(name="附件.pdf",bytes:Uint8Array=header){
  const attachment={id:"pdf",mime:"application/octet-stream",byteLength:bytes.length} as const;
  const objects:Record<string,BoardObject>={
    a:{...box,kind:"image",id:"a",assetId:picture.id},
    b:{...box,kind:"image",id:"b",assetId:picture.id},
    c:{...box,kind:"attachment",id:"c",name,assetId:attachment.id},
    d:{...box,kind:"shape",id:"d",shape:"rect",fill:"#ffffff",stroke:"#101010",cornerRadius:5,
      label:"原文\n![[插图.png|256]]\n[[文件.pdf#page=2|二页]]",content:{kind:"markdown",fontSize:16,media:[
        {assetId:picture.id,path:"插图.png",name:"插图.png",width:8,height:5},
        {assetId:attachment.id,path:"文件.pdf",name:"附件.pdf"}]}}
  };
  const vault=new AssetVault([{meta:picture,bytes:image},{meta:attachment,bytes}]);
  const zip=await encodeProjectArchive({schemaVersion:1,id:"data",theme:"paper",objects,order:Object.keys(objects),
    assets:{picture,pdf:attachment}},vault);
  return zip.arrayBuffer();
}

function fixture(){
  const files=new Map<string,TFile>(),contents=new Map<TFile,ArrayBuffer>();
  function create(path:string,bytes:ArrayBuffer){
    if(files.has(path))throw new Error("文件已存在");
    const file={path,stat:{size:bytes.byteLength}} as TFile;
    files.set(path,file);
    contents.set(file,bytes);
    return file;
  }
  const vault={
    create:async(path:string,text:string)=>create(path,encode(text).buffer),
    createBinary:async(path:string,bytes:ArrayBuffer)=>create(path,bytes.slice(0)),
    readBinary:async(file:TFile)=>contents.get(file)!,
    read:async(file:TFile)=>new TextDecoder().decode(contents.get(file)!),
    delete:async(file:TFile)=>{assert.equal(files.get(file.path),file);contents.delete(file);files.delete(file.path);},
    getAbstractFileByPath:(path:string)=>files.get(path)??null,
  };
  const board=create("库/画板.mgcanvas",encode("原件").buffer);
  const original=create("库/画板.canvas",encode("已有画布").buffer);
  return {vault,files,contents,board,original,target:canvasDestination(vault,board.path)};
}

test("Canvas media copy creates only referenced siblings, preserving bytes and shared references",async()=>{
  const {vault,files,board,target,original}=fixture(),bytes=await snapshot();
  await assert.rejects(exportCanvas(bytes),/另存附件/);
  const bundle=await exportCanvasBundle(bytes,target.prefix);
  assert.equal(bundle.media.length,2);
  assert.equal(target.path,"库/画板 2.canvas");
  assert.equal(files.size,2);
  const copy=await saveCanvasCopy(vault,board,target,bundle);
  assert.equal(files.size,5);
  const {nodes}=JSON.parse(await vault.read(copy));
  const [a,b,c,d]=nodes;
  assert.equal(a.type,"file");
  assert.equal(a.file,b.file);
  assert.equal(a.file,target.prefix+"1.png");
  assert.equal(c.file,target.prefix+"2.pdf");
  assert.equal(d.text,"原文\n![["+a.file+"|256]]\n[["+c.file+"#page=2|二页]]");
  assert.deepEqual(new Uint8Array(await vault.readBinary(files.get(a.file)!)),image);
  assert.deepEqual(new Uint8Array(await vault.readBinary(files.get(c.file)!)),header);
  assert.equal(await vault.read(board),"原件");
  assert.equal(await vault.read(original),"已有画布");
  const reopened=await readValidatedProjectInput(new Uint8Array(await importCanvas(bundle.json,"副本")));
  assert.equal(reopened.document.order.length,4);
  assert.deepEqual(reopened.assets,[]);
});

test("Canvas export rejects invalid types, traversal, and occupied media before creating files",async()=>{
  const {vault,files,board,target}=fixture();
  await assert.rejects(exportCanvasBundle(await snapshot("example.exe"),target.prefix),/PDF/);
  await assert.rejects(exportCanvasBundle(await snapshot("example.pdf",encode("invalid")),target.prefix),/PDF/);
  await assert.rejects(exportCanvasBundle(await snapshot(),"../unsafe-"),/库内路径/);
  assert.throws(()=>planMedia(Array(257).fill({meta:picture,bytes:image}),target.prefix),/256/);
  const bundle=await exportCanvasBundle(await snapshot(),target.prefix);
  const other={...bundle.media[0],path:target.prefix+"1.exe"};
  await assert.rejects(saveCanvasCopy(vault,board,target,{...bundle,media:[other]}),/路径/);
  const occupied=await vault.create(bundle.media[1].path,"已存在");
  await assert.rejects(saveCanvasCopy(vault,board,target,bundle),/文件已存在/);
  assert.equal(await vault.read(occupied),"已存在");
  assert.equal(files.size,3);
  board.path="库/新名.mgcanvas";
  await assert.rejects(saveCanvasCopy(vault,board,target,bundle),/画板已移动/);
});

test("A failed canvas or attachment write rolls back only unchanged files from this export",async()=>{
  const {vault,files,contents,board,target}=fixture();
  const bundle=await exportCanvasBundle(await snapshot(),target.prefix);
  const {createBinary}=vault;
  vault.createBinary=async(path,bytes)=>{
    if(path.endsWith(".pdf"))throw new Error("附件写入失败");
    return createBinary(path,bytes);
  };
  await assert.rejects(saveCanvasCopy(vault,board,target,bundle),/附件写入失败/);
  assert.equal(files.size,2);
  vault.createBinary=createBinary;
  vault.create=async()=>{throw new Error("画布写入失败");};
  await assert.rejects(saveCanvasCopy(vault,board,target,bundle),/画布写入失败/);
  assert.equal(files.size,2);
  const changed=bundle.media[0].path;
  vault.create=async()=>{
    contents.set(files.get(changed)!,encode("同步修改").buffer);
    throw new Error("同步冲突");
  };
  await assert.rejects(saveCanvasCopy(vault,board,target,bundle),/同步冲突.*请检查/);
  assert.equal(files.size,3);
  assert.equal(await vault.read(files.get(changed)!),"同步修改");
  assert.equal(await vault.read(board),"原件");
});

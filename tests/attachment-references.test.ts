import {test} from "node:test";
import assert from "node:assert/strict";
import {readDocument,objectAssetIds,validateDocument} from "../core/document.ts";
import {absoluteSource,referenceTo,validReference} from "../core/attachment-reference.ts";
import {EditorSession} from "../session/editor.ts";
import {attachmentSizeLabel,commitCanvasFiles} from "../features/attachments.ts";
import {attachments,hasReferences,planAttachments,rebaseReferences,uniqueFilename} from "../features/attachment-references.ts";
import {AssetVault} from "../features/image-assets.ts";
import {captureClipboard,encodeClipboard,decodeClipboard,pasteClipboard} from "../features/clipboard.ts";
import {archiveHasReferences,encodeProjectArchive,readProjectInput} from "../platform/project-archive.ts";
import {projectDownload} from "../app/project-transfer.ts";
import {settingsFor,visibleSettings} from "../app/settings-catalog.ts";
import {HostBoard,openSnapshot} from "../platform/shared-board.ts";
import {buildScene} from "../scene/board.ts";
import {attachmentOptions} from "../app/attachment-output.ts";
import type {AttachmentFiles} from "../app/attachment-files.ts";
import {cacheFixture} from "./fixtures/cache-images.ts";

const base="C:/团队/排期.mgcanvas",dest="D:/work/排期.mgcanvas";
const empty=readDocument({id:"board",schemaVersion:1,theme:"paper",objects:{},assets:{},order:[]});
const camera={offset:{x:0,y:0},zoom:1};
const link={name:"报价.csv",reference:referenceTo("C:/团队/报价.csv",base),size:20*1024*1024};
const other={...link,reference:referenceTo("D:/work/报价.csv",base)};
const embedded={name:"报价.csv",bytes:Uint8Array.of(1,2,3)};
function board(files=[link,other,link,embedded]){
  const editor=new EditorSession(empty,camera),vault=new AssetVault();
  assert(commitCanvasFiles(editor,vault,files,{x:0,y:0},editor.generation));
  return {editor,vault,doc:editor.doc};
}
const noRead=async()=>{throw new Error("unexpected source read");};
test("links are strictly data, scoped to a board or a local path",()=>{
  assert.deepEqual(link.reference,{kind:"relative",path:"./报价.csv"});
  assert.equal(absoluteSource(link.reference,dest),"D:/work/报价.csv");
  assert.equal(referenceTo("C:\\团队\\资料\\合同.pdf",base).path,"./资料/合同.pdf");
  assert.equal(referenceTo("C:/团队2/资料/合同.pdf",base).kind,"absolute");
  assert.equal(referenceTo("c:/Work/notes.pdf","C:/work/report.mgcanvas").path,"./notes.pdf");
  assert.equal(referenceTo("/Users/a/data.csv","/Users/a/board.mgcanvas").path,"./data.csv");
  for(const path of ["../file","./..","./sub/../file","./../x","./a//z","./x:y","./a\\b","./a\u0000","./"])assert(!validReference({kind:"relative",path}));
  for(const path of ["//server/file","http://site","D:note","/a/../f","file://x"])assert(!validReference({kind:"absolute",path}));
  const {doc}=board([link]),item=attachments(doc)[0];
  for(const mixed of [{assetId:"bad"},{web:{}},{reference:{...link.reference,bytes:"raw"}}])
    assert(validateDocument({...doc,objects:{[item.id]:{...item,...mixed}}}).length);
  assert(validateDocument({...doc,schemaVersion:15}).length);
  assert(validateDocument({...empty,schemaVersion:16}).length);
});
test("20 MiB linked files use no assets, preview offline, survive undo, clipboard, ZIP and editable JSON",async()=>{
  const {editor,vault,doc}=board([link]);
  assert.equal(doc.schemaVersion,16);
  assert.equal(vault.byteLength,0);
  assert.deepEqual(objectAssetIds(attachments(doc)[0]),[]);
  assert(buildScene(doc)[0].filePreview);
  editor.undo();assert.deepEqual(editor.doc,empty);editor.redo();assert.deepEqual(editor.doc,doc);
  const clip=decodeClipboard(encodeClipboard(captureClipboard(doc,doc.order,vault)!));
  assert(clip);
  assert(pasteClipboard(editor,vault,clip,{}));
  assert.equal(attachments(editor.doc).length,2);
  for(const encoding of ["archive","editable"] as const){
    const blob=await projectDownload(doc,vault,{},encoding,new AbortController().signal);
    assert(blob.size<20000);
    const result=await readProjectInput(blob);
    assert.deepEqual(result.document,JSON.parse(JSON.stringify(doc)));
    assert.deepEqual(result.assets,[]);
  }
});
test("Save As changes the snapshot only and the first save uses the chosen destination",()=>{
  const {doc}=board();
  const rebased=rebaseReferences(doc,base,dest);
  assert.deepEqual(attachments(rebased).map(o=>o.reference?.path),["C:/团队/报价.csv","./报价.csv","C:/团队/报价.csv",undefined]);
  assert.equal(attachments(doc)[0].reference?.path,"./报价.csv");
  assert.equal(attachments(rebaseReferences(board([other]).doc,undefined,dest))[0].reference?.path,"./报价.csv");
  assert.equal(attachments(rebaseReferences(doc,base,null))[0].reference?.path,"C:/团队/报价.csv");
});
test("exports are standalone, re-read current sources and never change the live board or vault",async()=>{
  const {doc,editor,vault}=board(),original=JSON.stringify(doc),revision=editor.history.revision;
  let reads=0;
  for(const encoding of ["archive","editable"] as const){
    for(const version of [4,8]){
      const planned=await planAttachments(doc,vault,{mode:"embed"},async item=>{
        reads++;return Uint8Array.of(version,item.reference!.kind==="relative"?0:1);
      },"排期.mgcanvas",base,dest);
      assert.equal(planned.doc.schemaVersion,1);
      assert.equal(planned.files.length,0);
      const reopened=await readProjectInput(await projectDownload(planned.doc,planned.vault,{},encoding,new AbortController().signal));
      assert(!JSON.stringify(reopened.document).includes("D:/"));
      assert.deepEqual(attachments(reopened.document).map(o=>[...reopened.assets.find(a=>a.meta.id===o.assetId)!.bytes]),[[version,0],[version,1],[version,0],[1,2,3]]);
    }
  }
  const signal=new AbortController().signal;
  const parent=await encodeProjectArchive(doc,vault);
  const current=await planAttachments(doc,vault,{mode:"embed"},async()=>Uint8Array.of(2),"board.mgcanvas");
  assert(await archiveHasReferences(await projectDownload(current.doc,current.vault,{},"archive",signal,undefined,parent)));
  assert(!await archiveHasReferences(await projectDownload(current.doc,current.vault,{},"archive",signal)));
  assert.equal(reads,8);
  await assert.rejects(planAttachments(doc,vault,{mode:"embed"},noRead,"排期.mgcanvas"),/报价.csv/);
  assert.equal(JSON.stringify(editor.doc),original);
  assert.equal(editor.history.revision,revision);
  assert.equal(vault.byteLength,3);
});
test("flat packages number conflicts and deduplicate sources, while ordinary links preserve missing originals",async()=>{
  const {doc,vault}=board();
  const pack=await planAttachments(doc,vault,{mode:"link",pack:true},noRead,"排期.mgcanvas",base,dest);
  assert.deepEqual(pack.files.map(f=>f.name),["报价.csv","报价 (2).csv","报价 (3).csv"]);
  assert.equal(pack.vault.byteLength,0);
  assert.deepEqual(pack.doc.assets,{});
  const opened=await readProjectInput(await encodeProjectArchive(pack.doc,pack.vault));
  assert.deepEqual(attachments(opened.document).map(o=>o.reference?.path),["./报价.csv","./报价 (2).csv","./报价.csv","./报价 (3).csv"]);
  const plain=await planAttachments(doc,vault,{mode:"link",pack:false},noRead,"排期.mgcanvas",base,dest);
  assert.equal(plain.files.length,1);
  assert.equal(attachments(plain.doc)[0].reference?.path,"C:/团队/报价.csv");
  assert.equal(attachments(plain.doc)[1].reference?.path,"./报价.csv");
  assert.notEqual(attachments(plain.doc)[3].reference?.path,"./报价.csv");
  assert.equal(uniqueFilename("Board.mgcanvas",new Set(["board.mgcanvas"])),"Board (2).mgcanvas");
  assert.equal(uniqueFilename("con.pdf",new Set()),"_con.pdf");
  assert.equal(vault.byteLength,3);
});
test("sharing refuses file paths even if an undo brings links back after starting a room",()=>{
  const {editor,vault,doc}=board([link]);
  assert.throws(()=>new HostBoard({editor,vault:()=>vault}).snapshot());
  assert.throws(()=>openSnapshot({kind:"snapshot",document:doc,files:{},seq:0}));
  editor.undo();
  const host=new HostBoard({editor,vault:()=>vault});
  editor.redo();
  assert.throws(()=>host.local());
});
test("distinct attachment names remain distinct even when the vault shares original bytes",async()=>{
  const {doc,vault}=board([embedded,{...embedded,name:"资料.txt"}]);
  assert.equal(vault.assetIds().length,1);
  const output=await planAttachments(doc,vault,{mode:"link",pack:true},noRead,"plan.mgcanvas");
  assert.deepEqual(output.files.map(f=>f.name),["报价.csv","资料.txt"]);
});
test("export sizes count active images once, omit undo bytes and distinguish links from packed files",async t=>{
  const {document:source,vault}=cacheFixture(true),editor=new EditorSession(source,camera);
  const imageBytes=vault.byteLength,file={...embedded,bytes:new Uint8Array(4096)};
  assert(commitCanvasFiles(editor,vault,[file,file,link,link],{x:0,y:0},editor.generation));
  const doc=editor.doc,baseBytes=Buffer.byteLength(JSON.stringify(doc))+imageBytes;
  assert(commitCanvasFiles(editor,vault,[{...embedded,bytes:new Uint8Array(8192)}],{x:0,y:0},editor.generation));
  editor.undo();
  assert.equal(vault.byteLength,imageBytes+4096+8192);
  t.mock.method(vault,"get",()=>assert.fail("estimates must not copy original bytes"));
  const previous=Object.getOwnPropertyDescriptor(globalThis,"document");
  t.after(()=>{if(previous)Object.defineProperty(globalThis,"document",previous);else Reflect.deleteProperty(globalThis,"document");});
  const nodes:{tag:string;className:string;textContent:string;checked:boolean;onchange?:()=>void}[]=[];
  Object.defineProperty(globalThis,"document",{configurable:true,value:{
    body:{append(){}},createElement(tag:string){
      const node={tag,className:"",textContent:"",checked:false,append(){},setAttribute(){},remove(){},
        querySelector:()=>({}),showModal(){},onclose(){},close(){this.onclose();}};
      nodes.push(node);return node;
    }
  }});
  const files={base,state:()=>({size:2048}),issue:()=>false,description:()=>"OK"} as unknown as AttachmentFiles;
  const controller=new AbortController();
  const pending=attachmentOptions(doc,vault,files,()=>false,false,controller.signal);
  const summary=nodes.find(n=>n.className==="attachment-totals")!,dialog=nodes.find(n=>n.tag==="dialog")!;
  const [,linked,pack]=nodes.filter(n=>n.tag==="input");
  assert.equal(summary.textContent,"画板约 "+attachmentSizeLabel(baseBytes+4096+2048)+" · 随附文件 × 0");
  linked.checked=true;dialog.onchange!();
  assert.equal(summary.textContent,"画板约 "+attachmentSizeLabel(baseBytes)+" · 随附文件 × 1 · 4.0 KiB");
  pack.checked=true;dialog.onchange!();
  assert.equal(summary.textContent,"画板约 "+attachmentSizeLabel(baseBytes)+" · 随附文件 × 2 · 6.0 KiB");
  controller.abort();assert.equal(await pending,undefined);
});
test("legacy embedded boards and attachment preferences are independent",async()=>{
  const {doc,vault}=board([embedded]);
  assert(!hasReferences(doc));
  assert.deepEqual((await readProjectInput(await encodeProjectArchive(doc,vault))).document,JSON.parse(JSON.stringify(doc)));
  for(const surface of ["windows","mac","web","android"] as const){
    const found=visibleSettings(settingsFor(surface),"save","外部文件").items;
    assert.equal([...found].includes("attachmentMode"),surface==="windows"||surface==="mac");
  }
});

import {test} from "node:test";
import assert from "node:assert/strict";
import type {TFile} from "obsidian";
import {insertVaultFiles} from "../obsidian-plugin/src/notes-insert.ts";
import {readNoteMedia} from "../obsidian-plugin/src/note-media.ts";
import {canOpenInVault, droppedTargets, excerptByteLimit, exportPath, isVaultDrag, noteExcerpt, noteTarget, visibleCenter} from "../obsidian-plugin/src/notes-model.ts";

test("the picker inserts at the center of the visible frame, in frame coordinates",()=>{
  const viewport={innerWidth:1080,innerHeight:720};
  assert.deepEqual(visibleCenter({left:200,right:1000,top:64,bottom:664},viewport),{x:400,y:300});
  assert.deepEqual(visibleCenter({left:-60,right:880,top:120,bottom:800},viewport),{x:500,y:300});
  assert.equal(visibleCenter({left:1100,right:1300,top:48,bottom:380},viewport),undefined);
  assert.equal(visibleCenter({left:0,right:0,top:0,bottom:0},viewport),undefined);
});

function selectionFixtures() {
  const files=new Map<string,TFile>();
  const add=(path:string)=>{
    const name=path.split("/").at(-1)!;
    const file={path,name,extension:name.split(".").at(-1)!,stat:{size:4}} as TFile;
    files.set(path,file);
    return file;
  };
  const events:unknown[][]=[];
  const bytes=Uint8Array.of(0,1,2,255).buffer;
  const frame={
    note(...args:unknown[]){events.push(["note",...args]);},
    file(...args:unknown[]){events.push(["file",...args]);},
  };
  const vault={
    getFileByPath:(path:string)=>files.get(path)??null,
    cachedRead:async()=>"# 说明\n**摘要**",
    readBinary:async()=>bytes,
  };
  return {vault,frame,add,events,bytes};
}

test("picker and drops share Markdown excerpts, exact source paths, image and attachment bytes",async()=>{
  const {vault,frame,add,events,bytes}=selectionFixtures();
  add("甲组/说明.md");
  const note=add("乙组/说明.md"), image=add("图.png"), doc=add("资料/附件.pdf");
  const center=()=>({x:240,y:190});
  assert.equal(await insertVaultFiles(vault,frame,[{file:note,subpath:""}],center),undefined);
  assert.equal(await insertVaultFiles(vault,frame,[{file:image,subpath:""},{file:doc,subpath:""}],center),undefined);
  assert.deepEqual(events,[
    ["note",note.path,240,190,"摘要"],
    ["file",image.path,bytes,240,190],
    ["file",doc.path,bytes,286,224],
  ]);
});

test("late picker reads cannot insert after switching frames or replacing the selected vault file",async()=>{
  const {vault,frame,add,events,bytes}=selectionFixtures();
  let active=true;
  const file=add("报告.pdf"), item={file,subpath:""};
  const destination=()=>active?{x:120,y:80}:undefined;
  vault.readBinary=async()=>{active=false;return bytes;};
  await insertVaultFiles(vault,frame,[item],destination);
  active=true;
  vault.readBinary=async()=>{add(file.path);return bytes;};
  assert.match((await insertVaultFiles(vault,frame,[item],destination))!,/替换/);
  const note=add("旧笔记.md");
  vault.cachedRead=async()=>{active=false;return "不应出现在新画板中";};
  await insertVaultFiles(vault,frame,[{file:note,subpath:""}],destination);
  assert.deepEqual(events,[]);
});

test("only an opted-in whole note can carry media, and only into the original frame",async()=>{
  const {vault,frame,add,events,bytes}=selectionFixtures();
  const file=add("计划.md"), item={file,subpath:""};
  const media={source:"![[a.png]]",files:[{path:"a.png",name:"a.png",data:bytes}]};
  let active=true, reads=0;
  const dest=()=>active?{x:30,y:40}:undefined;
  const read=async()=>{reads++;return media;};
  await insertVaultFiles(vault,frame,[item],dest);
  await insertVaultFiles(vault,frame,[{file,subpath:"#计划"}],dest,read);
  assert.equal(reads,0);
  await insertVaultFiles(vault,frame,[item],dest,read);
  assert.equal(reads,1);
  await insertVaultFiles(vault,frame,[item],dest,async()=>{active=false;return media;});
  assert.deepEqual(events,[
    ["note",file.path,30,40,"摘要"],
    ["note",file.path+"#计划",30,40,"摘要"],
    ["note",file.path,30,40,undefined,media],
  ]);
});

test("unresolved attachments never cause the entire note to be copied",async()=>{
  const {vault,add}=selectionFixtures();
  const file=add("计划.md");
  vault.cachedRead=async()=>"---\nsecret: 1\n---\n![[missing.png]]";
  const app={vault,metadataCache:{getFirstLinkpathDest:()=>null}};
  assert.equal(await readNoteMedia(app as unknown as Parameters<typeof readNoteMedia>[0],file.path),undefined);
});

test("plain text drags do not trigger vault lookup based on filenames or selected link text",()=>{
  const uri="obsidian://open?vault=Journal&file=Note.md";
  for(const text of ["Note.md","📄 文档.pdf","[[Note.md]]","a\nNote.md","https://example.org/Note.md",uri+"\n备注"])
    assert.equal(isVaultDrag(text,""),false,text);
  assert.equal(isVaultDrag("Note.md","# comment\r\n"+uri),true);
  assert.equal(isVaultDrag(uri+"\n"+uri,""),true);
});

test("note targets preserve vault folders, headings and block references",()=>{
  assert.equal(noteTarget(" 需要准备.md "),"需要准备.md");
  assert.equal(noteTarget("[[项目一/会议#总结|回顾]]"),"项目一/会议#总结");
  assert.equal(noteTarget("![[项目一/会议#^todo]]"),"项目一/会议#^todo");
  for(const invalid of [
    "", "#heading", "[[]]", "[[one]][[two]]", "a\nb", "file:///book.md", "https://host/note",
    "javascript:alert(1)", "obsidian://open?file=a", "../private", "/abs.md", "a/../b", "a\\b",
    "<img>", "a".repeat(2049),
  ])assert.equal(noteTarget(invalid),undefined,invalid);
});

test("drag payloads recognize note links and reject unrelated text and foreign vaults",()=>{
  assert.deepEqual(droppedTargets("项目一/会议.md","","笔记"),["项目一/会议.md"]);
  assert.deepEqual(droppedTargets("[[会议|计划]]","","笔记"),["会议"]);
  const uri="obsidian://open?vault=Journal&file=first%20note%23Heading";
  assert.deepEqual(droppedTargets("","# comment\r\n"+uri,"Journal"),["first note#Heading"]);
  assert.deepEqual(droppedTargets(uri,"","Journal"),["first note#Heading"]);
  assert.deepEqual(droppedTargets(uri,"","另一库"),[]);
  assert.deepEqual(droppedTargets("https://example.com/other.md","","笔记"),[]);
  assert.deepEqual(droppedTargets("只是几句话","","笔记"),[]);
});

test("explorer multi-select accepts mixed vault files exactly once in order",()=>{
  const files=["会议 计划","项目/照片.png","报告.pdf","统计.csv","会议 计划"];
  const urls=files.map(path=>"obsidian://open?vault=TestVault&file="+encodeURIComponent(path));
  assert.deepEqual(droppedTargets(urls.join("\n"),urls.join("\r\n"),"TestVault"),files.slice(0,4));
  assert.deepEqual(droppedTargets("![[图片.png|200]]\n[文档](a%20b.pdf#page=2)\n录音.wav","","TestVault"),
    ["图片.png","a b.pdf#page=2","录音.wav"]);
  assert.deepEqual(droppedTargets("[文件](../outside.md)\n[文件](file:///outside.pdf)\n[坏链接](%GG.png)","","TestVault"),[]);
});

test("only internally rendered vault formats can be opened by a card",()=>{
  for(const ext of ["md","canvas","mgcanvas","PDF","png","mp4","wav"])assert.equal(canOpenInVault(ext),true);
  for(const ext of ["exe","cmd","bat","lnk","url","js","htm","svg.exe",""])assert.equal(canOpenInVault(ext),false);
});

test("note cards summarize visible prose without YAML, code, media or link markup",()=>{
  const note=["---","private: metadata","---","# 舞台安排","![[照片.png]]","~~~js","secret();","~~~",
    "先读 [[资料/清单|工作清单]]，再看 [排期](Plan.md)。","- [ ] **准备** ![图片](banner.png) 场地"].join("\r\n");
  assert.equal(noteExcerpt(note),"先读 工作清单，再看 排期。 准备 场地");
  assert.equal(noteExcerpt("🎨".repeat(200)),"🎨".repeat(140));
  assert.equal(noteExcerpt("![[照片.png]]\n```\ncode\n```"),undefined);
  assert.equal(noteExcerpt("---\nprivate: 1"),undefined);
  assert.equal(noteExcerpt("---\nexcalidraw-plugin: parsed\n---\nDrawing data"),undefined);
  assert.equal(noteExcerpt("%%\nprivate\n%%\n<!--\nhidden\n-->\nVisible"),"Visible");
  assert.equal(noteExcerpt("x".repeat(excerptByteLimit+1)),undefined);
});

test("branch titles cannot create a Markdown export outside the board folder",()=>{
  assert.equal(exportPath("图/画板.mgcanvas","会议.md"),"图/会议.md");
  assert.equal(exportPath("画板.mgcanvas","会议",1),"会议 (1).md");
  assert.equal(exportPath("图/画板.mgcanvas","../其他/文档"),"图/其他 文档.md");
  assert.equal(exportPath("图/画板.mgcanvas","..\\CON.md"),"图/_CON.md");
  assert.equal(exportPath("画板.mgcanvas"," .. "),"画板笔记.md");
  assert.equal(exportPath("画板.mgcanvas","🎨".repeat(81)),"🎨".repeat(80)+".md");
});

import {test} from "node:test";
import assert from "node:assert/strict";
import {canOpenInVault, droppedTargets, excerptByteLimit, exportPath, isVaultDrag, noteExcerpt, noteTarget} from "../obsidian-plugin/src/notes-model.ts";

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

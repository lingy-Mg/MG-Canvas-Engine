import {test} from "node:test";
import assert from "node:assert/strict";
import {droppedTarget, exportPath, noteTarget} from "../obsidian-plugin/src/notes-model.ts";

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
  assert.equal(droppedTarget("项目一/会议.md","","笔记"),"项目一/会议.md");
  assert.equal(droppedTarget("[[会议|计划]]","","笔记"),"会议");
  const uri="obsidian://open?vault=Journal&file=first%20note%23Heading";
  assert.equal(droppedTarget("","# comment\r\n"+uri,"Journal"),"first note#Heading");
  assert.equal(droppedTarget(uri,"","Journal"),"first note#Heading");
  assert.equal(droppedTarget(uri,"","另一库"),undefined);
  assert.equal(droppedTarget("https://example.com/other.md","","笔记"),undefined);
  assert.equal(droppedTarget("只是几句话","","笔记"),undefined);
});

test("branch titles cannot create a Markdown export outside the board folder",()=>{
  assert.equal(exportPath("图/画板.mgcanvas","会议.md"),"图/会议.md");
  assert.equal(exportPath("画板.mgcanvas","会议",1),"会议 (1).md");
  assert.equal(exportPath("图/画板.mgcanvas","../其他/文档"),"图/其他 文档.md");
  assert.equal(exportPath("图/画板.mgcanvas","..\\CON.md"),"图/_CON.md");
  assert.equal(exportPath("画板.mgcanvas"," .. "),"画板笔记.md");
  assert.equal(exportPath("画板.mgcanvas","🎨".repeat(81)),"🎨".repeat(80)+".md");
});

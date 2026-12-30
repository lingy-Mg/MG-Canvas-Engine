import assert from "node:assert/strict";
import {test} from "node:test";
import {boardEmbedSize,boardEmbedTarget} from "../obsidian-plugin/src/preview-model.ts";

test("reading and live previews split object links before resolving the vault path",()=>{
  // Obsidian decodes the Markdown URL and separates its dimensions from src.
  const src=decodeURIComponent("Plans/Book%20Swap.mgcanvas#%5Enode-1");
  assert.deepEqual(boardEmbedTarget(src),{path:"Plans/Book Swap.mgcanvas",objectId:"node-1"});
  assert.deepEqual(boardEmbedTarget("项目/计划.mgcanvas#^flow:node_2.1|640x360"),
    {path:"项目/计划.mgcanvas",objectId:"flow:node_2.1"});
  assert.deepEqual(boardEmbedTarget("会议.mgcanvas|项目会议"),{path:"会议.mgcanvas"});
  assert.deepEqual(boardEmbedTarget("../图/100%20.mgcanvas"),{path:"../图/100%20.mgcanvas"});
});

test("external URLs, other file types and invalid anchors remain Obsidian embeds",()=>{
  for(const link of [
    "https://host/Board.mgcanvas","file:///Plan.mgcanvas","//host/p.mgcanvas",
    "Note.md#^a","Board.canvas","Board.mgcanvas#","Board.mgcanvas#^","Board.mgcanvas#heading",
    "Board.mgcanvas#^toString","Board.mgcanvas#^bad/id","Board.mgcanvas#^"+"a".repeat(129),
  ])assert.equal(boardEmbedTarget(link),undefined,link);
});

test("preview dimensions accept width or width and height in bounded CSS pixels",()=>{
  assert.deepEqual(boardEmbedSize("640","360"),{width:640,height:360});
  assert.deepEqual(boardEmbedSize("250",null),{width:250});
  assert.deepEqual(boardEmbedSize("4096","4096"),{width:4096,height:4096});
  assert.equal(boardEmbedSize(null,null),undefined);
  assert.equal(boardEmbedSize(null,"350"),undefined);
  for(const invalid of ["","0","-1","100.5","4097","100000","260px","1e3","auto","20%;color:red"]){
    assert.equal(boardEmbedSize(invalid,null),undefined,invalid);
    assert.equal(boardEmbedSize("640",invalid),undefined,invalid);
  }
});

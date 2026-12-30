import {test} from "node:test";
import assert from "node:assert/strict";
import {demo} from "../app/demo.ts";
import {newCard} from "../features/card-content.ts";
import {indexData,indexMarkdown} from "../obsidian-plugin/index-note.ts";

test("native index properties count tasks and tags, with object links and only verified references",()=>{
  const card=newCard("markdown",{x:0,y:0},"# 排期 #开发/测试\n[[目标|说明]]\n[标题](目标.md#验收)\n"+
    "![[未找到.png]]\r\n<img src='https://example.org'>\n~~~dataviewjs\nfoo()\n~~~");
  const tasks=newCard("todo",{x:0,y:0},"- [x] 已验收\n- [ ] 待反馈");
  const doc={...demo,objects:{[card.id]:card,[tasks.id]:tasks},order:[card.id,tasks.id]};
  const data=indexData(doc);
  assert.deepEqual(data.tags,["开发/测试"]);
  assert.equal(data.tasks,2);
  assert.equal(data.completed,1);
  const index=indexMarkdown("资料/计划.mgcanvas",data,ref=>ref.startsWith("目标")?"目标.md#验收":undefined);
  assert(index.includes("mgcanvas-objects: 2\nmgcanvas-links: 1"));
  assert(index.includes("[[资料/计划.mgcanvas#^"+card.id+"|定位对象 1]]"));
  assert(index.includes("- [[目标.md#验收]]"));
  assert(!index.includes("- [[未找到.png]]"));
  assert(index.includes("\n    ![[未找到.png]]\n    <img"));
  assert(index.includes("\n    ~~~dataviewjs\n    foo()"));
  assert.throws(()=>indexMarkdown("坏]]路径.mgcanvas",data,()=>undefined),/路径/);
});

test("indexing an oversized board fails explicitly, leaving the previous note intact",()=>{
  const card=newCard("sticky",{x:0,y:0},"a".repeat(240000));
  const list=Array.from({length:10},(_,i)=>({...card,id:"note-"+i}));
  assert.throws(()=>indexData({...demo,objects:Object.fromEntries(list.map(x=>[x.id,x])),order:list.map(x=>x.id)}),/正文过长/);
});

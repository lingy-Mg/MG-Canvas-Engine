import {test} from "node:test";
import assert from "node:assert/strict";
import {boardBasePageSize,boardBasePath,boardBaseRows,boardBaseTemplate,boardBaseType,indexBoardPath} from "../obsidian-plugin/src/bases-model.ts";
import {indexMarkdown} from "../obsidian-plugin/index-note.ts";

test("Bases accepts a generated index source and rejects unmarked, external or non-board sources",()=>{
  const path="会议记录/周会 1.mgcanvas";
  const text=indexMarkdown(path,{documentId:"example",fields:[],references:[],tags:[],objects:0,tasks:0,completed:0},()=>undefined);
  const source=JSON.parse(/^mgcanvas-source: (.+)$/mu.exec(text)![1]);
  const index=(value:unknown)=>({"mgcanvas-index":true,"mgcanvas-source":value});
  assert.equal(indexBoardPath(index(source)),path);
  assert.equal(indexBoardPath(index("[["+path+"|别名]]")),path);
  assert.equal(indexBoardPath({"mgcanvas-source":source}),undefined);
  assert.equal(indexBoardPath({"mgcanvas-source":source,"mgcanvas-index":"false"}),undefined);
  for (const bad of [null, [source], "obsidian://open?file=Demo.mgcanvas", "https://example.com/a.mgcanvas",
    "[[原文.md]]","../示例.mgcanvas","/绝对路径.mgcanvas","目录\\示例.mgcanvas","[[文档.mgcanvas#^id]]"])
    assert.equal(indexBoardPath(index(bad)),undefined);
});

function input() {
  const a="A.mgcanvas",b="B.mgcanvas",index="索引.md";
  const entry=(path:string)=>({file:{extension:path.split(".").at(-1)!,path}});
  const group=(key:string,paths:string[])=>({key,entries:paths.map(entry),hasKey:()=>!!key});
  const groups=[group("无关",["其他.md"]),group("画板",[b,a]),group("",[index,"图片.png"])];
  const metadata=({file}:ReturnType<typeof entry>)=>{
    assert.equal(file.extension,"md");
    return file.path===index ? {"mgcanvas-index":true,"mgcanvas-source":"[["+a+"]]"} : undefined;
  };
  return {a,b,index,groups,metadata};
}

test("Bases preserves filtered entry order, independent index rows, group labels and source-only modes",()=>{
  const {a,b,index,groups,metadata}=input();
  const {visible,total}=boardBaseRows(groups,"all",boardBasePageSize,metadata);
  assert.equal(total,3);
  assert.deepEqual(visible.map(g=>g.label),["画板","未分组"]);
  assert.deepEqual(visible.map(g=>g.rows.map(r=>r.entry.file.path)),[[b,a],[index]]);
  assert.equal(visible[1].rows[0].path,a);
  assert.equal(boardBaseRows(groups,"indexes",10,metadata).total,1);
  assert.equal(boardBaseRows(groups,"boards",10,()=>assert.fail("原件视图不需要读取笔记属性")).total,2);
  assert.equal(boardBaseRows([],"all",10,metadata).total,0);
});

test("Bases paginates matching rows without dropping counts or borrowing entries outside the query",()=>{
  const {b,groups,metadata}=input();
  const {visible,total}=boardBaseRows(groups,undefined,1,metadata);
  assert.equal(total,3);
  assert.equal(visible.length,1);
  assert.equal(visible[0].count,2);
  assert.deepEqual(visible[0].rows.map(r=>r.path),[b]);
  const onlyIndex=boardBaseRows([groups[2]],undefined,1,metadata);
  assert.equal(onlyIndex.total,1);
  assert.equal(onlyIndex.visible[0].label,undefined);
});

test("new Bases command selects a free path in the configured folder and includes a native table",()=>{
  assert.equal(boardBasePath("/",()=>false),"画板库.base");
  const taken=new Set(["资料/画板库.base","资料/画板库 2.base"]);
  assert.equal(boardBasePath("资料",path=>taken.has(path)),"资料/画板库 3.base");
  assert(boardBaseTemplate.includes("type: "+boardBaseType));
  assert.match(boardBaseTemplate,/type: table/u);
  assert.match(boardBaseTemplate,/note\.mgcanvas-tasks/u);
});

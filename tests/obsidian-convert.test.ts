import {test} from "node:test";
import assert from "node:assert/strict";
import {demo} from "../app/demo.ts";
import {AssetVault} from "../features/image-assets.ts";
import {encodeProjectArchive,readValidatedProjectInput} from "../platform/project-archive.ts";
import {exportCanvas,importCanvas} from "../obsidian-plugin/convert.ts";

const box={x:-150,y:17,width:180,height:90};
const nodes=[
  {...box,id:"group",type:"group",label:"范围",width:950,height:460,color:"5"},
  {...box,id:"说明",type:"text",text:"# 项目\n**文字**",color:"#de2540"},
  {...box,id:"file",x:200,type:"file",file:"文件夹/项目.md",subpath:"#章节"},
  {...box,id:"url",x:520,type:"link",url:"https://example.org/"},
] as const;
const edges=[
  {id:"first",fromNode:"说明",toNode:"file",label:"继续"},
  {id:"second",fromNode:"group",fromSide:"bottom",toNode:"url",toSide:"top",fromEnd:"arrow",toEnd:"arrow"},
];
const board=(extra={})=>importCanvas(JSON.stringify({nodes,edges,...extra}),"测试");

test("JSON Canvas projects text and references, preserving order, ports, group edges and arrows",async()=>{
  const data=await board(),opened=await readValidatedProjectInput(new Uint8Array(data));
  assert.equal(opened.title,"测试");
  assert.equal(opened.encoding,"editable");
  assert.equal(opened.document.objects.group.kind,"section");
  assert.equal(opened.document.objects.file.kind,"shape");
  assert.deepEqual(opened.assets,[]);
  const converted=JSON.parse(await exportCanvas(data));
  const [group,card,file,url]=converted.nodes;
  assert.equal(group.type,"group");
  assert.equal(group.label,"范围");
  assert.deepEqual(card,{id:card.id,type:"text",...box,text:nodes[1].text,color:"#de2540"});
  assert.equal(file.text,"文件夹/项目.md#章节");
  assert.equal(url.text,nodes[3].url);
  const [a,b]=converted.edges;
  assert.equal(a.fromNode,card.id);
  assert.equal(a.toNode,file.id);
  assert.equal(a.label,"继续");
  assert.deepEqual([a.fromSide,a.toSide,a.fromEnd,a.toEnd],["right","left","none","arrow"]);
  assert.deepEqual([b.fromSide,b.toSide,b.fromEnd,b.toEnd],["bottom","top","arrow","arrow"]);
  const zip=await encodeProjectArchive(opened.document,new AssetVault());
  assert.deepEqual(JSON.parse(await exportCanvas(await zip.arrayBuffer())),converted);
  await importCanvas(JSON.stringify(converted),"二次导入");
});

test("JSON Canvas rejects oversized, corrupted and unsupported input and ignores executable fields",async()=>{
  await assert.rejects(importCanvas(" ".repeat(8*1024*1024+1),"测试"),/8 MiB/);
  await assert.rejects(board({nodes:Array(10001).fill({})}),/10000/);
  await assert.rejects(board({nodes:[...nodes,nodes[0]]}),/重复/);
  await assert.rejects(board({edges:[{...edges[0],fromNode:"missing"}]}),/引用/);
  await assert.rejects(board({edges:[{...edges[0],toSide:"west"}]}),/方向/);
  await assert.rejects(board({nodes:[{...nodes[0],width:-1}]}),/尺寸/);
  await assert.rejects(board({nodes:[{...nodes[0],type:"script"}]}),/仅支持/);
  const data=await board({nodes:[{...nodes[1],id:"__proto__",interaction:{command:"script"}}],edges:[],automation:{}});
  const {document}=await readValidatedProjectInput(new Uint8Array(data));
  assert.equal(document.automation,undefined);
  assert.equal(document.objects[document.order[0]].interaction,undefined);
  const zip=await encodeProjectArchive(demo,new AssetVault());
  await assert.rejects(exportCanvas(await zip.arrayBuffer()),/mindmap/);
});

import {test} from "node:test";
import assert from "node:assert/strict";
import {demo} from "../app/demo.ts";
import {contentVersion,type BoardObject} from "../core/document.ts";
import {AssetVault} from "../features/image-assets.ts";
import {encodeProjectArchive,readValidatedProjectInput} from "../platform/project-archive.ts";
import {wikiLinks} from "../platform/obsidian/board-links.ts";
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
async function native(...items:BoardObject[]){
  const doc={...demo,schemaVersion:contentVersion(items),order:items.map(item=>item.id),
    objects:Object.fromEntries(items.map(item=>[item.id,item]))};
  const zip=await encodeProjectArchive(doc,new AssetVault());
  return exportCanvas(await zip.arrayBuffer());
}

test("JSON Canvas projects text and references, preserving order, ports, group edges and arrows",async()=>{
  const data=await board(),opened=await readValidatedProjectInput(new Uint8Array(data));
  assert.equal(opened.title,"测试");
  assert.equal(opened.encoding,"editable");
  assert.equal(opened.document.objects.group.kind,"section");
  const source=opened.document.objects.file;
  assert.equal(source.kind,"shape");
  assert.equal(source.label,"[[文件夹/项目.md#章节]]");
  assert.deepEqual([...wikiLinks(source.label)],["文件夹/项目.md#章节"]);
  assert.deepEqual(opened.assets,[]);
  const converted=JSON.parse(await exportCanvas(data));
  const [group,card,file,url]=converted.nodes;
  assert.deepEqual(group,nodes[0]);
  assert.deepEqual(card,{id:card.id,type:"text",...box,text:nodes[1].text,color:"#de2540"});
  assert.deepEqual(file,nodes[2]);
  assert.deepEqual(url,nodes[3]);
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

test("JSON Canvas keeps file, block and web edits distinct from same-looking Markdown cards",async()=>{
  const data=await board({nodes:[nodes[2],nodes[3],{...nodes[1],text:"[[原文.md]]"}],edges:[]});
  const {document:{objects,order}}=await readValidatedProjectInput(new Uint8Array(data));
  const {file,url}=objects;
  assert.equal(file.kind,"shape");
  assert.equal(url.kind,"shape");
  const changed=JSON.parse(await native({...file,label:"[[子目录/项目 B.md#^task-1]]"},
    {...url,label:"https://example.com/a?q=1#top"},objects[order[2]]));
  assert.deepEqual(changed.nodes[0],{...nodes[2],file:"子目录/项目 B.md",subpath:"#^task-1"});
  assert.deepEqual(changed.nodes[1],{...nodes[3],url:"https://example.com/a?q=1#top"});
  assert.equal(changed.nodes[2].type,"text");
  assert.equal(changed.nodes[2].text,"[[原文.md]]");
  const extra=JSON.parse(await native({...file,label:"[[子目录/项目 B.md|别名]]"},{...url,label:"https://example.org/\n补充说明"}));
  assert.equal(extra.nodes[0].type,"text");
  assert.equal(extra.nodes[0].text,"[[子目录/项目 B.md|别名]]");
  assert.equal(extra.nodes[1].type,"text");
  assert.equal(extra.nodes[1].text,"https://example.org/\n补充说明");
});

test("JSON Canvas preserves all palette entries, background modes and narrow groups through edits",async()=>{
  const palette=["1","2","3","4","5","6","#Af642A"];
  const groups=palette.map((color,i)=>({...nodes[0],id:"g"+i,color,width:54,height:32,
    background:"图片/底纹 "+i+".png",backgroundStyle:["cover","ratio","repeat"][i%3]}));
  const cards=palette.map((color,i)=>({...nodes[1],id:"c"+i,color,x:i*box.width}));
  const links=palette.map((color,i)=>({id:"e"+i,color,fromNode:"c"+i,toNode:"c"+(i?i-1:i),
    fromSide:"left",toSide:i?"right":"left",fromEnd:"arrow",toEnd:"none",label:"接触点 "+i}));
  const all=[...groups,...cards],data=await board({nodes:all,edges:links});
  assert.deepEqual(JSON.parse(await exportCanvas(data)),{nodes:all,edges:links});
  const {document:{objects}}=await readValidatedProjectInput(new Uint8Array(data));
  const {g0,e0}=objects;
  assert.equal(g0.kind,"section");
  assert.equal(e0.kind,"connector");
  assert.ok(e0.waypoints.length);
  assert.deepEqual([...wikiLinks(g0.description)],["图片/底纹 0.png"]);
  const changed=JSON.parse(await native({...g0,width:280,color:"teal",description:g0.description+"\n用户说明"}));
  assert.deepEqual(changed.nodes[0],{...groups[0],width:280,color:"4",label:"范围\n用户说明"});
});

test("JSON Canvas expands folded branches, summary links and cross-map edges without ID collisions",async()=>{
  const tree=demo.objects["mind-room"],line=demo.objects["flow-arrow"];
  assert.equal(tree.kind,"mindmap");
  assert.equal(line.kind,"connector");
  const root=tree.topics[tree.rootId];
  const folded={...tree,topics:{...tree.topics,[root.id]:{...root,collapsed:true},
    "child-a":{...tree.topics["child-a"],note:"[[步骤.md]]",task:{owner:"甲",progress:20}},
    "child-b":{...tree.topics["child-b"],task:{predecessors:["child-a"]}}},
    summaries:[{id:"s",text:"两个来源",topicIds:["child-a","child-b"]}]};
  const second={...tree,id:"mg-topic-1",origin:{x:1140,y:90}};
  const source=await native({...line,from:{kind:"anchor",objectId:tree.id,topicId:"child-a",portId:"east"},
    to:{kind:"anchor",objectId:second.id,topicId:"child-a",portId:"west"}},folded,second);
  const {nodes:cards,edges:links}=JSON.parse(source);
  assert.equal(cards.length,7);
  assert.equal(links.length,8);
  const byId=new Map<string,string>(cards.map((c:{id:string;text:string})=>[c.id,c.text]));
  const arrow=links.find((c:{id:string})=>c.id===line.id);
  assert.match(byId.get(arrow.fromNode)!,/预约管理.*甲.*20%.*\[\[步骤.md\]\]/s);
  assert.equal(byId.get(arrow.toNode),"预约管理");
  assert.equal(links.filter((c:{label:string})=>c.label==="概要").length,2);
  assert.equal(links.filter((c:{label:string})=>c.label==="前置任务").length,1);
  assert.equal(new Set([...cards,...links].map(c=>c.id)).size,cards.length+links.length);
  const project=await importCanvas(source,"重开");
  const {document}=await readValidatedProjectInput(new Uint8Array(project));
  assert.equal(document.order.length,cards.length+links.length);
});

test("JSON Canvas exports table cells and current and off-screen planning details as Markdown",async()=>{
  const bounds={at:{x:0,y:0},width:420,height:300,rotation:0};
  const data=await native(
    {...bounds,id:"table",kind:"table",cells:[[{text:"标题"}],[{text:"A|B\n[[备注]]"}]]},
    {...bounds,id:"calendar",kind:"calendar",accent:"#101010",month:"2026-01",weekStart:1,weekends:true,lines:4,
      entries:{"2026-03-07":"跨月"},holidays:{"2026-02-01":"特别日"}},
    {...bounds,id:"gantt",kind:"gantt",title:"进度",tasks:[{id:"a",text:"开工",progress:20,owner:"乙"},
      {id:"b",text:"完成",date:"2026-03-09",predecessors:["a"]}]},
    {...bounds,id:"timer",kind:"timer",mode:"countdown",seconds:120,audible:false,progress:{durationSeconds:100,elapsedMs:5500}});
  const {nodes:cards}=JSON.parse(data);
  assert.match(cards[0].text,/A\\\|B<br>\[\[备注\]\]/);
  assert.match(cards[1].text,/特别日.*跨月/s);
  assert.match(cards[2].text,/开工.*乙.*20%.*完成.*2026-03-09.*1/s);
  assert.match(cards[3].text,/100 秒.*5.5 秒/s);
  await importCanvas(data,"文档卡片");
});

test("JSON Canvas rejects oversized, corrupted and unsupported input and ignores executable fields",async()=>{
  await assert.rejects(importCanvas(" ".repeat(8*1024*1024+1),"测试"),/8 MiB/);
  await assert.rejects(board({nodes:Array(10001).fill({})}),/10000/);
  await assert.rejects(board({nodes:[...nodes,nodes[0]]}),/重复/);
  await assert.rejects(board({edges:[{...edges[0],fromNode:"missing"}]}),/引用/);
  await assert.rejects(board({edges:[{...edges[0],toSide:"west"}]}),/方向/);
  await assert.rejects(board({nodes:[{...nodes[0],width:-1}]}),/尺寸/);
  await assert.rejects(board({nodes:[{...nodes[0],type:"script"}]}),/仅支持/);
  await assert.rejects(board({nodes:[{...nodes[0],background:"../file"}]}),/库内路径/);
  await assert.rejects(board({nodes:[{...nodes[0],backgroundStyle:"script"}]}),/背景样式/);
  await assert.rejects(board({nodes:[{...nodes[2],subpath:"章节"}]}),/引用/);
  await assert.rejects(board({nodes:[{...nodes[2],file:"x]] [[y"}]}),/库内路径/);
  await assert.rejects(board({nodes:[{...nodes[3],url:"javascript:alert(1)"}]}),/网址/);
  const data=await board({nodes:[{...nodes[1],id:"__proto__",interaction:{command:"script"}}],edges:[],automation:{}});
  const {document}=await readValidatedProjectInput(new Uint8Array(data));
  assert.equal(document.automation,undefined);
  assert.equal(document.objects[document.order[0]].interaction,undefined);
  await assert.rejects(native({kind:"ink",id:"pen",at:{x:0,y:0},brushVersion:1,color:"#000000",baseWidth:1,
    samples:[[0,0,1]]}),/ink/);
});

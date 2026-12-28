import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {marked} from "marked";
import {assertDocument} from "../core/document.ts";
import type {BoardDocument,BoardObject,Topic} from "../core/document.ts";
import {encodeBoardMarkdown} from "../platform/board-markdown.ts";
import {decodeProject} from "../platform/project.ts";
import {newCard} from "../features/card-content.ts";
import {mixed} from "./fixtures/mixed.ts";

const start=mixed.objects["shape-start"],link=mixed.objects["link-main"];
const map=mixed.objects["map-a"];
const extra:BoardObject[]=[
  {...start,id:"duplicate",at:{x:20,y:80}},
  {...start,id:"sticky",at:{x:100,y:240},label:"保留 *星号*\r\n下一行\n\n另起一段",content:{kind:"sticky",fontSize:19}},
  {...start,id:"markdown",at:{x:100,y:420},label:"## 文档标题\n\n**正文**\n\n```js\nlet n = 1\n```",content:{kind:"markdown",fontSize:16}},
  {kind:"table",id:"table",at:{x:140,y:400},width:240,height:80,rotation:0,cells:[
    [{text:"字段 | 一"},{text:"说明"}],
    [{text:"**字面值**"},{text:"行 1\n行 2"}],
  ]},
  {...link,id:"topic-link",to:{kind:"anchor",objectId:"map-a",topicId:"leaf",portId:"west"},label:"转到",arrow:"both"},
  {...link,id:"start-arrow",from:{kind:"free",point:{x:0,y:150}},to:{kind:"anchor",objectId:"sticky",portId:"west"},label:"注解",arrow:"start"},
];
const board:BoardDocument={
  ...mixed,schemaVersion:6,flowGroups:{baseVersion:6,members:{booking:["shape-start","shape-choice"]}},
  // Reverse the layer order of the two text blocks to check their reading order.
  order:[...mixed.order,...extra.map(item=>item.id).reverse()],
  objects:{...mixed.objects,...Object.fromEntries(extra.map(item=>[item.id,item])),"map-a":{
    ...map,topics:{...map.topics,
      "child-a":{...map.topics["child-a"],childIds:["leaf"],collapsed:true},
      leaf:{id:"leaf",text:"确认 *门禁*\n留档",childIds:[],collapsed:false,completed:true,date:"2026-01-20"},
    },
  }},
};

test("whole-board Markdown retains text, folded topics, flow directions and all table cells",()=>{
  assertDocument(board);
  const source=encodeBoardMarkdown(board,"项目 #1\n移交");
  assert.ok(source.startsWith("# 项目 #1 移交\n"));
  assert.match(source,/### 会议室系统\n\n- \[x\] 预约\n  - \[x\] 确认 \\\*门禁\\\*<br>留档 · 2026-01-20/);
  assert.match(source,/### 另一个脑图/);
  assert.match(source,/### 流程组 1[\s\S]*- 提交预约（节点 \d+） → 需要审批？（提交后）/);
  assert.match(source,/↔ 脑图「会议室系统」 \/ 确认 \\\*门禁\\\*<br>留档（转到）/);
  assert.match(source,/自由端点（0, 150） ← 便签「保留 \\\*星号\\\*」（注解）/);
  assert.match(source,/自由端点（0, 300） — 自由端点（50, 300）/);
  assert.ok(source.indexOf("### 便签")<source.indexOf("### Markdown 文档"));
  const html=marked.parse(source,{async:false});
  assert.match(html,/<p>保留 \*星号\*<br>下一行<\/p>\s*<p>另起一段<\/p>/);
  assert.match(html,/<blockquote>\s*<h2>文档标题<\/h2>\s*<p><strong>正文<\/strong><\/p>/);
  assert.match(html,/<pre><code class="language-js">let n = 1/);
  assert.match(html,/<th>字段 \| 一<\/th>/);
  assert.match(html,/<td>\*\*字面值\*\*<\/td>\s*<td>行 1<br>行 2<\/td>/);
  assert.match(source,/- 图片 1（4 × 3）/);
  assert.doesNotMatch(source,/base64,/);
});

test("single-file Markdown embeds one copy of each original image and a drawing preview",()=>{
  const {document,assets}=decodeProject(readFileSync(new URL("../docs/fixtures/M5R-Vector-Paths.mgcanvas",import.meta.url),"utf8"));
  const picture=document.objects["qa-picture"] as Extract<BoardObject,{kind:"image"}>;
  const other={...picture,id:"copy-picture"};
  const doc={...document,order:[...document.order,other.id],objects:{...document.objects,[other.id]:other}};
  const images=new Map(assets.map(asset=>[asset.meta.id,asset.bytes]));
  const drawingPng=assets[0].bytes;
  const exported=encodeBoardMarkdown(doc,"绘制",{images,drawingPng});
  assert.match(exported,/- 手写笔迹 1 条\s+- 矢量路径 2 条/);
  const url="data:image/png;base64,"+Buffer.from(drawingPng).toString("base64");
  const html=marked.parse(exported,{async:false});
  assert.equal((html.match(/<img /g)??[]).length,3);
  assert.equal(html.split(url).length-1,3);
  assert.equal(exported.split(url).length-1,2);
  const copied=encodeBoardMarkdown(doc,"绘制");
  assert.match(copied,/- 图片 1（.*）\s+- 图片 2（.*）/);
  assert.match(copied,/- 手写笔迹 1 条\s+- 矢量路径 2 条/);
  assert.doesNotMatch(copied,/base64,/);
  assert.throws(()=>encodeBoardMarkdown(doc,"绘制",{images:new Map()}),/图片原始数据缺失/);
});

test("a blank board exports a readable heading without empty sections",()=>{
  assert.equal(encodeBoardMarkdown({...mixed,order:[],objects:{},assets:{}},"  "),"# 未命名画板\n\n（空白画板）\n");
});

test("todo controls export complete Markdown task lists with escaped titles and no duplicate flow nodes",()=>{
  const list={...start,label:"出发前",interaction:{version:1,kind:"textarea",settings:{variant:"todo"},
    value:"- [x] 确认 *车次*\n- [ ] 带证件\n带证件\n锁门\n- [x] 取票"} as const};
  const doc:BoardDocument={...mixed,schemaVersion:9,objects:{[list.id]:list},order:[list.id],assets:{}};
  assertDocument(doc);
  const source=encodeBoardMarkdown(doc,"旅行");
  const card=newCard("todo",{x:0,y:0},list.interaction.value);
  const native={...card,content:{...card.content,title:list.label}};
  const board:BoardDocument={...doc,schemaVersion:1,objects:{[native.id]:native},order:[native.id]};
  assertDocument(board);
  assert.equal(encodeBoardMarkdown(board,"旅行"),source);
  assert.equal(source,"# 旅行\n\n## 待办清单\n\n### 出发前\n\n- [x] 确认 \\*车次\\*\n- [ ] 带证件\n- [ ] 带证件\n- [ ] 锁门\n- [x] 取票\n");
});

test("very deep branches keep their parent references in a bounded Markdown list",()=>{
  const count=16_000,topics:Record<string,Topic>={};
  for(let i=0;i<count;i++){
    const id=`t${i}`;
    topics[id]={id,text:`主题 ${i}`,childIds:i+1===count?[]:[`t${i+1}`],collapsed:false};
  }
  const source=encodeBoardMarkdown({...mixed,assets:{},order:[map.id],objects:{[map.id]:{...map,rootId:"t0",topics}}},"深层大纲");
  assert.match(source,/- 主题 15999 · 上级主题：主题 15998\n$/);
  assert.equal(source.match(/^ *- 主题 /gm)?.length,count-1);
  assert.ok(source.length<1_500_000);
});

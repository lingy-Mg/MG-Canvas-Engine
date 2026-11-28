import assert from "node:assert/strict";
import {test} from "node:test";
import {mindMapExportId} from "../app/mindmap-export.ts";
import {isCard} from "../core/document.ts";
import {newCard} from "../features/card-content.ts";
import {newConnector} from "../features/flow.ts";
import {AssetVault} from "../features/image-assets.ts";
import {convertMarkdownToMindMap,convertMindMapToMarkdown} from "../features/mindmap-conversion.ts";
import {markdownOutline,mindMapMarkdown} from "../features/mindmap-markdown.ts";
import {finishTopicDraft,foldTopic,getMap,importTopicRows,topicDraft} from "../features/mindmap.ts";
import {readMindMapOutline} from "../platform/mindmap-import.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {svgText} from "../renderers/mindmap-svg.ts";
import {EditorSession} from "../session/editor.ts";
import {mixed} from "./fixtures/mixed.ts";

const point={x:-250,y:360};
const board={...mixed,order:["shape-start","map-a"],assets:{},objects:{"shape-start":mixed.objects["shape-start"],"map-a":mixed.objects["map-a"]}};
function markdown(source:string,name="计划.markdown"){
  return new File([source],name,{type:"text/markdown"});
}

test("Markdown headings and nested lists become one editable native map",async()=>{
  const input=markdown("\uFEFF发布计划\r\n========\r\n\r\n### **准备**\r\n\r\n说明段落\r\n\r\n"+
    "1. [审批 &amp; 验收](https://example.invalid)\r\n   - `工单`\r\n   - [x] 已确认\r\n2. 发布\r\n\r\n"+
    "```md\r\n# 示例的标题\r\n- 示例的列表\r\n```\r\n\r\n## 回顾 ##\r\n\r\n- 归档 &#x6587;档");
  const {rows,rootTitle}=await readMindMapOutline(input);
  assert.equal(rootTitle,"计划");
  assert.deepEqual(rows.map(row=>[row.text,row.parent]),[
    ["发布计划",undefined],["准备",0],["说明段落",1],["审批 & 验收",1],["工单",3],["已确认",3],["发布",1],["回顾",0],["归档 文档",7],
  ]);

  const editor=new EditorSession(board,{offset:point,zoom:1}),before=editor.doc;
  const ref=importTopicRows(editor,rows,point,{rootTitle})!;
  assert.equal(editor.doc.order.length,before.order.length+1);
  assert.equal(editor.history.past.length,1);
  const map=getMap(editor,ref.mapId)!;
  assert.equal(map.topics[map.rootId].text,"发布计划");
  assert.deepEqual(map.topics[map.rootId].childIds.map(id=>map.topics[id].text),["准备","回顾"]);
  editor.undo();assert.strictEqual(editor.doc,before);
  editor.redo();assert.strictEqual(getMap(editor,map.id),map);

  const reopened=decodeProject(encodeProject(editor.doc,new AssetVault()));
  const another=new EditorSession(reopened.document,{offset:point,zoom:1});
  const draft=topicDraft(another,ref)!;
  assert(finishTopicDraft(another,draft,"发布计划（已编辑）"));
  assert.equal(getMap(another,map.id)?.topics[ref.topicId].text,"发布计划（已编辑）");
});

test("Markdown import keeps hard breaks and literal code inside a single topic",async()=>{
  const source=[String.raw`# 预约计划\n时间规则<br />审核方式`,"- 第一行  ","  第二行\\","  第三行",
    "- `C:\\notes`<BR/>归档","- "+String.raw`记录 \\n`].join("\n");
  const {rows}=await readMindMapOutline(markdown(source));
  assert.deepEqual(rows.map(row=>[row.text,row.parent]),[
    ["预约计划\n时间规则\n审核方式",undefined],["第一行\n第二行\n第三行",0],["C:\\notes\n归档",0],[String.raw`记录 \n`,0],
  ]);
});

test("multiple top-level topics use the file title and invalid input leaves the board untouched",async()=>{
  const {rows,rootTitle}=await readMindMapOutline(markdown("# 报告\n\n- 预算\n\n# 公告", "周会.MD"));
  const editor=new EditorSession(board,{offset:point,zoom:1});
  const ref=importTopicRows(editor,rows,point,{rootTitle})!,map=getMap(editor,ref.mapId)!;
  assert.equal(map.topics[ref.topicId].text,"周会");
  assert.deepEqual(map.topics[ref.topicId].childIds.map(id=>map.topics[id].text),["报告","公告"]);
  const before=editor.doc;
  assert.throws(()=>importTopicRows(editor,[{text:"循环",parent:0}],point),/无效/);
  assert.strictEqual(editor.doc,before);
  await assert.rejects(readMindMapOutline(markdown("```\n- demo\n```")),/没有可导入/);
  await assert.rejects(readMindMapOutline(markdown("# "+"长".repeat(801))),/800/);
  await assert.rejects(readMindMapOutline(markdown("测试","文件.doc")),/\.docx/);
});

test("export targets one visible mind map independently of the other canvas objects",()=>{
  const editor=new EditorSession(board,{offset:point,zoom:1});
  assert.equal(mindMapExportId(editor.doc,[],editor.hiddenIds),"map-a");
  const {mapId}=importTopicRows(editor,[{text:"项目 & 计划"}],point)!;
  assert.throws(()=>mindMapExportId(editor.doc,[],editor.hiddenIds),/请选中一张/);
  assert.throws(()=>mindMapExportId(editor.doc,[mapId,"map-a"],editor.hiddenIds),/请选中一张/);
  assert.equal(mindMapExportId(editor.doc,[mapId],editor.hiddenIds),mapId);
  assert.equal(mindMapExportId(editor.doc,[mapId],new Set([mapId])),"map-a");
  assert.throws(()=>mindMapExportId(editor.doc,[],new Set([mapId,"map-a"])),/没有可导出/);
  assert.equal(svgText('中文 & <文本> "\u0000\ud800'),"中文 &amp; &lt;文本&gt; &quot;\ufffd\ufffd");
});

test("whole maps and branches copy Markdown in stored order, including folded and multiline topics",()=>{
  const editor=new EditorSession(board,{offset:point,zoom:1});
  const rows=[
    {text:"发布计划",parent:undefined},{text:"准备",parent:0},{text:"先审批\n\n1. 再确认",parent:1},{text:"收尾",parent:0},
  ];
  const ref=importTopicRows(editor,rows,point)!;
  const branchId=getMap(editor,ref.mapId)!.topics[ref.topicId].childIds[0];
  assert(foldTopic(editor,{mapId:ref.mapId,topicId:branchId}));
  const map=getMap(editor,ref.mapId)!;
  assert.equal(mindMapMarkdown(map),"# 发布计划\n\n- 准备\n  - 先审批\n\n    1\\. 再确认\n- 收尾\n");
  assert.equal(mindMapMarkdown(map,branchId),"# 准备\n\n- 先审批\n\n  1\\. 再确认\n");
  assert.deepEqual(markdownOutline(mindMapMarkdown(map)),rows);
});

test("Markdown conversion keeps placement and undo history across save and reopen",()=>{
  const editor=new EditorSession(board,{offset:point,zoom:1}),vault=new AssetVault();
  const rows=[
    {text:"事项 &amp; #\n第二行",parent:undefined},
    {text:"[x] *保留原样*、<标签>、\\n",parent:0},
    {text:"https://example.org/item_name",parent:1},
    {text:"1) 收尾",parent:0},
  ];
  const ref=importTopicRows(editor,rows,point)!,id=ref.mapId;
  const before=editor.doc,map=getMap(editor,id)!;
  assert(convertMindMapToMarkdown(editor,id));
  const converted=editor.doc,card=converted.objects[id];
  assert(isCard(card)&&card.content.kind==="markdown");
  assert.equal(card.label,mindMapMarkdown(map));
  assert.deepEqual(card.at,map.origin);
  assert.deepEqual(converted.order,before.order);
  assert.deepEqual(editor.selectedIds,[id]);
  editor.undo();assert.strictEqual(editor.doc,before);
  editor.redo();assert.strictEqual(editor.doc,converted);

  const reopened=decodeProject(encodeProject(converted,vault)).document;
  const restored=new EditorSession(reopened,{offset:point,zoom:1});
  const reopenedBefore=restored.doc;
  assert.equal(convertMarkdownToMindMap(restored,id)?.mapId,id);
  assert.deepEqual(restored.doc.order,before.order);
  const result=getMap(restored,id)!;
  assert.deepEqual(result.origin,map.origin);
  assert.deepEqual(markdownOutline(mindMapMarkdown(result)),rows);
  restored.undo();assert.strictEqual(restored.doc,reopenedBefore);
  restored.redo();assert.strictEqual(getMap(restored,id),result);
  assert.deepEqual(decodeProject(encodeProject(restored.doc,vault)).document,JSON.parse(JSON.stringify(restored.doc)));
});

test("authored Markdown converts readable blocks while empty, locked and connected documents stay intact",()=>{
  const editor=new EditorSession(board,{offset:point,zoom:1});
  const source="# 工作记录\n\n> 待确认\n\n\x60\x60\x60js\nconst value = 1;\n\x60\x60\x60\n\n| 项目 | 数量 |\n| --- | --- |\n| 会议室 | 2 |";
  const card=newCard("markdown",point,source),empty=newCard("markdown",point);
  const line=newConnector({kind:"anchor",objectId:card.id,portId:"east"},{kind:"free",point:{x:700,y:500}},"straight");
  assert(editor.commitEdit({label:"文档与连线",patches:[{op:"putObject",value:card},{op:"putObject",value:empty},{op:"putObject",value:line}]},editor.generation));
  const before=editor.doc;
  assert.throws(()=>convertMarkdownToMindMap(editor,empty.id),/没有可转换的主题/);
  assert.throws(()=>convertMarkdownToMindMap(editor,card.id),/解除.*连线/);
  assert(editor.setLayerLocks(["map-a"],true));
  assert.equal(convertMindMapToMarkdown(editor,"map-a"),false);
  assert.strictEqual(editor.doc,before);
  assert(editor.commitEdit({label:"删除连线",patches:[{op:"removeObject",id:line.id}]},editor.generation));
  const result=convertMarkdownToMindMap(editor,card.id)!;
  const map=getMap(editor,result.mapId)!;
  assert.deepEqual(map.topics[map.rootId].childIds.map(id=>map.topics[id].text),["待确认","const value = 1;","项目 | 数量\n会议室 | 2"]);
});

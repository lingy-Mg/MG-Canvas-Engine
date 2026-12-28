import assert from "node:assert/strict";
import {test} from "node:test";
import type {BoardDocument,MindMap,Topic} from "../core/document.ts";
import {buildScene} from "../scene/board.ts";
import {layoutMindSummaries} from "../scene/mindmap-summary.ts";
import {setSceneLanguage} from "../scene/language.ts";
import {summaryColors} from "../scene/mindmap-summary-paint.ts";
import {CanvasView} from "../renderers/canvas2d/canvas.ts";
import type {SummaryDecor} from "../renderers/canvas2d/mindmap-summary.ts";
import {TopicViewport} from "../renderers/canvas2d/topic-viewport.ts";
import {renderMindMapSvg,renderSceneSvg} from "../renderers/mindmap-svg.ts";
import {drawingThemes} from "../renderers/drawing-theme.ts";
import {renderBoardHtml} from "../app/html-export.ts";
import {encodeBoardMarkdown} from "../platform/board-markdown.ts";
import {canvasClipboardContents} from "../platform/canvas-clipboard.ts";
import {markdownOutline,mindMapMarkdown,mindMapMarkdownRows} from "../features/mindmap-markdown.ts";
import {captureClipboard} from "../features/clipboard.ts";
import {AssetVault} from "../features/image-assets.ts";
import {mindViewportBoard} from "./fixtures/mind-viewport.ts";

const topic=(id:string,text:string,childIds:string[]=[],collapsed=false):Topic=>({id,text,childIds,collapsed});
const summary={id:"s",text:"复习要点",topicIds:["cleave","eliminate"]};
const map:MindMap={kind:"mindmap",id:"map",origin:{x:140,y:260},rootId:"root",layout:"right",topics:{
  root:topic("root","化学",["bond","reaction"]),bond:topic("bond","断键",["cleave"]),
  cleave:topic("cleave","异裂"),reaction:topic("reaction","反应",["add","eliminate"]),
  add:topic("add","加成"),eliminate:topic("eliminate","消除"),
},summaries:[summary]};
const doc=(m:MindMap):BoardDocument=>({id:"test",schemaVersion:15,theme:"paper",order:[m.id],objects:{[m.id]:m},assets:{}});
const folded={...map,topics:{...map.topics,reaction:{...map.topics.reaction,collapsed:true}}};
const measureText=(s:string)=>({width:s.length*8,actualBoundingBoxLeft:s.length*4,
  actualBoundingBoxRight:s.length*4,actualBoundingBoxAscent:10,actualBoundingBoxDescent:3});

test("summary previews replace one committed title without leaking selection into artwork",()=>{
  const diagram={...map,boardTransform:{rotation:.2,scale:1.3}},scene=buildScene(doc(diagram));
  function paint(decor?:SummaryDecor){
    const text:string[]=[],dashes:number[][]=[],ink:string[]=[];
    const methods={fillStyle:"",fillText(s:string){text.push(s);ink.push(this.fillStyle);},
      setLineDash(d:number[]){if(d.length)dashes.push(d);},measureText};
    const ctx=new Proxy(methods,{get:(target,key)=>Reflect.get(target,key)??(()=>{})});
    const view=new CanvasView({getContext:()=>ctx} as unknown as HTMLCanvasElement,{background:"none"});
    view.setTheme("dark");view.size(1400,800,1);
    view.draw(scene,{zoom:1,offset:{x:0,y:0}},[],undefined,undefined,undefined,undefined,undefined,
      undefined,undefined,undefined,undefined,undefined,{summary:decor});
    return {text,dashes,ink};
  }
  const before=paint();
  assert.equal(before.ink[before.text.indexOf(summary.text)],summaryColors("dark").text);
  const [layout]=layoutMindSummaries(diagram),edited={...summary,text:"新标题"};
  const [preview]=layoutMindSummaries({...diagram,summaries:[edited]});
  const draft=paint({map:diagram,summary:edited,layout:preview,mode:"sources"});
  assert(!draft.text.includes(summary.text));assert(draft.text.includes("新标题"));assert(draft.dashes.length>0);
  assert(!paint({map:diagram,summary:{...summary,topicIds:["cleave"]},mode:"sources"}).text.includes(summary.text));
  const editing=paint({map:diagram,summary,layout,mode:"text"});
  assert(!editing.text.includes(summary.text));assert(editing.text.includes("消除"));
  const selected=paint({map:diagram,summary,layout,mode:"selected"});
  assert.equal(selected.text.filter(s=>s===summary.text).length,1);
  assert.deepEqual(paint(),before);assert.equal(before.dashes.length,0);
});

test("world and local summary labels survive SVG, print and read-only HTML, including folded and missing sources",async t=>{
  const ctx={save(){},restore(){},measureText};
  Object.defineProperty(globalThis,"document",{configurable:true,value:{createElement:()=>({getContext:()=>ctx})}});
  Object.defineProperty(globalThis,"__BOARD_HTML_TEMPLATE__",{configurable:true,value:"<!-- mgcanvas-viewer-data -->"});
  t.after(()=>{Reflect.deleteProperty(globalThis,"document");Reflect.deleteProperty(globalThis,"__BOARD_HTML_TEMPLATE__");setSceneLanguage("zh-CN");});
  const diagram={...folded,summaries:[{...summary,text:"<复习>&\n要点"},{id:"old",text:"保留原文",topicIds:[],anchor:{x:340,y:196}}]};
  const scene=buildScene(doc(diagram)),[group]=scene;
  for(const {id} of drawingThemes){
    const svg=renderMindMapSvg(group,"导图",-40,-40,1200,900,id);
    assert(svg.includes("&lt;复习&gt;&amp;")&&svg.includes("要点")&&!svg.includes("<复习>"));
    assert(svg.includes("折叠 1 项")&&svg.includes("待补 2 项")&&!svg.includes("消除"));
  }
  const sheet=renderSceneSvg(scene,"打印",-40,-40,1200,900,undefined,"paper",{mmPerUnit:.5,prefix:"page",items:g=>g.items});
  assert(sheet.includes("折叠 1 项")&&sheet.includes("保留原文"));
  const html=await renderBoardHtml(scene,()=>undefined,"导图","light").text();
  assert(!html.includes("<复习>"));
  const rows=JSON.parse(html).scene[0].items.filter((i:{summaryId?:string})=>i.summaryId==="s");
  assert(rows.some((r:{text?:string})=>r.text==="折叠 1 项"));
  setSceneLanguage("en");
  const english=buildScene(doc(diagram))[0].items;
  assert(english.some(item=>item.kind==="nodeLabel"&&item.text==="1 folded"));
  assert(english.some(item=>item.kind==="nodeLabel"&&item.rows?.at(-1)==="Add 2 more"));
});

test("a viewport containing only the summary keeps its paths and title in the indexed topic pass",()=>{
  const fan=mindViewportBoard(90,"fan").objects.map;
  assert(fan.kind==="mindmap");
  const diagram={...fan,summaries:[{...summary,topicIds:["t33","t34","t50"]}]};
  const [group]=buildScene(doc(diagram)),[layout]=layoutMindSummaries(diagram);
  const view=new TopicViewport({save(){},restore(){},measureText} as unknown as CanvasRenderingContext2D);
  let mode="";
  const visible=view.items(group,layout.bounds,work=>mode=work.mode);
  assert.equal(mode,"indexed");
  assert.deepEqual(visible.filter(i=>i.summaryId),group.items.filter(i=>i.summaryId));
  assert(visible.some(i=>i.kind==="nodeLabel"&&i.text===summary.text));
});

test("Markdown groups summaries as quotations and limits clipboard paths to explicitly copied branches",t=>{
  const diagram={...folded,summaries:[{...summary,text:"*重点*\n复习"}]};
  const source=mindMapMarkdown(diagram);
  for(const text of [source,encodeBoardMarkdown(doc(diagram),"笔记")]){
    assert(text.includes("> **概要**"));
    assert(text.includes("\\*重点\\*<br>复习"));
    assert(text.includes("化学 › 断键 › 异裂、化学 › 反应 › 消除"));
  }
  assert.equal(markdownOutline(source).length,Object.keys(map.topics).length);
  assert(!mindMapMarkdown(diagram,"reaction").includes("概要"));
  Object.defineProperty(globalThis,"document",{configurable:true,value:{createElement:()=>({setAttribute(){},append(){}})}});
  t.after(()=>{Reflect.deleteProperty(globalThis,"document");});
  const fragment=captureClipboard(doc(map),["map"],new AssetVault(),undefined,new Map([["map",new Set(summary.topicIds)]]));
  assert(fragment);
  const {text}=canvasClipboardContents(fragment);
  assert(text.includes("复习要点")&&text.includes("异裂、消除"));
  assert(!text.includes("加成")&&!text.includes("断键"));
});

test("Markdown disambiguates repeated source and ancestor names within the exported range",t=>{
  const diagram:MindMap={...map,topics:{...map.topics,
    bond:topic("bond","反应",["cleave"]),cleave:topic("cleave","消除"),add:topic("add","消除")},
    summaries:[{...summary,topicIds:["eliminate","cleave"]},{id:"local",text:"对照",topicIds:["add","eliminate"]}]};
  const full=mindMapMarkdown(diagram);
  assert(full.includes("化学 › 反应（同名 2） › 消除（同名 2）、化学 › 反应（同名 1） › 消除"));
  assert.deepEqual(markdownOutline(full),markdownOutline(mindMapMarkdown({...diagram,summaries:undefined})));
  const branch=mindMapMarkdown(diagram,"reaction");
  assert(branch.includes("反应 › 消除（同名 1）、反应 › 消除（同名 2）"));
  assert(!branch.includes("反应（")&&!branch.includes(summary.text)&&!branch.includes("化学"));
  assert(![...mindMapMarkdownRows(diagram,"root",1)].join("").includes("概要"));
  const identified=[...mindMapMarkdownRows(diagram,"root",Infinity,true)].join("");
  assert(identified.includes("消除 [eliminate]")&&!identified.includes("同名"));
  const board=encodeBoardMarkdown(doc(diagram),"笔记");
  assert(board.includes("消除（主题 5）")&&!board.includes("同名"));
  Object.defineProperty(globalThis,"document",{configurable:true,value:{createElement:()=>({setAttribute(){},append(){}})}});
  t.after(()=>{Reflect.deleteProperty(globalThis,"document");});
  const fragment=captureClipboard(doc(diagram),["map"],new AssetVault(),undefined,new Map([["map",new Set(summary.topicIds)]]));
  assert(fragment);
  const {text}=canvasClipboardContents(fragment);
  assert(text.includes("消除（同名 2）、消除（同名 1）"));
  assert(!text.includes("对照")&&!text.includes("反应")&&!text.includes("同名 3"));
});

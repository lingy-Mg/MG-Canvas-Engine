import assert from "node:assert/strict";
import {test} from "node:test";
import {SummaryDirectory,summaryViewBounds} from "../app/mind-summary-directory.ts";
import type {MindMap,Topic} from "../core/document.ts";
import {boxBounds} from "../core/geometry.ts";
import {layoutIndex,layoutMap,topicWorldBox} from "../features/mindmap-layout.ts";
import {layoutMindSummaries} from "../scene/mindmap-summary.ts";

const topic=(id:string,text:string,...childIds:string[]):Topic=>({id,text,childIds,collapsed:false});
const map:MindMap={id:"m",kind:"mindmap",layout:"balanced",rootId:"root",origin:{x:200,y:-38},topics:{
  root:topic("root","复习","left","right"),
  left:{...topic("left","第一章","a","b"),side:"left"},
  right:{...topic("right","第二章","c","d","e","f"),side:"right",collapsed:true},
  a:topic("a","例题"),b:topic("b","定义"),c:topic("c","例题"),
  d:topic("d","要点"),e:topic("e","参考资料"),f:topic("f","X-Ray"),
},summaries:[
  {id:"s1",text:"Review",topicIds:["a","b"]},
  {id:"s2",text:"Review",topicIds:["c","d","e","f"]},
  {id:"s3",text:"重读",topicIds:["b","d"]},
  {id:"s4",text:"待整理",topicIds:["a"]},
  {id:"s5",text:"保留原文",topicIds:[],anchor:{x:450,y:220}},
]};

test("directory separates exact sources, folded, incomplete and hidden summaries without editing the map",()=>{
  const before=structuredClone(map),index=new SummaryDirectory(map,"b");
  assert.deepEqual(index.filter("related","").map(x=>x.summary.id),["s1","s3"]);
  assert.deepEqual(index.filter("missing","").map(x=>x.missing),[1,2]);
  assert.deepEqual(index.filter("hidden","").map(x=>x.summary.id),["s3"]);
  assert.equal(index.filter("related","定义").length,2);
  assert.equal(index.filter("all","  review ").length,2);
  assert.equal(index.filter("all","第二章").length,0);
  const [hit]=index.filter("all"," x-RaY ");
  assert.equal(hit.folded,4);
  assert.match(index.sources(hit,"x-ray"),/^X-Ray.*\+1$/);
  assert.match(index.sources(index.rows[0],""),/第一章/);
  assert.match(index.sources(index.rows[1],""),/第二章/);
  assert.equal(new SummaryDirectory(map,"right").filter("related","").length,0);
  assert.deepEqual(map,before);
});

test("framing covers complete source boxes or folded ancestors and the title after rotation and scaling",()=>{
  const rotated={...map,scale:1.6,boardTransform:{scale:1.5,rotation:.58}};
  const visible=layoutIndex(layoutMap(rotated)),layouts=layoutMindSummaries(rotated);
  for(const [id,sources] of [["s1",["a","b"]],["s2",["right"]]] as const){
    const layout=layouts.find(row=>row.summary.id===id)!;
    const {min,max}=summaryViewBounds(rotated,layout);
    for(const box of [layout.box,...layout.proxies.map(p=>p.box),...sources.map(k=>visible.get(k)!.box)]){
      const bounds=boxBounds(topicWorldBox(rotated,box));
      assert(min.x<=bounds.min.x+1e-6&&min.y<=bounds.min.y+1e-6);
      assert(max.x>=bounds.max.x-1e-6&&max.y>=bounds.max.y-1e-6);
    }
  }
});

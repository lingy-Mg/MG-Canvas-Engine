import assert from "node:assert/strict";
import {test} from "node:test";
import {demo} from "../app/demo.ts";
import {DOCUMENT_SCHEMA_VERSIONS,FILE_ASSET_MIME,assertDocument,type BoardDocument} from "../core/document.ts";
import {rescueDocument} from "../core/document-rescue.ts";
import {createHistory,readHistoryInput} from "../core/history.ts";
import {numberScriptObjects,validScriptIdentities} from "../core/script-identities.ts";

function recover(input:unknown,missing?:ReadonlySet<string>){
  const initial=structuredClone(input),result=rescueDocument(input,missing);
  assert.ok(result);
  assert.deepEqual(input,initial);
  assert.ok(Object.isFrozen(result.document));
  assertDocument(result.document);
  const reopened=readHistoryInput(JSON.parse(JSON.stringify(result.document)));
  assert.deepEqual(reopened,result.document);
  assert.deepEqual(createHistory(reopened).doc,result.document);
  return result;
}
const shape=demo.objects["flow-source"],heading=demo.objects["flow-heading"];
const map=demo.objects["mind-room"];
assert.equal(map.kind,"mindmap");

test("strict legacy input stays intact, damaged public IDs preserve names and past allocations",()=>{
  const numbers=numberScriptObjects(demo);
  const clean={...demo,scriptObjects:numbers};
  assert.deepEqual(recover(clean),{document:clean,issues:[]});
  const key="flow-source",other="flow-decision";
  const scriptObjects={last:{...numbers.last,流程图:80,Web:73,unknown:33},
    ids:{...numbers.ids,[other]:numbers.ids[key],dangling:"文字99"},
    names:{[key]:"审批节点",[other]:"计算卡片02",dangling:"已删除"}};
  const damaged={...demo,scriptObjects};
  assert.throws(()=>readHistoryInput(damaged),/编程对象/);
  const {document,issues}=recover(damaged);
  assert.ok(validScriptIdentities(document));
  assert.deepEqual(document.objects,demo.objects);
  assert.equal(document.scriptObjects?.ids[key],numbers.ids[key]);
  assert.equal(document.scriptObjects?.ids[other],"流程图81");
  assert.equal(document.scriptObjects?.last.Web,73);
  assert.equal(document.scriptObjects?.last.unknown,undefined);
  assert.deepEqual(document.scriptObjects?.names,{[key]:"审批节点",[other]:"计算卡片02"});
  assert.ok(issues.some(i=>i.path==="scriptObjects"));
  assert.ok(!issues.some(i=>i.placeholder));
});

test("a numbering failure preserves legacy version 2 groups, locks and every unrelated field exactly",()=>{
  const clean={...demo,schemaVersion:8,flowGroups:{baseVersion:2,members:{g:["flow-source","flow-decision"]}},
    layerLocks:{baseVersion:2,ids:["flow-source"]},scriptObjects:numberScriptObjects(demo)};
  const scriptObjects={...clean.scriptObjects,last:{...clean.scriptObjects.last,unknown:99}};
  for(const geometry of [false,true]){
    const objects=geometry?{...demo.objects,"flow-source":{...shape,rotation:null}}:demo.objects;
    const {document,issues}=recover({...clean,objects,scriptObjects});
    assert.deepEqual(document,clean);
    assert.deepEqual(issues.map(i=>i.path).sort(),geometry?["objects.flow-source.rotation","scriptObjects"]:["scriptObjects"]);
    assert.match(issues.find(i=>i.path==="scriptObjects")!.reason,/无法识别的类型「unknown」/);
  }
  const counts={...clean.scriptObjects,last:{...clean.scriptObjects.last,流程图:-1}};
  const result=recover({...clean,scriptObjects:counts});
  assert.deepEqual(result.document,clean);
  assert.match(result.issues[0].reason,/「流程图」的最大编号无效/);
});

test("rebuilding global metadata, order and bad fields leaves ordinary objects and bound lines intact",()=>{
  const objects={...demo.objects,"flow-source":{...shape,width:-1,strokeWidth:"bad",foreign:true},
    "flow-heading":{...heading,id:"mismatch",align:"bad",fontFamily:0},"title.with.dots":{...heading,id:"title.with.dots",typo:"unknown"}};
  const broken={...demo,id:null,theme:false,objects,unexpected:1,
    order:["flow-heading","missing","flow-source","flow-source"],automation:{program:{language:"js",source:42}},
    scriptLibrary:{invalid:null},layerLocks:{baseVersion:1,ids:["flow-source","missing","flow-source"]}};
  const {document,issues}=recover(broken);
  assert.deepEqual(document.order,["flow-heading","flow-source",...Object.keys(objects).filter(id=>!["flow-heading","flow-source"].includes(id))]);
  assert.equal(document.theme,"paper");
  assert.deepEqual(document.objects["flow-heading"],heading);
  assert.deepEqual(document.objects["title.with.dots"],{...heading,id:"title.with.dots"});
  assert.deepEqual(document.objects["flow-arrow"],demo.objects["flow-arrow"]);
  assert.deepEqual(document.objects["mind-room"],map);
  assert.deepEqual(document.layerLocks,{baseVersion:1,ids:["flow-source"]});
  assert.equal(document.automation,undefined);
  assert.equal(document.scriptLibrary,undefined);
  assert.ok(issues.some(i=>i.path==="objects.title.with.dots.typo"&&i.objectId==="title.with.dots"));
  assert.ok(!issues.some(i=>i.placeholder));
});

test("unreadable records get an editable same-position marker without guessing future schemas",()=>{
  const damaged={...demo,schemaVersion:8,layerLocks:{baseVersion:1,ids:["flow-source","flow-decision"]},
    objects:{...demo.objects,"flow-source":{...shape,kind:"damaged",label:"不能丢的文字"},bad:null}};
  const {document,issues}=recover(damaged);
  assert.equal(document.order.length,demo.order.length+1);
  const marker=document.objects["flow-source"];
  assert.ok(marker.kind==="shape"&&shape.kind==="shape");
  assert.deepEqual(marker.at,shape.at);
  assert.match(marker.label,/不能丢的文字/);
  assert.deepEqual(document.objects["flow-arrow"],demo.objects["flow-arrow"]);
  assert.deepEqual(document.layerLocks?.ids,["flow-decision"]);
  assert.equal(issues.filter(i=>i.placeholder).length,2);
  for(const input of [null,[],{}, {...damaged,schemaVersion:Math.max(...DOCUMENT_SCHEMA_VERSIONS)+1},{...demo,objects:{}},{...demo,objects:[]}]){
    assert.equal(rescueDocument(input),undefined);
  }
});

test("missing resources affect only their embeds, a Markdown card, a map and a Web project stay readable",()=>{
  const assets={bad:{id:"bad",mime:"image/png",pixelWidth:8,pixelHeight:5},
    main:{id:"main",mime:FILE_ASSET_MIME,byteLength:10},lost:{id:"lost",mime:FILE_ASSET_MIME,byteLength:-1}};
  const frame={at:{x:400,y:380},width:240,height:130,rotation:0};
  const objects={...demo.objects,"flow-source":{...shape,assetId:"bad",imageSettings:{only:true}},
    "mind-room":{...map,topics:{...map.topics,[map.rootId]:{...map.topics[map.rootId],image:{assetId:"bad",pixelWidth:8,pixelHeight:5}}}},
    photo:{id:"photo",kind:"image",assetId:"bad",...frame},
    file:{id:"file",kind:"attachment",name:"合同.pdf",assetId:"lost",...frame},
    web:{id:"web",kind:"attachment",name:"main.html",assetId:"main",...frame,web:{kind:"project",entry:"main.html",
      files:[{path:"main.html",assetId:"main"},{path:"bad.js",assetId:"lost"}]}},
    card:{...shape,id:"card",label:"图文原文",content:{kind:"markdown",fontSize:14,media:[
      {path:"a",name:"a",assetId:"main"},{path:"b",name:"b",assetId:"lost"}]}}};
  const {document,issues}=recover({...demo,objects,order:Object.keys(objects),assets},new Set(["bad"]));
  assert.deepEqual(document.assets,{main:assets.main});
  assert.deepEqual(document.objects["flow-source"],shape);
  assert.deepEqual(document.objects["mind-room"],map);
  const {card,web,file}=document.objects;
  assert.ok(card.kind==="shape"&&card.content?.kind==="markdown"&&card.label==="图文原文");
  assert.deepEqual(card.content.media,[objects.card.content.media[0]]);
  assert.ok(web.kind==="attachment"&&!web.web&&web.assetId==="main");
  assert.ok(file.kind==="shape"&&file.label.includes("合同.pdf"));
  assert.deepEqual(issues.filter(i=>i.placeholder).map(i=>i.objectId).sort(),["file","photo"]);
});

test("legacy groups and locks survive a broken control, no program is interpreted",()=>{
  const objects={...demo.objects,"flow-source":{...shape,interaction:{version:99,kind:"button",script:"throw new Error('unsound')"}}};
  const {document,issues}=recover({...demo,objects,schemaVersion:9,flowGroups:{baseVersion:9,members:{group:["flow-source","flow-decision"]}}});
  assert.equal(document.schemaVersion,5);
  assert.deepEqual(document.flowGroups?.members.group,["flow-source","flow-decision"]);
  assert.deepEqual(document.objects,demo.objects);
  assert.ok(issues.some(i=>i.path==="objects.flow-source.interaction"));
});

test("large batches of damaged shapes do not consume one retry per object",()=>{
  const objects=Object.fromEntries(Array.from({length:2000},(_,i)=>["node."+i,{...shape,id:"node."+i,extra:true}]));
  const {document}=recover({...demo,objects,order:Object.keys(objects)} as BoardDocument);
  assert.equal(document.order.length,2000);
  assert.deepEqual(document.objects["node.1999"],{...shape,id:"node.1999"});
});

test("an absent public numbering dictionary is one metadata issue, never a board of false object errors",()=>{
  for(const ids of [null,{},{"flow-source":null,"ghost":12}]){
    const {document,issues}=recover({...demo,scriptObjects:{last:{流程图:36},ids}});
    assert.ok(validScriptIdentities(document));
    assert.equal(document.scriptObjects?.ids["flow-source"],"流程图37");
    assert.equal(issues.length,1);
    assert.equal(issues[0].path,"scriptObjects");
    assert.equal(issues[0].objectId,undefined);
  }
});

test("a bad component or variable does not discard other inert code, component definitions or groups",()=>{
  const source="throw new Error('must stay inert')",program={language:"js",source};
  const good={kind:"fragment",owner:"flow-source",members:demo};
  const componentDefinitions={good,damaged:{kind:"fragment",owner:"ghost",members:{...demo,objects:null}}};
  const {document,issues}=recover({...demo,schemaVersion:5,componentDefinitions,scriptLibrary:{good:source,damaged:0},
    flowGroups:{baseVersion:-1,members:{g:["flow-source","flow-decision"]}},
    automation:{program,globals:[],nodes:{"flow-source":{program},obsolete:{program:{source:null}}}}});
  assert.deepEqual(document.componentDefinitions,{good});
  assert.deepEqual(document.scriptLibrary,{good:source});
  assert.deepEqual(document.automation,{program,nodes:{"flow-source":{program}}});
  assert.deepEqual(document.flowGroups,{baseVersion:1,members:{g:["flow-source","flow-decision"]}});
  assert.ok(issues.some(i=>i.path==="componentDefinitions.damaged"));
  assert.ok(issues.some(i=>i.path==="flowGroups"));
});

test("a dotted object id that coincides with a validation path is never mistaken for the bad owner",()=>{
  const label={...heading,id:"a.strokeWidth"};
  const objects={a:{...shape,id:"a",strokeWidth:-1},[label.id]:label};
  const {document,issues}=recover({...demo,objects,order:Object.keys(objects)});
  assert.deepEqual(document.objects.a,{...shape,id:"a"});
  assert.deepEqual(document.objects[label.id],label);
  assert.equal(issues[0].objectId,"a");
  assert.match(issues[0].reason,/描边/);
});

test("independent binding cycles are isolated in a batch and dependent lines keep their labels",()=>{
  const objects:Record<string,unknown>={...demo.objects};
  for(let i=0;i<40;i++){
    const id="loop"+i;
    objects[id]={...demo.objects["flow-arrow"],id,label:"环 "+i,from:{kind:"anchor",objectId:id,along:.5}};
    objects["child"+i]={...demo.objects["flow-arrow"],id:"child"+i,label:"关联线 "+i,from:{kind:"anchor",objectId:id,along:.3}};
  }
  const {document,issues}=recover({...demo,order:Object.keys(objects),objects});
  assert.equal(issues.filter(i=>i.placeholder).length,40);
  assert.deepEqual(document.objects["flow-arrow"],demo.objects["flow-arrow"]);
  const child=document.objects.child39;
  assert.ok(child.kind==="connector"&&child.label==="关联线 39");
});

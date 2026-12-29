import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {runDiskTool} from "../app/desktop-disk-tools.ts";
import type {BoardDocument,BoardObject,ShapeObject} from "../core/document.ts";
import {createHistory,dispatch,undo} from "../core/history.ts";
import {shapePreset,newConnector} from "../features/flow.ts";
import {layoutApps,placeApp} from "../features/app-layout.ts";
import {readProjectInput} from "../platform/project-archive.ts";
import {expectObject} from "./fixtures/board-object.ts";

type Control=Extract<BoardObject,{kind:"shape"}>;
const all=()=>true;
const item=(id:string,x:number,y:number,width=80,height=40):ShapeObject=>
  ({...shapePreset("process",{x,y},id),at:{x,y},width,height,label:id});
const control=(id:string,x:number,y:number,width=80,height=40):Control=>
  ({...item(id,x,y,width,height),interaction:{kind:"button",version:2}});
const app=(id:string,x:number,y:number,target:string):Control=>({...control(id,x,y),
  interaction:{kind:"button",version:2,command:"script",aliases:{out:{id:target}},script:"app() state n = 0 on press { set n = n + 1 } frame.text(out, concat(n))"}});
const board=(...items:BoardObject[]):BoardDocument=>({schemaVersion:10,id:"layout",theme:"paper",assets:{},
  order:items.map(o=>o.id),objects:Object.fromEntries(items.map(o=>[o.id,o]))});
const wire=(id:string,a:string,b:string)=>({...newConnector({kind:"anchor",objectId:a,portId:"east"},
  {kind:"anchor",objectId:b,portId:"west"},"orthogonal",id),waypoints:[{x:102,y:84},{x:132,y:84}]});
const points=(result:ReturnType<typeof layoutApps>)=>result.frames.map(b=>[b.x,b.y]);

test("component layout uses explicit order, per-track extents and integer alignment without changing sizes",()=>{
  const doc=board(control("a",800,40),control("b",20,55,120,60),control("c",40,800,40,50),control("d",340,50,100,32));
  const ids=["a","b","c","d"],anchor={ids,x:-200,y:-50,gap:10,align:"center"};
  const grid=layoutApps(doc,{...anchor,columns:2},all);
  assert.deepEqual(points(grid),[[-200,-40],[-110,-50],[-180,20],[-100,29]]);
  assert.deepEqual([grid.rows,grid.columns,grid.width,grid.height],[2,2,210,120]);
  const row=layoutApps(doc,{...anchor,layout:"row",align:"end"},all);
  assert.deepEqual(points(row),[[-200,-30],[-110,-50],[20,-40],[70,-22]]);
  const column=layoutApps(doc,{...anchor,layout:"column"},all);
  assert.deepEqual(points(column),[[-180,-50],[-200,0],[-160,70],[-190,130]]);
  assert.deepEqual(grid.objects.map(o=>o.id),ids);
  assert.deepEqual((doc.objects.a as ShapeObject).at,{x:800,y:40});
  const h=createHistory(doc),next=dispatch(h,{label:"排列组件",patches:grid.objects.map(value=>({op:"putObject",value}))}).state;
  assert.deepEqual(layoutApps(next.doc,{...anchor,columns:2},all).objects,[]);
  assert.deepEqual(undo(next).state.doc,doc);
});

test("avoidance scans world bounds including untouched locked, rotated and hidden obstacles",()=>{
  const doc=board(control("a",0,0),{...item("rotated",0,0,40,80),rotation:Math.PI/2},item("right",80,-20,400,100));
  const blocked=layoutApps(doc,{ids:["a"],x:0,y:0,gap:8},key=>key==="a");
  assert.equal(blocked.shifted,true);
  assert.deepEqual(points(blocked),[[0,88]]);
  const literal=layoutApps(doc,{ids:["a"],x:0,y:0,gap:8,avoid:false},all);
  assert.equal(literal.shifted,false);assert.equal(literal.objects.length,0);
  const rotated=layoutApps(board({...control("a",0,0),rotation:Math.PI/2}),{ids:["a"],x:-18,y:-50},all);
  assert.deepEqual([rotated.width,rotated.height],[40,80]);
});

test("whole apps retain relative positions, nested groups, line pins and unrelated user data",()=>{
  const base=board(app("owner",0,0,"title"),item("title",160,0),control("icon",180,60),item("tag",180,110),
    wire("internal","owner","title"),item("remote",700,0),wire("outside","title","remote"),control("free",0,500));
  const doc={...base,flowGroups:{baseVersion:1,members:{inner:["title","icon"],outer:["inner","tag"]}}} as BoardDocument;
  const options={ids:["icon","owner","free"],layout:"row",gap:20,x:-330,y:180,avoid:false};
  const moved=layoutApps(doc,options,all);
  assert.deepEqual(moved.ids,["owner","free"]);
  const changed=Object.fromEntries(moved.objects.map(o=>[o.id,o]));
  assert.deepEqual(expectObject(changed.owner,"shape").at,{x:-330,y:180});
  assert.deepEqual(expectObject(changed.title,"shape").at,{x:-170,y:180});
  assert.deepEqual(expectObject(changed.tag,"shape").at,{x:-150,y:290});
  assert.deepEqual(expectObject(changed.internal,"connector").waypoints,[{x:-228,y:264},{x:-198,y:264}]);
  assert.ok(!changed.outside&&!changed.remote);
  for(const bad of ["icon","tag","owner","title","internal","outside"])
    assert.throws(()=>layoutApps(doc,options,key=>key!==bad),/锁定|隐藏/);
  assert.deepEqual((doc.objects.owner as ShapeObject).at,{x:0,y:0});
  const standalone={...control("toggle",0,0),interaction:{kind:"switch",version:2,target:{id:"remote"},field:"completed"}} as ShapeObject;
  assert.deepEqual(layoutApps(board(standalone,doc.objects.remote),{ids:["toggle"],x:100},all).objects.map(o=>o.id),["toggle"]);
});

test("shared data cannot be pulled in conflicting directions and invalid options do not mutate the document",()=>{
  const doc=board(app("a",0,0,"label"),app("b",0,120,"label"),item("label",150,0));
  assert.throws(()=>layoutApps(doc,{ids:["a","b"]},all),/共用/);
  for(const args of [{ids:["missing"]},{ids:["label"]},{ids:[]},{ids:["a","a"]},{columns:0},{gap:-1},{gap:1.1},
    {x:0.3},{y:NaN},{align:"top"},{layout:"row",columns:2},{avoid:"yes"},{layout:"any"}])
    assert.throws(()=>layoutApps(doc,{ids:["a"],...args},all));
  assert.deepEqual(doc.order,["a","b","label"]);
});

test("app copy searches past a chain of blockers using the main button offset and optional members",()=>{
  const doc=board(app("owner",100,30,"label"),item("label",0,0),item("block",210,0,90,100),
    item("next",490,0,80,100),item("below",0,84,100,55),item("extra",90,-100));
  const right=placeApp(doc,{id:"owner",gap:10},all);
  assert.deepEqual(right,{x:680,y:30,shifted:true});
  const down=placeApp(doc,{id:"owner",gap:10,direction:"down"},all);
  assert.deepEqual(down,{x:100,y:179,shifted:true});
  assert.deepEqual(placeApp(doc,{id:"owner",x:-480,y:-11,gap:10},all),{x:-480,y:-11,shifted:false});
  assert.deepEqual(placeApp(doc,{id:"owner",direction:"down",gap:10,members:["extra"]},all),{x:100,y:279,shifted:true});
  assert.throws(()=>placeApp(doc,{id:"owner",members:["extra"]},id=>id!=="extra"),/锁定/);
  assert.throws(()=>placeApp(doc,{id:"owner",direction:"left"},all));
});

test("linked instances reuse source logic without moving the source button or rule provider",async()=>{
  const operations=JSON.parse(readFileSync(new URL("../skills/mg-canvas-diagrams/examples/reusable-app.json",import.meta.url),"utf8"));
  const made=await runDiskTool("new",{arguments:{operations}},new Uint8Array());
  const {document:doc}=await readProjectInput(await made.output!.bytes());
  const result=layoutApps(doc,{ids:["third","second"],layout:"column",x:-256,y:0,gap:16},all);
  assert.equal(result.objects.length,4);
  assert.deepEqual(points(result),[[-256,0],[-256,168]]);
  assert.ok(!result.objects.some(o=>["rules","counter","result"].includes(o.id)));
});

test("one disk batch avoids prior copies, lays out complete instances, checks their projections and reopens",async()=>{
  const source=JSON.parse(readFileSync(new URL("../skills/mg-canvas-diagrams/examples/reusable-app.json",import.meta.url),"utf8")).slice(0,3);
  const verify=(id:string,x:number,y:number)=>({op:"previewScript",id,checksOnly:true,steps:[
    {expect:{objects:{[id]:{x,y},"@output":{x,y:y-88}}}}
  ]});
  const operations=[...source,
    {op:"instantiateApp",id:"counter",newId:"second",gap:24},
    {op:"instantiateApp",id:"counter",newId:"third",gap:24},
    verify("second",472,88),verify("third",708,88),
    {op:"layoutApps",ids:["counter","second","third"],layout:"grid",columns:2,gap:24},
    verify("second",472,88),verify("third",236,264)
  ];
  const result=await runDiskTool("new",{arguments:{operations}},new Uint8Array());
  assert.equal(result.report.trialCount,4);
  const {document:doc}=await readProjectInput(await result.output!.bytes());
  assert.deepEqual((doc.objects.third as ShapeObject).at,{x:236,y:264});
  assert.deepEqual((doc.objects.rules as ShapeObject).at,{x:0,y:0});
});

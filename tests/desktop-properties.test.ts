import assert from "node:assert/strict";
import test from "node:test";
import {propertyScopes} from "../app/desktop-properties.ts";
import {tableScope} from "../app/content-appearance.ts";
import {columnName,mindTarget,tableTarget} from "../app/property-target.ts";
import type {MindMap} from "../core/document.ts";
import {mixed} from "./fixtures/mixed.ts";
import {tableStyleChange} from "../app/table-editor.ts";
import {cellRange,createTable,formatCells,rangeFormatting} from "../features/table.ts";

const sections=(...keys:string[])=>keys.map(key=>({key,label:"字段 "+key}));

test("a single mind topic has no map tab and branching is explicit",()=>{
  const local=sections("appearance"),branch={key:"structure",label:"整个分支 (3)"};
  assert.deepEqual(propertyScopes([...local,branch],true),[
    {key:"appearance",label:"本主题",sections:["appearance"]},
    {key:"structure",label:"整个分支 (3)",sections:["structure"]},
  ]);
  assert.deepEqual(propertyScopes(local,true).map(s=>s.key),["appearance"]);
  assert.deepEqual(propertyScopes(sections("layout","theme"),true),[
    {key:"map",label:"整图",sections:["layout","theme"]},
  ]);
  const map=mixed.objects["map-a"] as MindMap;
  assert.equal(mindTarget(map).title,"脑图");
  assert.equal(mindTarget(map).caption,"3 个主题 · 会议室系统");
  assert.equal(mindTarget(map,map.rootId,true).title,"脑图主题");
  assert.equal(mindTarget(map,map.rootId).caption,"中心 · 会议室系统");
  assert.equal(mindTarget(map,"child-a").caption,"一级 · 预约");
  assert.equal(mindTarget(map,"child-a",true).title,"脑图主题");
  const nested={...map,topics:{...map.topics,
    "child-a":{...map.topics["child-a"],collapsed:true,childIds:["leaf"]},
    leaf:{id:"leaf",text:"时间",collapsed:false,childIds:[]},
  }};
  assert.equal(mindTarget(nested,"child-a").title,"脑图主题");
  assert.equal(mindTarget(nested,"child-a").caption,"已折叠 · 预约");
  assert.equal(mindTarget(nested,"child-a",true).caption,"2 个主题 · 预约");
  assert.equal(mindTarget(nested,"child-a",true).title,"整个分支");
  assert.equal(mindTarget(nested,"child-a",true).parent,"选择整图");
  assert.deepEqual(propertyScopes(sections("节点外观"),false).map(s=>s.key),["节点外观"]);
});

test("desktop object scopes preserve supplied labels, order and selection-specific availability",()=>{
  const fields=sections("appearance","label");
  const scopes=propertyScopes(fields,false);
  assert.deepEqual(scopes.map(s=>s.label),["字段 appearance","字段 label"]);
  assert.deepEqual(fields.map(s=>s.key),["appearance","label"]);
  assert.deepEqual(propertyScopes([],false),[]);
});

test("desktop table caption and formatting follow the same cell range, including reverse selections",()=>{
  const table=createTable({x:0,y:0});
  const first=cellRange({row:0,col:1});
  const column=cellRange({row:0,col:1},{row:1,col:1});
  assert.equal(tableScope(table),"2 行 × 2 列");
  assert.equal(tableScope(table,first),"B1 · 第 1 行第 2 列");
  assert.equal(tableScope(table,column),"B1:B2 · 2 格");
  const changed=formatCells(table,column,tableStyleChange({colorMode:"custom",color:"#223344",fontWeight:700}));
  const reset=formatCells(changed,first,tableStyleChange({colorMode:"auto",color:"#223344"}));
  assert.deepEqual(reset.cells[0][1].style,{color:"auto",fontWeight:700});
  assert.deepEqual(reset.cells[1][1].style,{color:"#223344",fontWeight:700});
  assert.equal(reset.cells[0][0].style,undefined);
});

test("explicit row and column intent never comes from range size alone",()=>{
  const table=createTable({x:0,y:0});
  const all=cellRange({row:0,col:0},{row:1,col:1});
  assert.equal(tableTarget(table).part,undefined);
  assert.equal(tableTarget(table,all).part,"cells");
  assert.equal(tableTarget(table,all,"col").caption,"A–B 列");
  assert.equal(tableTarget(table,all,"row").caption,"第 1–2 行");
  const one=cellRange({row:0,col:0}),small={...table,cells:[[table.cells[0][0]]]};
  assert.equal(tableTarget(table,one,"row").part,"cell");
  assert.equal(tableTarget(small,one).title,"单元格");
  assert.equal(tableTarget(small,one,"col").title,"表格列");
  assert.equal(tableTarget(small,one,"row").title,"表格行");
  assert.equal(tableTarget(small).title,"表格");
  assert.deepEqual([0,25,26,255].map(columnName),["A","Z","AA","IV"]);
});

test("mixed table properties stay distinct from actual defaults until that property is edited",()=>{
  const table=createTable({x:0,y:0});
  const one=cellRange({row:1,col:1}),row=cellRange({row:1,col:1},{row:1,col:0});
  const base=formatCells(table,undefined,{color:"#aabbcc",fontWeight:600,italic:true});
  const styled=formatCells(base,one,{fontFamily:"simsun",color:"#AABBCC",fontWeight:700,italic:false,align:"right",fontSize:24,background:"#ffedb8"});
  const {mixed,appearance}=rangeFormatting(styled,row);
  assert.deepEqual(mixed,new Set(["fontFamily","italic","align","fontSize","background"]));
  assert.equal(appearance.italic,false);
  assert.equal(appearance.fontWeight,600);
  assert.equal(rangeFormatting(styled,one).mixed.size,0);
  const uniform=formatCells(styled,row,{fontSize:18});
  assert.deepEqual(rangeFormatting(uniform,row).mixed,new Set(["fontFamily","italic","align","background"]));
  assert.equal(uniform.cells[0],styled.cells[0]);
});

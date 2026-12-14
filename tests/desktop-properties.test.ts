import assert from "node:assert/strict";
import test from "node:test";
import {propertyScopes} from "../app/desktop-properties.ts";
import {tableScope} from "../app/content-appearance.ts";
import {tableStyleChange} from "../app/table-editor.ts";
import {cellRange,createTable,formatCells,rangeFormatting} from "../features/table.ts";

const sections=(...keys:string[])=>keys.map(key=>({key,label:"字段 "+key}));

test("desktop mind scopes keep map controls reachable from a branch without duplicating the form",()=>{
  const fields=sections("layout","theme","appearance","structure");
  assert.deepEqual(propertyScopes(fields,true),[
    {key:"appearance",label:"主题",sections:["appearance"]},
    {key:"structure",label:"分支",sections:["structure"]},
    {key:"map",label:"整图",sections:["layout","theme"]},
  ]);
  assert.deepEqual(propertyScopes(fields.filter(s=>s.key!=="appearance"),true).map(s=>s.key),["structure","map"]);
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
  assert.equal(tableScope(table),"整表 · 2 行 × 2 列");
  assert.equal(tableScope(table,first),"第 1 行 · 第 2 列");
  assert.equal(tableScope(table,column),"选区 · 2 行 × 1 列");
  const changed=formatCells(table,column,tableStyleChange({colorMode:"custom",color:"#223344",fontWeight:700}));
  const reset=formatCells(changed,first,tableStyleChange({colorMode:"auto",color:"#223344"}));
  assert.deepEqual(reset.cells[0][1].style,{color:"auto",fontWeight:700});
  assert.deepEqual(reset.cells[1][1].style,{color:"#223344",fontWeight:700});
  assert.equal(reset.cells[0][0].style,undefined);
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

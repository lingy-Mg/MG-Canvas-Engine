import assert from "node:assert/strict";
import test from "node:test";
import {propertyScopes} from "../app/desktop-properties.ts";
import {tableScope} from "../app/content-appearance.ts";
import {tableStyleChange} from "../app/table-editor.ts";
import {cellRange,createTable,formatCells} from "../features/table.ts";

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
  const fields=sections("geometry","appearance","label");
  const scopes=propertyScopes(fields,false);
  assert.deepEqual(scopes.map(s=>s.label),["字段 appearance","字段 label","字段 geometry"]);
  assert.deepEqual(fields.map(s=>s.key),["geometry","appearance","label"]);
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

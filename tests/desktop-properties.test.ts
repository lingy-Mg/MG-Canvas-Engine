import assert from "node:assert/strict";
import test from "node:test";
import {propertyScopes} from "../app/desktop-properties.ts";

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

import {test} from "node:test";
import assert from "node:assert/strict";
import {fields} from "../core/interactions.ts";
import {catalog} from "../features/interaction-catalog.ts";
import {hostActions} from "../features/interaction-host.ts";
import {signatures} from "../features/interaction-signatures.ts";
import {basicWrites,pureFunctions,compileScript,runProgram} from "../features/interaction-script.ts";
import {completions,errorSelection} from "../features/interaction-completion.ts";

test("offline help snippets cover all commands and compile with the interpreter",()=>{
  const all=signatures(),names=new Set(all.map(s=>s.name));
  for(const name of [...Object.keys(catalog),...Object.keys(basicWrites),...pureFunctions])assert.ok(names.has(name),name);
  for(const key of Object.keys(hostActions))if(key!=="attachment.save")
    assert.ok(all.some(s=>s.code==='board.request("'+key+'")'),key);
  const example=Object.fromEntries(fields.map(field=>[field,"示例"])),inputs={target:example,other:example};
  for(const {code,extended,name} of all){
    const p=compileScript(code,inputs,extended);
    if(pureFunctions.includes(name))runProgram(p,inputs);
  }
});

test("completion limits work, resolves compatible bindings and respects comments and strings",()=>{
  const inputs=()=>({note:{kind:"shape",text:"演示"},job:{kind:"mindmap",progress:30},sheet:{kind:"table",rows:3}});
  const complete=(s:string)=>completions(s,s.length,inputs);
  assert.equal(complete("task.pro")?.results[0].insert,"task.progress(job, 50)");
  assert.equal(complete("let cell = table.cel")?.results[0].insert,"table.cell(sheet, 1, 1)");
  assert.equal(complete("job.pro")?.results[0].insert,"job.progress");
  assert.equal(complete("let result = 1\ntable.cre")?.results[0].insert,"let result2 = table.create(3, 2, 200, 160)");
  assert.ok(complete("table.")!.results.length<=8);
  assert.equal(complete('// task.pro'),undefined);
  assert.equal(complete('content.set(note, "task.pro'),undefined);
  assert.equal(complete('let x = "https://a"\njob.pro')?.results.length,1);
  assert.equal(completions("a",1,()=>{throw new Error("eager");}),undefined);
  assert.deepEqual(errorSelection("xx\nabcdef","第 2 行，第 4 列 · 无效"),{start:6,end:7});
  assert.deepEqual(errorSelection("xx\nabcdef","第 2 行 · 测试"),{start:3,end:9});
  assert.equal(errorSelection("xx","无效"),undefined);
});

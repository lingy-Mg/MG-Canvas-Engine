import assert from "node:assert/strict";
import {test} from "node:test";
import {initJSEngine,runJS,checkJS,importedModules,staticObjectRefs} from "../features/js-engine.ts";

const js=(source:string)=>runJS({source,language:"js"});

test("authoring extracts literal canvas lookups, not text, comments, types or computed names",()=>{
  const code=[
    '// canvas.get("按钮03")',
    'const help = "canvas.get(\\\"文本01\\\")";',
    '/* canvas.get("注释") */',
    'const n:number = 7;',
    'canvas.get("按钮01");canvas.get("按钮01");',
    'canvas.get("按钮"+n);canvas.get(`按钮$'+'{n}`);',
    'const a = canvas.get("名称\\u0031");',
    'return canvas.get(`单价`);'
  ].join("\n");
  assert.deepEqual(staticObjectRefs(code,"ts"),["按钮01","名称1","单价"]);
  const modules='import type {N} from "./types"; import {inc} from "./计价"; import "日志"; export {x} from "./计价"; return inc(input);';
  assert.deepEqual(importedModules(modules,"ts"),["计价","日志"]);
  assert.throws(()=>staticObjectRefs("return (","js"));
  assert.throws(()=>checkJS({language:"js",source:"let a: number = 1"}));
  checkJS({language:"ts",source:"let a: number = 1; while(a>0){}"});
});

test("binding marks the entire literal argument, even inside nested parentheses",async()=>{
  await initJSEngine();
  const source='const s="名称"; return [canvas.get((("名称"))), (canvas.get)((s)), (canvas)[("get")](("名称"),)]';
  assert.deepEqual(staticObjectRefs(source,"js"),["名称"]);
  assert.deepEqual(runJS({source,language:"js",bindObjects:true,prelude:"const canvas={get:(key,b=false)=>[key,b]};"}).value,
    [["名称",true],["名称",false],["名称",true]]);
});

test("validation covers dependencies without executing their initialization code",()=>{
  const source='import {inc} from "./math"; return inc(input)';
  checkJS({source,language:"js",modules:{math:'throw new Error("not run");export const inc=x=>x+1'}});
  assert.throws(()=>checkJS({source,language:"js"}),/找不到画板模块/);
  assert.throws(()=>checkJS({source,language:"js",modules:{math:'import "./math"'}}),/循环/);
  assert.throws(()=>checkJS({source,language:"js",modules:{math:'const x = ;'}}),/math/);
  assert.throws(()=>checkJS({source:'import "node:fs"',language:"js"}),/找不到画板模块/);
  assert.throws(()=>checkJS({source:'return import("./secret")',language:"js"}),/静态/);
  assert.throws(()=>checkJS({source:"a".repeat(262145),language:"js"}),/源码/);
});

test("JS closures, TypeScript declarations, prelude and postlude work through a JSON boundary",async()=>{
  await Promise.all([initJSEngine(),initJSEngine()]);
  const input={amount:4};
  const result=runJS({
    language:"ts",input,prelude:"const self=input;",postlude:"return self;",
    source:'type Bill = {amount:number}; class Order { update(x:Bill){ x.amount *= 15 } } new Order().update(self);console.log("金额",self.amount);'
  });
  assert.deepEqual(result,{value:{amount:60},logs:["金额 60"]});
  assert.deepEqual(input,{amount:4});
  assert.equal(runJS({language:"js",source:"n++;if(n===2)return;n++;",prelude:"let n=1",postlude:"return n;"}).value,2);
  assert.deepEqual(js("const list=[1,2,3]; const square=n=>n*n; return list.map(square)").value,[1,4,9]);
  assert.equal(runJS({language:"ts",source:"export default (x:number)=>x+1",input:2}).value,3);
  assert.deepEqual(js("console.log(123)"),{value:null,logs:["123"]});
  assert.throws(()=>js('const n=1;\nthrow new Error("错误信息")'),/第 2 行.*错误信息/);
});

test("module state is shared for a single call and recreated on each run, including source edits",async()=>{
  await initJSEngine();
  const modules={
    math:"let n=0;export function next(){return ++n}",
    "price.ts":'import {next} from "./math"; export const price=(x:number)=>next()*x;'
  };
  const program={
    language:"ts" as const,modules,input:17,
    source:'import {next} from "math";import {price} from "./price";return [next(),price(input)]'
  };
  assert.deepEqual(runJS(program).value,[1,34]);
  assert.deepEqual(runJS(program).value,[1,34]);
  const mixed={source:'import {next} from "math";import {next as other} from "./math.ts";return [next(),other()]',
    modules:{"math.ts":modules.math},language:"ts" as const};
  assert.deepEqual(runJS(mixed).value,[1,2]);
  assert.throws(()=>checkJS({...mixed,modules:{"math.ts":'import "./math.ts";'}}),/循环/);
  modules.math="export const next=()=>4";
  assert.deepEqual(runJS(program).value,[4,68]);
  modules.math='export function next(){\nthrow new Error("检查单价")\n}';
  assert.throws(()=>runJS(program),/math 第 2 行.*检查单价/);
});

test("guest sees no host APIs, cannot leak state, and cannot load undeclared dependencies",async()=>{
  await initJSEngine();
  const names=["window","document","fetch","WebSocket","navigator","process","Buffer","__TAURI__","WebAssembly","localStorage"];
  assert.deepEqual(js("return ["+names.map(name=>"typeof "+name).join(",")+"]").value,names.map(()=>"undefined"));
  js("globalThis.privateValue = 42;Array.prototype.leaked = true");
  assert.deepEqual(js("return [typeof privateValue, typeof [].leaked]").value,["undefined","undefined"]);
  assert.throws(()=>js('return require("node:fs")'),/未导入/);
  assert.throws(()=>js("return Promise.resolve(42)"),/同步/);
});

test("interruption, memory, input, output and console budgets are isolated per invocation",async()=>{
  await initJSEngine();
  assert.throws(()=>js("while(true){}"),/超时/);
  assert.throws(()=>js("return new Uint8Array(64000000)"),/memory|内存/);
  assert.throws(()=>runJS({source:"return input",language:"js",input:"a".repeat(2097153)}),/输入/);
  assert.throws(()=>js('return "a".repeat(2097153)'),/结果|内存/);
  const {logs}=js('for(let i=0;i<200;i++){console.log("X".repeat(2000))}');
  assert.equal(logs.length,32);
  assert.ok(logs.every(line=>line.length===512));
  assert.equal(js("return 21*2").value,42);
});

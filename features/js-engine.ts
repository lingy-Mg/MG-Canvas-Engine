/** Only JSON crosses the boundary to QuickJS. The host never evaluates board code,
 * installs JS callbacks in the guest or gives the guest a module/file resolver. */
import variant from "@jitl/quickjs-singlefile-browser-release-sync";
import {newQuickJSWASMModuleFromVariant,type QuickJSWASMModule} from "quickjs-emscripten-core";
import {parse,type Node} from "acorn";
import {transform} from "sucrase";

type Language="js"|"ts";
export type JSProgram=Readonly<{
  source:string;language:Language;modules?:Readonly<Record<string,string>>;
  prelude?:string;postlude?:string;bindObjects?:boolean;
}>;
export type JSResult={value:unknown;logs:string[]};
type Unit={code:string;refs:string[];imports:string[]};
type Range={name:string;start:number;end:number};
type Plan={script:string;ranges:Range[]};
const maxSource=256*1024,maxTransfer=2*1024*1024;
const cache=new Map<string,Unit>();
const programs=new Map<string,Plan>();
let engine:QuickJSWASMModule|undefined,starting:Promise<void>|undefined;
export function initJSEngine():Promise<void>{
  return starting??=newQuickJSWASMModuleFromVariant(variant).then(module=>{engine=module;},err=>{
    starting=undefined;
    throw new Error("无法启动离线 JavaScript 引擎 · "+String(err));
  });
}

function remember<T>(map:Map<string,T>,limit:number,key:string,value:T){
  if(map.size>=limit)map.delete(map.keys().next().value!);
  map.set(key,value);
  return value;
}
function canonical(name:string){return name.replace(/^\.\//,"");}
type SyntaxNode=Node&Record<string,any>;
function unwrapped(node:SyntaxNode){
  while(node.type==="ParenthesizedExpression")node=node.expression;
  return node;
}
function canvasLookup(node:SyntaxNode){
  const callee=unwrapped(node.callee),argument=node.arguments[0],arg=unwrapped(argument);
  const receiver=callee.type==="MemberExpression"?unwrapped(callee.object):undefined;
  if(receiver?.type!=="Identifier"||receiver.name!=="canvas")return;
  const property=callee.computed?unwrapped(callee.property).value:callee.property.name;
  if(property!=="get")return;
  const name=arg.type==="Literal"?arg.value:arg.type==="TemplateLiteral"&&!arg.expressions.length?arg.quasis[0].value.cooked:null;
  if(typeof name==="string")return {name,end:argument.end};
}
function compile(source:string,language:Language,module=false,bindObjects=false):Unit{
  if(language!=="ts"&&language!=="js")throw new Error("请选择 JavaScript 或 TypeScript");
  if(typeof source!=="string"||source.length>maxSource||source.includes("\0"))throw new Error("程序源码无效或超过 256 Ki 字符");
  const key=(module?"module:":bindObjects?"bound:":"event:")+language+source;
  const saved=cache.get(key);
  if(saved)return saved;
  // Strip types before analysis. A type-only import never requires a runtime module.
  const js=language==="ts"?transform(source,{transforms:["typescript"],disableESTransforms:true}).code:source;
  const tree=parse(js,{ecmaVersion:2024,sourceType:"module",preserveParens:true,allowReturnOutsideFunction:!module});
  const refs=new Set<string>(),imports=new Set<string>();
  const literals:number[]=[];
  const stack:Node[]=[tree];
  while(stack.length){
    const node=stack.pop()! as SyntaxNode;
    if(node.type==="ImportExpression")throw new Error("请用静态 import 引用画板模块");
    if(node.type==="ImportDeclaration"||node.type==="ExportAllDeclaration"||node.type==="ExportNamedDeclaration"&&node.source){
      imports.add(node.source.value);
    }
    if(node.type==="CallExpression"&&node.arguments.length===1){
      const lookup=canvasLookup(node);
      if(lookup){
        refs.add(lookup.name);
        if(bindObjects)literals.push(lookup.end);
      }
    }
    for(const child of Object.values(node)){
      if(Array.isArray(child)){
        for(let i=child.length-1;i>=0;i--)if(child[i]?.type)stack.push(child[i]);
      }else if(child?.type)stack.push(child);
    }
  }
  // Use a second argument only at actual literal call sites. A dynamic lookup
  // with the same string must never inherit a copied object's saved binding.
  let body=js;
  if(literals.length){
    let from=0;
    body="";
    for(const at of literals.sort((a,b)=>a-b)){body+=js.slice(from,at)+",true";from=at;}
    body+=js.slice(from);
  }
  const code=transform(body,{transforms:["imports"],disableESTransforms:true}).code;
  return remember(cache,48,key,{code,refs:[...refs],imports:[...imports]});
}

/** Bind literal references at authoring time. Computed calls remain runtime queries. */
export function staticObjectRefs(source:string,language:Language):string[]{return [...compile(source,language).refs];}
export function importedModules(source:string,language:Language):string[]{
  return [...new Set(compile(source,language).imports.map(canonical))];
}

// The following JS executes only inside QuickJS. Keep logs and exception
// formatting inside the same resource budget as user getters and toJSON.
const pre=String.raw`(function(packet,main,modules){
"use strict";
const parse=JSON.parse, encode=JSON.stringify, string=String;
const logs=[], instances=Object.create(null);
function record(...args){
  if(logs.length>=32)return;
  let line="";
  for(const arg of args){
    if(line.length>=512)break;
    let text;
    try{text=typeof arg==="object"?encode(arg):string(arg)}catch{text="[无法显示]"}
    line+=(line?" ":"")+text;
  }
  logs.push(line.slice(0,512));
}
const console=Object.freeze({log:record,info:record,warn:record,error:record,debug:record});
function load(name){
  if(typeof name!=="string")throw new Error("模块名需要字符串");
  if(name.startsWith("./"))name=name.slice(2);
  if(!modules[name]){
    if(modules[name+".ts"])name+=".ts";
    else if(modules[name+".js"])name+=".js";
    else throw new Error("未导入模块 · "+name);
  }
  if(!instances[name]){
    const exports=instances[name]=Object.create(null);
    modules[name](exports,load,console);
  }
  return instances[name];
}
try{
  const exports=Object.create(null);
  const input=parse(packet);
  let value=main(exports,load,console,input);
  if(value===undefined)value=typeof exports.default==="function"?exports.default(input):exports.default;
  if(typeof value==="function")throw new Error("程序需要返回可序列化数据");
  if(value&&typeof value.then==="function")throw new Error("程序只支持同步返回结果");
  const data=encode({value:value===undefined?null:value,logs});
  if(data.length>2097152)throw new Error("执行结果超过 2 Mi 字符");
  return data;
}catch(e){
  try{return encode({error:string(e).slice(0,800),stack:string(e?.stack||"").slice(0,1400)})}
  catch{return '{"error":"程序运行异常"}'}
}
})(__packet,function(exports,require,console,input){"use strict";`;

function plan({source,language,modules={},prelude="",postlude="",bindObjects=false}:JSProgram):Plan{
  const entry=compile(source,language,false,bindObjects);
  const units=new Map<string,Unit>(),visiting=new Set<string>();
  let size=source.length+prelude.length+postlude.length;
  function load(specifier:string){
    const key=canonical(specifier);
    const name=[key,key+".ts",key+".js"].find(id=>Object.hasOwn(modules,id));
    if(!name)throw new Error("找不到画板模块 · "+key);
    // Different import spellings for the same module must share one instance.
    if(visiting.has(name))throw new Error("模块循环引用 · "+name);
    if(units.has(name))return;
    const body=modules[name];
    if(typeof body!=="string"||visiting.size>=16||units.size>=128||(size+=body.length)>512*1024)
      throw new Error("模块依赖过多或源码超过限制");
    const lang=name.endsWith(".js")?"js":"ts";
    let unit:Unit;
    try{unit=compile(body,lang,true);}catch(err){throw new Error("模块 "+key+" · "+String(err));}
    units.set(name,unit);
    visiting.add(name);
    for(const dep of unit.imports)load(dep);
    visiting.delete(name);
  }
  for(const id of entry.imports)load(id);
  const key=JSON.stringify([prelude,entry.code,postlude,[...units].map(([name,u])=>[name,u.code])]);
  const cached=programs.get(key);
  if(cached)return cached;
  // Keep the submit phase separate from the event body. A guard such as
  // 'if (!ready) return' should not lose the writes made before that guard.
  const lines=[pre,prelude,...(postlude?[";(()=>{"]:[])],ranges:Range[]=[];
  let row=lines.join("\n").split("\n").length;
  function append(name:string,code:string){
    const start=row+1;
    row+=code.split("\n").length;
    lines.push(code);ranges.push({name,start,end:row});
  }
  append("程序",entry.code);
  if(postlude){lines.push("})();");row++;}
  lines.push(postlude,"},{__proto__:null,");
  row+=postlude.split("\n").length+1;
  for(const [name,u] of units){
    lines.push("["+JSON.stringify(name)+"]:function(exports,require,console){'use strict';");
    row++;append(name,u.code);
    lines.push("},");row++;
  }
  lines.push("});");
  const script=lines.join("\n");
  // This checks wrapper collisions and illegal top-level await without execution.
  parse(script,{ecmaVersion:2024,sourceType:"script"});
  return remember(programs,12,key,{script,ranges});
}

export function checkJS(program:JSProgram):void{plan(program);}
function message(error:string,stack:string,ranges:Range[]){
  for(const match of stack.matchAll(/board\.js:(\d+)/g)){
    const row=Number(match[1]),range=ranges.find(r=>row>=r.start&&row<=r.end);
    if(range)return range.name+" 第 "+(row-range.start+1)+" 行 · "+error;
  }
  return error;
}

export function runJS(program:JSProgram&{input?:unknown}):JSResult{
  if(!engine)throw new Error("请先初始化 JavaScript 引擎");
  const {script,ranges}=plan(program);
  const packet=JSON.stringify(program.input??null);
  if(!packet||packet.length>maxTransfer)throw new Error("程序输入无效或超过 2 Mi 字符");
  const runtime=engine.newRuntime();
  try{
    runtime.setMemoryLimit(16*1024*1024);
    runtime.setMaxStackSize(256*1024);
    const ctx=runtime.newContext();
    try{
      let interrupted=false;
      // Offline batch jobs may be descheduled by parallel workers. Keep
      // the shorter interrupt budget on the interactive UI thread.
      const deadline=performance.now()+(typeof document==="undefined"?200:60);
      runtime.setInterruptHandler(()=>interrupted||=(performance.now()>deadline));
      ctx.newString(packet).consume(value=>ctx.setProp(ctx.global,"__packet",value));
      const result=ctx.evalCode(script,"board.js",{type:"global"});
      if(result.error){
        result.error.dispose();
        throw new Error(interrupted?"程序执行超时":"程序执行失败，请检查内存、堆栈和语法");
      }
      const data=result.value.consume(h=>ctx.getString(h));
      if(interrupted)throw new Error("程序执行超时");
      if(!data||data.length>maxTransfer)throw new Error("程序返回数据无效或过大");
      const response=JSON.parse(data);
      if(typeof response.error==="string")throw new Error(message(response.error,response.stack??"",ranges));
      if(!Array.isArray(response.logs)||response.logs.length>32||response.logs.some((s:unknown)=>typeof s!=="string"||s.length>512))
        throw new Error("日志超出限制");
      return {value:response.value,logs:response.logs};
    }finally{ctx.dispose();}
  }finally{runtime.dispose();}
}

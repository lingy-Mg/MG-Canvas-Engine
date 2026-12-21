import type {Interaction} from "../core/interactions.ts";
import {moduleName} from "../core/script-library.ts";
import type {Lookup} from "./interaction-values.ts";
import {timelineHeader,tokenize} from "./interaction-source.ts";
import type {ScriptLink} from "./interaction-script.ts";

type Tokens=ReturnType<typeof tokenize>;
type Token=Tokens[number];
type Links={instance?:string;uses:string[];libraries?:string[]};
type Resolved=ScriptLink&{source:string};
type Available=(id:string)=>boolean;
const independent=(c:Interaction)=>c.version===2&&c.kind==="button"&&c.command==="script"&&
  !!c.script&&!c.target&&!c.trigger&&!c.effects?.length&&!c.outputs&&!c.retain&&!c.sourceTopic;
const aliasName=(s?:string)=>!!s&&/^[A-Za-z][A-Za-z0-9_]{0,47}$/.test(s)&&
  !Object.hasOwn(Object.prototype,s)&&!["event","param","target"].includes(s);
function reject(token:Token|undefined,msg:string,id?:string):never{
  const line=token?.line??1;
  throw Object.assign(new Error((id?"来源 "+id+" · ":"")+"第 "+line+" 行 · "+msg),
    {scriptOrigin:{id,line,column:token?.column??1}});
}
function preamble(tokens:Tokens,id?:string,library=false){
  const uses:string[]=[],libraries:string[]=[];
  if(!library&&tokens[0]?.s==="instance"){
    if(tokens[1]?.s!=="("||!aliasName(tokens[2]?.s)||tokens[3]?.s!==")"||
       tokens.length!==(tokens[4]?.s===";"?5:4))reject(tokens[0],"实例只允许 instance(源按钮别名)",id);
    return {instance:tokens[2].s,uses,libraries,head:0,body:0};
  }
  if(!library&&tokens[0]?.s!=="app")return {uses,libraries,head:0,body:0};
  const header=library?{end:0}:timelineHeader(tokens,()=>true,id?{origins:[{id,start:1,line:1,column:1}]}:undefined);
  if(!header)reject(tokens[0],"请用 app(...) 声明应用",id);
  const head=header.end;
  let body=head;
  if(!library&&tokens[body]?.s===";")body++;
  while(tokens[body]?.s==="use"){
    const name=tokens[body+1]?.s;
    if(name==="library"&&tokens[body+2]?.s==="("){
      const value=tokens[body+3]?.s;
      if(!value?.startsWith('"')||tokens[body+4]?.s!==")")reject(tokens[body],'请使用 use library("模块名称")',id);
      const key=JSON.parse(value);
      if(!moduleName(key)||libraries.includes(key))reject(tokens[body],"代码库名称无效或重复",id);
      libraries.push(key);body+=5;
    }else{
      if(library)reject(tokens[body],"独立模块只能引用其他代码库模块",id);
      if(!aliasName(name)||uses.includes(name))reject(tokens[body],"use 需要一个未重复的共享按钮别名",id);
      uses.push(name);body+=2;
    }
    if(tokens[body]?.s===";")body++;
  }
  return {uses,libraries,head,body};
}

export function libraryReferences(source:string){return preamble(tokenize(source),undefined,true).libraries;}

// A provider may back many instances. Reuse only the lexical analysis, never
// the outcome of a permission check or any resolved object/parameter values.
type Syntax={source:string;tokens:Tokens;links:ReturnType<typeof preamble>;exports?:[Token,Token][]};
const syntaxCache=new WeakMap<Interaction,Syntax>();
function syntax(c:Interaction,id?:string):Syntax{
  const saved=syntaxCache.get(c),source=c.script!;
  if(saved?.source===source)return saved;
  const tokens=tokenize(source),data={source,tokens,links:preamble(tokens,id)};
  syntaxCache.set(c,data);
  return data;
}

/** Direct links only, for editing/packaging without following a graph or reading its content. */
export function moduleLinks(c:Interaction):Links{
  if(c.version!==2||!c.script||!/\b(?:instance|use)\b/.test(c.script))return {uses:[]};
  const {instance,uses,libraries}=syntax(c).links;
  return instance?{instance,uses:[]}:{uses:[...uses],...(libraries.length&&{libraries:[...libraries]})};
}

// Only complete top-level routine declarations may cross an import boundary.
// Locate scalar expression ends without evaluating them. The ordinary compiler
// checks their syntax, names, scope and costs in the receiving app.
function exportsOf(tokens:Tokens,start:number,id?:string,library=false){
  const spans:[Token,Token][]=[];
  let i=start;
  const at=()=>tokens[i]?.s;
  const need=(s:string)=>{if(at()!==s)reject(tokens[i]??tokens[i-1],"缺少 "+s,id);i++;};
  function balanced(open:string,close:string){
    need(open);
    let depth=1;
    while(depth&&i<tokens.length){
      const s=tokens[i++].s;
      if(s===open)depth++;else if(s===close)depth--;
    }
    if(depth)reject(tokens[i-1],"缺少 "+close,id);
  }
  function expression(){
    need("=");
    while(true){
      while(at()==="-"||at()==="!")i++;
      if(at()==="(")balanced("(",")");
      else{
        if(!/^[a-zA-Z0-9"]/.test(at()??""))reject(tokens[i]??tokens[i-1],"缺少表达式",id);
        i++;
        if(at()==="(")balanced("(",")");
        else if(at()==="."){i++;if(!aliasNamePart(at()))reject(tokens[i],"缺少字段名",id);i++;}
      }
      if(!["==","!=","<","<=",">",">=","&&","||","+","-","*","/","%"].includes(at()))return;
      i++;
    }
  }
  const aliasNamePart=(s:string)=>/^[a-zA-Z]/.test(s??"");
  while(["state","fn","action","on"].includes(at())){
    const first=tokens[i++],kind=first.s;
    if(library&&kind!=="fn"&&kind!=="action")reject(first,"代码库中只能声明 fn 和 action");
    if(!aliasNamePart(at()))reject(first,"缺少声明名称",id);
    i++;
    if(kind==="fn"||kind==="action")balanced("(",")");
    if(kind==="state"||kind==="fn")expression();
    else{
      const begin=i;
      balanced("{","}");
      if(kind==="action")for(let j=begin;j<i;j++)
        if(tokens[j].s==="save"&&tokens[j+1]?.s==="(")reject(tokens[j],"共享动作不能保存，需由调用方按钮明确 save",id);
    }
    if(kind==="fn"||kind==="action")spans.push([first,tokens[i-1]]);
    if(at()===";")i++;
  }
  if(at()==="use")reject(tokens[i],"use 必须紧跟 app(...) 并位于所有声明之前",id);
  if(library&&(at()||!spans.length))reject(tokens[i],"请直接写 fn 函数或 action 动作，不需要 app() 和事件入口");
  return spans;
}

// A master and all of its copies share the same immutable source. Cache only
// declaration slices, never caller bindings, permissions, state or preview data.
type LibraryParts={source:string;imports:string[];declarations:{text:string;line:number;column:number}[]};
const parsedLibraries=new WeakMap<NonNullable<Lookup["library"]>,Map<string,LibraryParts>>();
function libraryParts(library:NonNullable<Lookup["library"]>,name:string){
  let cache=parsedLibraries.get(library);
  if(!cache)parsedLibraries.set(library,cache=new Map());
  const source=library[name],saved=cache.get(name);
  if(saved?.source===source)return saved;
  const tokens=tokenize(source),header=preamble(tokens,undefined,true);
  const declarations=exportsOf(tokens,header.body,undefined,true).map(([first,last])=>({
    text:source.slice(first.offset,last.offset+last.s.length)+";",line:first.line,column:first.column
  }));
  const parts={source,imports:header.libraries,declarations};
  cache.set(name,parts);
  return parts;
}

/** Follow only explicit, stable board references. The result contains source
 * text and source locations, never the provider's data, parameters or bindings. */
export function resolveAppSource(c:Interaction,get?:Lookup,available?:Available):Resolved{
  return link(c,get,available);
}

/** Removing a legacy button relationship must not also sever intentionally
 * shared library imports. Validate the whole expanded script first. */
export function independentSource(c:Interaction,get:Lookup,available:Available){
  return link(c,get,available,true).source;
}

function link(c:Interaction,get?:Lookup,available?:Available,keepLibraries=false):Resolved{
  const raw=c.script??"",plain={source:raw,dependencies:[],origins:[]};
  if(c.version!==2||!/\b(?:instance|use)\b/.test(raw))return plain;
  let {tokens,links,source}=syntax(c);
  let owner=c,ownerId:string|undefined;
  if(!links.instance&&!links.uses.length&&!links.libraries.length)return plain;
  const providers=links.instance?[links.instance]:[...links.uses];
  if(!independent(c))reject(tokens[0],"共享模块和实例只用于独立的应用按钮");
  const dependencies=new Set<string>(),stack=new Set<Interaction>([c]);
  const libraries=new Set<string>(),visiting=new Set<string>();
  const imports=keepLibraries?new Set<string>():undefined;
  function provider(button:Interaction,alias:string){
    const ref=button.aliases&&Object.hasOwn(button.aliases,alias)?button.aliases[alias]:undefined;
    const item=ref&&!ref.lost&&!ref.topicId&&ref.row===undefined&&(!available||available(ref.id))&&get?.(ref.id);
    const target=item&&item.interaction;
    if(!item||!target||!independent(target)||target.disabled||target.settings?.readOnly||target.settings?.feedback==="loading")
      throw new Error("共享来源失效、隐藏、锁定或不是可用的独立应用按钮 · "+alias);
    if(stack.has(target))throw new Error("共享模块不能循环引用 · "+alias);
    if(stack.size>8)throw new Error("共享引用不能超过 8 层");
    const id=item.id;
    if(dependencies.has(id))throw new Error("不能重复导入同一来源 · "+alias);
    dependencies.add(id);
    if(dependencies.size+libraries.size>16)throw new Error("共享来源不能超过 16 个");
    const data=syntax(target,id),{tokens}=data;
    if(tokens[0]?.s==="instance")reject(tokens[0],"不允许嵌套实例，请直接引用原应用",id);
    if(tokens[0]?.s!=="app")reject(tokens[0],"共享来源需要以 app(...) 开头",id);
    return {id,config:target,data};
  }
  if(links.instance){
    const master=provider(c,links.instance);
    owner=master.config;ownerId=master.id;({source,tokens,links}=master.data);
    stack.add(owner);
  }
  const origins:ScriptLink["origins"]=[],parts:string[]=[];
  let line=1;
  function append(text:string,origin:Pick<Token,"line"|"column">,id?:string,library?:string){
    origins.push({start:line,line:origin.line,column:origin.column,...(id&&{id}),...(library&&{library})});
    parts.push(text);line+=text.split("\n").length;
  }
  function includeLibrary(name:string){
    if(visiting.has(name))throw new Error("代码库不能循环引用 · "+name);
    if(libraries.has(name))return; // Two independent modules may share a base.
    if(stack.size+visiting.size>8)throw new Error("共享引用不能超过 8 层");
    const library=get?.library;
    if(!library||!Object.hasOwn(library,name))throw new Error("找不到代码库模块 · "+name);
    libraries.add(name);visiting.add(name);
    if(dependencies.size+libraries.size>16)throw new Error("共享来源不能超过 16 个");
    try{
      const parts=libraryParts(library,name);
      for(const dep of parts.imports)includeLibrary(dep);
      for(const declaration of parts.declarations)append(declaration.text,declaration,undefined,name);
    }catch(error){
      const origin=(error as {scriptOrigin?:{line:number;library?:string}}).scriptOrigin;
      if(origin?.library)throw error;
      throw Object.assign(new Error("代码库 "+name+" · "+(error as Error).message),{scriptOrigin:{line:origin?.line??1,library:name}});
    }
    visiting.delete(name);
  }
  function include(parent:Interaction,alias:string){
    const module=provider(parent,alias),data=module.data;
    stack.add(module.config);
    for(const name of data.links.libraries){imports?.add(name);includeLibrary(name);}
    for(const name of data.links.uses)include(module.config,name);
    const spans=data.exports??=exportsOf(data.tokens,data.links.body,module.id);
    if(!spans.length&&!data.links.uses.length&&!data.links.libraries.length)throw new Error("共享来源未声明 fn 或 action · "+alias);
    // An explicit terminator keeps a diagnostic at the end of a declaration
    // on the provider's line, even if the next token belongs to another module.
    for(const [first,last] of spans)
      append(data.source.slice(first.offset,last.offset+last.s.length)+";",first,module.id);
    stack.delete(module.config);
  }
  if(!links.uses.length&&!links.libraries.length)append(source,{line:1,column:1},ownerId);
  else{
    const end=tokens[links.head-1];
    append(source.slice(0,end.offset+end.s.length),{line:1,column:1},ownerId);
    for(const name of links.libraries){imports?.add(name);includeLibrary(name);}
    for(const name of links.uses)include(owner,name);
    const body=tokens[links.body];
    if(body)append(source.slice(body.offset),body,ownerId);
  }
  const expanded=parts.join("\n");
  tokenize(expanded); // Enforce the same total size and token ceilings after linking.
  if(imports){
    // With no button imports, keep comments and layout exactly as authored.
    if(!links.uses.length)return {...plain,source};
    const local=parts.filter((_,i)=>!origins[i].library);
    local.splice(1,0,...Array.from(imports,name=>"use library("+JSON.stringify(name)+")"));
    const script=local.join("\n");
    tokenize(script);
    return {...plain,source:script};
  }
  return {source:expanded,dependencies:[...dependencies],providers,origins,...(libraries.size&&{libraries:[...libraries]})};
}

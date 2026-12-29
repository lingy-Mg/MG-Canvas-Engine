import type {BoardDocument} from "../core/document.ts";
import {address,bindCell} from "../core/binding-keys.ts";
import {validInteraction,type Field,type Interaction,type Reference} from "../core/interactions.ts";
import {scriptObjects} from "./script-objects.ts";
import {tokenize} from "./interaction-script.ts";
import {moduleLinks,resolveAppSource} from "./interaction-modules.ts";
import {lookup} from "./interaction-edits.ts";
import {controlField,readField,statusNames} from "./interaction-values.ts";
import {targetFields} from "./components.ts";

const direct=/^boardRef\d+$/;
const provider=/^boardModuleRef\d+$/;
const linkPosition=(t:Token[],i:number)=>t[i-1]?.s==="use"||t[i-1]?.s==="("&&t[i-2]?.s==="instance";
export function componentEvent(kind:Interaction["kind"]){
  if(["button","display","progress"].includes(kind))return "点击时";
  if(kind==="form")return "提交表单时";
  if(kind==="gantt")return "打开时";
  if(["checkbox","switch","task"].includes(kind))return "切换时";
  if(["select","multi","radio"].includes(kind))return "选择改变时";
  return "值改变时";
}
type Token=ReturnType<typeof tokenize>[number];
function rewrite(source:string,replace:(tokens:Token[],i:number)=>[number,string]|undefined){
  const tokens=tokenize(source);
  let from=0,out="";
  for(let i=0;i<tokens.length;i++){
    const part=replace(tokens,i);
    if(!part)continue;
    out+=source.slice(from,tokens[i].offset)+part[1];
    i+=part[0]-1;
    from=tokens[i].offset+tokens[i].s.length;
  }
  return out+source.slice(from);
}

export function expression(doc:BoardDocument,ref:Reference){
  const table=doc.objects[ref.id],entry=scriptObjects(doc).identify(ref.row===undefined?ref:{id:ref.id});
  const name=JSON.stringify(ref.lost||!entry?"已失效 · "+ref.id:entry.id);
  if(ref.row===undefined)return "object("+name+")";
  const pos=table?.kind==="table"&&address(table,ref);
  return pos?"cell("+name+", "+(pos.row+1)+", "+(pos.col+1)+")":'cell("已失效", 1, 1)';
}
export function componentSource(doc:BoardDocument,c:Interaction){
  const target=c.target&&expression(doc,c.target);
  const code=rewrite(c.script??"",(t,i)=>{
    const key=t[i].s,ref=c.aliases?.[key];
    if((direct.test(key)||provider.test(key)&&linkPosition(t,i))&&ref&&t[i-1]?.s!==".")return [1,expression(doc,ref)];
  });
  if(!target)return code;
  if(c.kind==="button"&&!c.script){
    if(["complete","reopen","toggle"].includes(c.command??"")&&c.field==="completed")return "task."+c.command+"("+target+")";
    if(c.command==="set"&&c.field==="text")return "content.set("+target+", "+JSON.stringify(c.value??"")+")";
  }
  return "bind("+target+"."+controlField(c)+")"+(code?"\n"+code:"");
}

function referenceAt(doc:BoardDocument,t:Token[],i:number):[number,Reference]|undefined{
  const at=(n:number)=>t[i+n]?.s,cell=at(0)==="cell";
  if((!cell&&at(0)!=="object")||at(-1)==="."||at(1)!=="(")return;
  const fail=(msg:string):never=>{throw new Error("第 "+t[i].line+" 行 · "+msg);};
  if(!at(2)?.startsWith('"'))return fail("请用双引号写对象名或编号");
  const ref=scriptObjects(doc).resolve(JSON.parse(at(2)));
  const count=cell?8:4;
  if(at(count-1)!==")")return fail("请检查对象参数");
  if(!cell)return [count,ref];
  const row=Number(at(4))-1,col=Number(at(6))-1,item=doc.objects[ref.id];
  if(at(3)!==","||at(5)!==","||item?.kind!=="table"||!item.cells[row]?.[col])return fail("单元格超出表格范围，行列从 1 开始");
  return [count,bindCell(item,row,col)];
}

export function parseReference(doc:BoardDocument,value:string):Reference{
  if(!/^(object|cell)\s*\(/.test(value))return scriptObjects(doc).resolve(value);
  const tokens=tokenize(value),result=referenceAt(doc,tokens,0);
  if(!result||result[0]!==tokens.length)throw new Error("请只写一个对象或单元格");
  return result[1];
}

export function usesObjectSyntax(source:string){
  const t=tokenize(source);
  return t.some(({s},i)=>["bind","object","cell"].includes(s)&&t[i-1]?.s!=="."&&t[i+1]?.s==="(");
}

function oldProviders(c:Interaction){
  try{
    const links=moduleLinks(c);
    return new Set(links.instance?[links.instance]:links.uses);
  }catch{
    // Raw object(...) source from the CLI has not been resolved yet. A broken
    // old header must not prevent an author from replacing it with valid code.
    return new Set<string>();
  }
}
const names=(tokens:Token[])=>new Set(tokens.filter((t,i)=>tokens[i-1]?.s!=="."&&
  !(t.s==="library"&&tokens[i-1]?.s==="use"&&tokens[i+1]?.s==="(")).map(t=>t.s));

/** configureScript can pass back an old alias dictionary with a replacement
 * script. Release obsolete code-only slots before checking their availability. */
export function pruneModuleAliases(before:Interaction,next:Interaction):Interaction{
  const providers=oldProviders(before);
  if(!providers.size||!next.aliases||next.script===before.script)return next;
  const explicit=names(tokenize(next.script??"")),aliases={...next.aliases};
  let changed=false;
  for(const key of providers)if(aliases[key]&&aliases[key].id===before.aliases?.[key]?.id&&!explicit.has(key)){
    delete aliases[key];changed=true;
  }
  return changed?{...next,aliases}:next;
}

/** Resolve names once at save. Only typed, stable references survive into the worker. */
export function componentCode(doc:BoardDocument,id:string,c:Interaction,source:string){
  const get=lookup(doc),kind=c.kind;
  if(kind==="hotspot")throw new Error("仅独立组件可运行脚本");
  const aliases:Record<string,Reference>=Object.create(null),keys=new Map<string,string>();
  const {target:old,field,command,script,trigger,aliases:existing,retain,outputs,...rest}=c;
  const raw=tokenize(source),app=raw[0]?.s==="app"||raw[0]?.s==="instance";
  const linked=raw[0]?.s==="instance"||app&&raw.some((t,i)=>t.s==="use"&&/^[a-zA-Z]/.test(raw[i+1]?.s??""));
  const links=oldProviders(c);
  preserveAliases();
  const program=rewrite(source,(t,i)=>{
    const match=referenceAt(doc,t,i);
    if(!match)return;
    const [count,ref]=match;
    const module=app&&linkPosition(t,i);
    const key=(module?"module:":"")+JSON.stringify(ref);
    let alias=keys.get(key);
    if(!alias){
      let n=1;
      do{alias=(module?"boardModuleRef":"boardRef")+n++;}
      while(Object.hasOwn(aliases,alias)||app&&Object.hasOwn(existing??{},alias));
      keys.set(key,alias);
    }
    aliases[alias]=ref;
    return [count,alias];
  });
  const {target,property,body}=binding(kind);
  if(target&&kind==="button"&&!tokenize(body).length&&property!=="completed"&&property!=="value")
    throw new Error("按钮需要写明点击动作，例如 task.complete(object(\"主题01\"))");
  const next:Interaction={...rest,version:2,...(target?{target,field:property}:{}),
    ...(Object.keys(aliases).length?{aliases}:{}),
    ...(tokenize(body).length?{script:body.trim(),...(["button","progress","display","gantt"].includes(kind)?
      {command:"script" as const}:{trigger:"change" as const}),...(retain?{retain}:{}),...(outputs?{outputs}:{})}:{})};
  if(property==="status"&&["select","radio"].includes(kind)){
    Object.assign(next,{options:Object.keys(statusNames),settings:{...next.settings,labels:Object.values(statusNames)}});
  }
  if(old&&!target&&!["button","form","task"].includes(kind))
    Object.assign(next,{value:readField(get,old,controlField(c))??""});
  if(outputs&&(next.script!==script||JSON.stringify(next.aliases)!==JSON.stringify(existing)))
    throw new Error("请先在组件列表检查并清理脚本已生成的对象");
  if(!validInteraction(next))throw new Error("配置超出限制，请检查脚本和引用数量");
  // Resolve against the proposed owner. Its previous script must not make a
  // self-reference or a cycle look like a valid link while the editor saves.
  if(linked&&get(id))resolveAppSource(next,Object.assign((key:string)=>key===id?{...get(id)!,interaction:next}:get(key),get));
  return next;

  function preserveAliases(){
    // A linked instance's code contains only its source link. Its data slots
    // are still used by the resolved program. Keep them across editor round trips
    // and never let a new code reference consume a numbered data slot.
    const explicit=names(raw);
    for(const [key,ref] of Object.entries(existing??{})){
      const module=links.has(key);
      if(app&&(direct.test(key)||module&&provider.test(key)))keys.set((module?"module:":"")+JSON.stringify(ref),key);
      if(!module&&(!direct.test(key)||linked)||explicit.has(key))aliases[key]=ref;
    }
  }

  function binding(kind:Exclude<Interaction["kind"],"hotspot">){
    let target:Reference|undefined,property:Field|undefined;
    const tokens=tokenize(program),at=(n:number)=>tokens[n]?.s;
    let body=program;
    if(at(0)==="bind"){
      target=aliases[at(2)];property=at(4) as Field;
      if(!target||at(1)!=="("||at(3)!=="."||at(5)!==")")throw new Error('第一行示例　bind(object("主题01").completed)');
      if(target.id===id||["task","form"].includes(kind))throw new Error("此组件无法绑定这个字段");
      if(readField(get,target,property)===undefined||kind!=="button"&&!targetFields(get,kind,target).includes(property))
        throw new Error("这个对象与组件不支持该字段，请检查类型和字段名");
      const end=tokens[at(6)===";"?6:5];
      body=program.slice(end.offset+1);
      if(!tokens.slice(6).some(token=>token.s===at(2))&&direct.test(at(2)))delete aliases[at(2)];
    }
    return {target,property,body};
  }
}

import {signatures} from "./interaction-signatures.ts";
import type {Inputs} from "./interaction-script.ts";

type Suggestion={label:string;summary:string;insert:string;extended:boolean};
/** Completion never runs a program. Ignore quoted strings and comments, even in incomplete drafts. */
export function completions(source:string,cursor:number,inputs:()=>Inputs,manual=false){
  if(cursor>16384)return;
  const head=source.slice(0,cursor),line=head.slice(head.lastIndexOf("\n")+1);
  if(/\/\/|"/.test(line.replace(/"(?:[^"\\]|\\.)*"/g,"")))return;
  const token=line.match(/[A-Za-z]\w*(?:\.\w*)?$/)?.[0]??"";
  if(!manual&&(token.length<2||!token.includes(".")&&token.length<3))return;
  const start=cursor-token.length,end=cursor+(source.slice(cursor).match(/^\w*/)?.[0].length??0);
  const needle=token.toLowerCase(),results:Suggestion[]=[];
  const add=(label:string,summary:string,insert=label,extended=false)=>{
    if(results.length<8&&label.toLowerCase().startsWith(needle))results.push({label,summary,insert,extended});
  };
  const values=inputs(),bindings=Object.keys(values).filter(s=>s!=="param"&&s!=="event");
  const inTimeline=/^(?:\s|\/\/[^\n]*\n)*timeline\s*\(/.test(head);
  if(inTimeline)for(const field of ["time","duration","playing"])add("event."+field,"时间轴",undefined,true);
  const variable=token.split(".")[0];
  if(Object.hasOwn(values,variable)&&token.includes(".")){
    for(const [key,v] of Object.entries(values[variable]))add(variable+"."+key,v===null?"空值":typeof v==="boolean"?"开关":typeof v==="number"?"数值":"文字",
      variable+"."+key,["x","y","kind","width","height","rows","columns","rotation"].includes(key));
  }
  const before=head.slice(0,start),assignment=/\blet\s+\w+\s*=\s*$/.test(before),paren=/^\s*\(/.test(source.slice(end));
  const locals=new Set([...before.matchAll(/\blet\s+([a-zA-Z]\w*)\s*=/g)].map(m=>m[1]));
  let out="result",i=2;
  while(locals.has(out)||Object.hasOwn(values,out))out="result"+i++;
  for(const def of signatures()){
    if(results.length===8)break;
    if(!def.name.toLowerCase().startsWith(needle))continue;
    const expression=def.policy==="计算值"&&before.trimEnd().split("\n").at(-1)?.trim();
    let code=def.code.replace(/^let result = /,assignment||expression?"":"let "+out+" = ");
    if(inTimeline&&def.name.startsWith("frame."))code=code.split("\n").at(-1)!;
    const target=bindings.find(k=>def.field?Object.hasOwn(values[k],def.field):
      def.usage.includes("@表格")?values[k].kind==="table":def.usage.includes("@主题")?values[k].kind==="mindmap":k==="target")??bindings[0];
    if(target)code=code.replace(/\btarget\b/,target);
    const other=bindings.find(k=>k!==target);
    if(other)code=code.replace(/\bother\b/,other);
    add(def.name,def.help+" · "+def.policy,paren?def.name:code,def.extended);
  }
  for(const key of [...bindings,...locals])add(key,locals.has(key)?"局部变量":"命名引用");
  return results.length?{start,end,results}:undefined;
}

export function errorSelection(source:string,message:string){
  const match=message.match(/第\s*(\d+)\s*行(?:，第\s*(\d+)\s*列)?/);
  if(!match)return;
  const lines=source.split("\n"),index=Number(match[1])-1;
  if(index<0||index>=lines.length)return;
  const begin=lines.slice(0,index).reduce((sum,line)=>sum+line.length+1,0),last=begin+lines[index].length;
  const start=match[2]?Math.min(last,begin+Number(match[2])-1):begin;
  return {start,end:match[2]?Math.min(last,start+1):last};
}

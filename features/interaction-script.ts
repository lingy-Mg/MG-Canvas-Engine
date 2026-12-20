import {calendarDay,offsetCalendarDate} from "../core/calendar-date.ts";
import {fields} from "../core/interactions.ts";
import type {Field} from "../core/interactions.ts";

export type Scalar=string|boolean|number|null;
export type Inputs=Record<string,Record<string,Scalar>>;
export type Intent={alias:string;field:Field;value:string};
type Expr=()=>Scalar;
type Step=()=>void;
const precedence:Record<string,number>={"||":1,"&&":2,"==":3,"!=":3,"<":4,"<=":4,">":4,">=":4,"+":5,"-":5,"*":6,"/":6,"%":6};
const commands:Record<string,Field>={
  "task.complete":"completed","task.reopen":"completed","task.toggle":"completed","task.status":"status","task.progress":"progress",
  "task.start":"date","task.end":"endDate","task.duration":"duration","task.owner":"owner","task.shift":"date",
  "content.set":"text","content.append":"text","note.set":"note","cell.set":"text","value.set":"value"
};
const pure=["concat","trim","contains","length","round","min","max","clamp","abs","coalesce","addDays","daysBetween"];
const bad=(message:string):never=>{throw new Error(message);};
const bool=(v:Scalar)=>typeof v==="boolean"?v:bad("条件必须是布尔值");
const num=(v:Scalar)=>typeof v==="number"&&Number.isFinite(v)?v:bad("需要有限数字");
const str=(v:Scalar)=>typeof v==="string"?v:bad("需要文本");
function checked(v:Scalar){
  if(typeof v==="string"&&v.length>12000)bad("文本超过 12000 字");
  if(typeof v==="number")num(v);
  return v;
}
function call(name:string,args:Scalar[]):Scalar{
  const [a,b,c]=args;
  const arity=({trim:1,length:1,round:1,abs:1,contains:2,addDays:2,daysBetween:2,clamp:3} as Record<string,number>)[name];
  if(arity!==undefined&&args.length!==arity||!args.length)bad(name+" 参数数量有误");
  switch(name){
    case "concat":return args.map(v=>String(v??"")).join("");
    case "trim":return str(a).trim();
    case "contains":return str(a).includes(str(b));
    case "length":return str(a).length;
    case "round":return Math.round(num(a));
    case "abs":return Math.abs(num(a));
    case "min":return Math.min(...args.map(num));
    case "max":return Math.max(...args.map(num));
    case "clamp":return Math.min(num(c),Math.max(num(a),num(b)));
    case "coalesce":return args.find(v=>v!==null&&v!=="")??null;
    case "addDays":return offsetCalendarDate(str(a),num(b))??bad("日期或偏移无效");
    case "daysBetween":return (calendarDay(str(b))??bad("结束日无效"))-(calendarDay(str(a))??bad("开始日无效"));
  }
  return bad("未知函数");
}
function binary(op:string,a:Scalar,right:Expr):Scalar{
  if(op==="&&")return bool(a)&&bool(right());
  if(op==="||")return bool(a)||bool(right());
  const b=right();
  if(op==="=="||op==="!=")return op==="=="?a===b:a!==b;
  if(["<","<=",">",">="].includes(op)){
    if(a===null||b===null||typeof a!==typeof b||typeof a==="boolean")bad("比较类型不一致");
    return op==="<"?a!<b!:op===">"?a!>b!:op==="<="?a!<=b!:a!>=b!;
  }
  const x=num(a),y=num(b);
  if(!y&&(op==="/"||op==="%"))bad("不能除以零");
  return op==="+"?x+y:op==="-"?x-y:op==="*"?x*y:op==="/"?x/y:x%y;
}

function tokenize(source:string){
  if(new TextEncoder().encode(source).length>16384)bad("脚本超过 16 KiB");
  const tokens:{s:string;line:number}[]=[];
  const pattern=/\s+|\/\/[^\n]*|"(?:[^"\\\r\n]|\\[^\r\n])*"|[a-zA-Z][a-zA-Z0-9_]*|\d+(?:\.\d+)?|==|!=|>=|<=|&&|\|\||[.{}(),!=<>+*/%;-]/y;
  for(let i=0,line=1;i<source.length;){
    pattern.lastIndex=i;
    const s=pattern.exec(source)?.[0]??bad("第 "+line+" 行存在无法识别的字符");
    i+=s.length;
    if(/^\s/.test(s))line+=s.split("\n").length-1;
    else if(!s.startsWith("//"))tokens.push({s,line});
    if(tokens.length>2048)bad("脚本过长，最多 2048 个词法单元");
  }
  return tokens;
}

/** Compile the entire program, including dead branches. No host objects enter the language. */
export function runScript(source:string,inputs:Inputs,checkOnly=false){
  const tokens=tokenize(source),locals=new Map<string,Scalar>(),declared=new Set<string>(),intents:Intent[]=[];
  let pos=0,budget=4096,total=0;
  const peek=()=>tokens[pos]?.s??"";
  const error=(msg:string):never=>bad("第 "+(tokens[pos]?.line??tokens.at(-1)?.line??1)+" 行 · "+msg);
  const take=()=>tokens[pos++]?.s??error("意外结束");
  const eat=(s:string)=>peek()===s?(pos++,true):false;
  const need=(s:string)=>{if(!eat(s))error("缺少 "+s);};
  const ident=()=>/^[a-zA-Z]/.test(peek())?take():error("需要名称");
  const tick=()=>{if(--budget<0)bad("执行超过上限");};
  const known=(name:string)=>Object.hasOwn(inputs,name)&&!Object.hasOwn(Object.prototype,name);
  const read=(alias:string,key:string)=>known(alias)&&Object.hasOwn(inputs[alias],key)?inputs[alias][key]:bad("未提供 "+alias+"."+key);
  function args(depth:number):Expr[]{
    const list:Expr[]=[];
    if(eat(")"))return list;
    do {
      if(list.length>=32)error("参数过多");
      list.push(expr(1,depth+1));
    }while(eat(","));
    need(")");return list;
  }
  function atom(depth:number):Expr{
    if(depth>32)error("表达式嵌套超过 32 层");
    if(eat("(")){const sub=expr(1,depth+1);need(")");return sub;}
    if(eat("!")){const sub=atom(depth+1);return ()=>!bool(sub());}
    if(eat("-")){const sub=atom(depth+1);return ()=>-num(sub());}
    const word=take();
    if(word.startsWith('"')){const value=checked(JSON.parse(word));return ()=>value;}
    if(/^\d/.test(word)){const n=num(Number(word));return ()=>n;}
    if(["true","false","null"].includes(word))return ()=>word==="null"?null:word==="true";
    if(eat("(")){
      if(!pure.includes(word))error("不支持函数 "+word);
      const params=args(depth);
      return ()=>{tick();return checked(call(word,params.map(fn=>fn())));};
    }
    if(eat(".")){
      const key=ident();
      if(!known(word)||!Object.hasOwn(inputs[word],key)||![...fields,"doneCount","leafCount"].includes(key))error("未知输入 "+word+"."+key);
      return ()=>read(word,key);
    }
    if(!declared.has(word))error("未知变量 "+word);
    return ()=>locals.has(word)?locals.get(word)!:bad("变量未赋值 "+word);
  }
  function expr(min=1,depth=0):Expr{
    let left=atom(depth);
    while(Object.hasOwn(precedence,peek())&&precedence[peek()]>=min){
      const op=take(),a=left,b=expr(precedence[op]+1,depth+1);
      left=()=>{tick();return checked(binary(op,a(),b));};
    }
    return left;
  }

  function emit(alias:string,field:Field,val:Scalar){
    const value=String(checked(val)??"");
    if(intents.length>=64||(total+=value.length)>64000)bad("脚本写入超过限额");
    intents.push({alias,field,value});
  }
  function statement(depth:number):Step{
    if(depth>16)error("条件嵌套超过 16 层");
    if(eat("if")){
      const test=expr();need("{");const yes=block(depth+1);
      let no:Step|undefined;
      if(eat("else")){
        if(peek()==="if")no=statement(depth+1);
        else {need("{");no=block(depth+1);}
      }
      return ()=>bool(test())?yes():no?.();
    }
    if(eat("let")){
      const name=ident();
      if(known(name)||declared.has(name)||["true","false","null","if","else","let"].includes(name))error("名称重复或保留");
      need("=");const value=expr();declared.add(name);
      return ()=>{locals.set(name,value());};
    }
    const group=ident();
    if(group==="require"){
      need("(");const test=expr();need(",");const msg=expr();need(")");
      return ()=>{if(!bool(test()))bad(str(msg()).slice(0,240));};
    }
    need(".");const name=group+"."+ident();need("(");const alias=ident();
    if(!known(alias))error("未知目标 "+alias);
    const custom=name==="field.set"||name==="style.set";
    if(!custom&&!Object.hasOwn(commands,name))error("未知命令 "+name);
    let key=commands[name];
    if(custom){
      need(",");const literal=take();
      if(!literal.startsWith('"'))error("字段名应为固定字符串");
      key=JSON.parse(literal);
      if(!fields.includes(key)||key==="count"||name==="style.set"&&!(["color","stroke","fill"] as Field[]).includes(key))error("不支持的写入字段");
    }
    if(!Object.hasOwn(inputs[alias],key))error("目标不支持字段 "+key);
    if(["task.complete","task.reopen","task.toggle"].includes(name)){
      need(")");return ()=>emit(alias,key,name==="task.toggle"?!bool(read(alias,key)):name==="task.complete");
    }
    need(",");const value=expr();need(")");
    return ()=>{
      const x=value();
      if(name==="task.shift"){
        for(const key of ["date","endDate"] as const){
          const v=read(alias,key);
          if(v||key==="date")emit(alias,key,offsetCalendarDate(str(v),num(x))??bad("无法平移日期"));
        }
      }else if(name==="content.append")emit(alias,key,str(read(alias,key))+str(x));
      else emit(alias,key,x);
    };
  }
  function block(depth:number):Step{
    const steps:Step[]=[],outer=new Set(declared);
    while(peek()&&peek()!=="}"){
      const line=tokens[pos].line,step=statement(depth);
      steps.push(()=>{tick();try{step();}catch(e){bad("第 "+line+" 行 · "+(e as Error).message);}});
      eat(";");
    }
    if(depth)need("}");
    for(const name of declared)if(!outer.has(name))declared.delete(name);
    return ()=>{for(const step of steps)step();};
  }
  const program=block(0);
  if(peek())error("多余的 }");
  if(!checkOnly)program();
  return intents;
}

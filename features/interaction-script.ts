import {calendarDay,offsetCalendarDate} from "../core/calendar-date.ts";
import {operation,checkScope,resultScope} from "./interaction-catalog.ts";
import type {Operation} from "./interaction-catalog.ts";
import {fields} from "../core/interactions.ts";
import type {Field} from "../core/interactions.ts";

export type Scalar=string|boolean|number|null;
export type Inputs=Record<string,Record<string,Scalar>>;
export type Intent={alias:string;field:Field;value:string};
type Expr=
  |{op:"literal";value:Scalar}
  |{op:"variable";name:string}
  |{op:"read";alias:string;key:string}
  |{op:"unary";sign:string;arg:Expr}
  |{op:"binary";sign:string;a:Expr;b:Expr}
  |{op:"call";name:string;params:Expr[]};
export type CommandArg=Scalar|{ref:string};
export type Runtime={
  at?:(line:number)=>void;
  frame?:(method:FrameMethod,alias:string,args:Scalar[],parent?:string)=>void;
  app?:{
    phase:"init"|"event"|"render";
    state:Readonly<Record<string,Scalar>>;
    set?:(name:string,value:Scalar,line:number)=>void;
  };
  call:(name:Operation,args:CommandArg[],out?:string)=>Scalar|Inputs[string]|undefined;
  write:(intent:Intent)=>void;
};
type Step={line:number}&(
  |{op:"frame";method:FrameMethod;alias:string;args:Expr[];parent?:string}
  |{op:"command";name:Operation;out?:string;args:(string|Expr)[]}
  |{op:"if";test:Expr;yes:Step[];no:Step[]}
  |{op:"let";name:string;value:Expr}
  |{op:"set";name:string;value:Expr}
  |{op:"save";alias:string;field:Field;value:Expr}
  |{op:"action";name:string;args:Expr[]}
  |{op:"require";test:Expr;msg:Expr}
  |{op:"write";alias:string;field:Field;name:string;value?:Expr}
);
const frameArgs={move:[2,2],group:[2,4],pose:[2,4],follow:[0,4],visible:[1,1],text:[1,1],fill:[1,1],size:[2,2],value:[1,1],disabled:[1,1]} as const;
export type FrameMethod=keyof typeof frameArgs;
export type Timeline={duration:number;app?:true;seek?:string;reset?:string;rate?:string;loop?:string};
type Routine<T>={line:number;params:string[];body:T};
type Application={
  hasDisabled?:true;
  initial:Step[];
  functions:Map<string,Routine<Expr>>;
  actions:Map<string,Routine<Step[]>>;
  handlers:Map<string,Step[]>;
};
export type ScriptOrigin={start:number;line:number;column:number;id?:string};
export type ScriptLink={dependencies:string[];origins:ScriptOrigin[];providers?:string[]};
export type Program={steps:Step[];outputs:{alias:string;field:Field}[];reads:{alias:string;key:string}[];cost:number;timeline?:Timeline;app?:Application;
  dependencies?:string[];origins?:ScriptOrigin[];linkedSource?:string};

/** Source locations are inert data so a worker plan can cross structuredClone. */
export function programOrigin(program:Pick<Program,"origins">,line:number,column=1){
  const part=program.origins?.findLast(p=>p.start<=line);
  if(!part)return {line,column};
  return {id:part.id,line:line-part.start+part.line,column:column+(line===part.start?part.column-1:0)};
}
function failAt(program:Pick<Program,"origins">|undefined,line:number,reason:unknown,column?:number):never{
  const p=programOrigin(program??{},line,column);
  const at=(p.id?"来源 "+p.id+" · ":"")+"第 "+p.line+" 行"+(column?"，第 "+p.column+" 列":"")+" · ";
  const origin=reason instanceof Error&&"scriptOrigin" in reason?reason.scriptOrigin:p;
  throw Object.assign(new Error(at+(reason instanceof Error?reason.message:String(reason))),{scriptOrigin:origin});
}
export const timelineFunctions=["sin","cos","ease","keys","fixed","clock","pick","mix"];
const precedence:Record<string,number>={"||":1,"&&":2,"==":3,"!=":3,"<":4,"<=":4,">":4,">=":4,"+":5,"-":5,"*":6,"/":6,"%":6};
const commands:Record<string,Field>={
  "task.complete":"completed","task.reopen":"completed","task.toggle":"completed","task.status":"status","task.progress":"progress",
  "task.start":"date","task.end":"endDate","task.duration":"duration","task.owner":"owner","task.shift":"date",
  "content.set":"text","content.append":"text","note.set":"note","cell.set":"text","value.set":"value"
};
const pure=["number","concat","trim","contains","length","round","min","max","clamp","abs","coalesce","addDays","daysBetween"];
/** Names used by the on-demand AI directory, derived from the parser. */
export function scriptBasics(){return {writes:{...commands},functions:[...pure]};}
export {commands as basicWrites,pure as pureFunctions};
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
  if(timelineFunctions.includes(name)){
    const n=name==="fixed"?2:["sin","cos","clock"].includes(name)?1:3;
    if(name!=="keys"&&args.length!==n)bad(name+" 参数数量有误");
    if(name==="sin")return Math.sin(num(a));
    if(name==="cos")return Math.cos(num(a));
    if(name==="pick")return bool(a)?b:c;
    if(name==="mix")return num(a)+(num(b)-num(a))*num(c);
    if(name==="clock"){
      const time=Math.round(num(a)*10),abs=Math.abs(time);
      return (time<0?"−":"+")+String(Math.floor(abs/600)).padStart(2,"0")+":"+String(Math.floor(abs/10)%60).padStart(2,"0")+"."+abs%10;
    }
    if(name==="fixed"){
      const places=num(b);
      if(!Number.isInteger(places)||places<0||places>6)bad("小数位必须为 0 到 6");
      return num(a).toFixed(places);
    }
    if(name==="ease"){
      if(num(a)===num(b))bad("缓动的起止时间不能相同");
      const x=Math.min(1,Math.max(0,(num(c)-num(a))/(num(b)-num(a))));
      return x*x*(3-2*x);
    }
    if(args.length<5||args.length%2===0)bad("keys 需要时间和至少两对时间、数值");
    const values=args.map(num),t=values[0];
    let value=values[2];
    for(let i=3;i<values.length;i+=2){
      const start=values[i-2],end=values[i];
      if(end<=start)bad("关键帧时间必须递增");
      if(t>start)value=values[i-1]+(values[i+1]-values[i-1])*Math.min(1,(t-start)/(end-start));
    }
    return value;
  }
  const arity=({number:1,trim:1,length:1,round:1,abs:1,contains:2,addDays:2,daysBetween:2,clamp:3} as Record<string,number>)[name];
  if(arity!==undefined&&args.length!==arity||!args.length)bad(name+" 参数数量有误");
  switch(name){
    case "number":return typeof a==="number"?num(a):typeof a==="string"&&/^-?\d+(?:\.\d+)?$/.test(a.trim())?num(Number(a)):bad("无法转换为数字");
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
function binary(op:string,a:Scalar,right:()=>Scalar):Scalar{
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

export function tokenize(source:string){
  if(new TextEncoder().encode(source).length>16384)bad("脚本超过 16 KiB");
  const tokens:{s:string;line:number;column:number;offset:number}[]=[];
  const pattern=/\s+|\/\/[^\n]*|"(?:[^"\\\r\n]|\\[^\r\n])*"|[a-zA-Z][a-zA-Z0-9_]*|\d+(?:\.\d+)?|==|!=|>=|<=|&&|\|\||[.{}(),!=<>+*/%;-]/y;
  for(let i=0,line=1;i<source.length;){
    pattern.lastIndex=i;
    const s=pattern.exec(source)?.[0]??bad("第 "+line+" 行，第 "+(i-source.lastIndexOf("\n",i-1))+" 列 · 存在无法识别的字符");
    i+=s.length;
    if(/^\s/.test(s))line+=s.split("\n").length-1;
    else if(!s.startsWith("//"))tokens.push({s,line,offset:i-s.length,column:i-s.length-source.lastIndexOf("\n",i-s.length-1)});
    if(tokens.length>2048)bad("脚本过长，最多 2048 个词法单元");
  }
  return tokens;
}

/** The UI can discover a slider without compiling or executing a program on board load. */
export function timelineHeader(tokens:ReturnType<typeof tokenize>,known:(name:string)=>boolean,origin?:Pick<Program,"origins">){
  const app=tokens[0]?.s==="app";
  if(!app&&tokens[0]?.s!=="timeline"||tokens[1]?.s!=="(")return;
  const timed=!app||/^\d/.test(tokens[2]?.s);
  const duration=timed?Number(tokens[2]?.s):0;
  let pos=timed?3:2;
  const error=(message:string)=>failAt(origin,tokens[pos]?.line??1,message);
  if(timed&&(!Number.isFinite(duration)||duration<.1||duration>3600))error("时间轴需要 0.1 到 3600 秒");
  const timeline:Timeline={duration,...(app&&{app:true as const})},used=new Set<string>();
  while(tokens[pos]?.s!==")"){
    if((timed||used.size)&&tokens[pos++]?.s!==",")error("缺少 , 或 )");
    const key=tokens[pos]?.s as "seek"|"reset"|"rate"|"loop";
    if(!["seek","reset","rate","loop"].includes(key)||timeline[key])error("时间轴参数需为 seek、reset、rate 或 loop，不能重复");
    if(!timed&&key!=="reset")error("无时钟应用只能指定 reset");
    if(tokens[++pos]?.s!=="=")error("请使用 参数名=控件 的写法");
    const alias=tokens[++pos]?.s;
    if(!alias||!known(alias)||["event","param","target"].includes(alias)||used.has(alias))error("时间轴控件缺失或重复");
    if(app&&(key==="rate"||key==="loop")&&(alias==="press"||alias==="reset"))error("倍速、循环控件不能与内置事件同名");
    timeline[key]=alias;used.add(alias);pos++;
  }
  return {timeline,end:pos+1};
}

/** Discover input routes without running a saved script or reading any user values. */
export function runtimeSubscriptions(tokens:ReturnType<typeof tokenize>,known:(name:string)=>boolean){
  const result:string[]=[];
  if(tokens[0]?.s!=="app")return result;
  let depth=0;
  for(let i=0;i<tokens.length;i++){
    const s=tokens[i].s;
    if(s==="{")depth++;
    else if(s==="}")depth--;
    else if(!depth&&s==="on"&&tokens[i+2]?.s==="{"){
      const name=tokens[i+1].s;
      if(name!=="press"&&name!=="reset"&&known(name))result.push(name);
    }
  }
  return result;
}

/** Only a local worker compiles source. The document can never supply executable instructions. */
export function compileScript(source:string,inputs:Inputs,extended=false,link?:ScriptLink):Program{
  const tokens=tokenize(source),declared=new Set<string>(),reads:Program["reads"]=[],outputs:Program["outputs"]=[];
  let pos=0;
  const peek=()=>tokens[pos]?.s??"";
  const error=(msg:string):never=>failAt(link,tokens[pos]?.line??tokens.at(-1)?.line??1,msg,tokens[pos]?.column??1);
  const take=()=>tokens[pos++]?.s??error("意外结束");
  const eat=(s:string)=>peek()===s?(pos++,true):false;
  const need=(s:string)=>{if(!eat(s))error("缺少 "+s);};
  const ident=()=>/^[a-zA-Z]/.test(peek())?take():error("需要名称");
  const refs=new Set<string>(),scopes=new Map<string,ReturnType<typeof resultScope>>();
  const known=(name:string)=>refs.has(name)||Object.hasOwn(inputs,name)&&!Object.hasOwn(Object.prototype,name)&&!link?.providers?.includes(name);
  let frameCount=0;
  const header=extended?timelineHeader(tokens,known,link):undefined,timeline=header?.timeline;
  const app:Application|undefined=timeline?.app?{initial:[],functions:new Map(),actions:new Map(),handlers:new Map()}:undefined;
  const states=new Set<string>(),routineStates=new Set<string>();
  // Routines can be shared by applications with different local initializers.
  // A name may be resolved ahead of its declaration only inside a routine.
  if(app)for(const [i,t] of tokens.entries())if(t.s==="state"&&tokens[i+2]?.s==="=")routineStates.add(tokens[i+1].s);
  let inEvent=false,inRoutine=false;
  const stateKnown=(name:string)=>states.has(name)||inRoutine&&routineStates.has(name);
  if(header){
    pos=header.end;eat(";");
    inputs={...inputs,event:{time:0,duration:header.timeline.duration,playing:false,...(app&&{value:"",source:"",old:""})}};
  }
  const record=(alias:string,key:string)=>{
    if(refs.has(alias))return;
    if(!known(alias)||!Object.hasOwn(inputs[alias],key))error("未知输入 "+alias+"."+key);
    reads.push({alias,key});
  };
  function atom(depth:number):Expr{
    if(depth>32)error("表达式嵌套超过 32 层");
    if(eat("(")){const sub=expr(1,depth+1);need(")");return sub;}
    if(peek()==="!"||peek()==="-")return {op:"unary",sign:take(),arg:atom(depth+1)};
    const word=take();
    if(word.startsWith('"'))return {op:"literal",value:checked(JSON.parse(word))};
    if(/^\d/.test(word))return {op:"literal",value:num(Number(word))};
    if(["true","false","null"].includes(word))return {op:"literal",value:word==="null"?null:word==="true"};
    if(eat("(")){
      const fn=app?.functions.get(word);
      if(!fn&&!pure.includes(word)&&!(timeline&&timelineFunctions.includes(word)))error("不支持函数 "+word);
      const params:Expr[]=[];
      if(!eat(")")){
        do{if(params.length>=32)error("参数过多");params.push(expr(1,depth+1));}while(eat(","));
        need(")");
      }
      if(fn&&fn.params.length!==params.length)error(word+" 参数数量有误");
      return {op:"call",name:word,params};
    }
    if(eat(".")){
      const key=ident();
      if(Object.hasOwn(Object.prototype,key))error("保留字段");
      record(word,key);
      return {op:"read",alias:word,key};
    }
    if(!declared.has(word)&&!stateKnown(word))error("未知变量 "+word);
    return {op:"variable",name:word};
  }
  function expr(min=1,depth=0):Expr{
    let left=atom(depth),ops=0;
    while(Object.hasOwn(precedence,peek())&&precedence[peek()]>=min){
      if(++ops>64)error("请拆分长表达式");
      const sign=take();
      left={op:"binary",sign,a:left,b:expr(precedence[sign]+1,depth+1)};
    }
    return left;
  }
  const isCommand=()=>extended&&!timeline&&tokens[pos+1]?.s==="."&&tokens[pos+3]?.s==="("&&operation(peek()+"."+tokens[pos+2]?.s);
  function freshName(){
    const name=ident();
    if(Object.hasOwn(Object.prototype,name)||known(name)||declared.has(name)||["true","false","null","if","else","let"].includes(name)||
        app&&(name.length>48||states.has(name)||app.functions.has(name)||app.actions.has(name)||pure.includes(name)||timelineFunctions.includes(name)||
          ["frame","state","fn","action","on","set","save","require","object","cell","bind","app","timeline"].includes(name)))
      error("名称重复或保留 · "+name);
    return name;
  }
  function command(line:number,out?:string):Step{
    const group=ident();need(".");
    const name=(group+"."+ident()) as Operation,def=operation(name)!;
    if(out&&def.result==="void")error(name+" 没有返回值");
    const args:(string|Expr)[]=[];
    need("(");
    for(const param of def.params){
      if(peek()===")"&&param.endsWith("?"))break;
      if(args.length)need(",");
      if(param.startsWith("@")){
        const alias=ident();
        if(!known(alias)||alias==="param"||alias==="event")error("未知引用 "+alias);
        const input=inputs[alias];
        const scope=scopes.get(alias)??(input&&Object.hasOwn(input,"rows")?"table":undefined);
        const issue=checkScope(name,args.length,scope);
        if(issue)error(issue);
        args.push(alias);
      }else args.push(expr());
    }
    need(")");
    if(out){
      declared.add(out);
      if(def.result==="ref"){refs.add(out);scopes.set(out,resultScope(name));}
    }
    return {line,op:"command",name,args,out};
  }
  function statement(depth:number):Step{
    if(depth>16)error("条件嵌套超过 16 层");
    const line=tokens[pos].line;
    if(eat("if")){
      const test=expr();need("{");const yes=block(depth+1);
      let no:Step[]=[];
      if(eat("else")){
        if(peek()==="if")no=[statement(depth+1)];
        else {need("{");no=block(depth+1);}
      }
      return {op:"if",line,test,yes,no};
    }
    if(eat("let")){
      const name=freshName();
      need("=");if(isCommand())return command(line,name);
      const value=expr();declared.add(name);
      return {op:"let",line,name,value};
    }
    if(isCommand())return command(line);
    const group=ident();
    if(group==="require"){
      need("(");const test=expr();need(",");const msg=expr();need(")");
      return {op:"require",line,test,msg};
    }
    if(app&&inEvent){
      if(group==="set"){
        const name=ident();
        if(!stateKnown(name)||declared.has(name))error("只能修改已声明的状态 · "+name);
        need("=");
        return {op:"set",line,name,value:expr()};
      }
      if(group==="save"){
        need("(");const alias=ident();need(".");const field=ident() as Field;
        if(["param","event"].includes(alias)||!fields.includes(field)||field==="count")error("不支持的保存字段");
        if(field==="disabled")error("临时停用控件请使用 frame.disabled");
        record(alias,field);
        need(",");const value=expr();need(")");
        return {op:"save",line,alias,field,value};
      }
      const action=app.actions.get(group);
      if(!action)error("事件中只能 set、save 或调用已声明的动作 · "+group);
      need("(");
      const args:Expr[]=[];
      if(!eat(")")){
        do{args.push(expr());}while(eat(","));
        need(")");
      }
      if(action!.params.length!==args.length)error(group+" 参数数量有误");
      return {op:"action",line,name:group,args};
    }
    if(timeline){
      if(app&&group==="use")error("use 必须紧跟 app(...) 并位于所有声明之前");
      if(group!=="frame")error("时间轴只允许 frame 画面命令，不能写入画板");
      need(".");const method=ident() as FrameMethod;
      if(!Object.hasOwn(frameArgs,method))error("未知画面命令 "+method);
      if(method==="disabled"&&!app)error("frame.disabled 只允许在 app 内使用");
      if(method==="disabled"&&app)app.hasDisabled=true;
      need("(");const alias=ident();
      if(!known(alias)||["event","param"].includes(alias))error("请指定画板对象");
      let parent:string|undefined;
      if(method==="follow"){
        need(",");parent=ident();
        if(!known(parent)||["event","param",alias].includes(parent))error("请指定另一个跟随目标");
      }
      const args:Expr[]=[],[min,max]=frameArgs[method];
      while(eat(","))args.push(expr());
      need(")");
      if(args.length<min||args.length>max)error("frame."+method+" 参数数量有误");
      if(++frameCount>64)error("每帧最多 64 条画面命令");
      return {op:"frame",line,method,alias,args,parent};
    }
    need(".");const name=group+"."+ident();need("(");const alias=ident();
    if(!known(alias)||alias==="event"||alias==="param")error("未知或只读目标 "+alias);
    const custom=name==="field.set"||name==="style.set";
    if(!custom&&!Object.hasOwn(commands,name))error("未知命令 "+name);
    let field=commands[name];
    if(custom){
      need(",");const literal=take();
      if(!literal.startsWith('"'))error("字段名应为固定字符串");
      field=JSON.parse(literal);
      if(!fields.includes(field)||field==="count"||name==="style.set"&&!(["color","stroke","fill","strike","strokeWidth"] as Field[]).includes(field))error("不支持的写入字段");
    }
    if(!refs.has(alias)&&!Object.hasOwn(inputs[alias],field))error("目标不支持字段 "+field);
    if(outputs.length+(name==="task.shift"?2:1)>64)error("超过 64 项写入");
    outputs.push({alias,field});
    if(name==="task.shift"){record(alias,"date");record(alias,"endDate");outputs.push({alias,field:"endDate"});}
    if(name==="task.toggle"||name==="content.append")record(alias,field);
    let value:Expr|undefined;
    if(!["task.complete","task.reopen","task.toggle"].includes(name)){need(",");value=expr();}
    need(")");return {op:"write",line,name,alias,field,value};
  }
  function block(depth:number):Step[]{
    const steps:Step[]=[],outer=new Set(declared);
    while(peek()&&peek()!=="}"){steps.push(statement(depth));eat(";");}
    if(depth)need("}");
    for(const name of declared)if(!outer.has(name)){declared.delete(name);refs.delete(name);scopes.delete(name);}
    return steps;
  }
  // Declarations come before the frame body. A routine becomes callable only
  // after its body is checked, so references form an acyclic graph by construction.
  while(app&&["state","fn","action","on"].includes(peek())){
    const line=tokens[pos].line,kind=take();
    if(kind==="on"){
      const name=ident();
      if(!["press","reset"].includes(name)&&(!known(name)||["event","param","target"].includes(name)))error("请指定独立组件作为事件源 · "+name);
      if(app.handlers.has(name))error("事件重复 · "+name);
      need("{");inEvent=true;
      app.handlers.set(name,block(1));inEvent=false;
    }else{
      const name=freshName();
      if(kind==="state"){
        if(states.size>=32)error("应用最多 32 个状态");
        need("=");
        app.initial.push({op:"set",line,name,value:expr()});
        states.add(name);
      }else{
        if(app.functions.size+app.actions.size>=32)error("函数和动作最多 32 个");
        need("(");
        const params:string[]=[];
        if(!eat(")")){
          do{
            if(params.length>=16)error("函数或动作最多 16 个参数");
            const param=freshName();
            if(param===name)error("参数与函数或动作同名");
            declared.add(param);params.push(param);
          }while(eat(","));
          need(")");
        }
        inRoutine=true;
        if(kind==="fn"){
          need("=");
          app.functions.set(name,{line,params,body:expr()});
        }else{
          need("{");inEvent=true;
          app.actions.set(name,{line,params,body:block(1)});inEvent=false;
        }
        inRoutine=false;declared.clear();
      }
    }
    eat(";");
  }
  const steps=block(0);
  if(peek())error("多余的 }");
  if(timeline&&!frameCount&&!app?.handlers.size&&!app?.functions.size&&!app?.actions.size)
    error("时间轴至少需要一条 frame 命令或应用事件，模块需要 fn 或 action");
  return {steps,outputs,reads,cost:tokens.length,...(timeline&&{timeline}),...(app&&{app}),
    ...(link?.dependencies.length&&{dependencies:link.dependencies,origins:link.origins,linkedSource:source})};
}

/** Bounded, pure data plan. No eval, host callbacks, timers, loops or dynamic names. */
export function runProgram(program:Program,inputs:Inputs,runtime?:Runtime){
  const app=program.app,instance=runtime?.app;
  if(program.timeline&&(!runtime?.frame||app&&!instance))bad("请在画板中点击时间轴按钮");
  // Only structural commands add output references. Frames and app events
  // never write to this dictionary, even when reusing a compiled program.
  if(runtime&&!program.timeline)inputs=Object.assign(Object.create(null),inputs);
  let locals=new Map<string,Scalar>();
  const intents:Intent[]=[];
  let budget=4096,total=0,strings=0,calls=0;
  const tick=()=>{if(--budget<0)bad("执行超过上限");};
  const read=(alias:string,key:string)=>Object.hasOwn(inputs,alias)&&Object.hasOwn(inputs[alias],key)?inputs[alias][key]:bad("未提供 "+alias+"."+key);
  const limit=(value:Scalar)=>{
    if(typeof value==="string"&&(strings+=value.length)>128000)bad("字符串计算超过上限");
    return checked(value);
  };
  function invoke<T,U>(routine:Routine<T>,args:Scalar[],evaluate:(body:T)=>U):U{
    if(++calls>16)bad("函数或动作调用超过 16 层");
    const parent=locals;
    locals=new Map(routine.params.map((name,i)=>[name,args[i]]));
    try{return evaluate(routine.body);}
    catch(e){return failAt(program,routine.line,e);}
    finally{calls--;locals=parent;}
  }
  function evalExpr(e:Expr):Scalar{
    tick();
    switch(e.op){
      case "literal":return e.value;
      case "read":return limit(read(e.alias,e.key));
      case "variable":return locals.has(e.name)?locals.get(e.name)!:
        instance&&Object.hasOwn(instance.state,e.name)?limit(instance.state[e.name]):bad("变量未赋值 "+e.name);
      case "unary":return e.sign==="!"?!bool(evalExpr(e.arg)):-num(evalExpr(e.arg));
      case "call":{
        const fn=app?.functions.get(e.name);
        if(app&&e.name==="pick"&&e.params.length===3)return evalExpr(e.params[bool(evalExpr(e.params[0]))?1:2]);
        const args=e.params.map(evalExpr);
        return limit(fn?invoke(fn,args,evalExpr):call(e.name,args));
      }
      case "binary":return limit(binary(e.sign,evalExpr(e.a),()=>evalExpr(e.b)));
    }
  }
  function emit(alias:string,field:Field,val:Scalar){
    const value=String(checked(val)??"");
    if(intents.length>=64||(total+=value.length)>64000)bad("脚本写入超过限额");
    const intent={alias,field,value};runtime?.write(intent);intents.push(intent);
  }
  function sequence(steps:Step[]){
    for(const step of steps){
      tick();runtime?.at?.(step.line);
      try{
        switch(step.op){
          case "frame":runtime!.frame!(step.method,step.alias,step.args.map(evalExpr),step.parent);break;
          case "command":{
            if(!runtime)throw new Error("结构命令需要工作台预演");
            const result=runtime.call(step.name,step.args.map(arg=>typeof arg==="string"?{ref:arg}:evalExpr(arg)),step.out);
            if(step.out){
              if(result===undefined)throw new Error("命令未返回结果");
              if(result&&typeof result==="object")inputs[step.out]=result;
              else locals.set(step.out,limit(result));
            }
            break;
          }
          case "if":sequence(bool(evalExpr(step.test))?step.yes:step.no);break;
          case "let":locals.set(step.name,evalExpr(step.value));break;
          case "set":{
            if(!instance?.set||instance.phase==="render")bad("状态只能由应用事件修改");
            instance!.set!(step.name,evalExpr(step.value),step.line);
            break;
          }
          case "action":{
            if(instance?.phase!=="event")bad("动作只允许在应用事件中运行");
            invoke(app!.actions.get(step.name)!,step.args.map(evalExpr),sequence);
            break;
          }
          case "save":{
            if(instance?.phase!=="event")bad("保存只允许在按钮事件中运行");
            emit(step.alias,step.field,evalExpr(step.value));
            break;
          }
          case "require":if(!bool(evalExpr(step.test)))bad(str(evalExpr(step.msg)).slice(0,240));break;
          case "write":{
            const {name,alias,field,value}=step;
            const x=value?evalExpr(value):name==="task.toggle"?!bool(read(alias,field)):name==="task.complete";
            if(name==="task.shift"){
              for(const key of ["date","endDate"] as const){
                const v=read(alias,key);
                if(v||key==="date")emit(alias,key,offsetCalendarDate(str(v),num(x))??bad("无法平移日期"));
              }
            }else if(name==="content.append")emit(alias,field,str(read(alias,field))+str(x));
            else emit(alias,field,x);
          }
        }
      }catch(e){failAt(program,step.line,e);}
    }
  }
  if(app&&instance?.phase==="init")sequence(app.initial);
  else if(app&&instance?.phase==="event")sequence(app.handlers.get(str(inputs.event.source))??[]);
  else sequence(program.steps);
  return intents;
}
export function runScript(source:string,inputs:Inputs,checkOnly=false){
  const program=compileScript(source,inputs);
  return checkOnly?[]:runProgram(program,inputs);
}

/** Only alias reads and the receiver of a write command can be renamed.
 * Keep string literals, comments, property names, command groups and spacing. */
export function renameScriptReference(source:string,from:string,to:string){
  const tokens=tokenize(source);
  let out="",cursor=0;
  for(const [i,{s,offset}] of tokens.entries()){
    if(s!==from)continue;
    const read=tokens[i+1]?.s==="."&&tokens[i+3]?.s!=="(";
    const receiver=(tokens[i-1]?.s==="("&&tokens[i-3]?.s==="."||tokens[i-1]?.s===",")&&tokens[i+1]?.s!==".";

    const event=tokens[i-1]?.s==="on"&&tokens[i+1]?.s==="{"&&from!=="press"&&from!=="reset";
    const header=tokens[i-1]?.s==="="&&["seek","rate","loop","reset"].includes(tokens[i-2]?.s)&&[",",")"].includes(tokens[i+1]?.s);
    const link=tokens[i-1]?.s==="use"||tokens[i-2]?.s==="instance"&&tokens[i-1]?.s==="(";
    if(!read&&!receiver&&!event&&!header&&!link)continue;
    out+=source.slice(cursor,offset)+to;cursor=offset+s.length;
  }
  return out+source.slice(cursor);
}

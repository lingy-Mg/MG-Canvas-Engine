import type {Program,Timeline} from "./interaction-script.ts";

// The clipboard and editor may read source locations, tokens and transport
// headers without bringing the script compiler or execution engine into startup.
const bad=(message:string):never=>{throw new Error(message);};
/** Source locations are inert data so a worker plan can cross structuredClone. */
export function programOrigin(program:Pick<Program,"origins">,line:number,column=1){
  const part=program.origins?.findLast(p=>p.start<=line);
  if(!part)return {line,column};
  return {id:part.id,library:part.library,line:line-part.start+part.line,column:column+(line===part.start?part.column-1:0)};
}
export function failAt(program:Pick<Program,"origins">|undefined,line:number,reason:unknown,column?:number):never{
  const p=programOrigin(program??{},line,column);
  const at=(p.library?"代码库 "+p.library+" · ":p.id?"来源 "+p.id+" · ":"")+"第 "+p.line+" 行"+(column?"，第 "+p.column+" 列":"")+" · ";
  const origin=reason instanceof Error&&"scriptOrigin" in reason?reason.scriptOrigin:p;
  throw Object.assign(new Error(at+(reason instanceof Error?reason.message:String(reason))),{scriptOrigin:origin});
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
  function readControl(){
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
  while(tokens[pos]?.s!==")")readControl();
  return {timeline,end:pos+1};
}

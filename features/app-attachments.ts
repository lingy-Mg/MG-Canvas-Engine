import {isId,type BoardDocument,type BoardObject} from "../core/document.ts";
import {flowGroupOf,groupUnit} from "../core/flow-groups.ts";
import type {Interaction} from "../core/interactions.ts";
import {appMembers} from "./app-package.ts";
import {appUpdatePatches} from "./app-compatibility.ts";
import {prepareTimeline,timelineScript} from "./interaction-animation.ts";
import {lookup} from "./interaction-edits.ts";
import {compileComponentScript,moduleLinks,resolveAppSource} from "./interaction-modules.ts";
import {contextFor} from "./interaction-programs.ts";
import {tokenize} from "./interaction-source.ts";

type Available=(id:string)=>boolean;
type Args=Record<string,unknown>;
type Point={x:number;y:number};
type Arg={start:number;end:number;text:string};
type Call={
  start:number;end:number;line:number;method:string;args:Arg[];
  child:string;parent?:string;conditional:boolean;close:number;
};
const problem=(msg:string):never=>{throw new Error(msg);};
const motion=new Set(["move","pose","group","follow","attach"]);
const grouped=new Set(["group","follow","attach"]);
const coordKeys=["x","y","anchorX","anchorY"] as const;
const byId=(aliases:Interaction["aliases"],name:string)=>{
  const ref=aliases?.[name];
  if(!ref||ref.lost||ref.topicId||ref.row!==undefined)
    return problem("挂点需要有效的完整对象引用 · "+name);
  return ref.id;
};
export function mountable(o?:BoardObject):o is Extract<BoardObject,{at:Point}>{
  return !!o&&!o.interaction&&(o.kind==="shape"||o.kind==="text"||o.kind==="path"||o.kind==="image");
}
export function attachmentGroup(doc:BoardDocument,id:string){
  const group=flowGroupOf(doc,id);
  return group?groupUnit(doc,group):[id];
}
function geometry(doc:BoardDocument,id:string,available:Available){
  const item=doc.objects[id];
  if(!available(id)||!mountable(item))return problem("请使用可编辑的普通形状、文字、路径或图片 · "+id);
  return item;
}

/** Slice the stored source at token offsets. Never regenerate a whole statement
 * from its syntax tree: scale, angle, comments and spacing belong to the author. */
function parse(script:string,aliases:Interaction["aliases"]){
  const t=tokenize(script),calls:Call[]=[];
  let depth=0;
  for(let i=0;i<t.length;i++){
    const token=t[i];
    if(token.s==="{")depth++;
    if(token.s==="}")depth--;
    if(token.s!=="frame"||t[i+1]?.s!=="."||!motion.has(t[i+2]?.s)||t[i+3]?.s!=="(")continue;
    const method=t[i+2].s,args:Arg[]=[];
    let nesting=0,start=i+4,j=start;
    for(;j<t.length;j++){
      const s=t[j].s;
      if(!nesting&&(s===")"||s===",")){
        if(start===j)problem("第 "+token.line+" 行缺少挂点参数");
        const a=t[start].offset,b=t[j-1].offset+t[j-1].s.length;
        args.push({start:a,end:b,text:script.slice(a,b)});
        if(s===")")break;
        start=j+1;
      }else if(s==="(")nesting++;
      else if(s===")")nesting--;
    }
    if(!t[j])problem("第 "+token.line+" 行缺少右括号");
    const child=byId(aliases,args[0]?.text);
    const parent=method==="attach"||method==="follow"?byId(aliases,args[1]?.text):undefined;
    calls.push({child,parent,method,args,conditional:depth>0,line:token.line,start:token.offset,
      close:t[j].offset,end:t[j].offset+1});
    i=j;
  }
  return {calls,words:new Set(t.map(k=>k.s))};
}

function source(doc:BoardDocument,id:string,available:Available){
  const item=doc.objects[id],c=item?.interaction;
  if(!isId(id)||!available(id)||!c||!timelineScript(c))return problem("请选择可编辑的应用或时间轴主按钮");
  const {instance}=moduleLinks(c);
  if(instance)resolveAppSource(c,lookup(doc),available);
  const sourceId=instance?byId(c.aliases,instance):id;
  const script=doc.objects[sourceId]?.interaction?.script??problem("应用原件不可用");
  const {calls,words}=parse(script,c.aliases);
  const ids=(call:Call)=>grouped.has(call.method)?attachmentGroup(doc,call.child):[call.child];
  const poses=new Map<string,Call[]>();
  for(const call of calls)for(const key of ids(call)){
    const list=poses.get(key)??[];
    list.push(call);poses.set(key,list);
  }
  return {id,c,sourceId,script,calls,words,poses,ids,linked:!!instance};
}

function value(arg?:Arg,fallback=0){
  if(!arg)return fallback;
  return /^-?\s*\d+(?:\.\d+)?$/.test(arg.text)?Number(arg.text.replace(/\s/g,"")):null;
}
function describe(doc:BoardDocument,ctx:ReturnType<typeof source>,call:Call,available:Available){
  const {args,child,parent,line}=call;
  if(!parent||![4,5,6,8].includes(args.length))return problem("第 "+line+" 行的挂点参数数量不正确");
  for(const id of ctx.ids(call))geometry(doc,id,available);
  const body=geometry(doc,parent,available);
  const prior=ctx.poses.get(parent),pose=prior?.[0];
  // Legacy calls anchored at a group pivot. Show the same physical point in
  // the selected member's coordinate frame, including when adding an anchor.
  const pivot=args.length<8&&pose?geometry(doc,pose.child,available):body;
  const a=value(args[2]),b=value(args[3]),anchorX=value(args[6]),anchorY=value(args[7]);
  const x=a===null?null:a+(pivot.at.x-body.at.x),y=b===null?null:b+(pivot.at.y-body.at.y);
  const reason=ctx.linked?"关联副本跟随原件，请在原件上编辑，或先转为独立脚本。":
    call.conditional||pose?.conditional||prior&&prior.length>1?"条件分支中的变换请在脚本中编辑。":
    [x,y,anchorX,anchorY].includes(null)?"挂点或锚点由表达式控制，请在脚本中编辑。":
    !pose||pose.start>call.start?"请先在脚本中变换主体。":undefined;
  return {line,child,parent,x,y,anchorX,anchorY,scale:value(args[4],1),angle:value(args[5]),
    editable:!reason,...(reason&&{reason})};
}
export function inspectAttachments(doc:BoardDocument,id:string,available:Available){
  const ctx=source(doc,id,available);
  const attachments=ctx.calls.filter(c=>c.method==="attach").map(c=>describe(doc,ctx,c,available));
  const all=/^(?:\s|\/\/[^\n]*\n)*timeline\s*\(/.test(ctx.script)?
    new Set(Object.values(ctx.c.aliases??{}).flatMap(ref=>ref.lost?[]:[...attachmentGroup(doc,ref.id)])):
    new Set(appMembers(doc,id,available));
  const members=doc.order.filter(key=>all.has(key)&&available(key)&&mountable(doc.objects[key]));
  return {id,linked:ctx.linked,...(ctx.linked&&{sourceId:ctx.sourceId}),attachments,members};
}

/** A new attachment cannot take over another transform. Include the entire
 * child's immediate group because attach moves it as one unit. */
export function newAttachmentFilter(doc:BoardDocument,id:string,available:Available){
  const {poses}=source(doc,id,available);
  const cache=new WeakMap<readonly string[],boolean>();
  return (key:string)=>{
    const ids=attachmentGroup(doc,key);
    if(!cache.has(ids))cache.set(ids,ids.every(k=>!poses.has(k)&&mountable(doc.objects[k])&&available(k)));
    return cache.get(ids)!;
  };
}

function coordinate(v:unknown){
  if(typeof v!=="number"||!Number.isFinite(v)||Math.abs(v)>100000)
    return problem("挂点坐标需要在 -100000 到 100000 之间");
  return v;
}
function literal(v:number){
  const value=String(coordinate(v));
  if(!value.includes("e-"))return value;
  const [digits,exp]=String(Math.abs(v)).split("e-");
  return (v<0?"-":"")+"0."+"0".repeat(Number(exp)-1)+digits.replace(".","");
}

function draft(doc:BoardDocument,op:Args,available:Available){
  const {id,child,remove=false,line}=op;
  if(!isId(id)||!isId(child)||typeof remove!=="boolean")return problem("请指定主按钮和子件编号");
  if(line!==undefined&&(!Number.isSafeInteger(line)||Number(line)<1))problem("行号需要为正整数");
  const ctx=source(doc,id,available);
  if(ctx.linked)problem("请编辑原件，或先将关联副本转为独立脚本");
  const {c,calls,script,poses,words}=ctx;
  const matches=calls.filter(r=>r.method==="attach"&&r.child===child&&(line===undefined||r.line===line));
  if(matches.length>1)problem("同一子件有多个挂点，请在脚本中编辑");
  const call=matches[0],row=call&&describe(doc,ctx,call,available);
  if(row&&!row.editable)problem(row.reason!);
  if(!row&&(line!==undefined||remove))problem("未找到对应挂点，请重新检查行号和子件");
  const linked=attachmentGroup(doc,child);
  for(const key of linked)geometry(doc,key,available);
  const aliases={...c.aliases};
  function reference(key:string){
    for(const [name,r] of Object.entries(aliases))
      if(r.id===key&&!r.lost&&!r.topicId&&r.row===undefined)return name;
    if(Object.keys(aliases).length>=32)
      return problem("每个应用最多有 32 个别名，无法再引用 "+key+"。请选择已有别名的成员，或先在脚本中移除未用的引用。");
    let n=1;
    while(Object.hasOwn(aliases,"mount"+n)||words.has("mount"+n))n++;
    const name="mount"+n;
    aliases[name]={id:key};words.add(name);return name;
  }
  const changes:{start:number;end:number;text:string}[]=[];
  let parent:string|undefined,at=call?.line??script.split("\n").length+1;
  if(call&&(remove||op.parent!==undefined&&op.parent!==row.parent))removeUnusedTransform();
  if(remove)removeMount();
  else{
    const key=op.parent===undefined?row?.parent:op.parent;
    if(!isId(key))return problem("请选择挂点主体");
    parent=key;
    if(!attach(child,parent))return {id,next:c,line:at,child,parent};
  }
  let updated=script;
  for(const edit of changes.sort((a,b)=>b.start-a.start))
    updated=updated.slice(0,edit.start)+edit.text+updated.slice(edit.end);
  if(updated===script)return {id,next:c,line:at,child,...(parent&&{parent})};
  const next:Interaction={...c,script:updated,aliases};
  return {id,next,line:at,child,...(parent&&{parent})};

  function removeUnusedTransform(){
    // Remove only the editor's own unmodified identity transform when unused.
    const body=call.parent!,pose=poses.get(body)?.[0];
    if(pose&&pose.child===body&&!calls.some(other=>other!==call&&other.parent===body)){
      const marker="frame.move("+pose.args[0].text+",0,0) // 挂点主体";
      if(script.slice(pose.start,pose.start+marker.length)===marker&&
         ["\n","\r",undefined].includes(script[pose.start+marker.length]))
        changes.push({start:pose.start,end:pose.start+marker.length,text:""});
    }
  }

  function removeMount(){
    if(op.parent!==undefined||coordKeys.some(k=>op[k]!==undefined))problem("移除挂点时请只提供子件和原行号");
    if(calls.some(other=>other.parent&&linked.includes(other.parent)))problem("还有其他子件跟随本组，请先移除后续挂点或跟随关系");
    const end=call.end+(/^[ \t]*;/.exec(script.slice(call.end))?.[0].length??0);
    changes.push({start:call.start,end,text:""});
  }

  function attach(child:string,parent:string){
    geometry(doc,parent,available);
    if(linked.includes(parent))problem("主体和子件不能属于同一变换组");
    if(linked.some(k=>poses.get(k)?.some(v=>v!==call)))problem("子件已有变换，请先在脚本中调整原变换");
    const list=poses.get(parent),prior=list?.[0];
    if(prior&&(prior.conditional||list!.length>1||call&&prior.start>=call.start))
      problem("主体变换必须在挂点之前，且不能依赖条件分支");
    const coords=coordKeys.map(k=>coordinate(op[k]===undefined?row?.[k]??(k.startsWith("anchor")?0:undefined):op[k]));
    if(row?.parent===parent&&coordKeys.every((k,i)=>row[k]===coords[i]))
      return false;
    const body=row?.parent===parent?call.args[1].text:reference(parent);
    const prefix=prior?"":"frame.move("+body+",0,0) // 挂点主体\n";
    if(call)editMount(parent,coords,body,prefix,prior);
    else{
      const [x,y,u,v]=coords.map(literal);
      const statement="frame.attach("+reference(child)+", "+body+", "+[x,y,"1","0",u,v].join(", ")+")";
      changes.push({start:script.length,end:script.length,text:"\n"+prefix+statement});
      if(prefix)at++;
    }
    return true;
  }

  function editMount(parent:string,coords:number[],body:string,prefix:string,prior:typeof call|undefined){
    if(prefix){changes.push({start:call.start,end:call.start,text:prefix});at++;}
    if(body!==call.args[1].text)changes.push({...call.args[1],text:body});
    const extended=call.args.length===8;
    const promote=!extended&&(coords[2]!==0||coords[3]!==0||prior&&prior.child!==parent||row?.parent!==parent);
    for(const [i,n] of coords.entries()){
      const slot=call.args[i<2?i+2:i+4];
      if(slot&&value(slot)!==n)changes.push({...slot,text:literal(n)});
    }
    if(promote){
      const extra=[1,0,coords[2],coords[3]].slice(call.args.length-4).map(literal);
      changes.push({start:call.close,end:call.close,text:", "+extra.join(", ")});
    }
  }
}

function prepare(doc:BoardDocument,interaction:Interaction,available:Available,onAttach?:(key:string,p:Point)=>void){
  const get=lookup(doc),inputs=contextFor(interaction,get);
  const plan=compileComponentScript(interaction,inputs,get,available);
  return prepareTimeline(doc,interaction,plan,available,onAttach);
}

/** One transaction for a primary app plus any safe default repairs required by
 * linked copies. No event handlers, write intents or timers run here. */
export function editAttachment(doc:BoardDocument,op:Args,available:Available){
  const {id,next,...result}=draft(doc,op,available);
  if(doc.objects[id].interaction===next)return {...result,patches:[]};
  prepare(doc,next,available).sample(0);
  return {...result,patches:appUpdatePatches(doc,id,next,available)};
}

/** The dialog keeps one sampler while scrubbing and rebuilds only when points change. */
export function attachmentPreview(doc:BoardDocument,id:string,child:string,available:Available,op?:Args){
  const next=op?draft(doc,op,available).next:source(doc,id,available).c;
  let point:Point|undefined;
  const player=prepare(doc,next,available,(key,p)=>{if(key===child)point=p;});
  return {duration:player.duration,sample(time:number):{frame:ReturnType<typeof player.sample>;point:Point|undefined}{
    point=undefined;
    const frame=player.sample(time,player.duration>0);
    return {frame,point};
  }};
}

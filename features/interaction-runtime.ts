import type {Interaction} from "../core/interactions.ts";
import {choices,validateValue} from "./interaction-edits.ts";
import {enabled,type Lookup} from "./interaction-values.ts";
import {runProgram,type Inputs,type Intent,type Program,type Scalar} from "./interaction-script.ts";
import type {AnimationFrame} from "./interaction-animation.ts";

export type AppState=Readonly<Record<string,Scalar>>;
type InputValues=Readonly<Record<string,string>>;
export type StateChange=Readonly<{name:string;from:Scalar;to:Scalar;line:number}>;
export type AppEvent=Readonly<{
  event:string;time:number;changes:readonly StateChange[];writes:readonly Intent[];
  input?:Readonly<{from:string;to:string}>;
  assignments?:readonly StateChange[];saveLines?:readonly number[];truncated?:true;
}>;
export type RenderApp=(inputs:Inputs,state:AppState,time:number,playing:boolean)=>AnimationFrame;
type Controls={seek?:string;reset?:string;rate?:string;loop?:string};
const sources=["button","text","textarea","variable","number","switch","checkbox","radio","multi","select","range","date"];
const empty=Object.freeze({});
const MAX_STATE=32000;
const MAX_ASSIGNMENTS=48;
const confidential=/密码|口令|口令码|验证码|密钥|令牌|私钥|password|passwd|secret|api[_-]?key|token|^pin$|^otp$/i;
export function privateInput(item:ReturnType<Lookup>){
  return item?.interaction?.settings?.variant==="otp"||
    item?.kind==="shape"&&!!item.interaction&&confidential.test(item.label);
}
/** A formula can derive an arbitrary value from a private input. Mask the
 * entire instance rather than trying to guess which expressions use it. */
export function privateRuntime(c:Interaction,get:Lookup,program?:Program){
  if(Object.keys(c.parameters??{}).some(name=>confidential.test(name))||
    program?.app?.initial.some(step=>step.op==="set"&&confidential.test(step.name)))return true;
  for(const [name,ref] of Object.entries(c.aliases??{})){
    const item=get(ref.id);
    if(confidential.test(name)||privateInput(item))return true;
  }
  return false;
}
export function runtimeText(value:string,max=128){
  return value.length<=max?value:value.slice(0,max-1)+"…";
}
export const runtimeValue=(v:Scalar)=>typeof v==="string"?runtimeText(v):v;
/** Keep a small diagnostic history separate from the full save receipt. A
 * long field, a save payload or an OTP must never accumulate in the trace. */
function diagnostic(event:AppEvent):AppEvent{
  const shorten=(c:StateChange)=>Object.freeze({...c,from:runtimeValue(c.from),to:runtimeValue(c.to)});
  return Object.freeze({...event,
    changes:Object.freeze(event.changes.map(shorten)),
    ...(event.assignments&&{assignments:Object.freeze(event.assignments.map(shorten))}),
    writes:Object.freeze(event.writes.map(w=>Object.freeze({...w,value:""})))
  });
}
function remember(previous:readonly AppEvent[],entry:AppEvent){
  const history=[...previous.slice(-19),entry];
  let budget=65536;
  for(let i=history.length-1;i>=0;i--){
    const e=history[i];
    budget-=e.event.length+(e.input?.from.length??0)+(e.input?.to.length??0);
    for(const list of [e.changes,e.assignments??[]])for(const c of list)
      budget-=c.name.length+String(c.from).length+String(c.to).length+32;
    for(const w of e.writes)budget-=w.alias.length+w.field.length+24;
    if(budget<0)return Object.freeze(history.slice(i+1));
  }
  return Object.freeze(history);
}

function checkState(state:AppState){
  let size=0;
  for(const value of Object.values(state)){
    if(typeof value==="string"){
      if(value.length>12000||(size+=value.length)>MAX_STATE)throw new Error("应用状态超出容量");
    }else if(value!==null&&typeof value!=="boolean"&&!Number.isFinite(value))throw new Error("状态仅支持有限数值、开关、文字和空值");
  }
}

/** One instance per button. Neither the document nor the compiled program owns
 * mutable state. User events are staged, checked and projected before publication. */
export function runtimeInstance(c:Interaction,program:Program,base:Inputs,get:Lookup,available:(id:string)=>boolean,
    controls:Controls,render:RenderApp){
  const spec=program.timeline!,app=program.app,redacted=privateRuntime(c,get,program);
  const {seek,reset,rate,loop}=controls,duration=spec.duration;
  const events=new Map<string,string>(),byAlias=new Map<string,string>();
  function validSource(control:Interaction){
    return !(
       control.script||control.command||control.target||control.effects?.length||control.trigger||control.field&&control.field!=="value"||
       control.settings?.confirm&&control.kind!=="button"||control.disabled||control.settings?.readOnly||control.settings?.feedback==="loading");
  }

  function register(alias:string|undefined){
    if(!alias||alias==="press"||alias==="reset")return;
    const ref=c.aliases?.[alias],control=ref&&get(ref.id)?.interaction;
    if(!ref||ref.lost||ref.topicId||ref.row!==undefined||!available(ref.id)||!control||!sources.includes(control.kind)||
        !validSource(control))
      throw new Error("应用事件需要可用且未绑定动作的普通按钮或输入组件 · "+alias);
    const id=ref.id;
    if(id===seek||id===reset||events.has(id)&&events.get(id)!==alias)throw new Error("不能重复使用事件源 · "+alias);
    if(controls.rate===id&&!Number.isFinite(Number(control.value)))throw new Error("请使用数字作为倍速");
    events.set(id,alias);byAlias.set(alias,id);
  }
  if(app){
    register(spec.rate);register(spec.loop);
    for(const alias of app.handlers.keys())register(alias);
  }
  const initial:Record<string,Scalar>={};
  if(app)runProgram(program,{...base,event:{time:0,duration,playing:false,source:"",value:"",old:""}},{
    app:{phase:"init",state:initial,set(name,value){initial[name]=value;}},
    frame(){throw new Error("初值不能绘制");},
    call(){throw new Error("初值不能执行结构操作");},
    write(){throw new Error("初值不能写入文档");}
  });
  checkState(initial);Object.freeze(initial);
  let state:AppState=initial,inputs:InputValues=empty,context=base;
  let trace:readonly AppEvent[]=Object.freeze([]);

  const valueOf=(values:InputValues,id:string)=>values[events.get(id)!]??get(id)?.interaction?.value;
  function speedOf(values:InputValues){
    const speed=rate?Number(valueOf(values,rate)):1;
    if(!Number.isFinite(speed)||speed<.1||speed>8)throw new Error("播放倍速请选择 0.1 到 8 的数字");
    return speed;
  }
  speedOf(inputs);
  const at=(t:number)=>{
    if(!Number.isFinite(t)||Math.abs(t)>100000)throw new Error("画面参数超出范围");
    return Math.min(duration,Math.max(0,t));
  };
  function project(values:InputValues){
    const next={...base};
    // Different names may point at the same control. A local input is visible
    // through every reference, yet never becomes an edit to that control.
    for(const [key,ref] of Object.entries(c.aliases??{})){
      const alias=events.get(ref.id);
      if(alias&&Object.hasOwn(values,alias))next[key]={...base[key],value:values[alias]};
    }
    return next;
  }
  function validate(alias:string,value:string){
    const id=byAlias.get(alias),control=id&&get(id)?.interaction;
    if(!id||!control||control.kind==="button"||!available(id)||typeof value!=="string"||value.length>12000)
      throw new Error("输入无效 · "+alias);
    validateValue(control,value,choices(get,control),true);
  }
  function sample(time:number,playing=false){
    return render(context,state,at(time),duration>0&&playing);
  }
  function dispatch(event:string,value="",seconds=0,playing=false):AppEvent{
    if(!app)throw new Error("普通时间轴没有应用事件");
    if(c.disabled||c.settings?.readOnly||c.settings?.feedback==="loading")throw new Error("应用按钮不可用");
    const resetting=event==="reset",time=resetting?0:at(seconds);
    if(!duration||resetting)playing=false;
    const id=byAlias.get(event);
    if(!id&&event!=="press"&&!resetting)throw new Error("未声明应用事件 · "+event);
    const control=id&&get(id)?.interaction;
    const draft={...(resetting?initial:state)};
    const old=id?valueOf(inputs,id)??"":"";
    if(id&&(!control||!available(id)||!enabled(get,id,control)||app.hasDisabled&&sample(time,playing).disabled.has(id)))
      throw new Error("控件当前不可用 · "+event);
    const nextInputs=eventInputs();
    const next=nextInputs===inputs?context:project(nextInputs);
    const lines=new Map<string,number>(),assignments:StateChange[]=[],saveLines:number[]=[];
    let atLine=0,truncated=false;
    function log(name:string,from:Scalar,to:Scalar,line:number){
      lines.set(name,line);
      if(from===to||redacted)return;
      if(assignments.length>=MAX_ASSIGNMENTS){truncated=true;return;}
      assignments.push(Object.freeze({name,from:runtimeValue(from),to:runtimeValue(to),line}));
    }
    if(resetting)for(const step of app.initial)if(step.op==="set")log(step.name,state[step.name],draft[step.name],step.line);
    const writes=runProgram(program,{...next,event:{time,duration,playing,source:event,value,old}},{
      at(line){atLine=line;},
      app:{phase:"event",state:draft,set(name,value,line){log(name,draft[name],value,line);draft[name]=value;}},
      frame(){throw new Error("请在事件之外绘制画面");},
      call(){throw new Error("应用事件不能执行结构操作");},
      write(intent){
        if(event!=="press"&&(!control||control.kind!=="button"))throw new Error("只有按钮事件可以保存");
        const target=c.aliases?.[intent.alias];
        if(!target||target.lost||!available(target.id))throw new Error("保存目标不可用 · "+intent.alias);
        saveLines.push(atLine);
      }
    });
    checkState(draft);
    // A derived property can fail even after every assignment succeeded.
    // Validate the entire candidate before publishing state, input or diagnostics.
    render(next,draft,time,playing);
    const receipt=eventReceipt();
    state=Object.freeze(draft);inputs=nextInputs;context=next;
    if(!redacted)trace=remember(trace,diagnostic(receipt));
    return receipt;

    function eventInputs():InputValues{
      if(control&&control.kind!=="button"){
        validate(event,value);
        const nextInputs=Object.freeze({...inputs,[event]:value});
        checkState(nextInputs);
        speedOf(nextInputs);
        return nextInputs;
      }
      if(value!=="")throw new Error("按钮事件不接受输入值");
      return resetting?empty:inputs;
    }
    function eventReceipt():AppEvent{
      const changes:StateChange[]=[];
      for(const [name,line] of lines)if(state[name]!==draft[name])
        changes.push(Object.freeze({name,from:state[name],to:draft[name],line}));
      return Object.freeze({
        event,time,changes:Object.freeze(changes),writes:Object.freeze(writes.map(w=>Object.freeze(w))),
        ...(control&&control.kind!=="button"&&!redacted&&{input:Object.freeze({from:runtimeText(old),to:runtimeText(value)})}),
        ...((assignments.length!==changes.length||assignments.some((step,i)=>step.line!==changes[i].line))&&
            {assignments:Object.freeze(assignments)}),
        ...(saveLines.length&&{saveLines:Object.freeze(saveLines)}),
        ...(truncated?{truncated:true as const}:{})
      });
    }
  }
  /** Re-link a previously active app after a document revision. No handler is replayed. */
  function restore(saved:AppState,history:readonly AppEvent[]=[],values:InputValues=empty){
    if(Object.keys(saved).length!==Object.keys(initial).length||Object.keys(saved).some(key=>!Object.hasOwn(initial,key)))
      throw new Error("状态定义已改变");
    checkState(saved);checkState(values);speedOf(values);
    for(const [name,value] of Object.entries(values))validate(name,value);
    const next=project(values);
    state=Object.freeze({...saved});inputs=Object.freeze({...values});context=next;
    trace=redacted?Object.freeze([]):Object.freeze(history.slice(-20));
  }
  return {duration,seek,reset,rate,loop,sample,dispatch,restore,events,app:!!app,redacted,
    get speed(){return speedOf(inputs);},get repeat(){return !!loop&&valueOf(inputs,loop)==="true";},
    get state(){return state;},get trace(){return trace;},get inputs(){return inputs;}};
}

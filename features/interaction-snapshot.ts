import {isId,type BoardDocument} from "../core/document.ts";
import {createHistory,dispatch,type Transaction} from "../core/history.ts";
import {appSnapshotSchema} from "../platform/canvas-tools.ts";
import {validateToolInput} from "../platform/canvas-tool-input.ts";
import {CommandError} from "./command-error.ts";
import {lookup} from "./interaction-edits.ts";
import {enabled} from "./interaction-values.ts";
import {privateInput,privateRuntime} from "./interaction-runtime.ts";
import {checkProgram} from "./interaction-ai.ts";
import {replayFrames} from "./interaction-replay.ts";
import {prepareTimeline,timelineScript,type AnimationFrame} from "./interaction-animation.ts";
import {isComponent} from "./components.ts";
import type {Program} from "../core/automation.ts";
import {editable,executeJS,owns,scriptInput,type Access} from "./automation-runtime.ts";
export {initJSEngine} from "./js-engine.ts";

type TimedEvent={event:string;time?:number;value?:string};
export type SampleOptions={hidden?:ReadonlySet<string>;available?:(id:string)=>boolean};
export type SheetWorld={x:number;y:number;width:number;height:number};
function fail(path:string,message:string,code="INVALID"):never{
  const error=new CommandError(code,path+" · "+message);
  error.path="arguments."+path;
  throw error;
}

/** Only the explicitly requested frame runs. Read persisted values from the
 * original board for every tile, never start a clock or replay an event. */
function jsFrames(doc:BoardDocument,owner:string,program:Program,times:number[],playing:boolean,available:Access){
  const access=(id:string)=>available(id)&&!privateInput(doc.objects[id]);
  try{editable(doc,owner,access);}
  catch{return fail("owner","程序或其成员不可用、已锁定或包含敏感输入","CONFLICT");}
  const input=scriptInput(doc,program,access);
  return times.map((time,i):AnimationFrame=>{
    try{
      const result=executeJS(doc,owner,program,access,{type:"frame",time,playing},{},input);
      if(result.data.size||result.clock||Object.keys(result.bindings).length)
        throw Error("截图时只能变更临时画面，请把数据、绑定和播放操作放到其他事件");
      return {objects:result.fields,hidden:result.hidden,values:new Map(),displays:new Map(),disabled:new Set()};
    }catch(error){
      return fail("times["+i+"]",time+" 秒 · "+(error as Error).message);
    }
  });
}

function sampleJobs(times:number[],events:TimedEvent[],duration:number,playing:boolean){
  const latest=Math.max(...times);
  const jobs=times.map((time,index)=>{
    if(time>duration)fail("times["+index+"]","采样时间 "+time+" 秒超出 0 至 "+duration+" 秒的范围");
    return {time,index,event:false,data:{time,playing} as Record<string,unknown>};
  });
  for(const [index,step] of events.entries()){
    const time=step.time??0;
    if(time>latest)fail("events["+index+"].time","事件不能晚于最后的采样时间 "+latest+" 秒");
    jobs.push({time,index,event:true,data:{...step,time,playing}});
  }
  return jobs.sort((a,b)=>a.time-b.time||Number(b.event)-Number(a.event)||a.index-b.index);
}

/** Sample in chronological order on an isolated player. Restore the caller's
 * order in the result. At a shared timestamp, events precede all samples. */
export function sampleAppSheet(doc:BoardDocument,args:Record<string,unknown>,options:SampleOptions={}){
  validateToolInput(appSnapshotSchema,args);
  const owner=args.owner as string,times=args.times as number[],events=(args.events??[]) as TimedEvent[];
  if(doc.order.length*times.length>120000)fail("times","画板对象与采样数量过多，请减少采样点","TOO_LARGE");
  if(!isId(owner)||!owns(doc,owner))return fail("owner","找不到应用或程序对象","NOT_FOUND");
  if(args.columns!==undefined&&(args.columns as number)>times.length)return fail("columns","列数不能超过画面数");
  const locked=new Set(doc.layerLocks?.ids);
  const permitted=(id:string)=>!options.hidden?.has(id)&&!locked.has(id)&&(options.available?.(id)??true);
  const js=doc.automation?.nodes?.[owner]?.program;
  if(js){
    if(events.length)return fail("events","JS/TS 截图仅读取独立动画帧，不回放事件");
    const playing=(args.playing??true) as boolean;
    const samples=jsFrames(doc,owner,js,times,playing,id=>owns(doc,id)&&permitted(id));
    applyVisibility(doc,samples);
    // No press event means there is no running clock. The progress indicator
    // spans the requested window, independent of any active editor timeline.
    return {owner,times,duration:Math.max(...times),playing,samples,plannedWrites:0};
  }
  const available=(id:string)=>Object.hasOwn(doc.objects,id)&&permitted(id);
  if(!available(owner))return fail("owner","主按钮已隐藏或锁定","CONFLICT");
  const button=doc.objects[owner];
  if(!isComponent(button)||!timelineScript(button.interaction))return fail("owner","请选择 app、instance 或 timeline 主按钮");
  const c=button.interaction;
  const get=lookup(doc);
  const {program}=checkProgram(c,get,available);
  if(privateRuntime(c,get,program))fail("owner","含敏感输入的应用不能生成预演图片","CONFLICT");
  for(const {alias} of program.reads){
    if(alias==="event"||alias==="param")continue;
    const ref=c.aliases?.[alias];
    if(!ref||ref.lost||!available(ref.id))fail("owner","应用输入不可用 · "+alias,"CONFLICT");
  }
  const player=prepareTimeline(doc,c,program,available);
  const {duration}=player,playing=(args.playing??duration>0) as boolean;
  if(!duration&&playing)return fail("playing","无时钟的应用不能播放");
  if(!player.app&&events.length)return fail("events","普通时间轴仅允许指定采样时间");
  const jobs=sampleJobs(times,events,duration,playing);
  const samples:AnimationFrame[]=new Array(times.length);
  let history:ReturnType<typeof createHistory>|undefined;
  const validate=(tx:Transaction)=>dispatch(history??=createHistory(doc),tx).changeSet;
  let plannedWrites=0;
  try{
    const result=replayFrames(doc,c,player,{checksOnly:true,steps:jobs.map(job=>job.data)},available,validate,(i,shot)=>{
      const current=jobs[i];
      if(!current.event)samples[current.index]=shot;
    });
    plannedWrites=result.plannedWrites??0;
  }catch(error){
    const message=(error as Error).message;
    const match=/^steps\[(\d+)\] · (.*)$/s.exec(message);
    if(!match)throw error;
    const job=jobs[Number(match[1])];
    fail((job.event?"events":"times")+"["+job.index+"]",job.time+" 秒 · "+match[2]);
  }
  applyVisibility(doc,samples);
  return {owner,times,duration,playing,samples,plannedWrites};
}

function applyVisibility(doc:BoardDocument,samples:AnimationFrame[]){
  const get=lookup(doc);
  // The workbench hides conditional controls in a separate visibility mask.
  // Build it from the sampled inputs, independent of the live editor.
  const gated=doc.order.filter(id=>doc.objects[id]?.interaction?.settings?.hide&&isComponent(doc.objects[id]));
  // An overview can include unrelated inputs. Keep their original geometry
  // but never hand their values to the renderer or to formatted displays.
  const masked=doc.order.filter(id=>privateInput(doc.objects[id]));
  for(const {objects,hidden} of samples){
    const projected=(id:string)=>objects.get(id)??get(id);
    for(const id of gated)if(!enabled(projected,id,projected(id)!.interaction!))hidden.add(id);
    for(const id of masked){
      const target=projected(id)!;
      objects.set(id,{...target,interaction:{version:2,kind:"text",value:"••••"}});
    }
  }
}

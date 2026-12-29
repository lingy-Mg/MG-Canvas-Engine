import {isId,isRecord,type BoardDocument,type BoardObject} from "../core/document.ts";
import type {Transaction} from "../core/history.ts";
import type {Interaction} from "../core/interactions.ts";
import type {prepareTimeline} from "./interaction-animation.ts";
import type {Scalar} from "./interaction-script.ts";
import {parameterLabel} from "./interaction-values.ts";
import {runtimeCommit} from "./runtime-commit.ts";

type Player=ReturnType<typeof prepareTimeline>;
type Frame=ReturnType<Player["sample"]>;
type Fields=Record<string,Scalar>;
const number=(v:number)=>Number(v.toFixed(6));
const fail=(message:string):never=>{throw new Error(message);};

function row(value:unknown,fields:string[],name:string){
  if(!isRecord(value))return fail(name+" 需要对象");
  for(const key of Object.keys(value))if(!fields.includes(key))fail(name+" 未知字段 "+key);
  return value;
}

function inspect(item:BoardObject,shot:Frame,player:Player):Fields{
  const {id}=item,o=shot.objects.get(id)??item;
  const result:Fields={visible:!shot.hidden.has(id)};
  if("at" in o){result.x=number(o.at.x);result.y=number(o.at.y);}
  if("width" in o){result.width=number(o.width);result.height=number(o.height);}
  if("rotation" in o)result.rotation=number(o.rotation*180/Math.PI);
  if(o.kind==="text"){result.text=o.text;if(o.color)result.fill=o.color;}
  if(o.kind==="shape")result.text=parameterLabel(o.label,o.interaction);
  if((o.kind==="shape"||o.kind==="path")&&o.fill)result.fill=o.fill;
  if(o.interaction){
    const alias=player.events.get(id);
    result.disabled=!!o.interaction.disabled||shot.disabled.has(id);
    result.value=shot.values.has(id)?number(shot.values.get(id)!):shot.displays.get(id)??
      (alias?player.inputs[alias]:undefined)??o.interaction.value??"";
  }
  return result;
}

function assertFields(actual:Readonly<Fields>,expected:unknown,name:string){
  if(!isRecord(expected)||!Object.keys(expected).length)return fail(name+" 至少指定一个字段");
  for(const [key,value] of Object.entries(expected)){
    const field=name+"."+key;
    if(!Object.hasOwn(actual,key))fail("缺少字段 "+field);
    const got=actual[key];
    if(typeof value==="number"&&typeof got==="number"&&Math.abs(got-value)<1e-6)continue;
    if(got!==value)fail(field+" 预期 "+JSON.stringify(value).slice(0,120)+"，实际 "+JSON.stringify(got).slice(0,120));
  }
}

/** Replay in a fresh per-operation instance. Validate save intents on the private draft
 * without forwarding them to the editor or feeding them into later event inputs. */
export function replayFrames(doc:BoardDocument,c:Interaction,player:Player,op:Record<string,unknown>,
                             available:(id:string)=>boolean,validate:(tx:Transaction)=>unknown,
                             onSample?:(index:number,frame:Frame)=>void){
  if(op.checksOnly!==undefined&&typeof op.checksOnly!=="boolean")return fail("checksOnly 必须为布尔值");
  if(op.checksOnly&&(op.steps===undefined||op.watch!==undefined))
    return fail("checksOnly 需要显式 steps，且不能与 watch 同时使用");
  const watch=op.watch??[];
  if(!Array.isArray(watch)||op.watch!==undefined&&!watch.length||watch.length>8||new Set(watch).size!==watch.length)
    return fail("watch 需要 1 至 8 个不同的对象 ID 或脚本别名");
  const target=(key:unknown)=>{
    if(typeof key!=="string")return fail("观察目标需要对象 ID 或脚本别名");
    const explicit=key.startsWith("@"),name=explicit?key.slice(1):key;
    if(!isId(name))return fail("无效的对象 ID 或脚本别名 · "+key.slice(0,128));
    // @name explicitly refers to this instance's local binding, even when
    // another instance owns a real object with the same name.
    const byId=!explicit&&Object.hasOwn(doc.objects,name),ref=c.aliases?.[name];
    if(!byId&&ref&&(ref.lost||ref.topicId!==undefined||ref.row!==undefined))
      return fail("观察别名必须指向有效的完整对象，不能使用主题或单元格 · "+key);
    const id=byId?name:ref?.id;
    if(!id||!Object.hasOwn(doc.objects,id)||!available(id))return fail("对象 ID 或脚本别名不存在、锁定或隐藏 · "+key);
    return doc.objects[id];
  };
  const eventName=(key:unknown)=>{
    if(!player.app||typeof key!=="string")return fail("event 需要 app 脚本及合法的事件名或组件 ID");
    if(key==="press"||key==="reset")return key;
    if(key.startsWith("@")){
      const alias=key.slice(1),item=target(key);
      if(item.id===player.reset)return "reset";
      if(player.events.get(item.id)!==alias)return fail("未订阅该组件别名 · "+key);
      return alias;
    }
    if(!isId(key))return fail("无效的事件名或组件 ID");
    if(player.reset&&(key===player.reset||!Object.hasOwn(doc.objects,key)&&c.aliases?.[key]?.id===player.reset))return "reset";
    return player.events.get(key)??key;
  };
  const items=watch.map(key=>({key,item:target(key)}));
  const steps=op.steps===undefined?(player.duration?[{time:0},{time:player.duration/2},{time:player.duration}]:[{time:0}]):op.steps;
  if(!Array.isArray(steps)||!steps.length||steps.length>32)return fail("steps 需要 1 至 32 个步骤");
  let time=0,plannedWrites=0;
  function checkExpect(expect:unknown,count:number,observed:Record<string,Fields>,shot:Frame){
    const test=row(expect,["state","objects","plannedWrites"],"expect");
    if(!Object.keys(test).length)fail("expect 不能为空");
    if(test.state!==undefined)assertFields(player.state,test.state,"state");
    if(test.plannedWrites!==undefined)assertFields({plannedWrites:count},{plannedWrites:test.plannedWrites},"expect");
    if(test.objects!==undefined){
      if(!isRecord(test.objects)||!Object.keys(test.objects).length||Object.keys(test.objects).length>8)
        return fail("expect.objects 需要 1 至 8 个对象 ID 或脚本别名");
      for(const [id,expected] of Object.entries(test.objects)){
        const item=target(id);
        assertFields(observed[id]??inspect(item,shot,player),expected,"objects."+id);
      }
    }
  }
  const frames=steps.map((raw,index)=>{
    try{
      const step=row(raw,["time","event","value","playing","expect"],"步骤");
      const {event,value}=step;
      if(step.time!==undefined){
        if(typeof step.time!=="number"||!Number.isFinite(step.time)||step.time<0||step.time>player.duration)
          return fail("time 必须在 0 至 "+player.duration+" 秒内");
        time=step.time;
      }
      const requested=step.playing===undefined?player.duration>0:step.playing;
      if(typeof requested!=="boolean"||requested&&!player.duration)return fail("playing 必须是布尔值，且无时钟应用不能播放");
      let playing=requested;
      if(value!==undefined&&(event===undefined||typeof value!=="string"||value.length>12000))return fail("value 需要事件和不超过 12000 字符的字符串");
      let count=0,trace:Record<string,unknown>|undefined;
      if(event!==undefined){
        const name=eventName(event);
        if(name==="reset"){time=0;playing=false;}
        // The workbench receives a press before it starts the clock.
        const result=player.dispatch(name,value as string|undefined,time,name==="press"?false:playing);
        count=result.writes.length;
        if(count){
          const tx=runtimeCommit(doc,c,result.writes,available);
          if(tx)validate(tx);
          plannedWrites+=count;
        }
        if(!op.checksOnly)trace={event:result.event,changed:result.changes.map(r=>r.name)};
      }
      const shot=player.sample(time,playing);
      onSample?.(index,shot);
      const observed=Object.fromEntries(items.map(({key,item})=>[key,inspect(item,shot,player)]));
      if(step.expect!==undefined)checkExpect(step.expect,count,observed,shot);
      if(op.checksOnly)return;
      return {time,objects:shot.objects.size,hidden:shot.hidden.size,
        values:Object.fromEntries([...shot.values].map(([id,n])=>[id,number(n)])),
        ...(player.app?{state:{...player.state},plannedWrites:count,...trace}:{}),
        ...(items.length?{watch:observed}:{})};
    }catch(error){
      return fail("steps["+index+"] · "+(error as Error).message);
    }
  });
  if(op.checksOnly)return {checkedSteps:steps.length,plannedWrites};
  return {frames,...(player.app?{plannedWrites}:{})};
}

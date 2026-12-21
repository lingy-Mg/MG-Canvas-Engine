import type {Component} from "../features/components.ts";
import type {ComponentPlayback} from "./component-playback.ts";
import type {History} from "./runtime-history.ts";
import {btn,choose,el,input,names,row} from "./interaction-ui.ts";

type Entry=History[number];
type Position={line:number;sourceId?:string;library?:string};

function format(value:unknown){
  if(value===null)return "空值";
  if(value==="")return "空文本";
  if(typeof value==="boolean")return value?"是":"否";
  const text=String(value);
  return text.length<=80?text:text.slice(0,79)+"…";
}
function stamp(entry:Entry,timed:boolean){
  const time=new Date(entry.at).toTimeString().slice(0,8);
  return timed?entry.time.toFixed(2)+" s":time;
}
function destination(t:Entry["saved"][number]){
  const field=names[t.field as keyof typeof names]??t.field;
  const place=t.row!==undefined&&t.col!==undefined?" · 第 "+(t.row+1)+" 行 "+(t.col+1)+" 列":
    t.topicId?" · 主题 "+t.topicId:"";
  return t.alias+place+" · "+field;
}

/** Read-only historical snapshots never call dispatch, alter the active time,
 * or repeat writes. Clock buttons call a separate pure sampler. */
export function runtimeInspector(item:Component,runtime:ComponentPlayback,goToLine:(line:number,sourceId?:string,library?:string)=>void,graphics:HTMLElement){
  const {id,interaction:c}=item;
  const root=el("details","","mc-runtime"),header=el("summary","运行状态");
  const badge=el("span"),error=el("p","","mc-runtime-error"),state=el("dl"),events=el("ol");
  const reset=btn("复位",()=>live(()=>runtime.reset(id))),stop=btn("结束",()=>live(()=>runtime.finish(id)));
  const play=btn("运行",()=>live(()=>void runtime.play(id,c,false).catch(err=>{error.textContent=String(err);})));
  const prev=btn("上一帧",()=>step(-1)),next=btn("下一帧",()=>step(1));
  const seconds=input("","number");
  seconds.min="0";seconds.step="any";seconds.setAttribute("aria-label","定位到秒");
  seconds.title="输入秒数后按回车。定位只更新画面，不会再次执行按钮操作。";
  const clock=row(prev,seconds,el("span","秒"),next);
  clock.classList.add("mc-runtime-clock");
  seconds.onchange=()=>{
    const at=seconds.valueAsNumber;
    if(Number.isFinite(at))live(()=>runtime.seek(id,at));
    seconds.value=runtime.info(id).time.toFixed(3);
  };
  seconds.onkeydown=ev=>{
    if(ev.isComposing)return;
    if(ev.key==="Enter"){ev.preventDefault();seconds.blur();}
    if(ev.key==="Escape"){ev.stopPropagation();seconds.value=runtime.info(id).time.toFixed(3);seconds.blur();}
  };
  const past=el("span"),back=btn("回到当前",()=>live(()=>{}));
  const snapshot=row(past,back);
  snapshot.classList.add("mc-runtime-past");
  const note=el("p");
  const filter=input("","search","按控件或变量筛选"),category=choose({all:"全部事件",error:"仅失败",save:"有保存"});
  filter.setAttribute("aria-label","筛选事件");
  category.setAttribute("aria-label","事件类型");
  const tools=row(filter,category),empty=el("p","没有符合条件的记录");
  tools.classList.add("mc-runtime-filter");
  header.append(badge);
  graphics.classList.add("mc-runtime-graphics");
  root.append(header,error,row(play,reset,stop),graphics,clock,snapshot,state,tools,events,empty,note);
  let prior:unknown,previous:History|undefined,selected:Entry|undefined;
  function live(action:()=>void){
    selected=undefined;
    previous=undefined;action();refresh();
  }
  function step(direction:number){
    live(()=>runtime.seek(id,runtime.info(id).time+direction/30));
  }
  function detail(text:string,position?:Position){
    const line=el("small");
    if(position?.line){
      const jump=btn((position.library?position.library+" · ":"")+"第 "+position.line+" 行",
        ()=>goToLine(position.line,position.sourceId,position.library));
      jump.title=position.library?"查看代码库 "+position.library:position.sourceId?"查看来源脚本 "+position.sourceId:"查看对应的脚本";
      line.append(jump," · ");
    }
    line.append(text);
    return line;
  }
  function showEvents(){
    const query=filter.value.trim().toLowerCase();
    const timed=!!runtime.info(id).track?.duration;
    const visible=previous?.filter(r=>{
      if(category.value==="error"&&!r.failure||category.value==="save"&&!r.saved.length)return false;
      return !query||[r.source,r.sourceId,r.event,r.failure?.message,...r.changed,
        ...r.saved.map(t=>t.alias+" "+t.id)].join(" ").toLowerCase().includes(query);
    }).reverse()??[];
    const entries=visible.map(r=>{
      const li=el("li"),event=r.event==="press"?"主按钮":r.event==="reset"?"复位":r.event==="seek"?"时间轴":r.event;
      const title=r.source===event?r.source:r.source+" · "+event;
      const view=btn("",()=>{
        selected=selected===r?undefined:r;refresh();
        for(const node of events.querySelectorAll("li>button"))node.setAttribute("aria-pressed",String(node===view&&selected===r));
      },"mc-runtime-event");
      view.append(el("span",title),el("time",stamp(r,timed)));
      view.title="查看此刻的状态 · "+r.sourceId+" · "+stamp(r,false);
      view.setAttribute("aria-pressed",String(selected===r));
      li.append(view);
      if(r.failure){
        li.className="mc-runtime-failed";
        const why=r.failure.jump?r.failure.message.replace(/^(?:来源 \S+ · )?第 \d+ 行 · /,""):r.failure.message;
        li.append(detail(why,r.failure.jump));
      }
      if(r.input)li.append(detail("输入  "+format(r.input.from)+" → "+format(r.input.to)));
      for(const change of r.changes)li.append(detail(change.name+"  "+format(change.from)+" → "+format(change.to),change));
      for(const target of r.saved){
        const line=detail("保存到 "+destination(target),target.jump);
        line.title=target.id;li.append(line);
      }
      if(r.truncated)li.append(detail("仅显示部分变更"));
      return li;
    });
    events.replaceChildren(...entries);
    empty.hidden=!previous?.length||!!entries.length;
  }
  filter.oninput=category.onchange=showEvents;
  function refresh(){
    const {track,time,playing,error:message,history}=runtime.info(id);
    const label=message?"执行失败":!track?"未运行":track.duration?
      (playing?"播放 ":"暂停 ")+time.toFixed(1)+" s":"运行中";
    if(badge.textContent!==label)badge.textContent=label;
    if(!root.open)return;
    if(error.textContent!==(message??""))error.textContent=message??"";
    const action=!track?.duration?"运行":playing?"暂停":time>=track.duration?"重播":time?"继续":"播放";
    if(play.textContent!==action)play.textContent=action;
    stop.disabled=!track&&!message;reset.disabled=!track;
    clock.hidden=!track?.duration;
    if(track?.duration){
      const t=time.toFixed(3);
      if(document.activeElement!==seconds&&seconds.value!==t)seconds.value=t;
      prev.disabled=time<=0;next.disabled=time>=track.duration;
    }
    if(selected&&!history?.includes(selected))selected=undefined;
    snapshot.hidden=!selected;
    if(selected){
      const when="历史状态 · "+stamp(selected,!!track?.duration);
      if(past.textContent!==when)past.textContent=when;
    }
    const values=track?.redacted?undefined:selected?.state??track?.state;
    if(prior!==values){
      prior=values;
      state.replaceChildren(...Object.entries(values??{}).map(([key,value])=>{
        const cell=el("dd",format(value));cell.title=String(value);
        const line=el("div");line.append(el("dt",key),cell);return line;
      }));
    }
    if(previous!==history){
      previous=history;showEvents();
    }
    tools.hidden=!history?.length;empty.hidden=!history?.length||!!events.childElementCount;
    const help=track?.redacted?"含敏感输入，已隐藏状态与事件详情。":selected?
      "正在查看历史状态。画板仍显示当前画面，查看记录不会再次保存。":
      history?.length?"点击事件可查看当时的状态，点击行号可定位脚本。最多保留 20 条。":
      "运行值仅在本次打开时保留。按钮显式保存的内容可撤销。";
    if(note.textContent!==help)note.textContent=help;
  }
  root.ontoggle=refresh;
  refresh();
  return {root,refresh};
}

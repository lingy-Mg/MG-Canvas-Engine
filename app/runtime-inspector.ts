import type {Component} from "../features/components.ts";
import type {ComponentPlayback} from "./component-playback.ts";
import {btn,el,row} from "./interaction-ui.ts";

function format(value:unknown){
  if(value===null)return "空值";
  if(value==="")return "空文本";
  if(typeof value==="boolean")return value?"是":"否";
  const text=String(value);
  return text.length<=80?text:text.slice(0,79)+"…";
}

/** The inspector observes the current primary button only. No timer and no script execution on open. */
export function runtimeInspector(item:Component,runtime:ComponentPlayback,goToLine:(line:number)=>void){
  const {id,interaction:c}=item;
  const root=el("details","","mc-runtime"),header=el("summary","运行状态");
  const badge=el("span"),error=el("p","","mc-runtime-error"),state=el("dl"),events=el("ol");
  const reset=btn("复位",()=>runtime.reset(id)),stop=btn("结束",()=>runtime.finish(id));
  const play=btn("运行",()=>void runtime.play(id,c,false).catch(err=>{error.textContent=String(err);}));
  const note=el("p","运行值仅在本次打开时保留。按钮显式保存的内容可撤销。");
  const log=el("strong","最近事件");
  header.append(badge);
  root.append(header,error,row(play,reset,stop),state,log,events,note);
  let prior:unknown,previous:unknown;
  function refresh(){
    const {track,time,playing,error:message}=runtime.info(id);
    const label=message?"执行失败":!track?"未运行":track.duration?
      (playing?"播放 ":"暂停 ")+time.toFixed(1)+" s":"运行中";
    if(badge.textContent!==label)badge.textContent=label;
    if(!root.open)return;
    if(error.textContent!==(message??""))error.textContent=message??"";
    const action=!track?.duration?"运行":playing?"暂停":time>=track.duration?"重播":time?"继续":"播放";
    if(play.textContent!==action)play.textContent=action;
    stop.disabled=!track&&!message;reset.disabled=!track;
    if(prior!==track?.state){
      prior=track?.state;
      state.replaceChildren(...Object.entries(track?.state??{}).flatMap(([key,value])=>{
        const cell=el("dd",format(value));cell.title=String(value);
        return [el("dt",key),cell];
      }));
    }
    if(previous!==track?.trace){
      previous=track?.trace;
      events.replaceChildren(...(track?.trace.slice(-8).reverse().map(record=>{
        const heading=record.event==="press"?"主按钮":record.event==="reset"?"复位":record.event;
        const line=el("li",heading+(track.duration?" · "+record.time.toFixed(1)+" s":""));
        for(const change of record.changes){
          const jump=btn("第 "+change.line+" 行",()=>goToLine(change.line));
          jump.title="查看修改 "+change.name+" 的脚本";
          const detail=el("small");
          detail.append(jump," · "+change.name+"  "+format(change.from)+" → "+format(change.to));
          line.append(detail);
        }
        if(record.writes.length)line.append(el("small","请求保存 "+record.writes.length+" 个值"));
        return line;
      })??[]));
    }
    log.hidden=!events.childElementCount;
  }
  root.ontoggle=refresh;
  refresh();
  return {root,refresh};
}

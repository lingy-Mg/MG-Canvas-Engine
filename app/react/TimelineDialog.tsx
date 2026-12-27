import {language,tr} from "../i18n.ts";
import {useRef,useState} from "react";
import {calendarDay,MAX_CALENDAR_DATE,MIN_CALENDAR_DATE,offsetCalendarDate,validDateRange} from "../../core/calendar-date.ts";
import type {Id,Topic} from "../../core/document.ts";
import {durationDays,scheduleEnd} from "../../features/mindmap-schedule.ts";
import type {ScheduledAddition,ScheduleRow,TopicDates} from "../../features/mindmap-schedule.ts";
import {MAX_TOPIC_LENGTH} from "../../features/plain-text.ts";
import {Control,useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";
import {ScheduleEditor} from "./ScheduleEditor.tsx";

type PointView=TopicDates&{kind:"edit"|"add";topicId:Id;peers:readonly Topic[];title:string;close:()=>void;
  save:(id:Id,date:string|undefined,endDate:string|undefined,title:string)=>boolean};
export type ScheduleView={kind:"schedule";title:string;rows:readonly ScheduleRow[];close:()=>void;
  locate:(id:Id)=>boolean;save:(changes:ReadonlyMap<Id,TopicDates>,additions:readonly ScheduledAddition[])=>boolean};
export type TimelineView=PointView|ScheduleView;

function todayLocal(){
  const now=new Date();
  return new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
}

export function TimelineDialog(){
  const ui=useWorkspace(),view=useView(ui.timeline);
  const status=(caption:string)=>ui.patch("mind-timeline-status",{caption});
  return <dialog id="mind-timeline-dialog" className={"workspace-dialog timeline-dialog"+(view?.kind==="schedule"?" schedule-dialog":"")}
    aria-labelledby="mind-timeline-title">
    {view&&(view.kind==="schedule"?<ScheduleEditor view={view} today={todayLocal()} status={status}/>:
      <TimePoint view={view} today={todayLocal()} status={status}/>)}
  </dialog>;
}

function TimePoint({view,today,status}:{view:PointView;today:string;status:(message:string)=>void}){
  const add=view.kind==="add",startRef=useRef<HTMLInputElement>(null),endRef=useRef<HTMLInputElement>(null);
  const daysRef=useRef<HTMLInputElement>(null),[days,setDays]=useState<string>();
  const [start,setStart]=useState(view.date??""),[end,setEnd]=useState(view.endDate??""),[title,setTitle]=useState("");
  const [invalid,setInvalid]=useState(""),[range,setRange]=useState(!!view.endDate);
  const [selected,setSelected]=useState(view.topicId);
  const original=selected===view.topicId?view:view.peers.find(topic=>topic.id===selected)!;
  const date=start.trim(),finish=days===undefined?end:scheduleEnd(date,Number(days))??"";
  const endDate=range?finish.trim():undefined,duration=durationDays({date,endDate});
  const dirty=date!==(original.date??"")||endDate!==original.endDate||title!=="";
  function update(value:string,until=false){
    if(until){setDays(undefined);setEnd(value);}else setStart(value);
    status("");setInvalid("");
  }
  function setDuration(value:string){
    setDays(value);setInvalid("");status("");
  }
  function setMode(span:boolean){
    if(span&&!end&&days===undefined)update(scheduleEnd(date||today,7)??date,true);
    if(span&&!start)update(today);
    setRange(span);setInvalid("");status("");
  }
  function save(clear=false){
    if(!clear){
      if(calendarDay(date)===undefined){
        status(tr("请输入有效日期，格式为 YYYY-MM-DD。"));setInvalid("start");startRef.current?.focus();return;
      }
      if(range&&days!==undefined&&!finish){
        status(Number.isSafeInteger(Number(days))&&Number(days)>0?tr("日期超出范围"):tr("工期至少为 1 天，请填写整数。"));
        setInvalid("days");daysRef.current?.focus();return;
      }
      if(!validDateRange(date,endDate)){
        status(tr("请填写有效的结束日期，不能早于开始日期。"));setInvalid("end");endRef.current?.focus();return;
      }
    }
    if(!view.save(selected,clear?undefined:date,clear?undefined:endDate,title))status(tr("主题当前无法编辑，请关闭后重试。"));
  }
  function field(until:boolean){
    const label=until?tr("结束日期"):range?tr("开始日期"):tr("日期"),value=until?finish:start;
    const id=until?"mind-timeline-end":"mind-timeline-date";
    return <div className="timeline-field">
      <label htmlFor={id}>{label}</label>
      <div className="timeline-date-input">
        <input id={id} type="text" value={value} onChange={e=>update(e.target.value,until)} placeholder="YYYY-MM-DD"
          ref={until?endRef:startRef} autoComplete="off" spellCheck={false} aria-invalid={invalid===(until?"end":"start")}
          aria-describedby="mind-timeline-status"/>
        <label className="timeline-picker" title={tr("选择")+label}><HeaderGlyph name="calendar"/>
          <input type="date" aria-label={tr("选择")+label} min={until&&calendarDay(date)!==undefined?date:MIN_CALENDAR_DATE}
            max={MAX_CALENDAR_DATE} value={calendarDay(value)===undefined?"":value} tabIndex={-1}
            onChange={e=>update(e.target.value,until)}/>
        </label>
      </div>
    </div>;
  }
  return <form id="mind-timeline-form" data-dirty={dirty} noValidate onSubmit={e=>{e.preventDefault();save();}}>
    <div className="workspace-dialog-heading"><h2 id="mind-timeline-title">{add?tr("新增时间点"):tr("编辑日期")}</h2>
      {duration&&<span className="timeline-duration">{duration}{tr(" 天")}</span>}
    </div>
    {!add&&(view.peers.length>1?<label className="timeline-field" id="mind-timeline-current">
      <span>{tr("同日主题（")}{view.peers.length}）</span>
      <select value={selected} disabled={dirty} onChange={e=>{
        const item=view.peers.find(topic=>topic.id===e.target.value)!;
        setSelected(item.id);update(item.endDate??"",true);setRange(!!item.endDate);
      }}>{view.peers.map((item,i)=><option key={item.id} value={item.id}>{i+1}. {item.text||tr("未命名主题")}</option>)}</select>
    </label>:<p id="mind-timeline-current" dir="auto">{view.title||tr("未命名主题")}</p>)}
    <div className="timeline-modes" role="group" aria-label={tr("排期类型")}>
      <button type="button" aria-pressed={!range} onClick={()=>setMode(false)}>{tr("里程碑")}</button>
      <button type="button" aria-pressed={range} onClick={()=>setMode(true)}>{tr("时间段")}</button>
    </div>
    <div className="timeline-dates">{field(false)}{range&&field(true)}</div>
    {add&&<label className="timeline-field" id="mind-timeline-name"><span>{language()==="en"?"Topic":"主题"}</span>
      <input id="mind-timeline-text" value={title} onChange={e=>setTitle(e.target.value)} type="text"
        placeholder={tr("新主题")} autoComplete="off" maxLength={MAX_TOPIC_LENGTH}/></label>}
    <div className="timeline-quick" role="group" aria-label={range?tr("设置工期"):tr("快速选择日期")}>
      {range?<>{[1,3,7,14,30].map(n=><button type="button" key={n} aria-pressed={duration===n}
        disabled={!scheduleEnd(date,n)} onClick={()=>setDuration(String(n))}>{n}{tr(" 天")}</button>)}
        <label>{tr("工期 ")}<input type="number" min={1} max={durationDays({date,endDate:MAX_CALENDAR_DATE})}
          aria-label={tr("工期天数")} ref={daysRef} aria-invalid={invalid==="days"} aria-describedby="mind-timeline-status"
          value={days??duration??""} onChange={e=>setDuration(e.target.value)}/>{tr(" 天")}</label></>:
        [tr("今天"),tr("明天"),tr("一周后")].map((label,i)=><button type="button" key={label}
          onClick={()=>update(offsetCalendarDate(today,[0,1,7][i])!)}>{label}</button>)}
    </div>
    <Control id="mind-timeline-status" className="timeline-error" role="status"/>
    <div className="workspace-dialog-actions">
      {!add&&view.date&&<button id="mind-timeline-clear" className="button" type="button" onClick={()=>save(true)}>{tr("清除日期")}</button>}
      <button id="mind-timeline-cancel" className="button" type="button" onClick={view.close}>{tr("取消")}</button>
      <button className="button primary" type="submit">{tr("确定")}</button>
    </div>
  </form>;
}

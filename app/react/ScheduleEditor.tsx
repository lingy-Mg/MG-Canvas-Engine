import {localized,optionLabel,tr} from "../i18n.ts";
import {useLayoutEffect,useMemo,useRef,useState} from "react";
import type {Id} from "../../core/document.ts";
import {MAX_CALENDAR_DATE,MIN_CALENDAR_DATE,validDateRange} from "../../core/calendar-date.ts";
import {durationDays,parseSchedule,reschedule,scheduleStatus,scheduleOverview,visibleScheduleRows} from "../../features/mindmap-schedule.ts";
import type {ScheduleAction,ScheduleRow,TopicDates} from "../../features/mindmap-schedule.ts";
import {Control} from "./Controls.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";
import type {ScheduleView} from "./TimelineDialog.tsx";

const pageSize=60;
const modes=localized(()=>({
  shift:[tr("整体平移"),tr("负数可提前，跳过未排期主题。")],
  sequence:[tr("按大纲排期"),tr("按大纲先后安排开始日期，保留工期。")],
  chain:[tr("按工期顺排"),tr("按大纲顺序，上一项结束后再排下一项。工期含周末，里程碑占 1 天。")],
  duration:[tr("统一工期"),tr("保留开始日期，跳过未排期主题。工期包含首尾两天。")],
  rollup:[tr("汇总子项排期"),tr("按子项最早开始和最晚结束安排所选父项，跳过没有排期的分支。")],
  milestone:[tr("改为里程碑"),tr("保留开始日期，移除结束日期。")],
  clear:[tr("清除排期"),tr("清除开始和结束日期，保留主题。")],
} as const));
const days=(value:string)=>value.trim()===""?NaN:Number(value);
const missed=()=>tr("当前时间轴已变化，请关闭后重试。");

export function ScheduleEditor({view,today,status}:{view:ScheduleView;today:string;status:(message:string)=>void}){
  const {rows}=view;
  const [query,setQuery]=useState(""),[filter,setFilter]=useState("全部"),[page,setPage]=useState(0);
  const [byDate,setByDate]=useState(false),[selected,setSelected]=useState(new Set<Id>());
  const [draft,setDraft]=useState(new Map<Id,TopicDates>()),[pane,setPane]=useState<"list"|"paste">("list");
  const [action,setAction]=useState<ScheduleAction["kind"]>("shift"),[shift,setShift]=useState("7");
  const [start,setStart]=useState(today),[interval,setInterval]=useState("1"),[paste,setPaste]=useState("");
  const [gap,setGap]=useState("0"),[weekdayStart,setWeekdayStart]=useState(false),[duration,setDuration]=useState("3");
  const preview=useMemo(()=>{
    try{return {entries:parseSchedule(paste)};}
    catch(error){return {error:error instanceof Error?error.message:String(error)};}
  },[paste]);
  const initial=useMemo(()=>scheduleOverview(rows,new Map(),today),[rows,today]);
  const overview=useMemo(()=>draft.size?scheduleOverview(rows,draft,today):initial,[draft,rows,today,initial]);
  const {count,done,overdue,changed,first,last,invalid,inherited,unscheduled}=overview;
  const list=useRef<HTMLDivElement>(null),errorField=useRef<HTMLInputElement>(null);
  // Keep rows in place during typing, even if an edit changes their status or start day.
  const visible=useMemo(()=>visibleScheduleRows(rows,initial.inherited,{query,filter,byDate,today}),
    [rows,filter,query,byDate,today,initial]);
  useLayoutEffect(()=>{if(list.current)list.current.scrollTop=0;},[visible,page]);
  const current=({topic}:ScheduleRow)=>draft.get(topic.id)??topic;
  const all=!!visible.length&&selected.size===visible.length,dirty=!!changed||!!paste.trim();
  function reset(){setPage(0);setSelected(new Set());status("");}
  function update(id:Id,dates:TopicDates){
    setDraft(new Map(draft).set(id,dates));status("");
  }
  function revealError(row:ScheduleRow){
    setPane("list");
    let i=visible.indexOf(row);
    if(i<0){
      setQuery("");setFilter("全部");setByDate(false);setSelected(new Set());i=rows.indexOf(row);
    }
    setPage(Math.floor(i/pageSize));
    status("「"+row.topic.text.slice(0,24)+tr("」结束日期不能早于开始日期。"));
    requestAnimationFrame(()=>{
      errorField.current?.scrollIntoView({block:"center"});
      errorField.current?.focus({preventScroll:true});
    });
  }
  function batch(){
    const command:ScheduleAction=action==="clear"||action==="milestone"||action==="rollup"?{kind:action}:
      action==="chain"?{kind:action,start,days:days(gap),weekdayStart}:
      action==="sequence"?{kind:action,start,days:days(interval)}:
      {kind:action,days:days(action==="shift"?shift:duration)};
    if((action==="shift"||action==="duration"||action==="milestone")&&!rows.some(row=>selected.has(row.topic.id)&&current(row).date)){
      status(tr("所选主题都没有日期，请先按大纲排期。"));return;
    }
    if(command.kind==="duration"&&(!Number.isSafeInteger(command.days)||command.days<1)){
      status(tr("工期至少为 1 天，请填写整数。"));return;
    }
    if(command.kind==="rollup"&&invalid){revealError(invalid);return;}
    const result=reschedule(rows,draft,selected,command);
    if(!result){
      status(command.kind==="rollup"?tr("所选主题下没有已排期的子项。"):tr("无法批量修改。请检查日期和天数，排期需在 0001 至 9999 年内。"));return;
    }
    setDraft(result);status("");
  }
  function save(){
    if(preview.error){setPane("paste");status(preview.error);return;}
    if(invalid){revealError(invalid);return;}
    if(!view.save(draft,preview.entries??[]))status(missed());
  }
  function entry(row:ScheduleRow){
    const {topic,depth,parent,completed}=row,{id}=topic,dates=current(row),{date,endDate}=dates;
    const label=topic.text||tr("未命名主题"),state=scheduleStatus(dates,completed,today),duration=durationDays(dates),follows=inherited.get(id);
    const modified=topic.date!==date||topic.endDate!==endDate;
    return <div className="schedule-row" key={id} data-selected={selected.has(id)} data-changed={modified}>
      <input type="checkbox" aria-label={tr("选择 ")+label} checked={selected.has(id)} onChange={e=>{
        const next=new Set(selected);if(e.target.checked)next.add(id);else next.delete(id);setSelected(next);
      }}/>
      <div className="schedule-title">
        <button type="button" title={dirty?tr("确认修改后可定位主题"):tr("定位到画布中的主题")} disabled={dirty}
          onClick={()=>{if(!view.locate(id))status(missed());}} dir="auto">{label}</button>
        {depth>1&&<small dir="auto">{follows?tr("随父项 · ")+follows:parent||tr("未命名主题")}</small>}
      </div>
      <span className="schedule-state" data-state={state}>{state==="日期有误"?tr("日期有误"):optionLabel(follows&&state==="未排期"?"随父项":state)}</span>
      <input type="date" aria-label={label+tr(" 开始日期")} min={MIN_CALENDAR_DATE} max={MAX_CALENDAR_DATE} value={date??""}
        onChange={e=>{if(!e.target.validity.badInput)update(id,e.target.value?{date:e.target.value,endDate}:{});}}/>
      <input type="date" aria-label={label+tr(" 结束日期")} min={date||MIN_CALENDAR_DATE} max={MAX_CALENDAR_DATE} disabled={!date}
        ref={invalid===row?errorField:undefined} aria-invalid={!validDateRange(date,endDate)} value={endDate??""}
        onChange={e=>{if(!e.target.validity.badInput)update(id,{date,endDate:e.target.value||undefined});}}/>
      <span className="schedule-duration">{duration?duration+tr(" 天"):date&&!endDate?tr("里程碑"):"—"}</span>
    </div>;
  }
  return <div className="schedule-editor" data-dirty={dirty}>
    <div className="workspace-dialog-heading"><h2 id="mind-timeline-title">{tr("排期管理")}</h2>
      <span className="schedule-name" dir="auto">{view.title||tr("未命名主题")}</span>
      <div className="timeline-modes" role="group" aria-label={tr("排期操作")}>
        <button type="button" aria-pressed={pane==="list"} onClick={()=>setPane("list")}>{tr("主题排期")}</button>
        <button type="button" aria-pressed={pane==="paste"} onClick={()=>setPane("paste")}>{tr("粘贴新增")}</button>
      </div>
    </div>
    <div className="schedule-summary">
      <strong>{first?first+(last===first?"":tr(" 至 ")+last):tr("尚无日期")}</strong>
      <span>{tr("已排期 ")}<b>{count}</b></span><span>{tr("随父项 ")}<b>{inherited.size}</b></span>
      <span>{tr("未排期 ")}<b>{unscheduled}</b></span>
      <span data-late={!!overdue}>{tr("已逾期 ")}<b>{overdue}</b></span><span>{tr("已完成 ")}<b>{done}/{rows.length}</b></span>
    </div>
    {pane==="list"?<>
      <div className="schedule-filters">
        <label><HeaderGlyph name="search"/><input id="schedule-search" type="search" value={query} aria-label={tr("搜索主题或日期")}
          placeholder={tr("搜索主题或日期")} onChange={e=>{setQuery(e.target.value);reset();}}/></label>
        <select aria-label={tr("筛选排期")} value={filter} onChange={e=>{setFilter(e.target.value);reset();}}>
          {["全部","已排期","随父项","未排期","里程碑","时间段","今天","未开始","进行中","已逾期","已完成"].map(x=><option key={x} value={x}>{optionLabel(x)}</option>)}
        </select>
        <select aria-label={tr("排期顺序")} value={byDate?"date":"outline"} onChange={e=>{setByDate(e.target.value==="date");setPage(0);}}>
          <option value="outline">{tr("大纲顺序")}</option><option value="date">{tr("日期顺序")}</option>
        </select>
      </div>
      <div className="schedule-list" ref={list}>
        <div className="schedule-row schedule-head">
          <input type="checkbox" aria-label={tr("全选筛选结果")} checked={all} ref={el=>{if(el)el.indeterminate=!!selected.size&&!all;}}
            onChange={e=>setSelected(new Set(e.target.checked?visible.map(({topic})=>topic.id):[]))}/>
          <span>{tr("主题（")}{visible.length}）</span><span>{tr("状态")}</span><span>{tr("开始日期")}</span><span>{tr("结束日期")}</span><span>{tr("工期")}</span>
        </div>
        {visible.slice(page*pageSize,(page+1)*pageSize).map(entry)}
        {!visible.length&&<div className="schedule-empty">{rows.length?tr("没有匹配的主题"):tr("在「粘贴新增」中一次加入多个时间点或任务。")}</div>}
      </div>
      {visible.length>pageSize&&<div className="schedule-pages">
        <button type="button" disabled={!page} onClick={()=>setPage(page-1)}>{tr("上一页")}</button>
        <span>{page+1} / {Math.ceil(visible.length/pageSize)}</span>
        <button type="button" disabled={(page+1)*pageSize>=visible.length} onClick={()=>setPage(page+1)}>{tr("下一页")}</button>
      </div>}
      {selected.size?<div className="schedule-batch">
        <strong>{tr("已选 ")}{selected.size}{tr(" 项")}</strong>
        <select value={action} aria-label={tr("批量操作")} onChange={e=>{setAction(e.target.value as ScheduleAction["kind"]);status("");}}>
          {Object.entries(modes).map(([value,[label]])=><option key={value} value={value}>{label}</option>)}
        </select>
        {action==="shift"&&<label>{tr("平移 ")}<input type="number" aria-label={tr("平移天数")} value={shift} onChange={e=>setShift(e.target.value)}/>{tr(" 天")}</label>}
        {action==="duration"&&<label>{tr("工期 ")}<input type="number" min={1} aria-label={tr("工期天数")} value={duration} onChange={e=>setDuration(e.target.value)}/>{tr(" 天")}</label>}
        {(action==="sequence"||action==="chain")&&<>
          <input type="date" aria-label={tr("首项日期")} value={start} min={MIN_CALENDAR_DATE} max={MAX_CALENDAR_DATE} onChange={e=>setStart(e.target.value)}/>
          {action==="sequence"?<label>{tr("间隔 ")}<input type="number" min={0} aria-label={tr("间隔天数")} value={interval} onChange={e=>setInterval(e.target.value)}/>{tr(" 天")}</label>:
            <><label>{tr("留空 ")}<input type="number" min={0} aria-label={tr("任务间隔天数")} value={gap} onChange={e=>setGap(e.target.value)}/>{tr(" 天")}</label>
              <label className="schedule-weekdays"><input type="checkbox" checked={weekdayStart} onChange={e=>setWeekdayStart(e.target.checked)}/>{tr("开始日避开周末")}</label></>}
        </>}
        <button type="button" className="button" onClick={batch}>{tr("应用到所选")}</button>
        <small>{modes[action][1]}</small>
      </div>:<small className="schedule-help">{tr("含折叠的子主题。点击主题定位，勾选后可批量排期。筛选和排序按打开时的日期。")}</small>}
    </>:<div className="schedule-paste">
      <p>{tr("每行填写开始日期、可选的结束日期和主题，用空格或制表符分隔。也可直接粘贴表格中的两列或三列。")}</p>
      <textarea aria-label={tr("批量新增排期")} placeholder={tr("2027-03-01 项目启动\n2027-03-02 2027-03-08 用户访谈\n2027-03-09 方案评审")}
        value={paste} onChange={e=>{setPaste(e.target.value);status("");}} spellCheck={false}/>
      <small>{preview.error||tr("确认后将在当前时间轴下新增 ")+(preview.entries?.length??0)+tr(" 个主题。")}</small>
    </div>}
    <Control id="mind-timeline-status" className="timeline-error" role="status"/>
    <div className="workspace-dialog-actions">
      <span>{tr("修改 ")}{changed}{tr(" 项 · 新增 ")}{preview.entries?.length??0}{tr(" 项")}</span>
      {dirty&&<button type="button" className="button" onClick={()=>{setDraft(new Map());setPaste("");status("");}}>{tr("重置")}</button>}
      <button type="button" className="button" onClick={view.close}>{tr("取消")}</button>
      <button type="button" className="button primary" onClick={save}>{tr("确定")}</button>
    </div>
  </div>;
}

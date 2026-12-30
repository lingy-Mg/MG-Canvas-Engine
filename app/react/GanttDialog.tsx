import {useEffect,useLayoutEffect,useMemo,useRef,useState} from "react";
import {calendarDay,MAX_CALENDAR_DATE,MIN_CALENDAR_DATE} from "../../core/calendar-date.ts";
import {localToday} from "../../features/gantt-chart.ts";
import {boardSource} from "../../features/board-gantt.ts";
import type {GanttSource} from "../../features/gantt.ts";
import {ganttFilters,ganttPlan,resolveDependencies,visibleGanttRows,type GanttAction,type GanttFilter,type GanttRow} from "../../features/gantt.ts";
import {ganttScales,type GanttScale} from "../../features/gantt-calendar.ts";
import {ganttCsv,ganttSvg} from "../../platform/gantt-export.ts";
import {observeViewportVisibility} from "../viewport-lifecycle.ts";
import {useView,useWorkspace} from "./Controls.tsx";
import {GanttGrid} from "./GanttGrid.tsx";
import {GanttTaskDialog,type EditTarget} from "./GanttTaskDialog.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";

export type GanttView={
  editable?:(id:string)=>boolean;
  picture?:(assetId:string)=>void;
  map:GanttSource;resolve?:boolean;generation:symbol;initial?:string;locked:boolean;canUndo:boolean;canRedo:boolean;
  locate:(id:string)=>boolean;close:()=>void;history:(redo:boolean)=>void;commit:(map:GanttSource,action:GanttAction)=>string;
  save:()=>Promise<string>;project:()=>Promise<string>;download:(format:"svg"|"csv",content:string)=>Promise<string|null>;
};

export function GanttDialog(){
  const ui=useWorkspace(),view=useView(ui.gantt),task=useView(ui.chartTask);
  return <>
    <input id="gantt-cell-editor" spellCheck={false} hidden/>
    {task&&<GanttTaskDialog {...task}/>}
    <dialog id="mind-gantt-dialog" className="workspace-dialog gantt-dialog" aria-labelledby="gantt-heading">
    {view&&<Gantt view={view}/>}
    </dialog>
  </>;
}

function Gantt({view}:{view:GanttView}){
  const {webGuest}=useWorkspace();
  const {map,locked}=view;
  const source=map.kind==="gantt"?boardSource(map):undefined;
  const [today,setToday]=useState(localToday);
  const plan=useMemo(()=>ganttPlan(map,today),[map,today]);
  const [folded,setFolded]=useState(new Set<string>()),[active,setActive]=useState(view.initial);
  const savedScale=source?.control?.settings?.scale;
  const [scale,setScale]=useState<GanttScale>(savedScale==="day"?"日":savedScale==="week"?"周":savedScale==="month"?"月":"全览");
  const [links,setLinks]=useState(true);
  const [filter,setFilter]=useState<GanttFilter>("全部任务"),[query,setQuery]=useState(source?.control?.command==="filter"?source.control.value??"":"");
  const [focus,setFocus]=useState<{day:number;id?:string}>({day:calendarDay(plan.first||today)!,id:view.initial});
  const [task,setTask]=useState<EditTarget>(),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
  const [resolving,setResolving]=useState(!!view.resolve);
  const search=useRef<HTMLInputElement>(null),container=useRef<HTMLDivElement>(null);
  // Removing a preview or a filtered-out row can leave focus on the inert document body.
  useLayoutEffect(()=>{
    const el=container.current;
    if(!task&&el?.closest("dialog[open]")&&document.activeElement===document.body)
      el.querySelector<HTMLElement>(".gantt-scroll")?.focus({preventScroll:true});
  });
  const rows=useMemo(()=>visibleGanttRows(plan,folded,query,filter),[plan,folded,query,filter]);
  const changes=useMemo(()=>{
    if(!resolving)return;
    try{return resolveDependencies(map);}catch(err){return String(err);}
  },[map,resolving]);
  const filtering=!!query.trim()||filter!=="全部任务",selected=rows.find(row=>row.topic.id===active);
  const groups=plan.rows.filter(row=>row.topic.childIds.length);
  useEffect(()=>{
    const lifetime=new AbortController();
    let timer:number|undefined,suspended=false;
    function refresh(){
      clearTimeout(timer);
      if(suspended)return;
      setToday(localToday());
      // Advance the local calendar date, including 23- and 25-hour days.
      const next=new Date();
      next.setHours(24,0,0,0);
      timer=window.setTimeout(refresh,Math.max(0,next.getTime()-Date.now()));
    }
    observeViewportVisibility(hidden=>{suspended=hidden;refresh();},lifetime.signal);
    window.addEventListener("focus",refresh,{signal:lifetime.signal});
    return ()=>{lifetime.abort();clearTimeout(timer);};
  },[]);
  useEffect(()=>{
    if(!message)return;
    const timer=setTimeout(()=>setMessage(""),5000);
    return ()=>clearTimeout(timer);
  },[message]);
  function fold(id:string){
    const next=new Set(folded);
    if(!next.delete(id))next.add(id);
    setFolded(next);
  }
  function locate(row:GanttRow){
    setActive(row.topic.id);setFocus({day:calendarDay(row.start||plan.first||today)!,id:row.topic.id});
  }
  function jump(day:string){
    if(scale==="全览")setScale("日");
    setFocus({day:calendarDay(day||today)!});
  }
  function reset(){setQuery("");setFilter("全部任务");}
  function commit(action:GanttAction){
    const id=view.commit(map,action);
    setTask(undefined);setResolving(false);setMessage("");
    if(action.kind==="save"){
      if(action.add){
        reset();
        const next=new Set(folded);
        for(let key:string|null=action.id;key;key=plan.byId.get(key)?.parentId??null)next.delete(key);
        setFolded(next);
      }
      setFocus({day:calendarDay(action.input.date||plan.first||today)!,id});
    }
    if(action.kind!=="resolve")setActive(id);
  }
  function apply(action:GanttAction){
    try{commit(action);}catch(err){setMessage(err instanceof Error?err.message:String(err));}
  }
  async function file(action:string){
    if(webGuest)return;
    if(busy||!action)return;
    setBusy(true);setMessage("正在处理…");
    try{
      if(action==="save")setMessage(await view.save());
      else if(action==="project")setMessage(await view.project());
      else if(action==="svg"||action==="csv"){
        const result=await view.download(action,action==="svg"?ganttSvg(plan):ganttCsv(plan));
        setMessage(result?"已导出 "+result:"已取消导出");
      }
    }catch(err){setMessage(err instanceof Error?err.message:String(err));}
    finally{setBusy(false);}
  }
  function history(redo:boolean){setResolving(false);setMessage("");view.history(redo);}
  const title=plan.title||"未命名项目";
  function footer(){
    return <footer className="gantt-footer">
      <span>{rows.length} / {plan.rows.length} 行</span>
      <span className="gantt-legend"><i/>任务 <b/>里程碑 <em/>汇总</span>
      <output role="status">{message||(locked?"当前项目为只读":selected?
        [selected.topic.text,selected.topic.task?.owner,selected.start,selected.finish!==selected.start&&selected.finish,selected.status,selected.progress+"%"].filter(Boolean).join(" · "):
        "点击名称编辑，拖动任务条改期，拖动两端调整工期")}</output>
      {(source||map.kind==="mindmap")&&selected&&!locked&&<button className="gantt-locate" onClick={()=>{
        if(!view.locate(selected.topic.id))setMessage("任务当前无法定位。");
      }}>{source?"定位来源":"定位到脑图"}</button>}
    </footer>;
  }
  return <div className="gantt" ref={container} onKeyDown={e=>{
    if(e.nativeEvent.isComposing||e.keyCode===229||task||e.altKey)return;
    const input=e.target instanceof HTMLInputElement||e.target instanceof HTMLTextAreaElement;
    if(e.ctrlKey||e.metaKey){
      const key=e.key.toLowerCase();
      if(key==="s"){e.preventDefault();if(!e.repeat)void file("save");}
      if(key==="f"){e.preventDefault();search.current?.select();}
      if(!input&&(key==="z"||key==="y")){e.preventDefault();history(key==="y"||e.shiftKey);}
      return;
    }
    if(input||e.target instanceof HTMLSelectElement)return;
    if(e.key==="F2"&&selected&&!locked&&view.editable?.(selected.topic.id)!==false){e.preventDefault();setTask({id:selected.topic.id});}
    if(["ArrowDown","ArrowUp"].includes(e.key)){
      e.preventDefault();
      const delta=e.key==="ArrowUp"?-1:1;
      if(selected&&e.shiftKey&&!locked&&!filtering)apply({kind:"reorder",id:selected.topic.id,delta});
      else{
        const row=rows[selected?rows.indexOf(selected)+delta:0];
        if(row)locate(row);
      }
    }
  }}>
    <header className="gantt-header">
      <div className="gantt-identity"><div className="gantt-icon"><HeaderGlyph name="gantt"/></div>
        <div><h2 id="gantt-heading" title={title}>{title}</h2>
          <span>甘特图{source?" · 全板任务":map.kind==="gantt"?" · 项目任务":""}{locked?" · 只读":""}{plan.first?"　"+plan.first+" — "+plan.last:""}</span></div>
      </div>
      <div className="gantt-stats">
        <div title="按全部叶子任务的进度平均计算"><strong>{plan.progress}%</strong>
          <div><span>已完成 {plan.done} / {plan.total}</span><progress max={100} value={plan.progress}/></div>
        </div>
        {plan.overdue>0&&<button className="gantt-warning" onClick={()=>setFilter("已逾期")}>{plan.overdue} 项逾期</button>}
        {plan.conflicts>0&&<button className="gantt-warning" onClick={()=>setFilter("依赖冲突")}>{plan.conflicts} 项冲突</button>}
      </div>
      <div className="gantt-actions">
        <button aria-label="撤销" title="撤销" disabled={!view.canUndo} onClick={()=>history(false)}><HeaderGlyph name="undo"/></button>
        <button aria-label="重做" title="重做" disabled={!view.canRedo} onClick={()=>history(true)}><HeaderGlyph name="redo"/></button>
        {!webGuest&&<><i/>
        <select aria-label="导出甘特图" disabled={busy} value="" onChange={e=>void file(e.target.value)}>
          <option value="" disabled>导出</option>
          <option value="svg">完整甘特图 SVG</option><option value="csv">全部任务 CSV</option><option value="project">画板工程 .mgcanvas</option>
        </select>
        <button disabled={busy} onClick={()=>void file("save")} aria-label="保存工程" title="保存工程"><HeaderGlyph name="save"/><span>保存</span></button></>}
        <i/><button className="gantt-close" title="关闭甘特图" aria-label="关闭甘特图" onClick={view.close}><HeaderGlyph name="close"/></button>
      </div>
    </header>
    <div className="gantt-tools">
      <button className="gantt-add" disabled={locked} onClick={()=>setTask({id:plan.rootId,add:true})}><HeaderGlyph name="plus"/>新增任务</button>
      <label className="gantt-search"><HeaderGlyph name="search"/><input type="search" placeholder="任务、负责人或日期" aria-label="搜索任务" ref={search}
        value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <select aria-label="筛选任务" value={filter} onChange={e=>setFilter(e.target.value as GanttFilter)}>
        {ganttFilters.map(value=><option key={value}>{value}</option>)}
      </select>
      {filtering?<button onClick={reset}>清除筛选</button>:
        <button disabled={!groups.length} onClick={()=>setFolded(new Set(folded.size?[]:groups.map(r=>r.topic.id)))}>{folded.size?"展开全部":"折叠全部"}</button>}
      <div className="gantt-spacer"/>
      <button aria-pressed={links} title="显示或隐藏前置任务连线" onClick={()=>setLinks(!links)}><HeaderGlyph name="connect"/>依赖线</button>
      {plan.conflicts>0&&<button disabled={locked} onClick={()=>setResolving(!resolving)}>按依赖顺延</button>}
      <i/>
      <label className="gantt-jump-date" title="跳到指定日期"><HeaderGlyph name="calendar"/>
        <input type="date" aria-label="跳到指定日期" min={MIN_CALENDAR_DATE} max={MAX_CALENDAR_DATE}
          onChange={e=>{if(calendarDay(e.target.value)!==undefined)jump(e.target.value);}}/>
      </label>
      <div className="gantt-jump">
        <button title="项目开始" aria-label="项目开始" onClick={()=>jump(plan.first)}><HeaderGlyph name="chevron"/></button>
        <button onClick={()=>jump(today)}>今天</button>
        <button title="项目结束" aria-label="项目结束" onClick={()=>jump(plan.last)}><HeaderGlyph name="chevron"/></button>
      </div>
      <div className="gantt-segments" role="group" aria-label="时间刻度">{(Object.keys(ganttScales) as GanttScale[]).map(value=>
        <button key={value} aria-pressed={scale===value} onClick={()=>{
          setScale(value);if(value==="全览")setFocus({day:calendarDay(plan.first||today)!});
        }}>{value}</button>)}</div>
    </div>
    {resolving&&changes&&<div className="gantt-resolve">
      {typeof changes==="string"?changes:changes.size?<div>
        <strong>将顺延 {changes.size} 项，保留原工期。已完成和缺少日期的任务保持原样。</strong>
        {[...changes].map(([id,dates])=><span key={id}>{plan.topics[id].text}　{plan.topics[id].date} → {dates.date}{dates.endDate?" 至 "+dates.endDate:""}</span>)}
      </div>:"没有可顺延的未完成任务。"}
      <button onClick={()=>setResolving(false)}>取消</button>
      {typeof changes!=="string"&&changes.size>0&&<button className="gantt-add" onClick={()=>apply({kind:"resolve"})}>确认顺延</button>}
    </div>}
    <GanttGrid {...{plan,rows,folded,filtering,locked,scale,links,focus,active,select:setActive,locate,fold,edit:setTask,commit:apply,notice:setMessage,editable:view.editable,refs:source?.refs,picture:view.picture}}/>
    {footer()}
    {task&&<GanttTaskDialog plan={plan} target={task} close={()=>setTask(undefined)} commit={commit}/>}
  </div>;
}

import {useLayoutEffect,useRef,useState} from "react";
import {calendarDay,MAX_CALENDAR_DATE,MIN_CALENDAR_DATE,offsetCalendarDate,validDateRange} from "../../core/calendar-date.ts";
import {GANTT_TEXT_LIMIT} from "../../core/gantt.ts";
import {MAX_OWNER_LENGTH,MAX_PREDECESSORS} from "../../core/topic-task.ts";
import type {GanttAction,GanttPlan} from "../../features/gantt.ts";
import {durationDays} from "../../features/mindmap-schedule.ts";
import {MAX_TOPIC_LENGTH} from "../../features/plain-text.ts";
import {boardSource} from "../../features/board-gantt.ts";

export type EditTarget={id:string;add?:boolean;date?:string};
export type GanttTaskProps={plan:GanttPlan;target:EditTarget;close:()=>void;commit:(action:GanttAction)=>void};

export function GanttTaskDialog({plan,target,close,commit}:GanttTaskProps){
  const original=useRef(plan);
  const {id,add}=target,{map,rootId,topics}=original.current,topic=add?undefined:topics[id],row=!add?original.current.byId.get(id):undefined;
  const [parent,setParent]=useState(id),[text,setText]=useState(topic?.text??""),[owner,setOwner]=useState(topic?.task?.owner??"");
  const [date,setDate]=useState(target.date??topic?.date??(add?plan.today:""));
  const [end,setEnd]=useState(target.date??topic?.endDate??(add?plan.today:""));
  const [mode,setMode]=useState(!date?"未排期":end?"任务":"里程碑");
  const [progress,setProgress]=useState(String(row?.progress??0));
  const [predecessors,setPredecessors]=useState(topic?.task?.predecessors??[]);
  const [query,setQuery]=useState(""),[error,setError]=useState(""),[removing,setRemoving]=useState(false);
  const [dirty,setDirty]=useState(!!target.date),dialog=useRef<HTMLDialogElement>(null),title=useRef<HTMLTextAreaElement>(null);
  const source=map.kind==="gantt"?boardSource(map):undefined,ref=source?.refs.get(id),item=ref&&source?.doc.objects[ref.id];
  const root=item?.kind==="mindmap"&&item.rootId===ref?.topicId;
  const branch=!!topic?.childIds.length||!!(!add&&source?.branches.has(id)),scheduled=mode!=="未排期",range=mode==="任务";
  const duration=range?durationDays({date,endDate:end}):undefined;
  const [days,setDays]=useState(String(duration??""));
  useLayoutEffect(()=>{
    const node=dialog.current!;node.showModal();title.current?.select();
    return ()=>node.close();
  },[]);
  function dates(a:string,b:string){
    setDate(a);setEnd(b);setDays(String(durationDays({date:a,endDate:b})??""));
  }
  function submit(){
    try{
      if(plan.map!==map)throw new Error("任务已在别处更新，请取消后重新打开。");
      if(removing){commit({kind:"delete",id});return;}
      const start=scheduled?date:undefined,endDate=range?end:undefined;
      if(!validDateRange(start,endDate))throw new Error("请填写有效日期，结束不能早于开始。");
      if(!progress.trim())throw new Error("请填写任务进度。");
      commit({kind:"save",id:add?parent:id,add,input:{text,owner,progress:Number(progress),predecessors,date:start,endDate}});
    }catch(err){setError(err instanceof Error?err.message:String(err));}
  }
  function dependencies(){
    const candidates=original.current.rows.filter(r=>r.topic.id!==topic?.id&&!predecessors.includes(r.topic.id)&&
      (r.number+" "+r.topic.text+" "+(r.topic.task?.owner??"")).toLowerCase().includes(query.trim().toLowerCase()));
    const selected=predecessors.map(key=>original.current.byId.get(key)!);
    const gap=!add&&source?.gaps.get(id);
    const earliest=scheduled&&date&&selected.map(({topic})=>{
      const end=topic.endDate??topic.date;
      return end&&gap&&gap.after===topic.id?offsetCalendarDate(end,gap.days)??MAX_CALENDAR_DATE:end??"";
    }).filter(end=>end>=date).sort().at(-1);
    return <div className="gantt-dependencies">
      <label>前置任务 <small>{gap&&predecessors.includes(gap.after)?
        "「"+original.current.byId.get(gap.after)!.topic.text+"」结束后需间隔 "+gap.days+" 天":"最早从前置任务全部结束的次日开始"}</small>
        <input type="search" placeholder="按序号、名称或负责人查找" value={query} onChange={e=>setQuery(e.target.value)}/>
      </label>
      <div className="gantt-options">{[...selected,...candidates.slice(0,60)].map(r=>{
        const key=r.topic.id,checked=predecessors.includes(key);
        return <label key={key} title={r.topic.text}><input type="checkbox" checked={checked} disabled={!checked&&predecessors.length>=MAX_PREDECESSORS}
          onChange={()=>setPredecessors(checked?predecessors.filter(k=>k!==key):[...predecessors,key])}/>
          <span>{r.number}. {r.topic.text}</span><small>{r.topic.endDate??r.topic.date??"未排期"}</small></label>;
      })}{candidates.length>60&&<small>仅显示前 60 个候选项，请输入关键词。</small>}
      {!candidates.length&&!selected.length&&<small>暂无匹配任务</small>}</div>
      {earliest&&<small className="gantt-warning">有日期冲突，{calendarDay(earliest)===calendarDay(MAX_CALENDAR_DATE)?"前置已达日期上限":"建议从 "+offsetCalendarDate(earliest,1)+" 开始"}。</small>}
    </div>;
  }
  function taskFields(){
    return <>
      <label>任务名称<textarea ref={title} rows={2} value={text} maxLength={map.kind==="gantt"?GANTT_TEXT_LIMIT:MAX_TOPIC_LENGTH} onChange={e=>setText(e.target.value)}/></label>
      {add&&<label>所属分支<select value={parent} onChange={e=>setParent(e.target.value)}>
        <option value={rootId}>项目顶层</option>
        {original.current.rows.filter(r=>r.topic.id!==rootId&&(!source||source.refs.get(r.topic.id)?.topicId)).map(r=><option key={r.topic.id} value={r.topic.id}>{r.number}. {r.topic.text}</option>)}
      </select></label>}
      <div className="gantt-fields">
        <label>负责人<input maxLength={MAX_OWNER_LENGTH} value={owner} placeholder="未分配" list="gantt-owners" onChange={e=>setOwner(e.target.value)}/></label>
        <datalist id="gantt-owners">{[...new Set(plan.rows.map(r=>r.topic.task?.owner).filter(Boolean))].map(name=><option key={name} value={name}/>)}</datalist>
        <label>进度 {branch?"· 按子任务汇总":"（%）"}<div className="gantt-progress-fields">
          <input type="range" aria-label="调整进度" min="0" max="100" value={progress||0} disabled={branch} onChange={e=>setProgress(e.target.value)}/>
          <input type="number" aria-label="任务进度" min="0" max="100" value={progress} disabled={branch} onChange={e=>setProgress(e.target.value)}/>
        </div></label>
      </div>
      <div className="gantt-segments" role="group" aria-label="任务类型">{["任务","里程碑","未排期"].map(name=>
        <button type="button" key={name} aria-pressed={mode===name} onClick={()=>{
          const start=date||plan.today;
          if(name!=="未排期")dates(start,end||start);
          setDirty(true);setMode(name);setError("");
        }}>{name}</button>)}</div>
      {scheduled?<div className="gantt-fields gantt-dates">
        <label>{range?"开始日期":"日期"}<input type="date" min={MIN_CALENDAR_DATE} max={MAX_CALENDAR_DATE} value={date}
          onChange={e=>{const value=e.target.value;dates(value,duration&&value?offsetCalendarDate(value,duration-1)??"":end);}}/></label>
        {range&&<><label>结束日期<input type="date" min={date||MIN_CALENDAR_DATE} max={MAX_CALENDAR_DATE} value={end} onChange={e=>dates(date,e.target.value)}/></label>
        <label>工期（天）<input type="number" min="1" value={days} onChange={e=>{
          setDays(e.target.value);setEnd(Number(e.target.value)>0?offsetCalendarDate(date,Number(e.target.value)-1)??"":"");
        }}/></label></>}
      </div>:branch&&<small>没有独立排期时显示子任务的日期范围。</small>}
      {dependencies()}
    </>;
  }
  function heading(){
    return <>
      <h2 id="gantt-form-title">{add?"新增任务":removing?"删除任务":branch?"编辑分支":"编辑任务"}</h2>
      {source&&<small>{add?parent?"将在原脑图中添加子主题。":"将在画板上新建独立任务。":ref?.topicId?"修改会同步到原脑图主题。":"修改会同步到画布上的独立任务。"}</small>}
    </>;
  }
  function actions(){
    return <div className="workspace-dialog-actions">
      {topic&&id!==rootId&&!root&&!removing&&<button type="button" className="button gantt-remove" onClick={()=>setRemoving(true)}>删除任务</button>}
      <button type="button" className="button" onClick={()=>removing?setRemoving(false):close()}>{removing?"返回":"取消"}</button>
      <button type="submit" className="button primary">{removing?"确认删除":add?"添加":"应用"}</button>
    </div>;
  }
  return <dialog ref={dialog} className="workspace-dialog gantt-task" aria-labelledby="gantt-form-title" data-dirty={dirty}
    onKeyDown={e=>{e.stopPropagation();if(e.nativeEvent.isComposing||e.keyCode===229)return;
      if((e.ctrlKey||e.metaKey)&&["Enter","s"].includes(e.key)){e.preventDefault();if(!removing)submit();}}}
    onCancel={e=>{e.stopPropagation();if(dirty){e.preventDefault();setError("修改尚未应用。请点「应用」或「取消」。");}}}
    onClose={e=>{e.stopPropagation();close();}}>
    <form noValidate onSubmit={e=>{e.preventDefault();submit();}} onChange={e=>{if(!(e.target instanceof HTMLInputElement&&e.target.type==="search"))setDirty(true);setError("");}}>
      {heading()}
      {removing?<p>{source?ref?.topicId?"将从原脑图删除主题":"将从画板删除独立任务":"将删除"}「{text}」{branch?"及其所有子任务":""}，同时移除相关前置关系。</p>:taskFields()}
      {error&&<div role="alert" className="gantt-warning">{error}</div>}
      {actions()}
    </form>
  </dialog>;
}

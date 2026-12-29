import {useEffect,useLayoutEffect,useMemo,useRef,useState} from "react";
import type {CSSProperties,PointerEvent} from "react";
import {calendarDay} from "../../core/calendar-date.ts";
import type {TopicDates} from "../../features/mindmap-schedule.ts";
import {dragDates,taskDuration,type DragMode,type GanttAction,type GanttPlan,type GanttRow} from "../../features/gantt.ts";
import {branchColors,calendarTicks,calendarZoom,dayMax,dayMin,dependencyPath,ganttAxis,ganttBar,isoDay,tickGroups,
  type Axis,type GanttScale} from "../../features/gantt-calendar.ts";
import type {EditTarget} from "./GanttTaskDialog.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";
import {tr} from "../i18n.ts";

type Props={
  plan:GanttPlan;rows:GanttRow[];folded:ReadonlySet<string>;filtering:boolean;locked:boolean;
  editable?:(id:string)=>boolean;refs?:ReadonlyMap<string,{topicId?:string}>;
  picture?:(assetId:string)=>void;
  scale:GanttScale;links:boolean;focus:{day:number;id?:string};active?:string;
  select:(id:string)=>void;locate:(row:GanttRow)=>void;fold:(id:string)=>void;
  edit:(target:EditTarget)=>void;commit:(action:GanttAction)=>void;notice:(text:string)=>void;
};
type Drag={pointer:number;x:number;scroll:number;last:number;mode:DragMode;row:GanttRow;axis:Axis;target:HTMLElement;frame?:number};
type Preview={id:string;dates:TopicDates;hint:string};
const header=58,height=42;
const shortDate=(value:string)=>value.slice(5).replace("-","/");
const name=(row:GanttRow)=>row.topic.text||"未命名任务";
function tooltip(row:GanttRow,plan:GanttPlan){
  const dates=row.start?row.start+(row.finish!==row.start?" 至 "+row.finish:""):"";
  const list=(ids:readonly string[])=>ids.map(id=>plan.topics[id].text).join("、");
  return [name(row),row.topic.task?.owner,dates,row.status,row.progress+"%",
    row.topic.task?.predecessors&&"前置 "+list(row.topic.task.predecessors),
    row.conflicts.length?"日期冲突 "+list(row.conflicts):"",row.waiting.length?"待补日期 "+list(row.waiting):""].filter(Boolean).join(" · ");
}

export function GanttGrid(props:Props){
  const {plan,rows,folded,scale,focus,locked,filtering,active,links,select,locate,fold,edit,commit,notice}=props;
  const scroll=useRef<HTMLDivElement>(null),corner=useRef<HTMLDivElement>(null);
  const [size,setSize]=useState({width:850,height:600,labels:470}),[offset,setOffset]=useState({x:0,y:0});
  const [preview,setPreview]=useState<Preview>(),drag=useRef<Drag|undefined>(undefined);
  const first=calendarDay(plan.first||plan.today)!,last=calendarDay(plan.last||plan.today)!,today=calendarDay(plan.today)!;
  const zoom=calendarZoom(scale,last-first+1,size.width);
  const axis=ganttAxis(first,last,zoom,focus.day,size.width);
  const {start,width}=axis;
  const prior=useRef<{start:number;zoom:number;focus:Props["focus"]}>(undefined);
  const x=(day:number)=>(day-start)*zoom;
  function measure(){
    const el=scroll.current!,labels=corner.current!.offsetWidth;
    setSize({width:Math.max(60,el.clientWidth-labels),height:el.clientHeight,labels});
  }
  useLayoutEffect(()=>{
    const resize=new ResizeObserver(measure);
    resize.observe(scroll.current!);resize.observe(corner.current!);measure();
    return ()=>resize.disconnect();
  },[]);
  useLayoutEffect(()=>{
    const el=scroll.current!,before=prior.current;
    if(!before||before.focus!==focus||scale==="全览"){
      const index=focus.id?rows.findIndex(row=>row.topic.id===focus.id):-1;
      if(index>=0&&(index*height<el.scrollTop||(index+1)*height+header>el.scrollTop+el.clientHeight))
        el.scrollTop=index*height-el.clientHeight/2+header;
      el.scrollLeft=scale==="全览"||(!focus.id&&focus.day===first)?
        x(first)-Math.min(zoom*2,Math.max(0,(size.width-(last-first+1)*zoom)/2)):x(focus.day+.5)-size.width*.32;
    }else if(before.zoom!==zoom||before.start!==start){
      const center=before.start+(el.scrollLeft+size.width/2)/before.zoom;
      el.scrollLeft=x(center)-size.width/2;
    }
    prior.current={start,zoom,focus};
    setOffset({x:el.scrollLeft,y:el.scrollTop});
  },[start,zoom,focus,scale,size.width]);
  useLayoutEffect(()=>{if(filtering&&scroll.current)scroll.current.scrollTop=0;},[filtering,rows]);
  const from=Math.max(0,Math.floor(offset.y/height)-4),to=Math.min(rows.length,Math.ceil((offset.y+size.height)/height)+4);
  const left=start+offset.x/zoom,right=left+size.width/zoom;
  const ticks=calendarTicks(left,right,zoom),groups=tickGroups(ticks);
  const windowHeight=Math.max(1,size.height-header);
  const positions=useMemo(()=>new Map(rows.map((r,i)=>[r.topic.id,i])),[rows]);
  const bars=useMemo(()=>rows.map(row=>ganttBar(row,axis)),[rows,start,zoom]);
  const edges=useMemo(()=>{
    const result:{source:number;target:number;conflict:boolean}[]=[];
    rows.forEach((row,target)=>{
      for(const id of row.topic.task?.predecessors??[]){
        const source=positions.get(id);
        if(source!==undefined&&bars[source]&&bars[target])result.push({source,target,conflict:row.conflicts.includes(id)});
      }
    });
    return result;
  },[rows,positions,bars]);
  function cancel(){
    const current=drag.current;
    if(!current)return;
    drag.current=undefined;
    if(current.frame!==undefined)cancelAnimationFrame(current.frame);
    if(current.target.hasPointerCapture(current.pointer))current.target.releasePointerCapture(current.pointer);
    setPreview(undefined);
  }
  useEffect(()=>{
    const escape=(event:KeyboardEvent)=>{
      if(!drag.current)return;
      if(event.key==="Escape"){event.preventDefault();event.stopPropagation();cancel();}
      else if(event.ctrlKey||event.metaKey){event.preventDefault();event.stopPropagation();}
    };
    window.addEventListener("blur",cancel);window.addEventListener("keydown",escape,true);
    return ()=>{window.removeEventListener("blur",cancel);window.removeEventListener("keydown",escape,true);cancel();};
  },[rows,scale,locked]);
  function begin(e:PointerEvent<HTMLButtonElement>,row:GanttRow){
    if(locked||props.editable?.(row.topic.id)===false||row.summary||e.button!==0||!e.isPrimary||drag.current)return;
    const mode=(e.target as HTMLElement).dataset.mode as DragMode|undefined;
    const node=e.currentTarget;
    node.setPointerCapture(e.pointerId);
    drag.current={pointer:e.pointerId,x:e.clientX,last:e.clientX,scroll:scroll.current!.scrollLeft,mode:mode??"move",row,axis,target:node};
    select(row.topic.id);
  }
  function delta(d:Drag){
    const dx=d.last-d.x+scroll.current!.scrollLeft-d.scroll;
    return Math.abs(dx)<4?0:Math.round(dx/d.axis.zoom);
  }
  function move(){
    const d=drag.current;if(!d)return;
    d.frame=undefined;
    const el=scroll.current!,bounds=el.getBoundingClientRect();
    if(Math.abs(d.last-d.x)>=4){
      const step=d.last>bounds.right-22?12:d.last<bounds.left+size.labels+22?-12:0;
      if(step){const x=el.scrollLeft;el.scrollLeft+=step;if(x!==el.scrollLeft)d.frame=requestAnimationFrame(move);}
    }
    const days=delta(d),dates=dragDates(d.row.topic,d.mode,days);
    setPreview(days?{id:d.row.topic.id,dates:dates??d.row.topic,hint:!dates?"超出日期范围":dates.date+(dates.endDate?" — "+dates.endDate:"")}:undefined);
  }
  function finish(e:PointerEvent){
    const d=drag.current;
    if(!d||d.pointer!==e.pointerId)return;
    d.last=e.clientX;
    const days=delta(d),id=d.row.topic.id,dates=dragDates(d.row.topic,d.mode,days);
    cancel();
    if(!days&&Math.abs(d.last-d.x)<4)edit({id});
    else if(!dates)notice("超出日期范围，未修改任务。");
    else if(days)commit({kind:"dates",id,dates});
  }
  function barAt(index:number){
    const row=rows[index];
    if(preview?.id!==row.topic.id)return bars[index];
    const {date,endDate}=preview.dates;
    return ganttBar({...row,start:date,finish:endDate??date},axis);
  }
  function taskRow(row:GanttRow,index:number){
    const {topic,progress,summary}=row,{id}=topic,branch=!!topic.childIds.length;
    const locked=props.locked||props.editable?.(id)===false;
    const moving=preview?.id===id?preview.dates:undefined;
    const bar=barAt(index);
    const duration=taskDuration(row),tip=tooltip(row,plan),done=progress===100;
    const color=branchColors[row.branch%branchColors.length],conflict=!!row.conflicts.length,late=row.status==="已逾期";
    const date=moving?.date??row.start;
    function lane(){
      const visibleBar=bar&&bar.x+bar.width>offset.x-160&&bar.x<offset.x+size.width+160;
      // Clip exceptionally long bars before the browser's CSS dimension limit.
      const clipX=bar?Math.max(offset.x-160,bar.x):0;
      const clipEnd=bar?Math.min(offset.x+size.width+160,bar.x+bar.width):0;
      const filled=bar?Math.max(0,Math.min(clipEnd,bar.x+bar.width*progress/100)-clipX):0;
      const extent=clipEnd-clipX;
      const label=extent>=name(row).length*13+60?name(row)+"　"+progress+"%":progress+"%";
      return <div className="gantt-lane" style={{left:size.labels,width}} onDoubleClick={e=>{
        if(locked||e.target!==e.currentTarget)return;
        const day=start+Math.floor((e.clientX-e.currentTarget.getBoundingClientRect().left)/zoom);
        if(day>=dayMin&&day<=dayMax)edit({id,date:isoDay(day)});
      }}>
        {bar&&visibleBar&&<button className="gantt-bar" aria-label={tip} title={tip}
          data-point={bar.milestone||undefined} data-summary={summary||undefined} data-moving={!!moving||undefined}
          data-conflict={conflict||undefined} data-readonly={locked||undefined}
          style={{left:clipX,width:extent,"--progress":filled+"px"} as CSSProperties}
          onPointerDown={e=>begin(e,row)} onPointerMove={e=>{
            const d=drag.current;if(!d||d.pointer!==e.pointerId)return;
            d.last=e.clientX;if(d.frame===undefined)move();
          }} onPointerUp={finish} onLostPointerCapture={cancel} onPointerCancel={cancel}
          onClick={e=>{if(!locked&&(summary||!e.detail))edit({id});}}>
          {!bar.milestone&&!summary&&<>
            <i/>{extent>54&&<><span>{label}</span><span aria-hidden="true">{label}</span></>}
            {!locked&&extent>=22&&<>{clipX===bar.x&&<b data-mode="start" title="拖动开始日期"/>}
              {clipEnd===bar.x+bar.width&&<b data-mode="finish" title="拖动结束日期"/>}</>}
          </>}
        </button>}
        {bar&&visibleBar&&bar.milestone&&<span className="gantt-label" style={{left:bar.x+24}}>{name(row)}</span>}
        {!bar&&<button className="gantt-empty-date" style={{left:offset.x+14}} disabled={locked} onClick={()=>edit({id,date:plan.today})}>＋ 排期</button>}
      </div>;
    }
    function columns(){
      const image=plan.map.kind==="mindmap"?plan.map.topics[id].image:undefined;
      return <div className="gantt-columns" title={tip}>
        <span className="gantt-no">{row.number}</span>
        <div className="gantt-name" style={{paddingInlineStart:"min("+row.depth*15+"px,25%)"}}>
          {branch?<button className="gantt-caret" disabled={filtering} aria-expanded={filtering||!folded.has(id)}
            aria-label={(folded.has(id)?"展开 ":"折叠 ")+name(row)} onClick={()=>fold(id)}><HeaderGlyph name="chevron"/></button>:<i/>}
          <input type="checkbox" aria-label={"完成 "+name(row)} checked={done} disabled={locked}
            onChange={()=>commit({kind:"complete",id,complete:!done})}/>
          <button className="gantt-title" onClick={()=>locked?locate(row):edit({id})}>{name(row)}</button>
          {image&&props.picture&&<button type="button" aria-label={tr("查看原图")+" · "+name(row)} title={tr("查看原图")}
            onClick={()=>props.picture?.(image.assetId)}><HeaderGlyph name="image"/></button>}
          {(conflict||late||!!row.waiting.length)&&<span className="gantt-flag" aria-label={conflict?"依赖冲突":late?"已逾期":"待补日期"}>{conflict?"!":late?"逾":"?"}</span>}
          {!locked&&(!props.refs||props.refs.get(id)?.topicId)&&<button className="gantt-child" aria-label={"新增子任务 "+name(row)} title="新增子任务" onClick={()=>edit({id,add:true})}><HeaderGlyph name="plus"/></button>}
        </div>
        <span className="gantt-owner">{topic.task?.owner??"—"}</span>
        <button className="gantt-start" aria-label={"定位 "+name(row)} onClick={()=>date?locate(row):!locked&&edit({id})}>{date?shortDate(date):"未排期"}</button>
        <span className="gantt-days">{duration?duration+" 天":date?"◆":"—"}</span>
        <button className="gantt-percent" data-done={done||undefined} aria-label={"编辑进度 "+name(row)} onClick={()=>!locked&&edit({id})}>{progress}%</button>
      </div>;
    }
    return <div key={id} className="gantt-row" data-task={id} data-parent={branch||undefined} data-active={id===active||undefined}
      style={{top:index*height,"--branch":color} as CSSProperties} onClick={()=>select(id)}>
      {columns()}
      {lane()}
    </div>;
  }
  const gridHeight=Math.max(rows.length*height,windowHeight);
  return <div ref={scroll} className="gantt-scroll" tabIndex={0} aria-label="甘特图任务与日历"
    onScroll={e=>setOffset({x:e.currentTarget.scrollLeft,y:e.currentTarget.scrollTop})}>
    <div style={{width:width+size.labels,height:header+gridHeight}}>
      <div className="gantt-head">
        <div ref={corner} className="gantt-columns">
          <span className="gantt-no">#</span><span>任务名称</span><span className="gantt-owner">负责人</span>
          <span className="gantt-start">开始</span><span className="gantt-days">工期</span><span className="gantt-percent">进度</span>
        </div>
        <div className="gantt-ruler" style={{left:size.labels,width}}>
          {groups.map(g=>{
            const a=Math.max(x(g.day),offset.x),b=Math.min(x(g.end),offset.x+size.width);
            return <strong key={g.day} style={{left:a,width:Math.max(0,b-a)}}>{b-a>76?g.label:b-a>44?g.label.split(" 年 ").at(-1):""}</strong>;
          })}
          {ticks.map(t=><span key={t.day} data-weekend={t.weekend||undefined} data-today={today>=t.day&&today<t.end||undefined}
            title={isoDay(t.day)} style={{left:x(t.day),width:(t.end-t.day)*zoom}}>{zoom>=28?
              <>{t.label.split(" ")[0]} <small>{t.label.split(" ")[1]}</small></>:t.label}</span>)}
        </div>
      </div>
      <div className="gantt-body" style={{height:gridHeight}}>
        <svg aria-hidden="true" className="gantt-grid" width={size.width} height={windowHeight} style={{left:size.labels+offset.x,top:offset.y}}
          viewBox={[offset.x,offset.y,size.width,windowHeight].join(" ")}>
          <defs>{["normal","conflict"].map(key=><marker key={key} id={"gantt-"+key} viewBox="0 0 6 6" refX="5" refY="3" markerWidth="5" markerHeight="5" orient="auto">
            <path d="M0 0L6 3L0 6Z" fill={key==="normal"?"var(--g-wire)":"var(--danger)"}/></marker>)}</defs>
          {ticks.map(t=><g key={t.day}>
            {t.weekend&&<rect x={x(t.day)} y={offset.y} width={zoom} height={size.height} fill="var(--g-weekend)"/>}
            <path d={"M"+Math.round(x(t.day))+" "+offset.y+"v"+size.height} stroke="var(--g-rule)"/>
          </g>)}
          {today>=left-1&&today<=right&&<path d={"M"+x(today+.5)+" "+offset.y+"v"+size.height} stroke="var(--brand)" strokeWidth={1.6}/>}
          {links&&edges.map(({source,target,conflict})=>{
            if(Math.max(source,target)<from||Math.min(source,target)>=to)return null;
            const a=rows[source],b=rows[target],key=conflict?"conflict":"normal";
            return <path key={source+"-"+target} className="gantt-link" fill="none" stroke={conflict?"var(--danger)":"var(--g-wire)"}
              opacity={active&&positions.has(active)&&a.topic.id!==active&&b.topic.id!==active&&!conflict ? .52 : 1}
              strokeWidth={1.5} strokeDasharray={conflict?"4 3":undefined} markerEnd={"url(#gantt-"+key+")"}
              d={dependencyPath(barAt(source)!,(source+.5)*height,barAt(target)!,(target+.5)*height,height)}/>;
          })}
        </svg>
        {rows.slice(from,to).map((row,i)=>taskRow(row,from+i))}
        {!rows.length&&<div className="gantt-empty">{filtering?"没有匹配的任务，试试清除筛选。":"点击「新增任务」开始排期，也可以先在大纲里拆分任务。"}</div>}
        {preview&&<output className="gantt-preview" style={{left:offset.x+size.labels+10,top:offset.y+8}}>{preview.hint}</output>}
      </div>
    </div>
  </div>;
}

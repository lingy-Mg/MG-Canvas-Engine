import {calendarDay,offsetCalendarDate} from "../core/calendar-date.ts";
import type {Reference,Field,Interaction} from "../core/interactions.ts";
import type {BoardDocument} from "../core/document.ts";
import {applyWrites,lookup,shiftDates} from "../features/interaction-edits.ts";
import {scheduleEntry,previewDependencies,setPredecessor} from "../features/task-dependencies.ts";
import type {Write} from "../features/interaction-edits.ts";
import {readField,statusNames} from "../features/interaction-values.ts";
import {dialog,el,btn,choose,input,row,labelled,names} from "./interaction-ui.ts";
import type {Apply,Host} from "./interaction-ui.ts";

import {taskWindow,scopeOf,taskKey} from "../features/task-view.ts";
import type {TaskRow as Task} from "../features/task-view.ts";
import {reviewMerge} from "./interaction-merge.ts";

function tasks(doc:BoardDocument,hidden:ReadonlySet<string>,collapsed:Set<string>,control?:Interaction){
  const {roots,fixed}=scopeOf(control);
  const get=(id:string)=>hidden.has(id)?undefined:doc.objects[id];
  const all=taskWindow(get,roots.length||fixed.length?roots:doc.order.flatMap(id=>{
    const item=get(id);
    return item?.kind==="mindmap"||item?.interaction?.task?[{id}]:[];
  }),fixed,Infinity);
  const parents:Task[]=[],out:Task[]=[];
  let skip=Infinity;
  for(const row of all){
    if(row.depth<=skip){
      out.push(row);
      skip=collapsed.has(taskKey(row.ref))?row.depth:Infinity;
    }
    while(parents.length>row.depth)roll(parents.pop()!);
    if(row.branch)parents.push(row);
    else if(row.date){row.earliest=row.date;row.latest=row.endDate??row.date;roll(row);}
  }
  while(parents.length)roll(parents.pop()!);
  function roll(t:Task){
    const p=parents.at(-1);
    if(!p||!t.earliest)return;
    if(!p.earliest||p.earliest>t.earliest)p.earliest=t.earliest;
    if(!p.latest||p.latest<t.latest!)p.latest=t.latest;
  }
  return out;
}
function taskDetails(host:Host,t:Task,apply:Apply){
  const e=host.editor,doc=e.doc,get=lookup(doc),d=dialog(host,"任务详情","mi-small");
  if(!t.ref.topicId)d.body.append(btn("绑定到已有脑图任务",()=>reviewMerge(host,t.ref.id,d.close)));
  const editors=new Map<Field,HTMLInputElement>();
  for(const [field,label] of [["text","名称"],["owner","负责人"],["priority","优先级"],["tags","标签"]] as const){
    const edit=input(readField(get,t.ref,field));
    editors.set(field,edit);d.body.append(labelled(label,edit));
  }
  const info=scheduleEntry(get,t.ref)!,all=tasks(doc,e.hiddenIds,new Set());
  const query=input("","search","按名称筛选前置任务"),select=el("select"),gap=input(String(info.gap??0),"number");
  gap.min="0";gap.max="36500";
  let current=info.after;
  function options(){
    const match=query.value.trim().toLowerCase();
    const list=[new Option("无前置任务","")];
    let selected="";
    for(let i=0;i<all.length;i++){
      const {name,ref}=all[i];
      if(ref.id===t.ref.id&&ref.topicId===t.ref.topicId)continue;
      const chosen=current&&!current.lost&&ref.id===current.id&&ref.topicId===current.topicId;
      if(!chosen&&(list.length>100||match&&!name.toLowerCase().includes(match)))continue;
      if(chosen)selected=String(i);
      list.push(new Option(name.slice(0,65)+" · "+(ref.topicId??ref.id),String(i)));
    }
    if(current&&!selected){selected="lost";list.push(new Option("前置任务不可用","lost"));}
    select.replaceChildren(...list);select.value=selected;
  }
  query.oninput=options;options();
  select.onchange=()=>{current=select.value===""?undefined:select.value==="lost"?info.after:all[Number(select.value)]?.ref;};
  d.body.append(query,row(labelled("前置任务",select),labelled("间隔天数",gap)),
    el("p","间隔为 0 时，最早从前置任务结束次日开始。点击「检查依赖」后可预演顺延。"));
  d.foot.append(btn("取消",d.close),btn("保存",()=>{
    try{
      if(e.doc!==doc)throw new Error("任务已更新，请重新打开");
      const changes=Array.from(editors,([field,edit])=>({target:t.ref,field,value:edit.value}));
      const days=current?Number(gap.value):0;
      if(current?.id===info.after?.id&&current?.topicId===info.after?.topicId&&current?.lost===info.after?.lost&&days===(info.gap??0))
        apply(changes,"编辑任务详情");
      else{
        const draft=applyWrites(get,changes);
        const value=setPredecessor(id=>draft.get(id)??get(id),t.ref,current,days);
        if(!e.commitEdit({label:"编辑任务与前置关系",patches:[{op:"putObject",value}]},e.generation))
          throw new Error("未能更新，请检查任务内容、自动联动和锁定状态");
      }
      d.close();
    }catch(err){d.error(err);}
  },"primary"));
}

/** The grid is redrawn when a collaborator edits the board. Preserve the pending
 * input separately, and only apply the reviewed value to the latest revision. */
function reviewDraft(host:Host,apply:Apply,write:Write,name:string){
  const e=host.editor,{target,field,value}=write,d=dialog(host,"核对未提交的修改","mi-small");
  const latest=el("p"),edit=input(value,field==="progress"?"number":field==="date"||field==="endDate"?"date":"text"),title=names[field];
  const confirm=btn("应用草稿",()=>{
    try{
      if(refresh())throw new Error("画板再次更新，请核对最新值");
      if(confirm.disabled)throw new Error("任务已失效、锁定或隐藏");
      apply([{target,field,value:edit.value}],"核对甘特任务");
      d.close();
    }catch(err){d.error(err);}
  },"primary");
  let revision=-1,visibility=-1,locks=-1;
  function refresh(){
    if(revision===e.history.revision&&visibility===e.visibilityRevision&&locks===e.lockRevision)return false;
    revision=e.history.revision;visibility=e.visibilityRevision;locks=e.lockRevision;
    const get=lookup(e.doc),current=e.isHidden(target.id)?undefined:readField(get,target,field);
    latest.textContent=current===undefined?"任务已失效或隐藏":(readField(get,target,"text")||name)+" · 最新"+title+"　"+(current||"空");
    confirm.disabled=current===undefined||e.isLocked(target.id);
    return true;
  }
  d.body.append(el("p","编辑期间画板发生变化，草稿尚未写入。"),latest,labelled("草稿 · "+title,edit));
  d.foot.append(btn("放弃草稿",d.close),confirm);
  refresh();
  const unsub=e.listen(refresh);
  d.signal.addEventListener("abort",unsub,{once:true});
}

function reviewSchedule(host:Host,apply:Apply){
  const e=host.editor,doc=e.doc,revision=e.history.revision,hidden=e.visibilityRevision;
  const d=dialog(host,"检查依赖与预演顺延"),get=lookup(doc);
  d.foot.append(btn("取消",d.close));
  try{
    const all=tasks(doc,e.hiddenIds,new Set());
    const plan=previewDependencies(get,all.map(t=>t.ref));
    d.body.append(el("p","检查整板可见任务，包含折叠项，保持原工期。共 "+plan.changes.length+" 项需要顺延。"),
      el("p","前置任务失效或不可见 "+plan.missing+" 项，未排期关系 "+plan.unscheduled+" 条。"));
    for(const change of plan.changes){
      const label=readField(get,change.target,"text")??"任务";
      d.body.append(el("div",label+"　"+change.from+" → "+change.to+(change.end?" 至 "+change.end:""),"mi-block"));
    }
    if(plan.writes.length)d.foot.append(btn("确认顺延",()=>{
      try{
        if(e.doc!==doc||e.history.revision!==revision||e.visibilityRevision!==hidden)throw new Error("画板已更新，请重新检查依赖");
        apply(plan.writes,"按依赖顺延任务");d.close();
      }catch(error){d.error(error);}
    },"primary"));
  }catch(err){d.error(err);}
}

export function openGantt(host:Host,apply:Apply,create:()=>void,focus?:Reference,control?:Interaction){
  const e=host.editor,d=dialog(host,"任务甘特图","mi-wide");
  const localDay=(date:Date)=>Date.UTC(date.getFullYear(),date.getMonth(),date.getDate())/86400000;
  let today=localDay(new Date()),timer=0,markers:number[]=[];
  const prefs=control?.settings,states=Object.fromEntries(Object.entries(statusNames).map(([k,v],i)=>[k,prefs?.statusLabels?.[i]||v]));
  const columns=(prefs?.columns??[]) as Field[];
  const more=el("details"),filters=(["owner","priority","tags"] as const).map(field=>({field,box:input("","text",names[field])}));
  more.append(el("summary","组合筛选"),row(...filters.map(({box,field})=>labelled(names[field],box))));
  const search=input(control?.command==="filter"?control.value:"","search","搜索任务、负责人、标签"),filter=choose({all:"全部状态",...states,unscheduled:"未排期",late:"逾期"});
  const scale=choose({auto:"自动刻度",day:"按日",week:"按周",month:"按月"},control?.settings?.scale);
  const selected=new Set<string>(),selectedCount=el("span");
  const range=choose({scope:"当前范围",board:"全画板"});
  range.hidden=!control;
  const isLate=(t:Task)=>!!t.date&&calendarDay(t.endDate??t.date)!<today&&readField(lookup(doc),t.ref,"completed")!=="true";
  const sort=choose({tree:"脑图顺序",date:"开始日排序"}),count=el("span","","mi-side"),grid=el("div","","mi-gantt");
  const pageSize=36,collapsed=new Set<string>();
  let editing:{write:Write;name:string}|undefined;
  let renderRevision=0,page=0,doc=e.doc,source=tasks(doc,e.hiddenIds,collapsed,control),view:Task[]=[],first=0,span=1;
  if(focus)page=Math.max(0,Math.floor(source.findIndex(t=>t.ref.id===focus.id&&t.ref.topicId===focus.topicId)/pageSize));
  const prev=btn("上一页",()=>{page--;draw();}),next=btn("下一页",()=>{page++;draw();});
  function batch(){
    const confirm=dialog(host,"批量调整任务"),snapshot=doc;
    const scope=choose({view:"当前筛选的末级任务",...(selected.size?{checked:"所选行中的末级任务"}:{}),whole:"范围内全部末级任务（含折叠和未匹配）"},selected.size?"checked":"view");
    const all=tasks(doc,e.hiddenIds,new Set(),range.value==="board"?undefined:control).filter(t=>!t.branch);
    const visible=new Set(source.map(t=>taskKey(t.ref)));
    const folded=all.filter(t=>!visible.has(taskKey(t.ref))).length;
    let members:Task[]=[];
    const action=choose({done:"完成",open:"重开",shift:"平移天数",duration:"统一工期",sequence:"按显示顺序排期",clear:"清除排期"});
    const days=input("1","number"),begin=input("","date"),weekends=input("","checkbox"),summary=el("div","","mi-block");
    const preview=()=>{
      members=scope.value==="whole"?all:view.filter(t=>!t.branch&&(scope.value!=="checked"||selected.has(taskKey(t.ref))));
      const skip=members.filter(t=>!t.date&&["shift","duration"].includes(action.value)).length;
      summary.replaceChildren(el("p","将处理 "+(members.length-skip)+" 项，跳过未排期 "+skip+" 项。范围内折叠 "+folded+" 项，"+
        (scope.value==="whole"?"已包含":"已排除")+"。本次未选中 "+(all.length-members.length)+" 项。"));
      for(const t of members.slice(0,40))summary.append(el("small",t.name+"　"+(t.date??"未排期")));
      if(members.length>40)summary.append(el("p","另有 "+(members.length-40)+" 项"));
    };
    scope.onchange=action.onchange=preview;preview();
    confirm.body.append(labelled("批量范围",scope),row(action,labelled("调整天数或工期",days)),row(labelled("顺排开始日",begin),labelled("起始日避开周末",weekends)),summary);
    confirm.foot.append(btn("取消",confirm.close),btn("确认批量调整",()=>{
      try{
        if(e.doc!==snapshot)throw new Error("画板已更新，请重新确认");
        const writes:Write[]=[],n=Number(days.value);
        let date=begin.value;
        for(const t of members){
          const target=t.ref;
          if(action.value==="shift"){if(t.date)writes.push(...shiftDates(lookup(doc),target,n));}
          else if(action.value==="duration"){if(t.date)writes.push({target,field:"duration",value:days.value});}
          else if(action.value==="sequence"){
            if(calendarDay(date)===undefined||!Number.isInteger(n)||n<1)throw new Error("请检查顺排开始日和工期");
            const dow=new Date(date+"T00:00:00Z").getUTCDay();
            if(weekends.checked&&(dow===0||dow===6))date=offsetCalendarDate(date,dow===6?2:1)??"";
            if(!date)throw new Error("日期超出范围");
            writes.push({target,field:"date",value:date},{target,field:"duration",value:String(n)});
            date=offsetCalendarDate(date,n)??"";
          }else if(action.value==="clear")writes.push({target,field:"date",value:""});
          else writes.push({target,field:"completed",value:String(action.value==="done")});
          if(writes.length>256)throw new Error("写入超过 256 个字段，请缩小范围");
        }
        if(!writes.length)throw new Error("没有可调整的任务");
        apply(writes,"批量调整甘特任务");confirm.close();
      }catch(error){confirm.error(error);}
    },"primary"));
  }
  d.body.append(row(search,filter,sort,range,scale,selectedCount,btn("批量调整",batch),btn("清空选择",()=>{selected.clear();draw();}),btn("检查依赖",()=>reviewSchedule(host,apply)),btn("新增独立任务",()=>{d.close();create();})),
    more,el("p","点击名称编辑负责人和标签。拖动条形改期，拖两端调整起止日。仅有开始日表示里程碑。"),grid);
  d.foot.append(count,prev,next,btn("撤销",()=>e.undo()),btn("重做",()=>e.redo()),btn("关闭",d.close,"primary"));
  const update=(writes:Write[])=>{
    try{
      if(e.doc!==doc)throw new Error("画板已更新，请重试");
      d.message.textContent="";
      if(!apply(writes,"调整甘特任务"))draw();
    }catch(error){d.error(error);draw();}
  };
  function track(task:Task,progress:string,done:boolean){
    const lane=el("div","","mi-track");
    for(const percent of markers){
      const line=el("i","","mi-tick");line.style.left=percent+"%";lane.append(line);
    }
    if(today>=first&&today<first+span){
      const todayMark=el("i","","mi-today");todayMark.style.left=100*(today-first)/span+"%";todayMark.title="今天";lane.append(todayMark);
    }
    if(task.branch&&task.earliest){
      const summary=el("div","","mi-summary"),a=calendarDay(task.earliest)!,b=calendarDay(task.latest)!;
      summary.style.left=100*(a-first)/span+"%";summary.style.width=100*(b-a+1)/span+"%";
      summary.title="分支汇总 · "+task.earliest+" 至 "+task.latest;lane.append(summary);
    }
    if(!task.date&&task.hint){
      const hint=btn("沿用 "+task.hint,()=>{
        if(!window.confirm("将上级排期复制为独立日期，后续可单独调整。"))return;
        update([{target:task.ref,field:"date",value:task.hint!},...(task.hintEnd?[{target:task.ref,field:"endDate" as const,value:task.hintEnd}]:[])]);
      });
      hint.title="参考上级日期 · "+task.hint+(task.hintEnd?" 至 "+task.hintEnd:"");
      hint.disabled=e.isLocked(task.ref.id);
      lane.append(hint);
    }
    if(!task.date)return lane;
    const start=calendarDay(task.date)!,end=calendarDay(task.endDate??task.date)!;
    const bar=el("div","","mi-span"),left=el("i"),right=el("i");
    const place=(a:number,b:number)=>{
      bar.style.left=(100*(a-first)/span)+"%";
      bar.style.width="max(16px,"+(100*(b-a+1)/span)+"%)";
    };
    place(start,end);bar.dataset.done=String(done);
    bar.style.setProperty("--progress",progress+"%");
    if(isLate(task))bar.dataset.late="true";
    bar.title=task.name+" · "+task.date+(task.endDate?" — "+task.endDate:"")+" · "+progress+"%";
    bar.append(left,el("span",!task.endDate?"◆":(end-start+1)/span>.12?progress+"%":""),right);lane.append(bar);
    bar.onpointerdown=event=>{
      if(event.button!==0||e.isLocked(task.ref.id))return;
      event.preventDefault();bar.setPointerCapture(event.pointerId);
      const from=event.target===left,to=event.target===right,width=lane.clientWidth,base=doc;
      let delta=0;
      const stop=()=>{bar.onpointermove=bar.onpointerup=bar.onlostpointercapture=null;place(start,end);};
      bar.onlostpointercapture=stop;
      bar.onpointermove=move=>{
        delta=Math.round((move.clientX-event.clientX)*span/width);
        if(from)delta=Math.min(delta,end-start);
        if(to)delta=Math.max(delta,start-end);
        place(start+(to?0:delta),end+(from?0:delta));
        d.message.textContent=(offsetCalendarDate(task.date!,to?0:delta)??"超出范围")+" — "+
          (offsetCalendarDate(task.endDate??task.date!,from?0:delta)??"超出范围");
      };
      bar.onpointerup=()=>{
        stop();d.message.textContent="";
        if(!delta||doc!==base)return;
        try{
          if(!from&&!to)update(shiftDates(lookup(doc),task.ref,delta));
          else{
            const value=offsetCalendarDate(from?task.date!:task.endDate??task.date!,delta);
            if(!value)throw new Error("日期超出范围");
            const writes:Write[]=[{target:task.ref,field:from?"date":"endDate",value}];
            if(from&&!task.endDate)writes.push({target:task.ref,field:"endDate",value:task.date!});
            update(writes);
          }
        }catch(err){d.error(err);}
      };
    };
    return lane;
  }
  function draw(){
    const rendered=++renderRevision;
    const get=lookup(doc),top=grid.scrollTop,x=grid.scrollLeft;
    const pages=Math.max(1,Math.ceil(view.length/pageSize));page=Math.max(0,Math.min(page,pages-1));
    selectedCount.textContent="已选 "+selected.size;
    count.textContent=view.length+" 项　"+(page+1)+" / "+pages+" 页";
    prev.disabled=!page;next.disabled=page>=pages-1;
    const head=el("div","","mi-line");
    function style(line:HTMLElement){
      if(!columns.length)return;
      line.style.gridTemplateColumns="220px 102px 72px 142px 142px "+"120px ".repeat(columns.length)+"minmax(340px,1fr)";
      line.style.minWidth=(1070+126*columns.length)+"px";
    }
    style(head);
    for(const label of ["任务","状态","进度 %","开始日","结束日",...columns.map(key=>names[key]),first||span>1?
      new Date(first*86400000).toISOString().slice(0,10)+"　—　"+new Date((first+span-1)*86400000).toISOString().slice(0,10):"日历"])head.append(el("strong",label));
    const ticks=head.lastElementChild as HTMLElement;
    markers=[];
    if(view.length&&span>=1){
      const mode=scale.value==="auto"?span>100?"month":span>20?"week":"day":scale.value;
      const every=mode==="day"?1:mode==="week"?7:30;
      const step=Math.max(1,Math.ceil(span/every/6))*every;
      const stamp=(n:number)=>new Date(n*86400000).toISOString().slice(0,10);
      ticks.title=ticks.textContent??"";ticks.className="mi-ticks";
      if(first||span>1){
        ticks.replaceChildren();
        const monthStep=Math.max(1,Math.ceil(span/30/6));
        for(let n=first;n<first+span;){
          const tick=el("span",mode==="month"?stamp(n).slice(0,7):stamp(n).slice(5));
          const pos=100*(n-first)/span;
          markers.push(pos);tick.style.left=pos+"%";ticks.append(tick);
          if(mode==="month"){
            const date=new Date(n*86400000);
            date.setUTCMonth(date.getUTCMonth()+monthStep,1);n=date.getTime()/86400000;
          }else n+=step;
        }
      }
    }
    grid.replaceChildren(head);
    if(!view.length)grid.append(el("p","没有匹配任务。可新增独立任务，或在画布中创建脑图。"));
    for(const task of view.slice(page*pageSize,page*pageSize+pageSize)){
      const target=task.ref,key=taskKey(target),locked=e.isLocked(target.id);
      const item=el("div","","mi-line"),title=el("div","","mi-task");
      const done=input("","checkbox"),name=btn(task.name||"未命名",()=>taskDetails(host,task,apply));
      const select=input("","checkbox");
      select.disabled=task.branch;select.checked=selected.has(key);select.setAttribute("aria-label",task.name+" · 选中行");
      select.onchange=()=>{if(select.checked)selected.add(key);else selected.delete(key);selectedCount.textContent="已选 "+selected.size;};
      title.append(select);
      const write=(field:Field,value:string)=>update([{target,field,value}]);
      title.style.paddingLeft=Math.min(56,task.depth*12)+"px";name.title=task.name;
      if(task.branch)title.append(btn(collapsed.has(key)?"▸":"▾",()=>{
        if(collapsed.has(key))collapsed.delete(key);else collapsed.add(key);refresh();
      }));
      done.checked=readField(get,target,"completed")==="true";done.disabled=locked;
      done.indeterminate=task.branch&&!done.checked&&!readField(get,target,"count")!.startsWith("0/");
      done.onchange=()=>write("completed",String(done.checked));title.append(done,name);
      const locate=btn("↗",()=>{d.close();host.locate(target);},"mi-locate");
      locate.setAttribute("aria-label","定位 "+task.name);title.append(locate);
      if(isLate(task))name.textContent="逾期 · "+task.name;
      const status=choose(states,readField(get,target,"status")),progress=input(readField(get,target,"progress"),"number");
      const start=input(task.date,"date"),end=input(task.endDate,"date");
      status.disabled=progress.disabled=task.branch||locked;progress.min="0";progress.max="100";
      start.disabled=locked;end.disabled=locked||!task.date;
      for(const [label,control] of [["完成",done],["状态",status],["进度",progress],["开始日",start],["结束日",end]] as const)
        control.setAttribute("aria-label",task.name+" · "+label);
      status.onchange=()=>write("status",status.value);
      for(const [field,edit] of [["progress",progress],["date",start],["endDate",end]] as const){
        const initial=edit.value;
        edit.oninput=()=>{editing=edit.value===initial?undefined:{write:{target,field,value:edit.value},name:task.name};};
        edit.onchange=()=>{
          // Replacing a focused input can fire change synchronously before the node detaches.
          if(rendered!==renderRevision||!edit.isConnected)return;
          editing=undefined;
          write(field,edit.value);
        };
      }
      const color=prefs?.statusColors?.[Object.keys(states).indexOf(status.value)];
      if(color)status.style.borderLeft="4px solid "+color;
      style(item);
      item.append(title,status,progress,start,end);
      for(const field of columns){
        const cell=input(readField(get,target,field));
        cell.disabled=locked;cell.setAttribute("aria-label",task.name+" · "+names[field]);
        cell.oninput=()=>{editing={write:{target,field,value:cell.value},name:task.name};};
        cell.onchange=()=>{if(rendered===renderRevision&&cell.isConnected){editing=undefined;write(field,cell.value);}};
        item.append(cell);
      }
      item.append(track(task,progress.value,done.checked));grid.append(item);
    }
    grid.scrollTo(x,top);
  }
  function refresh(){
    doc=e.doc;source=tasks(doc,e.hiddenIds,collapsed,range.value==="board"?undefined:control);filterRows();
  }
  const terms=new WeakMap<Task,string>();
  function filterRows(){
    const get=lookup(doc),query=search.value.toLowerCase();
    const required=filters.filter(f=>f.box.value.trim()).map(f=>({field:f.field,term:f.box.value.trim().toLowerCase()}));
    view=source.filter(t=>{
      if(query){
        let text=terms.get(t);
        if(!text)terms.set(t,text=[t.name,...filters.map(f=>readField(get,t.ref,f.field))].join(" ").toLowerCase());
        if(!text.includes(query))return false;
      }
      if(required.some(f=>!readField(get,t.ref,f.field)?.toLowerCase().includes(f.term)))return false;
      return filter.value==="all"||(filter.value==="late"?isLate(t):filter.value==="unscheduled"?!t.date:readField(get,t.ref,"status")===filter.value);
    });
    if(sort.value==="date")view.sort((a,b)=>(a.date??"~").localeCompare(b.date??"~"));
    let lo=Infinity,hi=-Infinity;
    for(const t of view){
      if(t.date){lo=Math.min(lo,calendarDay(t.date)!);hi=Math.max(hi,calendarDay(t.endDate??t.date)!);}
      if(t.earliest){lo=Math.min(lo,calendarDay(t.earliest)!);hi=Math.max(hi,calendarDay(t.latest)!);}
    }
    first=Number.isFinite(lo)?lo:0;span=Math.max(1,hi-lo+1);
    draw();
  }
  scale.onchange=draw;range.onchange=()=>{page=0;selected.clear();refresh();};
  search.oninput=filter.onchange=sort.onchange=()=>{page=0;filterRows();};
  for(const {box} of filters)box.oninput=()=>{page=0;filterRows();};
  const scope=scopeOf(control),ids=new Set([...scope.roots,...scope.fixed].map(t=>t.id));
  let locks=e.lockRevision,visibility=e.visibilityRevision;
  const unsub=e.listen(change=>{
    if(!d.panel.open||e.doc===doc&&locks===e.lockRevision&&visibility===e.visibilityRevision)return;
    if(change&&locks===e.lockRevision&&visibility===e.visibilityRevision&&!change.orderChanged){
      const relevant=(id:string)=>{
        if(ids.size&&range.value!=="board"&&!ids.has(id))return false;
        const a=doc.objects[id],b=e.doc.objects[id];
        return a?.kind==="mindmap"||b?.kind==="mindmap"||!!a?.interaction?.task||!!b?.interaction?.task;
      };
      if(!change.added.some(relevant)&&!change.updated.some(relevant)&&!change.removed.some(relevant)){
        doc=e.doc;return;
      }
    }
    const pending=editing;editing=undefined;
    locks=e.lockRevision;visibility=e.visibilityRevision;refresh();
    if(pending)reviewDraft(host,apply,pending.write,pending.name);
  });
  function checkDay(){
    clearTimeout(timer);
    const now=new Date(),next=localDay(now);
    if(next!==today&&!editing){today=next;filterRows();}
    now.setHours(24,0,0,50);timer=window.setTimeout(checkDay,Math.max(1000,now.getTime()-Date.now()));
  }
  d.signal.addEventListener("abort",()=>{unsub();clearTimeout(timer);},{once:true});
  window.addEventListener("focus",checkDay,{signal:d.signal});
  filterRows();checkDay();
}

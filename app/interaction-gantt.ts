import {tr} from "./i18n.ts";
import {calendarDay,offsetCalendarDate,validDateRange} from "../core/calendar-date.ts";
import {allocateId} from "../core/id.ts";
import {boxBounds,type Point} from "../core/geometry.ts";
import {ganttTicks,isGantt} from "../features/gantt-overview.ts";
import {newComponent} from "../features/components.ts";
import {ganttSettings} from "./interaction-gantt-settings.ts";
import type {Reference,Field,Interaction} from "../core/interactions.ts";
import type {BoardDocument} from "../core/document.ts";
import {applyWrites,lookup,shiftDates} from "../features/interaction-edits.ts";
import {scheduleEntry,previewDependencies,setPredecessor} from "../features/task-dependencies.ts";
import type {Write} from "../features/interaction-edits.ts";
import {enabled,readField,statusNames} from "../features/interaction-values.ts";
import {dialog,el,btn,choose,input,row,labelled,names} from "./interaction-ui.ts";
import type {Apply,Host,Request} from "./interaction-ui.ts";

import {scheduleRows,scopeOf,taskKey,isTaskSource} from "../features/task-view.ts";
import type {TaskRow as Task} from "../features/task-view.ts";
import {reviewMerge} from "./interaction-merge.ts";

function tasks(doc:BoardDocument,hidden:ReadonlySet<string>,collapsed:Set<string>,control?:Interaction){
  const all=scheduleRows(lookup(doc),doc.order,control,Infinity,hidden);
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
  const e=host.editor,doc=e.doc,get=lookup(doc),d=dialog(host,tr("任务详情"),"mi-small");
  if(!t.ref.topicId)d.body.append(btn(tr("绑定到已有脑图任务"),()=>reviewMerge(host,t.ref.id,d.close)));
  else{
    const source=doc.objects[t.ref.id];
    if(source?.kind==="mindmap"){
      const name=source.topics[source.rootId].text.trim()||tr("未命名主题");
      d.body.append(el("p",tr("关联脑图「")+name+tr("」。保存后会同步更新原主题。"),"mi-task-source"));
    }
  }
  const editors=new Map<Field,HTMLInputElement>();
  for(const [field,label] of [["text",tr("名称")],["owner",tr("负责人")],["priority",tr("优先级")],["tags",tr("标签")]] as const){
    const edit=input(readField(get,t.ref,field));
    editors.set(field,edit);d.body.append(labelled(label,edit));
  }
  const info=scheduleEntry(get,t.ref)!,all=tasks(doc,e.hiddenIds,new Set());
  const query=input("","search",tr("按名称筛选前置任务")),select=el("select"),gap=input(String(info.gap??0),"number");
  gap.min="0";gap.max="36500";
  let current=info.after;
  function options(){
    const match=query.value.trim().toLowerCase();
    const list=[new Option(tr("无前置任务"),"")];
    let selected="";
    for(let i=0;i<all.length;i++){
      const {name,ref}=all[i];
      if(ref.id===t.ref.id&&ref.topicId===t.ref.topicId)continue;
      const chosen=current&&!current.lost&&ref.id===current.id&&ref.topicId===current.topicId;
      if(!chosen&&(list.length>100||match&&!name.toLowerCase().includes(match)))continue;
      if(chosen)selected=String(i);
      list.push(new Option(name.slice(0,65)+" · "+(ref.topicId??ref.id),String(i)));
    }
    if(current&&!selected){selected="lost";list.push(new Option(tr("前置任务不可用"),"lost"));}
    select.replaceChildren(...list);select.value=selected;
  }
  query.oninput=options;options();
  select.onchange=()=>{current=select.value===""?undefined:select.value==="lost"?info.after:all[Number(select.value)]?.ref;};
  d.body.append(query,row(labelled(tr("前置任务"),select),labelled(tr("间隔天数"),gap)),
    el("p",tr("间隔为 0 时，最早从前置任务结束次日开始。点击「检查依赖」后可预演顺延。")));
  d.foot.append(btn(tr("取消"),d.close),btn(tr("保存"),()=>{
    try{
      if(e.doc!==doc)throw new Error(tr("任务已更新，请重新打开"));
      if(e.isLocked(t.ref.id)||e.isHidden(t.ref.id))throw new Error(tr("任务已更新，请重新打开"));
      const changes=Array.from(editors,([field,edit])=>({target:t.ref,field,value:edit.value}));
      const days=current?Number(gap.value):0;
      if(current?.id===info.after?.id&&current?.topicId===info.after?.topicId&&current?.lost===info.after?.lost&&days===(info.gap??0))
        apply(changes,tr("编辑任务详情"));
      else{
        const draft=applyWrites(get,changes);
        const value=setPredecessor(id=>draft.get(id)??get(id),t.ref,current,days);
        if(!e.commitEdit({label:tr("编辑任务与前置关系"),patches:[{op:"putObject",value}]},e.generation))
          throw new Error(tr("未能更新，请检查任务内容、自动联动和锁定状态"));
      }
      d.close();
    }catch(err){d.error(err);}
  },"primary"));
}

/** The grid is redrawn when a collaborator edits the board. Preserve the pending
 * input separately, and only apply the reviewed value to the latest revision. */
function reviewDraft(host:Host,apply:Apply,write:Write,name:string){
  const e=host.editor,{target,field,value}=write,d=dialog(host,tr("核对未提交的修改"),"mi-small");
  const latest=el("p"),edit=input(value,field==="progress"?"number":field==="date"||field==="endDate"?"date":"text"),title=names[field];
  const confirm=btn(tr("应用草稿"),()=>{
    try{
      if(refresh())throw new Error(tr("画板再次更新，请核对最新值"));
      if(confirm.disabled)throw new Error(tr("任务已失效、锁定或隐藏"));
      apply([{target,field,value:edit.value}],tr("核对甘特任务"));
      d.close();
    }catch(err){d.error(err);}
  },"primary");
  let revision=-1,visibility=-1,locks=-1;
  function refresh(){
    if(revision===e.history.revision&&visibility===e.visibilityRevision&&locks===e.lockRevision)return false;
    revision=e.history.revision;visibility=e.visibilityRevision;locks=e.lockRevision;
    const get=lookup(e.doc),current=e.isHidden(target.id)?undefined:readField(get,target,field);
    latest.textContent=current===undefined?tr("任务已失效或隐藏"):(readField(get,target,"text")||name)+tr(" · 最新")+title+"　"+(current||tr("空"));
    confirm.disabled=current===undefined||e.isLocked(target.id);
    return true;
  }
  d.body.append(el("p",tr("编辑期间画板发生变化，草稿尚未写入。")),latest,labelled(tr("草稿 · ")+title,edit));
  d.foot.append(btn(tr("放弃草稿"),d.close),confirm);
  refresh();
  const unsub=e.listen(refresh);
  d.signal.addEventListener("abort",unsub,{once:true});
}

function reviewSchedule(host:Host,apply:Apply){
  const e=host.editor,doc=e.doc,revision=e.history.revision,hidden=e.visibilityRevision;
  const d=dialog(host,tr("检查依赖与预演顺延")),get=lookup(doc);
  d.foot.append(btn(tr("取消"),d.close));
  try{
    const all=tasks(doc,e.hiddenIds,new Set());
    const plan=previewDependencies(get,all.map(t=>t.ref));
    d.body.append(el("p",tr("检查整板可见任务，包含折叠项，保持原工期。共 ")+plan.changes.length+tr(" 项需要顺延。")),
      el("p",tr("前置任务失效或不可见 ")+plan.missing+tr(" 项，未排期关系 ")+plan.unscheduled+tr(" 条。")));
    for(const change of plan.changes){
      const label=readField(get,change.target,"text")??tr("任务");
      d.body.append(el("div",label+"　"+change.from+" → "+change.to+(change.end?tr(" 至 ")+change.end:""),"mi-block"));
    }
    if(plan.writes.length)d.foot.append(btn(tr("确认顺延"),()=>{
      try{
        if(e.doc!==doc||e.history.revision!==revision||e.visibilityRevision!==hidden)throw new Error(tr("画板已更新，请重新检查依赖"));
        apply(plan.writes,tr("按依赖顺延任务"));d.close();
      }catch(error){d.error(error);}
    },"primary"));
  }catch(err){d.error(err);}
}

export function openChart(host:Host,{kind,id,point,task}:Request,apply:Apply){
  const e=host.editor,item=id?e.doc.objects[id]:undefined;
  const available=(key:string)=>!!e.doc.objects[key]&&!e.isHidden(key)&&!e.isLocked(key);
  if(id&&(!isGantt(item)||!available(id)||!e.isInEditingScope(id)))return;
  if(kind==="gantt-settings"){
    if(isGantt(item))ganttSettings(host,item);
    return;
  }
  const chart=isGantt(item)?item:undefined;
  const c=chart?.interaction;
  if(chart&&c&&(c.disabled||c.settings?.readOnly||c.settings?.feedback==="loading"||!enabled(lookup(e.doc),chart.id,c)))
    return host.notify(tr("甘特图只读或条件不满足"),true);
  openGantt(host,apply,point,chart?.interaction,chart?.id,task);
}

function newTask(host:Host,point:Point,chartId:string|undefined,done:()=>void){
  const e=host.editor,doc=e.doc,d=dialog(host,tr("新增独立任务"),"mi-small");
  const title=input(),start=input("","date"),end=input("","date");
  d.body.append(labelled(tr("显示名称"),title),row(labelled(tr("开始日"),start),labelled(tr("结束日"),end)));
  d.foot.append(btn(tr("取消"),d.close),btn(tr("保存"),()=>{
    if(doc!==e.doc)return d.error(tr("画板已更新，请重新确认"));
    if(!title.value.trim()||!validDateRange(start.value||undefined,end.value||undefined))
      return d.error(tr("请检查任务名称和起止日期"));
    const base=newComponent("task",allocateId("task"),point);
    const chart=chartId?doc.objects[chartId]:undefined,bounds=isGantt(chart)?boxBounds(chart):undefined;
    const at={x:Math.round(bounds?.min.x??point.x-base.width/2),y:Math.round(bounds?bounds.max.y+14:point.y-base.height/2)};
    const occupied=new Set(doc.order.flatMap(id=>{
      const item=doc.objects[id];
      return item.kind==="shape"&&item.interaction?.task&&item.at.x===at.x?[item.at.y]:[];
    }));
    while(occupied.has(at.y))at.y+=base.height+10;
    const task={...(start.value?{date:start.value}:{}),...(end.value?{endDate:end.value}:{})};
    const value={...base,at,label:title.value.trim(),interaction:{...base.interaction,task}};
    if(!e.commitEdit({label:tr("新增独立任务"),patches:[{op:"putObject",value}]},e.generation))
      return d.error(tr("未能更新，请检查任务内容、自动联动和锁定状态"));
    d.close();done();
  },"primary"));
  title.focus();
}

export function openGantt(host:Host,apply:Apply,point:Point,control?:Interaction,chartId?:string,selectedTask?:Reference){
  const focus=selectedTask??control?.target;
  const e=host.editor,d=dialog(host,tr("任务甘特图"),"mi-wide");
  const localDay=(date:Date)=>Date.UTC(date.getFullYear(),date.getMonth(),date.getDate())/86400000;
  let today=localDay(new Date()),timer=0,markers:number[]=[];
  const prefs=control?.settings,states=Object.fromEntries(Object.entries(statusNames).map(([k,v],i)=>[k,prefs?.statusLabels?.[i]||v]));
  const columns=(prefs?.columns??[]) as Field[];
  const more=el("details"),filters=(["owner","priority","tags"] as const).map(field=>({field,box:input("","text",names[field])}));
  more.append(el("summary",tr("组合筛选")),row(...filters.map(({box,field})=>labelled(names[field],box))));
  const search=input(control?.command==="filter"?control.value:"","search",tr("搜索任务、负责人、标签")),filter=choose({all:tr("全部状态"),...states,unscheduled:tr("未排期"),late:tr("逾期")});
  const scale=choose({auto:tr("自动刻度"),day:tr("按日"),week:tr("按周"),month:tr("按月")},control?.settings?.scale);
  const selected=new Set<string>(),selectedCount=el("span");
  const range=choose({scope:tr("当前范围"),board:tr("全画板")});
  range.hidden=!control;
  const isLate=(t:Task)=>!!t.date&&calendarDay(t.endDate??t.date)!<today&&readField(lookup(doc),t.ref,"completed")!=="true";
  const sort=choose({tree:tr("脑图顺序"),date:tr("开始日排序")}),count=el("span","","mi-side"),grid=el("div","","mi-gantt");
  const pageSize=36,collapsed=new Set<string>();
  let editing:{write:Write;name:string}|undefined;
  let renderRevision=0,page=0,doc=e.doc,source=tasks(doc,e.hiddenIds,collapsed,control),view:Task[]=[],first=0,span=1,dated=false;
  if(focus)page=Math.max(0,Math.floor(source.findIndex(t=>t.ref.id===focus.id&&t.ref.topicId===focus.topicId)/pageSize));
  const prev=btn(tr("上一页"),()=>{page--;draw();}),next=btn(tr("下一页"),()=>{page++;draw();});
  function batch(){
    const confirm=dialog(host,tr("批量调整任务")),snapshot=doc;
    const scope=choose({view:tr("当前筛选的末级任务"),...(selected.size?{checked:tr("所选行中的末级任务")}:{}),whole:tr("范围内全部末级任务（含折叠和未匹配）")},selected.size?"checked":"view");
    const all=tasks(doc,e.hiddenIds,new Set(),range.value==="board"?undefined:control).filter(t=>!t.branch);
    const visible=new Set(source.map(t=>taskKey(t.ref)));
    const folded=all.filter(t=>!visible.has(taskKey(t.ref))).length;
    let members:Task[]=[];
    const action=choose({done:tr("完成"),open:tr("重开"),shift:tr("平移天数"),duration:tr("统一工期"),sequence:tr("按显示顺序排期"),clear:tr("清除排期")});
    const days=input("1","number"),begin=input("","date"),weekends=input("","checkbox"),summary=el("div","","mi-block");
    const preview=()=>{
      members=scope.value==="whole"?all:view.filter(t=>!t.branch&&(scope.value!=="checked"||selected.has(taskKey(t.ref))));
      const skip=members.filter(t=>!t.date&&["shift","duration"].includes(action.value)).length;
      summary.replaceChildren(el("p",tr("将处理 ")+(members.length-skip)+tr(" 项，跳过未排期 ")+skip+tr(" 项。范围内折叠 ")+folded+tr(" 项，")+
        (scope.value==="whole"?tr("已包含"):tr("已排除"))+tr("。本次未选中 ")+(all.length-members.length)+tr(" 项。")));
      for(const t of members.slice(0,40))summary.append(el("small",t.name+"　"+(t.date??tr("未排期"))));
      if(members.length>40)summary.append(el("p",tr("另有 ")+(members.length-40)+tr(" 项")));
    };
    scope.onchange=action.onchange=preview;preview();
    confirm.body.append(labelled(tr("批量范围"),scope),row(action,labelled(tr("调整天数或工期"),days)),row(labelled(tr("顺排开始日"),begin),labelled(tr("起始日避开周末"),weekends)),summary);
    confirm.foot.append(btn(tr("取消"),confirm.close),btn(tr("确认批量调整"),()=>{
      try{
        if(e.doc!==snapshot)throw new Error(tr("画板已更新，请重新确认"));
        const writes:Write[]=[],n=Number(days.value);
        let date=begin.value;
        for(const t of members){
          const target=t.ref;
          if(action.value==="shift"){if(t.date)writes.push(...shiftDates(lookup(doc),target,n));}
          else if(action.value==="duration"){if(t.date)writes.push({target,field:"duration",value:days.value});}
          else if(action.value==="sequence"){
            if(calendarDay(date)===undefined||!Number.isInteger(n)||n<1)throw new Error(tr("请检查顺排开始日和工期"));
            const dow=new Date(date+"T00:00:00Z").getUTCDay();
            if(weekends.checked&&(dow===0||dow===6))date=offsetCalendarDate(date,dow===6?2:1)??"";
            if(!date)throw new Error(tr("日期超出范围"));
            writes.push({target,field:"date",value:date},{target,field:"duration",value:String(n)});
            date=offsetCalendarDate(date,n)??"";
          }else if(action.value==="clear")writes.push({target,field:"date",value:""});
          else writes.push({target,field:"completed",value:String(action.value==="done")});
          if(writes.length>256)throw new Error(tr("写入超过 256 个字段，请缩小范围"));
        }
        if(!writes.length)throw new Error(tr("没有可调整的任务"));
        apply(writes,tr("批量调整甘特任务"));confirm.close();
      }catch(error){confirm.error(error);}
    },"primary"));
  }
  const add=btn(tr("新增独立任务"),()=>newTask(host,point,chartId,()=>{
    if(control&&(control.target||Object.keys(control.aliases??{}).length))range.value="board";
    search.value="";filter.value="all";sort.value="tree";
    for(const {box} of filters)box.value="";
    refresh();page=Math.max(0,Math.ceil(view.length/pageSize)-1);draw();grid.scrollTop=grid.scrollHeight;
  }));
  d.body.append(row(search,filter,sort,range,scale,selectedCount,btn(tr("批量调整"),batch),btn(tr("清空选择"),()=>{selected.clear();draw();}),btn(tr("检查依赖"),()=>reviewSchedule(host,apply)),add),
    more,el("p",tr("点击名称编辑负责人和标签。拖动条形改期，拖两端调整起止日。仅有开始日表示里程碑。")),grid);
  d.foot.append(count,prev,next,btn(tr("撤销"),()=>e.undo()),btn(tr("重做"),()=>e.redo()),btn(tr("关闭"),d.close,"primary"));
  const update=(writes:Write[])=>{
    try{
      if(e.doc!==doc)throw new Error(tr("画板已更新，请重试"));
      d.message.textContent="";
      if(!apply(writes,tr("调整甘特任务")))draw();
    }catch(error){d.error(error);draw();}
  };
  function track(task:Task,progress:string,done:boolean){
    const lane=el("div","","mi-track");
    for(const percent of markers){
      const line=el("i","","mi-tick");line.style.left=percent+"%";lane.append(line);
    }
    if(today>=first&&today<first+span){
      const todayMark=el("i","","mi-today");todayMark.style.left=100*(today-first)/span+"%";todayMark.title=tr("今天");lane.append(todayMark);
    }
    if(task.branch&&task.earliest){
      const summary=el("div","","mi-summary"),a=calendarDay(task.earliest)!,b=calendarDay(task.latest)!;
      summary.style.left=100*(a-first)/span+"%";summary.style.width=100*(b-a+1)/span+"%";
      summary.title=tr("分支汇总 · ")+task.earliest+tr(" 至 ")+task.latest;lane.append(summary);
    }
    if(!task.date&&task.hint){
      const hint=btn(tr("沿用 ")+task.hint,()=>{
        if(!window.confirm(tr("将上级排期复制为独立日期，后续可单独调整。")))return;
        update([{target:task.ref,field:"date",value:task.hint!},...(task.hintEnd?[{target:task.ref,field:"endDate" as const,value:task.hintEnd}]:[])]);
      });
      hint.title=tr("参考上级日期 · ")+task.hint+(task.hintEnd?tr(" 至 ")+task.hintEnd:"");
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
        d.message.textContent=(offsetCalendarDate(task.date!,to?0:delta)??tr("超出范围"))+" — "+
          (offsetCalendarDate(task.endDate??task.date!,from?0:delta)??tr("超出范围"));
      };
      bar.onpointerup=()=>{
        stop();d.message.textContent="";
        if(!delta||doc!==base)return;
        try{
          if(!from&&!to)update(shiftDates(lookup(doc),task.ref,delta));
          else{
            const value=offsetCalendarDate(from?task.date!:task.endDate??task.date!,delta);
            if(!value)throw new Error(tr("日期超出范围"));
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
    selectedCount.textContent=tr("已选 ")+selected.size;
    count.textContent=view.length+tr(" 项　")+tr("{n} 页").replace("{n}",(page+1)+" / "+pages);
    prev.disabled=!page;next.disabled=page>=pages-1;
    const head=el("div","","mi-line");
    function style(line:HTMLElement){
      if(!columns.length)return;
      line.style.gridTemplateColumns="220px 102px 72px 142px 142px "+"120px ".repeat(columns.length)+"minmax(340px,1fr)";
      line.style.minWidth=(1070+126*columns.length)+"px";
    }
    style(head);
    for(const label of [tr("任务"),tr("状态"),tr("进度 %"),tr("开始日"),tr("结束日"),...columns.map(key=>names[key]),dated?
      new Date(first*86400000).toISOString().slice(0,10)+"　—　"+new Date((first+span-1)*86400000).toISOString().slice(0,10):tr("日历")])head.append(el("strong",label));
    const ticks=head.lastElementChild as HTMLElement;
    markers=[];
    if(dated){
      ticks.title=ticks.textContent??"";ticks.className="mi-ticks";
      ticks.replaceChildren();
      for(const {fraction,label} of ganttTicks(first,span,scale.value)){
        const tick=el("span",label),pos=100*fraction;
        markers.push(pos);tick.style.left=pos+"%";ticks.append(tick);
      }
    }
    grid.replaceChildren(head);
    if(!view.length)grid.append(el("p",tr("没有匹配任务。可新增独立任务，或在画布中创建脑图。")));
    for(const task of view.slice(page*pageSize,page*pageSize+pageSize)){
      const target=task.ref,key=taskKey(target),locked=e.isLocked(target.id);
      const item=el("div","","mi-line"),title=el("div","","mi-task");
      if(selectedTask&&taskKey(selectedTask)===key)item.setAttribute("aria-current","true");
      const done=input("","checkbox"),name=btn(task.name||tr("未命名"),()=>taskDetails(host,task,apply));
      name.disabled=locked;
      const select=input("","checkbox");
      select.disabled=task.branch;select.checked=selected.has(key);select.setAttribute("aria-label",task.name+tr(" · 选中行"));
      select.onchange=()=>{if(select.checked)selected.add(key);else selected.delete(key);selectedCount.textContent=tr("已选 ")+selected.size;};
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
      locate.setAttribute("aria-label",tr("定位 ")+task.name);title.append(locate);
      if(isLate(task))name.textContent=tr("逾期 · ")+task.name;
      const status=choose(states,readField(get,target,"status")),progress=input(readField(get,target,"progress"),"number");
      const start=input(task.date,"date"),end=input(task.endDate,"date");
      status.disabled=progress.disabled=task.branch||locked;progress.min="0";progress.max="100";
      start.disabled=locked;end.disabled=locked||!task.date;
      for(const [label,control] of [[tr("完成"),done],[tr("状态"),status],[tr("进度"),progress],[tr("开始日"),start],[tr("结束日"),end]] as const)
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
    dated=Number.isFinite(lo);first=dated?lo:0;span=Math.max(1,hi-lo+1);
    draw();
  }
  scale.onchange=draw;range.onchange=()=>{page=0;selected.clear();refresh();};
  search.oninput=filter.onchange=sort.onchange=()=>{page=0;filterRows();};
  for(const {box} of filters)box.oninput=()=>{page=0;filterRows();};
  const scope=scopeOf(control),ids=new Set([...scope.roots,...scope.fixed].map(t=>t.id));
  let locks=e.lockRevision,visibility=e.visibilityRevision;
  const unsub=e.listen(change=>{
    if(!d.panel.open||e.doc===doc&&locks===e.lockRevision&&visibility===e.visibilityRevision)return;
    if(chartId&&(!isGantt(e.doc.objects[chartId])||e.isHidden(chartId)||e.isLocked(chartId))){d.close();return;}
    if(change&&locks===e.lockRevision&&visibility===e.visibilityRevision&&!change.orderChanged){
      const relevant=(id:string)=>{
        if(ids.size&&range.value!=="board"&&!ids.has(id))return false;
        const a=doc.objects[id],b=e.doc.objects[id];
        return isTaskSource(a)||isTaskSource(b);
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
  if(selectedTask)grid.querySelector<HTMLElement>('[aria-current="true"]')?.scrollIntoView({block:"nearest"});
}

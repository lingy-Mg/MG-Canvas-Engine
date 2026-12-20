import {calendarDay,offsetCalendarDate} from "../core/calendar-date.ts";
import type {Reference,Field,Interaction} from "../core/interactions.ts";
import type {BoardDocument} from "../core/document.ts";
import {applyWrites,lookup,shiftDates} from "../features/interaction-edits.ts";
import {scheduleEntry,previewDependencies,setPredecessor} from "../features/task-dependencies.ts";
import type {Write} from "../features/interaction-edits.ts";
import {readField,statusNames} from "../features/interaction-values.ts";
import {dialog,el,btn,choose,input,row,labelled} from "./interaction-ui.ts";
import type {Apply,Host} from "./interaction-ui.ts";

type Task={ref:Reference;name:string;depth:number;branch:boolean;date?:string;endDate?:string};
function tasks(doc:BoardDocument,hidden:ReadonlySet<string>,collapsed:Set<string>):Task[]{
  const out:Task[]=[];
  for(const id of doc.order){
    if(hidden.has(id))continue;
    const item=doc.objects[id];
    if(item.kind==="mindmap"){
      const pending=[{topicId:item.rootId,depth:0}];
      while(pending.length){
        const {topicId,depth}=pending.pop()!,t=item.topics[topicId];
        out.push({ref:{id,topicId},name:t.text,depth,branch:!!t.childIds.length,date:t.date,endDate:t.endDate});
        if(!collapsed.has(id+"/"+topicId))for(let i=t.childIds.length-1;i>=0;i--)pending.push({topicId:t.childIds[i],depth:depth+1});
      }
    }else if(item.kind==="shape"&&item.interaction?.task){
      const {date,endDate}=item.interaction.task;
      out.push({ref:{id},name:item.label,depth:0,branch:false,date,endDate});
    }
  }
  return out;
}
function taskDetails(host:Host,t:Task,apply:Apply){
  const e=host.editor,doc=e.doc,get=lookup(doc),d=dialog(host,"任务详情","mi-small");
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
  const search=input("","search","搜索任务"),filter=choose({all:"全部状态",...statusNames,unscheduled:"未排期"});
  const sort=choose({tree:"脑图顺序",date:"开始日排序"}),count=el("span","","mi-side"),grid=el("div","","mi-gantt");
  const pageSize=36,collapsed=new Set<string>();
  let page=0,doc=e.doc,source=tasks(doc,e.hiddenIds,collapsed),view:Task[]=[],first=0,span=1;
  if(focus)page=Math.max(0,Math.floor(source.findIndex(t=>t.ref.id===focus.id&&t.ref.topicId===focus.topicId)/pageSize));
  const prev=btn("上一页",()=>{page--;draw();}),next=btn("下一页",()=>{page++;draw();});
  d.body.append(row(search,filter,sort,btn("检查依赖",()=>reviewSchedule(host,apply)),btn("新增独立任务",()=>{d.close();create();})),
    el("p","点击名称编辑负责人和标签。拖动条形改期，拖两端调整起止日。仅有开始日表示里程碑。"),grid);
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
    if(!task.date)return lane;
    const start=calendarDay(task.date)!,end=calendarDay(task.endDate??task.date)!;
    const bar=el("div","","mi-span"),left=el("i"),right=el("i");
    const place=(a:number,b:number)=>{
      bar.style.left=(100*(a-first)/span)+"%";
      bar.style.width="max(16px,"+(100*(b-a+1)/span)+"%)";
    };
    place(start,end);bar.dataset.done=String(done);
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
    const get=lookup(doc),top=grid.scrollTop,x=grid.scrollLeft;
    const pages=Math.max(1,Math.ceil(view.length/pageSize));page=Math.max(0,Math.min(page,pages-1));
    count.textContent=view.length+" 项　"+(page+1)+" / "+pages+" 页";
    prev.disabled=!page;next.disabled=page>=pages-1;
    const head=el("div","","mi-line");
    for(const label of ["任务","状态","进度 %","开始日","结束日",first||span>1?
      new Date(first*86400000).toISOString().slice(0,10)+"　—　"+new Date((first+span-1)*86400000).toISOString().slice(0,10):"日历"])head.append(el("strong",label));
    grid.replaceChildren(head);
    if(!view.length)grid.append(el("p","没有匹配任务。可新增独立任务，或在画布中创建脑图。"));
    for(const task of view.slice(page*pageSize,page*pageSize+pageSize)){
      const target=task.ref,key=target.id+"/"+target.topicId,locked=e.isLocked(target.id);
      const item=el("div","","mi-line"),title=el("div","","mi-task");
      const done=input("","checkbox"),name=btn(task.name||"未命名",()=>taskDetails(host,task,apply));
      const write=(field:Field,value:string)=>update([{target,field,value}]);
      title.style.paddingLeft=Math.min(56,task.depth*12)+"px";name.title=task.name;
      if(task.branch)title.append(btn(collapsed.has(key)?"▸":"▾",()=>{
        if(collapsed.has(key))collapsed.delete(key);else collapsed.add(key);refresh();
      }));
      done.checked=readField(get,target,"completed")==="true";done.disabled=locked;
      done.indeterminate=task.branch&&!done.checked&&!readField(get,target,"count")!.startsWith("0/");
      done.onchange=()=>write("completed",String(done.checked));title.append(done,name);
      const status=choose(statusNames,readField(get,target,"status")),progress=input(readField(get,target,"progress"),"number");
      const start=input(task.date,"date"),end=input(task.endDate,"date");
      status.disabled=progress.disabled=task.branch||locked;progress.min="0";progress.max="100";
      start.disabled=locked;end.disabled=locked||!task.date;
      for(const [label,control] of [["完成",done],["状态",status],["进度",progress],["开始日",start],["结束日",end]] as const)
        control.setAttribute("aria-label",task.name+" · "+label);
      status.onchange=()=>write("status",status.value);progress.onchange=()=>write("progress",progress.value);
      start.onchange=()=>write("date",start.value);end.onchange=()=>write("endDate",end.value);
      item.append(title,status,progress,start,end,track(task,progress.value,done.checked));grid.append(item);
    }
    grid.scrollTo(x,top);
  }
  function refresh(){
    doc=e.doc;source=tasks(doc,e.hiddenIds,collapsed);filterRows();
  }
  function filterRows(){
    const get=lookup(doc),query=search.value.toLowerCase();
    view=source.filter(t=>(!query||t.name.toLowerCase().includes(query))&&
      (filter.value==="all"||(filter.value==="unscheduled"?!t.date:readField(get,t.ref,"status")===filter.value)));
    if(sort.value==="date")view.sort((a,b)=>(a.date??"~").localeCompare(b.date??"~"));
    let lo=Infinity,hi=-Infinity;
    for(const t of view)if(t.date){lo=Math.min(lo,calendarDay(t.date)!);hi=Math.max(hi,calendarDay(t.endDate??t.date)!);}
    first=Number.isFinite(lo)?lo:0;span=Math.max(1,hi-lo+1);
    draw();
  }
  search.oninput=filter.onchange=sort.onchange=()=>{page=0;filterRows();};
  let locks=e.lockRevision,visibility=e.visibilityRevision;
  const unsub=e.listen(()=>{
    if(!d.panel.open||e.doc===doc&&locks===e.lockRevision&&visibility===e.visibilityRevision)return;
    locks=e.lockRevision;visibility=e.visibilityRevision;refresh();
  });
  d.signal.addEventListener("abort",unsub,{once:true});filterRows();
}

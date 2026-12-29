import {MIN_CALENDAR_DATE,MAX_CALENDAR_DATE,validDateRange} from "../core/calendar-date.ts";
import type {PickRequest} from "./task-pick.ts";
import {taskTrail,taskTree} from "../features/task-finder.ts";
import type {BoardObject} from "../core/document.ts";
import type {TaskPoint,TaskValue} from "../core/task-links.ts";
import {flowKey,memberOf,samePoint,taskBranch,taskHost,taskValue} from "../core/task-links.ts";
import {bindTask,detachTask,linkedPoints,requireTask,reviseTask,atDay,type Destination} from "../features/task-linking.ts";
import {calendarNote} from "../features/calendar-notes.ts";
import {localDay} from "../features/calendar.ts";
import type {EditorSession} from "../session/editor.ts";
import type {Transaction} from "../core/history.ts";

export const taskKind=(o:BoardObject)=>o.kind==="calendar"?"日历":o.kind==="gantt"?"甘特图":o.kind==="mindmap"?"脑图":"流程图";
export function taskLabel(o:BoardObject){
  return o.kind==="calendar"?o.month:o.kind==="gantt"?o.title:o.kind==="mindmap"?o.topics[o.rootId].text:o.kind==="shape"?o.label:"";
}
export function element<K extends keyof HTMLElementTagNameMap>(tag:K,cls="",value=""){
  const node=document.createElement(tag);node.className=cls;
  if(value)node.textContent=value;
  return node;
}
export function button(label:string,act:()=>void,cls=""){
  const b=element("button",cls,label);b.type="button";b.onclick=act;return b;
}
function input(label:string,value:string,type="text"){
  const field=element("input");field.type=type;field.value=value;field.setAttribute("aria-label",label);return field;
}
function field(label:string,value:HTMLElement){
  const l=element("label","tl-field",label);l.append(value);return l;
}
export function chain(){
  const ns="http://www.w3.org/2000/svg";
  const svg=document.createElementNS(ns,"svg"),path=document.createElementNS(ns,"path");
  svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");
  path.setAttribute("d","M9 15l6-6m-4 9-1 1a5 5 0 0 1-7-7l4-4a5 5 0 0 1 7 0m-4 8a5 5 0 0 0 7 0l4-4a5 5 0 0 0-7-7l-1 1");
  svg.append(path);return svg;
}
const stamp=(v:TaskValue)=>[v.owner,v.date?v.date+(v.endDate?" 至 "+v.endDate:""):"未排期",v.progress+"%"].filter(Boolean).join("  ·  ");
function identity(o:BoardObject,value:string,sub:string){
  const r=element("span","tl-identity"),k=element("span","tl-kind",taskKind(o)),copy=element("span","tl-description");
  k.dataset.kind=o.kind;copy.append(element("strong","",value||"未命名任务"),element("small","",sub));
  r.append(k,copy);return r;
}
function* candidates(o:BoardObject){
  if(o.kind==="gantt"){for(const t of o.tasks)yield t.id;}
  if(o.kind==="shape")yield flowKey;
  if(o.kind==="calendar")for(const t of o.taskLinks??[])yield t.key;
}

type Note={id:string;day:string;index?:number};
export function taskInspector(editor:EditorSession,viewport:HTMLElement,signal:AbortSignal,
     inform:(text:string,bad?:boolean)=>void,focus:(p:TaskPoint)=>void,pick:(input:PickRequest)=>void){
  const dialog=element("dialog","tl-dialog");
  dialog.id="task-connections";dialog.setAttribute("aria-labelledby","tl-title");
  viewport.append(dialog);
  signal.addEventListener("abort",()=>dialog.remove(),{once:true});
  const title=element("h2"),head=element("header"),body=element("section"),foot=element("footer"),warning=element("output");
  title.id="tl-title";head.append(chain(),title,button("×",()=>dialog.close(),"tl-close"));
  head.lastElementChild!.setAttribute("aria-label","关闭任务绑定");
  dialog.append(head,body,warning,foot);
  let snapshot=editor.doc,generation=editor.generation;
  function start(label:string){
    if(!dialog.open){snapshot=editor.doc;generation=editor.generation;dialog.showModal();}
    dialog.classList.remove("tl-finding");
    title.textContent=label;body.replaceChildren();body.scrollTop=0;foot.replaceChildren();warning.textContent="";
  }
  let failure="";
  function problem(text:string){
    failure=text;
    if(dialog.open)warning.textContent=text;else inform(text,true);
  }
  function commit(make:()=>Transaction,success:string){
    failure="";
    try{
      if(dialog.open&&(snapshot!==editor.doc||generation!==editor.generation))throw new Error("画板已变化，请关闭后重新选择");
      const t=make();
      if(!editor.commitEdit(t,editor.generation)){
        if(!failure)problem("未更新，请检查任务是否已锁定、隐藏或内容相同");
        return false;
      }
      dialog.close();inform(success);return true;
    }catch(e){
      problem(e instanceof Error?e.message:String(e));
      return false;
    }
  }
  function toggle(ref:TaskPoint){
    const value=requireTask(editor.doc.objects[ref.id],ref.key),done=value.progress===100;
    return commit(()=>reviseTask(editor.doc,ref,{...value,progress:done?0:100}),done?"已重新打开任务":"已完成任务");
  }
  function move(ref:TaskPoint,date:string){
    return commit(()=>reviseTask(editor.doc,ref,atDay(requireTask(editor.doc.objects[ref.id],ref.key),date)),"已调整日程，工期保持不变");
  }
  function connect(from:TaskPoint,dest:Destination){
    return commit(()=>bindTask(editor.doc,from,dest),dest.kind==="calendar"?"日程已绑定 · "+dest.day:
      dest.kind==="gantt"?"已添加到甘特图，任务双向同步":"任务已绑定，任一处修改都会同步");
  }
  function overview(ref:TaskPoint){
    start("任务绑定");
    const o=snapshot.objects[ref.id],value=requireTask(o,ref.key);
    const peers=linkedPoints(snapshot,ref),branch=taskBranch(o,ref.key);
    const summary=element("div","tl-summary");
    summary.append(identity(o,value.text,stamp(value)),button(value.progress===100?"重新打开":"标记完成",()=>toggle(ref),"tl-check"));
    const bar=element("div","tl-meter"),fill=element("i");
    fill.style.width=value.progress+"%";bar.append(fill);
    const section=element("div","tl-section",peers.length?peers.length+" 处同步":"尚未关联");
    section.append(button("＋ 绑定任务",()=>picker(ref),"tl-add"));
    body.append(summary,bar,section);
    if(!peers.length)body.append(element("p","tl-help","拖动流程节点、脑图主题或甘特行的链接图标到日历日期格，即可创建双向日程。"));
    for(const p of peers){
      const current=snapshot.objects[p.id],here=samePoint(p,ref),r=element("div","tl-member");
      const locate=button("",()=>{dialog.close();focus(p);},"tl-locate");
      const label=taskLabel(current);
      locate.append(identity(current,current.kind==="calendar"?value.date!:label,
        (here?"当前位置 · ":"")+(current.kind==="mindmap"?taskTrail(current,p.key,true):taskBranch(current,p.key)?"汇总分支":"定位到画布")));
      locate.title="定位到 "+taskKind(current);
      r.append(locate,button("解除",()=>confirmRemoval(p,false,ref),"tl-remove"));body.append(r);
    }
    if(peers.length)body.append(element("p","tl-help","同步名称、负责人、排期和进度。解除后各处保留现有内容。"));
    const edit=button("编辑任务",()=>form(ref),"tl-primary");
    if(o.kind==="calendar")foot.append(button("删除日程",()=>confirmRemoval(ref,true,ref),"tl-remove"));
    if(branch)body.append(element("small","tl-help","勾选或重开会更新此分支下的全部子任务。"));
    foot.append(button("关闭",()=>dialog.close()),edit);edit.focus();
  }
  function confirmRemoval(ref:TaskPoint,remove:boolean,back:TaskPoint){
    start(remove?"删除这条日程？":"解除这处绑定？");
    const o=snapshot.objects[ref.id];
    body.append(identity(o,requireTask(o,ref.key).text,taskLabel(o)),element("p","tl-help",
      remove?"只删除日历中的这一条，保留其他图中的任务。":"各处保留当前内容。此处的后续修改将独立保存，其他关联继续同步。"));
    foot.append(button("取消",()=>overview(back)),button(remove?"确认删除":"确认解除",()=>
      commit(()=>detachTask(snapshot,ref,remove),remove?"日程已移除":"已解除绑定，原任务保留"),"tl-primary"));
  }
  function form(ref:TaskPoint){
    start("编辑任务");
    const o=snapshot.objects[ref.id],v=requireTask(o,ref.key);
    const grid=element("div","tl-fields");
    const name=input("任务名称",v.text),owner=input("负责人",v.owner??""),progress=input("进度",String(v.progress),"number"),
        date=input("开始日期",v.date??"","date"),end=input("结束日期",v.endDate??"","date");
    progress.min="0";progress.max="100";owner.maxLength=64;name.maxLength=2000;
    progress.disabled=[ref,...linkedPoints(snapshot,ref)].some(p=>taskBranch(snapshot.objects[p.id],p.key));
    date.min=end.min=MIN_CALENDAR_DATE;date.max=end.max=MAX_CALENDAR_DATE;
    let previous=date.value,overflow=false;
    date.onchange=()=>{
      warning.textContent="";overflow=false;
      if(date.value&&end.value&&previous&&validDateRange(previous,end.value)){
        try{end.value=atDay({...v,date:previous,endDate:end.value},date.value).endDate!;}
        catch{overflow=true;warning.textContent="结束日期超出范围，请调整开始日或结束日";return;}
      }
      previous=date.value;
    };
    end.onchange=()=>{previous=date.value;overflow=false;warning.textContent="";};
    grid.append(field("负责人",owner),field(progress.disabled?"进度 · 由子任务汇总":"进度 %",progress),field("开始日期",date),field("结束日期",end));
    body.append(field("任务名称",name),grid,element("p","tl-help","结束日期留空表示里程碑。修改会同时保存到所有关联位置。"));
    foot.append(button("返回",()=>overview(ref)),button("保存修改",()=>commit(()=>{
      if(overflow||date.validity.badInput||end.validity.badInput)throw new Error("请检查开始日与结束日是否完整且在有效范围内");
      return reviseTask(snapshot,ref,{text:name.value.trim(),owner:owner.value.trim()||undefined,progress:progress.valueAsNumber,
        date:date.value||undefined,endDate:end.value||undefined});
    },"任务已更新"),"tl-primary"));
    name.focus();name.select();
  }
  function compare(from:TaskPoint,to:Extract<Destination,{kind:"existing"|"note"}>){
    start("确认绑定内容");
    const a=snapshot.objects[from.id],b=snapshot.objects[to.id],v=requireTask(a,from.key);
    const target=to.kind==="existing"?requireTask(b,to.key):(()=>{
      if(b.kind!=="calendar")throw new Error("日历不可用");
      const note=calendarNote(b.entries[to.day].split("\n")[to.index]);
      return {text:note.text,date:to.day,progress:note.done?100:0};
    })();
    body.append(element("p","tl-help","选择绑定时采用的内容。之后可从任一处编辑，原有层级和前置关系保持独立。"));
    let keep:"source"|"target"=to.keep;
    const choices=[v,target].map((value,i)=>{
      const choice=i?"target":"source";
      const row=button("",()=>{keep=choice;mark();},"tl-choice");
      const host=i?b:a,key=i?(to.kind==="existing"?to.key:""):from.key;
      const trail=host.kind==="mindmap"?taskTrail(host,key):"";
      row.append(identity(host,value.text,(trail?trail+"  ·  ":"")+stamp(value)),element("span","tl-radio"));body.append(row);return row;
    });
    function mark(){choices.forEach((b,i)=>b.setAttribute("aria-pressed",String((i===0)===(keep==="source"))));}
    mark();
    if(to.kind==="note")body.append(element("p","tl-help","日程会保留在 "+to.day+"，并从普通文字转为可单独勾选和改期的任务。"));
    const sourcePeers=linkedPoints(snapshot,from),targetPeers=to.kind==="existing"?linkedPoints(snapshot,to):[];
    const count=Math.max(sourcePeers.length,targetPeers.length);
    if(count>1)body.append(element("p","tl-help","这项任务已在 "+count+" 处同步，确认后会一起更新。"));
    if(to.kind==="existing"&&(!v.date||!target.date)&&
        (a.kind==="calendar"||b.kind==="calendar"||[...sourcePeers,...targetPeers].some(p=>snapshot.objects[p.id].kind==="calendar")))
      body.append(element("p","tl-help","选择未排期的内容时，会保留现有日历排期。"));
    foot.append(button("取消",()=>dialog.close()),button("确认绑定",()=>connect(from,{...to,keep}),"tl-primary"));
  }
  function picker(ref?:TaskPoint,note?:Note,prior?:{kind:string;query:string;scope?:TaskPoint;offset:number}){
    start("绑定任务");dialog.classList.add("tl-finding");
    const search=input("搜索任务","","search"),results=element("div","tl-results"),tabs=element("div","tl-tabs");
    const context=element("div","tl-source"),route=element("div","tl-route"),count=element("small","tl-count");
    search.placeholder="搜索任务、负责人或分支，可用空格组合多个词";
    search.value=prior?.query??"";
    const v=ref&&requireTask(snapshot.objects[ref.id],ref.key),peers=ref?linkedPoints(snapshot,ref):[];
    const title=v?.text??note?.day??"日程";
    if(ref&&v)context.append(identity(snapshot.objects[ref.id],v.text,"选择已有任务，或直接创建"));
    else if(note)context.append(element("strong","",note.day+"  ·  "+(note.index===undefined?"添加绑定日程":"关联这条日程")));
    let kind=prior?.kind??"全部",scope=prior?.scope,offset=prior?.offset??0;
    const pageSize=60;
    function usable(o:BoardObject){
      return o.id!==ref?.id&&o.id!==note?.id&&taskHost(o)&&!editor.isHidden(o.id)&&!editor.isLocked(o.id)&&
        !editor.groupAt(o.id)&&!peers.some(p=>p.id===o.id)&&!(note&&o.kind==="calendar");
    }
    function available(point:TaskPoint){
      const o=snapshot.objects[point.id];
      if(!o||!usable(o))return false;
      const group=memberOf(o,point.key)?.group;
      if(group){
        if(peers.length)return false;
        const member=linkedPoints(snapshot,point).find(p=>p.id===(ref?.id??note?.id));
        if(member&&(ref||note?.index!==undefined))return false;
      }
      return true;
    }
    function choose(point:TaskPoint){
      const {id,key}=point;
      if(ref)compare(ref,{kind:"existing",id,key,keep:"source"});
      else if(note?.index!==undefined)compare(point,{kind:"note",...note,index:note.index,keep:"target"});
      else if(note)connect(point,{kind:"calendar",id:note.id,day:note.day});
    }
    function canvasPick(preview?:TaskPoint){
      if(snapshot!==editor.doc||generation!==editor.generation){warning.textContent="画板已变化，请重新选择";return;}
      const saved={kind,query:search.value,scope,offset};
      dialog.close();
      pick({source:title,preview,available,choose,back:()=>picker(ref,note,saved)});
    }
    context.append(button("画布点选",()=>canvasPick(),"tl-add"));
    for(const label of ["全部","脑图","流程图","甘特图","日历"]){
      if(note&&label==="日历")continue;
      const b=button(label,()=>{kind=label;scope=undefined;offset=0;render();});tabs.append(b);
    }
    body.append(context,search,tabs,route,results);
    search.oninput=()=>{offset=0;render();};
    search.onkeydown=e=>{
      if(e.isComposing||e.keyCode===229)return;
      const choices=results.querySelectorAll<HTMLButtonElement>(".tl-target:enabled");
      if(e.key==="ArrowDown"&&choices.length){e.preventDefault();choices[0].focus();}
      if(e.key==="Enter"&&choices.length===1){e.preventDefault();choices[0].click();}
    };
    results.onkeydown=e=>{
      if(!["ArrowDown","ArrowUp"].includes(e.key))return;
      const items=Array.from(results.querySelectorAll<HTMLButtonElement>(".tl-target:enabled"));
      const i=items.indexOf(document.activeElement as HTMLButtonElement);if(i<0)return;
      e.preventDefault();
      (e.key==="ArrowDown"?items[i+1]:i===0?search:items[i-1])?.focus();
    };
    function narrow(next?:TaskPoint){
      scope=next;kind="脑图";search.value="";offset=0;render();search.focus();
    }
    function render(){
      for(const tab of tabs.children)tab.setAttribute("aria-pressed",String(tab.textContent===kind));
      const query=search.value.trim().toLowerCase(),terms=query.split(/\s+/u);
      const rows:HTMLElement[]=[];
      route.replaceChildren();
      const where=scope&&snapshot.objects[scope.id];
      if(scope&&where?.kind==="mindmap"){
        const routeKeys=taskTree(where).path(scope.key);
        route.append(button("全部脑图",()=>narrow()));
        for(const key of routeKeys.slice(-3))route.append(element("span","","›"),button(where.topics[key].text,()=>narrow({id:where.id,key})));
      }
      function collectTargets(){
        const targets:TaskPoint[]=[];
        for(const id of snapshot.order){
          const o=snapshot.objects[id];
          if(!usable(o)||scope&&id!==scope.id||kind!=="全部"&&kind!==taskKind(o))continue;
          if(ref&&v&&!query&&!offset&&(o.kind==="calendar"||o.kind==="gantt")){
            const date=input("新建日程日期",v.date??(o.kind==="calendar"&&!localDay().startsWith(o.month)?o.month+"-01":localDay()),"date");
            const row=element("div","tl-new");
            row.append(identity(o,o.kind==="calendar"?"新建日程":"新增任务行",taskLabel(o)));
            if(o.kind==="calendar")row.append(date);
            row.append(button("添加",()=>connect(ref,o.kind==="calendar"?{kind:"calendar",id,day:date.value}:{kind:"gantt",id}),"tl-add"));
            rows.push(row);
          }
          if(o.kind==="mindmap"){
            const tree=taskTree(o);
            for(const r of tree.find(query,scope?.key)){
              const point={id,key:r.key};
              if(available(point)||!query&&r.end>r.index+1)targets.push(point);
            }
            continue;
          }
          for(const key of candidates(o)){
            const value=taskValue(o,key);
            if(!value||!available({id,key})||query&&!terms.every(t=>[value.text,value.owner,value.date,value.endDate,taskLabel(o)].some(s=>s?.toLowerCase().includes(t))))continue;
            targets.push({id,key});
          }
        }
        return targets;
      }
      const targets=collectTargets();
      const total=targets.length;
      count.textContent=query?total+" 个结果":scope?"本层 "+total+" 项":kind==="脑图"?"从分支逐层选择，搜索包含折叠节点":"";
      route.append(count);
      for(const point of targets.slice(offset,offset+pageSize)){
        const {id,key}=point,o=snapshot.objects[id],value=requireTask(o,key);
        const row=element("div","tl-result"),b=button("",()=>choose(point),"tl-target");
        const branch=o.kind==="mindmap"?taskTrail(o,key):"",copy=identity(o,value.text,
          (branch?branch+"  ·  ":o.kind==="gantt"?taskLabel(o)+"  ·  ":"")+stamp(value));
        b.append(copy);b.dataset.key=key;b.dataset.object=id;
        b.disabled=!available(point);
        row.append(b);
        if(o.kind==="mindmap"){
          if(o.topics[key].childIds.length){
            const drill=button(o.topics[key].childIds.length+" 项 ›",()=>narrow(point),"tl-drill");
            drill.title="进入「"+value.text+"」分支";row.append(drill);
          }
          if(!b.disabled){
            const show=button("定位",()=>canvasPick(point),"tl-preview");
            show.title="在画布预览 · "+taskTrail(o,key,true);row.append(show);
          }
        }
        rows.push(row);
      }
      if(total>pageSize){
        const pager=element("div","tl-pages");
        const prev=button("上一页",()=>{offset-=pageSize;render();}),next=button("下一页",()=>{offset+=pageSize;render();});
        prev.disabled=offset===0;next.disabled=offset+pageSize>=total;
        pager.append(prev,element("span","",String(offset+1)+"–"+Math.min(offset+pageSize,total)+" / "+total),next);
        rows.push(pager);
      }
      if(!rows.length)rows.push(element("p","tl-help","没有可绑定的任务。可调整关键词，或检查锁定、分组和已有绑定。"));
      results.replaceChildren(...rows);results.scrollTop=0;
    }
    render();foot.append(button(ref?"返回":"取消",()=>ref?overview(ref):dialog.close()));search.focus();
  }
  dialog.addEventListener("keydown",event=>event.stopPropagation());
  return {overview,form,compare,connect,move,toggle,picker,dialog,problem,calendar:(id:string,day:string,index?:number)=>picker(undefined,{id,day,index})};
}

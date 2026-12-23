import type {GanttObject} from "../features/gantt-overview.ts";
import {statusNames} from "../features/interaction-values.ts";
import {isTaskSource} from "../features/task-view.ts";
import {tr} from "./i18n.ts";
import {btn,dialog,el,input,labelled,row,type Host} from "./interaction-ui.ts";
import {picker,targets} from "./interaction-targets.ts";

export function ganttSettings(host:Host,item:GanttObject){
  const e=host.editor,doc=e.doc,d=dialog(host,tr("任务范围与列"));
  const {target,aliases,settings:p={},...rest}=item.interaction;
  const choices=targets(doc,e.hiddenIds).filter(({ref})=>isTaskSource(doc.objects[ref.id]))
    .map(({name,ref})=>({name,ref}));
  const primary=picker(choices,target,tr("主任务及其子任务"),tr("未指定"),host);
  const others=el("div","","mi-block");
  const members=new Map(Object.entries(aliases??{})),branches=new Set(p.branches);
  function list(){
    others.replaceChildren();
    for(const [name,r] of members){
      const title=choices.find(t=>!r.lost&&r.id===t.ref.id&&r.topicId===t.ref.topicId)?.name;
      const dynamic=input("","checkbox");dynamic.checked=branches.has(name);
      dynamic.onchange=()=>{if(dynamic.checked)branches.add(name);else branches.delete(name);};
      others.append(row(el("span",title??tr("⚠ 已失效 · ")+(r.topicId??r.id),"mi-side"),
        ...(r.topicId?[labelled(tr("包含子任务"),dynamic)]:[]),
        btn(tr("移除"),()=>{members.delete(name);branches.delete(name);list();})));
    }
    others.hidden=!members.size;
  }
  list();
  const extra=picker(choices,undefined,tr("其他任务"),tr("未指定"),host);
  const include=btn(tr("添加"),()=>{
    const ref=extra.read();
    if(!ref||[...members.values()].some(r=>!r.lost&&r.id===ref.id&&r.topicId===ref.topicId))return;
    if(members.size>=32)return d.error(tr("最多添加 32 项"));
    let index=1;
    while(members.has("task"+index))index++;
    members.set("task"+index,ref);list();
  });
  const style=el("details"),columns=["owner","priority","tags"];
  const checks=columns.map(key=>{const box=input("","checkbox");box.checked=!!p.columns?.includes(key);return box;});
  const labels=Object.values(statusNames).map((label,i)=>input(p.statusLabels?.[i]??label));
  const palette=["#64748b","#2563eb","#dc2626","#15803d"];
  const colors=palette.map((color,i)=>input(p.statusColors?.[i]??color,"color"));
  style.append(el("summary",tr("甘特图列与状态外观")),row(...checks.map((box,i)=>labelled([tr("负责人"),tr("优先级"),tr("标签")][i],box))));
  for(const [i,label] of labels.entries())style.append(row(labelled(Object.values(statusNames)[i],label),labelled(tr("状态色"),colors[i])));
  d.body.append(el("p",tr("未指定任务时，显示全板可见任务。")),primary.box,others,extra.box,include,style);
  d.foot.append(btn(tr("取消"),d.close),btn(tr("保存"),()=>{
    if(e.doc!==doc||e.isLocked(item.id)||e.isHidden(item.id))return d.error(tr("画板已更新，请重新确认"));
    const selected=columns.filter((_,i)=>checks[i].checked);
    const statusLabels=labels.map((el,i)=>el.value.trim()||Object.values(statusNames)[i]),statusColors=colors.map(el=>el.value);
    if(new Set(statusLabels).size!==4)return d.error(tr("任务状态名称不能重复"));
    const keep={...p};
    delete keep.columns;delete keep.branches;delete keep.statusColors;delete keep.statusLabels;
    const settings={...keep,...(branches.size?{branches:[...branches]}:{}),...(selected.length?{columns:selected}:{}),
      ...(statusLabels.some((s,i)=>s!==Object.values(statusNames)[i])?{statusLabels}:{}),
      ...(statusColors.some((s,i)=>s!==palette[i])?{statusColors}:{})};
    const ref=primary.read();
    const interaction={...rest,...(ref?{target:ref,field:"date" as const}:{}),
      ...(members.size?{aliases:Object.fromEntries(members)}:{}),...(Object.keys(settings).length?{settings}:{})};
    if(JSON.stringify(interaction)!==JSON.stringify(item.interaction)&&
      !e.commitEdit({label:tr("任务范围与列"),patches:[{op:"putObject",value:{...item,interaction}}]},e.generation))
      return d.error(tr("未能更新，请检查任务内容、自动联动和锁定状态"));
    d.close();
  },"primary"));
}

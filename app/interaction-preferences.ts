import {tr} from "./i18n.ts";
import type {Preferences} from "../core/interactions.ts";
import {statusNames} from "../features/interaction-values.ts";
import {el,input,row,labelled,choose} from "./interaction-ui.ts";
export function preferences(p:Preferences={},gantt=false){
  const box=el("details"),group=input(p.group),unit=input(p.unit),help=input(p.help),confirm=input(p.confirm);
  const guarded=input("","checkbox");guarded.checked=!!p.guardAuto||(!p.when&&!p.readOnly);
  const required=input("","checkbox"),readOnly=input("","checkbox"),hide=input("","checkbox");
  required.checked=!!p.required;readOnly.checked=!!p.readOnly;hide.checked=!!p.hide;
  const limit=input(String(p.limit??""),"number"),order=input(String(p.order??""),"number");
  const format=input(p.format,"text",tr("例如 {target.text} · {target.progress}%")),when=input(p.when);
  const initial=input(p.defaultValue),replace=input(p.replace),accent=input(p.accent,"text","#FFE9DA");
  const scale=choose({auto:tr("自动"),day:"日",week:tr("周"),month:"月"},p.scale);
  const style=el("details"),columns=["owner","priority","tags"];
  const extra=columns.map(key=>{const box=input("","checkbox");box.checked=!!p.columns?.includes(key);return box;});
  const labels=Object.values(statusNames).map((label,i)=>input(p.statusLabels?.[i]??label));
  const palette=["#64748b","#2563eb","#dc2626","#15803d"];
  const colors=palette.map((color,i)=>input(p.statusColors?.[i]??color,"color"));
  style.append(el("summary",tr("甘特图列与状态外观")),row(...extra.map((box,i)=>labelled([tr("负责人"),tr("优先级"),tr("标签")][i],box))));
  for(const [i,label] of labels.entries())style.append(row(labelled(Object.values(statusNames)[i],label),labelled(tr("状态色"),colors[i])));
  const content=el("div","","mi-block");
  content.append(row(labelled(tr("表单组名"),group),labelled(tr("表单与键盘顺序"),order)),
    row(labelled(tr("必填"),required),labelled(tr("只读"),readOnly),labelled(tr("最大字数"),limit),labelled(tr("单位"),unit)),
    labelled(tr("说明"),help),labelled(tr("操作确认提示"),confirm),
    row(labelled(tr("重置默认值"),initial),labelled(tr("要替换的原文"),replace)),labelled(tr("动态文本格式"),format),
    el("p",tr("条件默认读取绑定字段。添加别名 gate 后，改读该控件值、任务状态或文字。")),
    row(labelled(tr("等于时可用"),when),labelled(tr("不匹配时隐藏"),hide),labelled(tr("匹配填充色"),accent)),
    labelled(tr("自动联动也遵守可用与只读条件（旧规则未勾选时按原方式执行）"),guarded));
  if(gantt)content.append(labelled(tr("甘特刻度"),scale),style);
  box.append(el("summary",tr("表单、校验、条件显示与格式")),content);
  function read():Preferences{
    if(accent.value&&!/^#[0-9a-f]{6}$/i.test(accent.value))throw new Error(tr("条件填充色应为 #RRGGBB"));
    const selected=columns.filter((_,i)=>extra[i].checked);
    const statusLabels=labels.map((el,i)=>el.value.trim()||Object.values(statusNames)[i]),statusColors=colors.map(el=>el.value);
    if(new Set(statusLabels).size!==4)throw new Error(tr("任务状态名称不能重复"));
    return Object.fromEntries(Object.entries({
      feedback:p.feedback,feedbackText:p.feedbackText,icon:p.icon,size:p.size,
      liveInput:p.liveInput,variant:p.variant,fieldStyle:p.fieldStyle,layout:p.layout,hideLabel:p.hideLabel,
      ...(selected.length?{columns:selected}:{}),
      ...(statusLabels.some((s,i)=>s!==Object.values(statusNames)[i])?{statusLabels}:{}),
      ...(statusColors.some((s,i)=>s!==palette[i])?{statusColors}:{}),
      group:group.value.trim(),unit:unit.value,help:help.value,confirm:confirm.value,defaultValue:initial.value,
      replace:replace.value,when:when.value,format:format.value,accent:accent.value,scale:scale.value==="auto"?"":scale.value,
      guardAuto:guarded.checked&&(!!when.value||readOnly.checked),required:required.checked,readOnly:readOnly.checked,hide:hide.checked,limit:Number(limit.value),order:Number(order.value)
    }).filter(([,v])=>!!v));
  }
  return {box,read};
}

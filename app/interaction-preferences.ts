import type {Preferences} from "../core/interactions.ts";
import {el,input,row,labelled,choose} from "./interaction-ui.ts";
export function preferences(p:Preferences={}){
  const box=el("details"),group=input(p.group),unit=input(p.unit),help=input(p.help),confirm=input(p.confirm);
  const required=input("","checkbox"),readOnly=input("","checkbox"),hide=input("","checkbox");
  required.checked=!!p.required;readOnly.checked=!!p.readOnly;hide.checked=!!p.hide;
  const limit=input(String(p.limit??""),"number"),order=input(String(p.order??""),"number");
  const format=input(p.format,"text","例如 {target.text} · {target.progress}%"),when=input(p.when);
  const initial=input(p.defaultValue),replace=input(p.replace),accent=input(p.accent,"text","#FFE9DA");
  const scale=choose({auto:"自动",day:"日",week:"周",month:"月"},p.scale);
  const content=el("div","","mi-block");
  content.append(row(labelled("表单组名",group),labelled("表单与键盘顺序",order)),
    row(labelled("必填",required),labelled("只读",readOnly),labelled("最大字数",limit),labelled("单位",unit)),
    labelled("说明",help),labelled("操作确认提示",confirm),
    row(labelled("重置默认值",initial),labelled("要替换的原文",replace)),labelled("动态文本格式",format),
    el("p","条件默认读取绑定字段。添加别名 gate 后，改读该控件值、任务状态或文字。"),
    row(labelled("等于时可用",when),labelled("不匹配时隐藏",hide),labelled("匹配填充色",accent)),
    labelled("甘特刻度",scale));
  box.append(el("summary","表单、校验、条件显示与格式"),content);
  function read():Preferences{
    if(accent.value&&!/^#[0-9a-f]{6}$/i.test(accent.value))throw new Error("条件填充色应为 #RRGGBB");
    return Object.fromEntries(Object.entries({
      group:group.value.trim(),unit:unit.value,help:help.value,confirm:confirm.value,defaultValue:initial.value,
      replace:replace.value,when:when.value,format:format.value,accent:accent.value,scale:scale.value==="auto"?"":scale.value,
      required:required.checked,readOnly:readOnly.checked,hide:hide.checked,limit:Number(limit.value),order:Number(order.value)
    }).filter(([,v])=>!!v));
  }
  return {box,read};
}

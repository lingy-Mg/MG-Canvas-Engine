import {tr} from "./i18n.ts";
import type {Reference} from "../core/interactions.ts";
import {mergeTask} from "../features/task-merge.ts";
import type {Choice} from "../features/task-merge.ts";
import {lookup} from "../features/interaction-edits.ts";
import {readField} from "../features/interaction-values.ts";
import {scheduleEntry} from "../features/task-dependencies.ts";
import {picker,targets} from "./interaction-targets.ts";
import {btn,dialog,el,input,row} from "./interaction-ui.ts";
import type {Host} from "./interaction-ui.ts";

export function reviewMerge(host:Host,id:string,done:()=>void){
  const e=host.editor,doc=e.doc,get=lookup(doc),d=dialog(host,tr("绑定到已有脑图任务"));
  const candidates=targets(doc,e.hiddenIds).filter(({ref})=>{
    const map=get(ref.id);
    return map?.kind==="mindmap"&&ref.topicId&&!map.topics[ref.topicId].childIds.length;
  });
  const target=picker(candidates,undefined,tr("合并到"),tr("选择末级主题")),diff=el("div","","mi-block");
  const choices=new Set<Choice>();
  const commit=btn(tr("合并并改绑"),()=>{
    try{
      const ref=target.read();
      if(!ref||ref.columnId||doc!==e.doc)throw new Error(tr("请重新选择当前目标"));
      const tx=mergeTask(doc,id,ref,choices);
      if(!window.confirm(tr("本次会更新 ")+tx.patches.length+tr(" 个对象。原独立任务将转为绑定复选框，确认合并？")))return;
      if(!e.commitEdit(tx,e.generation))throw new Error(tr("无法保存，检查受影响对象的锁定状态与规则"));
      d.close();done();
    }catch(error){d.error(error);}
  },"primary");
  commit.disabled=true;
  d.body.append(target.box,el("p",tr("默认沿用主题。勾选需要用独立任务替换的字段。关联控件、命名引用和依赖一并改指，保留原图形、位置和连线。")),diff);
  d.foot.append(btn(tr("取消"),d.close),commit);
  target.select.addEventListener("change",()=>{
    choices.clear();diff.replaceChildren();commit.disabled=true;
    const ref=target.read();
    if(!ref)return;
    const show=(r:Reference,k:Choice)=>{
      const w=scheduleEntry(get,r)!;
      if(k==="stage")return (w.stage??"todo")+" "+(w.progress??0)+"%";
      if(k==="date")return [w.date,w.endDate].filter(Boolean).join(" — ")||tr("未排期");
      if(k==="after")return w.after?(readField(get,w.after,"text")??tr("已失效"))+" +"+(w.gap??0):tr("无");
      return readField(get,r,k)||tr("空");
    };
    const labels={text:tr("名称"),completed:tr("完成"),stage:tr("未完成阶段和进度"),date:tr("排期"),owner:tr("负责人"),priority:tr("优先级"),tags:tr("标签"),after:tr("前置")};
    for(const k of Object.keys(labels) as Choice[]){
      const local=show({id},k),current=show(ref,k);
      const check=input("","checkbox");check.onchange=()=>{if(check.checked)choices.add(k);else choices.delete(k);};
      const line=el("label");line.append(row(check,el("span",labels[k]+"　"+current+" → "+local)));diff.append(line);
    }
    commit.disabled=false;
  });
}

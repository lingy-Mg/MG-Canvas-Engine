import {mappedFields} from "../core/interactions.ts";
import type {Reference} from "../core/interactions.ts";
import {cellLocation,readField} from "../features/interaction-values.ts";
import {linkField,defaultLabels} from "../features/interaction-links.ts";
import {planRecords} from "../features/interaction-records.ts";
import type {RecordRequest,LinkMode} from "../features/interaction-records.ts";
import {lookup} from "../features/interaction-edits.ts";
import {btn,choose,dialog,el,input,labelled,names,row} from "./interaction-ui.ts";
import type {Host} from "./interaction-ui.ts";
import {picker,targets} from "./interaction-targets.ts";

export function tableLinks(host:Host,enable:(auto:boolean)=>void,origin?:Reference){
  const e=host.editor,doc=e.doc,get=lookup(doc);
  const d=dialog(host,"表格绑定"),list=targets(doc,e.hiddenIds);
  const tables=list.filter(t=>t.ref.row!==undefined||t.tree);
  const cell=picker(tables,origin??tables[0]?.ref,"起始单元格","选择表格或树型表格列",host);
  const task=picker(list.filter(t=>t.ref.row===undefined&&!t.table),undefined,"任务、父主题或标题来源","请选择任务",host);
  const template=picker(list.filter(t=>get(t.ref.id)?.kind==="shape"),undefined,"样板图形","使用默认流程节点",host);
  const action=choose({bind:"绑定一格",match:"按标题匹配子任务",tasks:"按行生成子任务",records:"将子任务追加为记录",
    column:"沿用标题列的任务",nodes:"按行生成流程节点",tree:"树型表格整列绑定末级任务"});
  const field=choose(Object.fromEntries(mappedFields.map(f=>[f,names[f]])),"status");
  const mode=choose({both:"双向，首次采用任务值",push:"双向，首次采用表格值",read:"只读，任务更新表格",import:"一次导入到任务",export:"一次写入到表格"});
  const labels=input("","text","按显示次序以 | 分隔"),col=input("1","number"),last=input("","number","留空至末行");
  const custom=labelled("自定义显示名称",labels),key=labelled("标题列号",col),end=labelled("最后一行",last);
  const method=labelled("批量方式",action),direction=labelled("方向",mode),fieldRow=labelled("任务字段",field);
  function update(){
    const gen=["nodes","records","tasks"].includes(action.value);
    key.hidden=!["match","column"].includes(action.value);
    end.hidden=!["match","column","nodes","tasks"].includes(action.value);
    task.box.hidden=["tree","nodes","column"].includes(action.value);
    template.box.hidden=action.value!=="nodes";
    fieldRow.hidden=direction.hidden=gen;
    const defaults=defaultLabels(field.value);
    custom.hidden=gen||!defaults;labels.placeholder=defaults?.join(" | ")??"";
  }
  action.onchange=update;field.onchange=()=>{labels.value="";update();};update();
  d.body.append(el("p","行列从 1 开始。生成操作用起始列作标题，跳过已有记录。绑定会将工程升级为 v10，请保留旧副本。"),
    method,cell.box,row(key,end),task.box,template.box,row(fieldRow,direction),custom,
    el("small","开启自动联动后，任务、脑图和甘特图共用同一份数据。状态标签按待办、进行中、阻塞、已完成排序。退出交互后暂停。"));
  const saved=doc.order.flatMap(id=>e.isHidden(id)?[]:get(id)?.interaction?.links??[]);
  const rows=el("div","","mi-block"),counter=el("span");
  let page=0;
  const back=btn("上一页",()=>{page--;render();}),next=btn("下一页",()=>{page++;render();});
  const caption=(r:Reference)=>readField(get,r,"text")?.slice(0,56)||r.topicId||r.id;
  function render(){
    rows.replaceChildren();counter.textContent="已有 "+saved.length+" 项 · 第 "+(page+1)+" 页";
    back.disabled=page===0;next.disabled=(page+1)*20>=saved.length;
    for(const l of saved.slice(page*20,page*20+20)){
      const missing=l.cell.lost||l.task.lost||readField(get,l.task,l.field)===undefined;
      const label=(missing?"已失效 · ":"")+cellLocation(get,l.cell)+(l.both?" ↔ ":" ← ")+caption(l.task)+" · "+names[l.field];
      const run=(action:RecordRequest["action"])=>preview({action,mode:"both",field:l.field,cell:l.cell});
      rows.append(row(el("span",label),...(!missing?[btn("刷新",()=>run("refresh"))]:[]),
        ...(!l.cell.lost?[btn("改绑",()=>{d.close();tableLinks(host,enable,l.cell);}),btn("还原原文",()=>run("restore"))]:[]),
        btn("解除",()=>run("unlink"))));
    }
  }
  if(saved.length){render();d.body.append(row(counter,back,next),rows);}
  function preview(request:RecordRequest){
    try{
      if(doc!==e.doc)throw new Error("画板已更新，请重新打开");
      const result=planRecords(get,id=>!e.isLocked(id)&&!e.isHidden(id),request);
      const patches=Array.from(result.staged.values(),value=>({op:"putObject" as const,value}));
      if(!patches.length)throw new Error("没有需要更新的记录");
      const prepared=e.prepareConfirmation({label:"表格绑定",patches});
      const p=dialog(host,"预演表格绑定"),after=lookup(prepared.after);
      const items=el("div","","mi-block");
      let from=0;
      const prev=btn("上一页",()=>{from-=20;show();}),more=btn("下一页",()=>{from+=20;show();});
      function show(){
        items.replaceChildren();
        const links=result.changes.slice(from,from+20);
        prev.disabled=from===0;more.disabled=from+20>=result.changes.length;
        for(const l of links){
          const text=(r:Reference,f:typeof l.field)=>{
            const a=readField(get,r,f),b=readField(after,r,f);
            return (a??"空").slice(0,80)+(a!==b?" → "+(b??"空").slice(0,80):"");
          };
          items.append(el("p",cellLocation(after,l.cell)+"　"+text(l.cell,"text")+"　"+caption(l.task)+" · "+names[l.field]+"　"+text(l.task,l.field)));
        }
      }
      show();
      p.body.append(el("p",result.changes.length+" 个单元格 · 新增 "+result.units+" 项"),items,row(prev,more));
      const confirm=(start:boolean)=>{
        try{prepared.commit();p.close();d.close();if(start)enable(true);else host.notify("已应用表格绑定");}
        catch(error){p.error(error);}
      };
      p.foot.append(btn("返回",p.close),btn("确认应用",()=>confirm(false)),btn("应用并开启自动联动",()=>confirm(true),"primary"));
    }catch(error){d.error(error);}
  }
  d.foot.append(btn("关闭",d.close),btn("预演绑定",()=>{
    const ref=cell.read(),generate=direction.hidden;
    if(!ref||ref.lost)return d.error("请选择有效单元格");
    preview({cell:ref,template:template.box.hidden?undefined:template.read(),task:task.box.hidden?undefined:task.read(),action:action.value as RecordRequest["action"],
      field:generate?"text":linkField(field.value),mode:generate?"both":mode.value as LinkMode,
      keyCol:Number(col.value)-1,end:last.value?Number(last.value)-1:undefined,
      labels:!custom.hidden&&labels.value?labels.value.split("|").map(s=>s.trim()):undefined});
  },"primary"));
}

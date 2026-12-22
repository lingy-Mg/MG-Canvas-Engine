import {tr} from "./i18n.ts";
import {cleanup,rememberGenerated,staleMapping} from "../features/interaction-cleanup.ts";
import {bindCell} from "../core/binding-keys.ts";
import {rangeEdges} from "../features/table.ts";
import {display} from "../features/interaction-links.ts";
import type {CellLink} from "../core/interactions.ts";
import type {Choice} from "../features/interaction-records.ts";
import {mappedFields} from "../core/interactions.ts";
import type {Reference} from "../core/interactions.ts";
import {cellLocation,readField} from "../features/interaction-values.ts";
import {linkField,defaultLabels} from "../features/interaction-links.ts";
import {planRecords,reconcile,differences} from "../features/interaction-records.ts";
import type {RecordRequest,LinkMode} from "../features/interaction-records.ts";
import {lookup} from "../features/interaction-edits.ts";
import {btn,choose,dialog,el,input,labelled,names,row} from "./interaction-ui.ts";
import type {Host} from "./interaction-ui.ts";
import {picker,targets} from "./interaction-targets.ts";

export function tableLinks(host:Host,enable:(auto:boolean)=>void,origin?:Reference){
  const e=host.editor,doc=e.doc,get=lookup(doc);
  const d=dialog(host,tr("表格绑定")),list=targets(doc,e.hiddenIds);
  const tables=list.filter(t=>t.ref.row!==undefined||t.tree);
  const selected=e.selection&&get(e.selection);
  const selection=selected&&selected.kind==="table"?host.selection(selected.id):undefined;
  const edges=selected&&selected.kind==="table"&&selection?rangeEdges(selected,selection):undefined;
  const start=selected&&selected.kind==="table"&&edges?bindCell(selected,edges.top,edges.left):undefined;
  const cell=picker(tables,origin??start??tables[0]?.ref,tr("起始单元格"),tr("选择表格或树型表格列"),host);
  const task=picker(list.filter(t=>t.ref.row===undefined&&!t.table),undefined,tr("任务、父主题或标题来源"),tr("请选择任务"),host);
  const template=picker(list.filter(t=>get(t.ref.id)?.kind==="shape"),undefined,tr("样板图形"),tr("使用默认流程节点"),host);
  const action=choose({bind:tr("绑定一格"),match:tr("按标题匹配子任务"),tasks:tr("按行生成子任务"),records:tr("将子任务追加为记录"),
    column:tr("沿用标题列的任务"),nodes:tr("按行生成流程节点"),tree:tr("树型表格整列绑定末级任务")});
  const field=choose(Object.fromEntries(mappedFields.map(f=>[f,names[f]])),"status");
  const mode=choose({both:tr("双向，首次采用任务值"),push:tr("双向，首次采用表格值"),read:tr("只读，任务更新表格"),import:tr("一次导入到任务"),export:tr("一次写入到表格")});
  const labels=input("","text",tr("按显示次序以 | 分隔")),col=input("1","number"),last=input("","number",tr("留空至末行"));
  const custom=labelled(tr("自定义显示名称"),labels),key=labelled(tr("标题列号"),col),end=labelled(tr("最后一行"),last);
  const matchBy=choose({text:tr("主题标题"),id:tr("主题编号"),note:tr("主题备注（工单号）"),tags:tr("任务标签（完整值）")});
  const mirrors=input("","checkbox"),keys=row(labelled(tr("匹配依据"),matchBy),labelled(tr("允许多行对应同一任务"),mirrors));
  const selectedRows=input("","checkbox"),useSelection=labelled(edges?tr("仅处理当前选区的行（")+(edges.top+1)+"–"+(edges.bottom+1)+"）":"",selectedRows);
  const header=input("","checkbox"),skipHeader=labelled(tr("跳过第一行表头"),header);
  const method=labelled(tr("批量方式"),action),direction=labelled(tr("方向"),mode),fieldRow=labelled(tr("任务字段"),field);
  function update(){
    const gen=["nodes","records","tasks"].includes(action.value);
    key.hidden=!["match","column"].includes(action.value);
    end.hidden=!["match","column","nodes","tasks"].includes(action.value);
    keys.hidden=action.value!=="match";
    useSelection.hidden=end.hidden||!edges;skipHeader.hidden=end.hidden;
    last.disabled=!useSelection.hidden&&selectedRows.checked;
    task.box.hidden=["tree","nodes","column"].includes(action.value);
    template.box.hidden=action.value!=="nodes";
    fieldRow.hidden=direction.hidden=gen;
    const defaults=defaultLabels(field.value);
    custom.hidden=gen||!defaults;labels.placeholder=defaults?.join(" | ")??"";
  }
  selectedRows.onchange=update;action.onchange=update;field.onchange=()=>{labels.value="";update();};update();
  d.body.append(el("p",tr("行列从 1 开始。生成操作用起始列作标题，跳过已有记录。绑定会将工程升级为 v10，请保留旧副本。")),
    method,cell.box,row(key,end),keys,row(useSelection,skipHeader),task.box,template.box,row(fieldRow,direction),custom,
    el("small",tr("绑定后自动同步。状态标签依次为待办、进行中、阻塞、已完成。")));
  const saved=doc.order.flatMap(id=>e.isHidden(id)?[]:get(id)?.interaction?.links??[]);
  const rows=el("div","","mi-block"),counter=el("span");
  let page=0;
  const back=btn(tr("上一页"),()=>{page--;render();}),next=btn(tr("下一页"),()=>{page++;render();});
  const caption=(r:Reference)=>readField(get,r,"text")?.slice(0,56)||r.topicId||r.id;
  function render(){
    rows.replaceChildren();counter.textContent=tr("已有 ")+saved.length+tr(" 项 · ")+tr("第 {n} 页").replace("{n}",String(page+1));
    back.disabled=page===0;next.disabled=(page+1)*20>=saved.length;
    for(const l of saved.slice(page*20,page*20+20)){
      const missing=l.cell.lost||l.task.lost||readField(get,l.task,l.field)===undefined;
      const label=(missing?tr("已失效 · "):"")+cellLocation(get,l.cell)+(l.both?" ↔ ":" ← ")+caption(l.task)+" · "+names[l.field];
      const run=(action:RecordRequest["action"])=>preview({action,mode:"both",field:l.field,cell:l.cell});
      rows.append(row(el("span",label),...(!missing?[btn(tr("刷新"),()=>run("refresh"))]:[]),
        ...(!l.cell.lost?[btn(tr("改绑"),()=>{d.close();tableLinks(host,enable,l.cell);}),btn(tr("还原原文"),()=>run("restore"))]:[]),
        btn(tr("解除"),()=>run("unlink"))));
    }
  }
  const available=(id:string)=>!e.isLocked(id)&&!e.isHidden(id);
  if(saved.length){render();d.body.append(row(btn(tr("核对表格与任务差异"),compare),btn(tr("清理失效绑定"),reviewBroken),counter,back,next),rows);}
  function reviewBroken(){
    if(doc!==e.doc)return d.error(tr("画板已更新，请重新打开"));
    try{
      const broken:CellLink[]=[];
      for(const l of saved){
        if(available(l.cell.id)&&staleMapping(doc,l))broken.push(l);
        if(broken.length===20)break;
      }
      if(!broken.length)return d.error(tr("没有可清理的失效绑定"));
      const review=cleanup(doc,broken,available),selected=new Set<CellLink>();
      const p=dialog(host,tr("清理失效绑定")),labels=el("div","","mi-block"),summary=el("p");
      const refresh=()=>{summary.textContent=tr("解除 ")+broken.length+tr(" 个失效绑定 · 同时移除 ")+selected.size+tr(" 个生成结果");};
      for(const l of broken){
        const title=cellLocation(get,l.cell)+" · "+names[l.field]+" · "+caption(l.task);
        if(review.eligible.includes(l)){
          const check=input("","checkbox");
          check.onchange=()=>{if(check.checked)selected.add(l);else selected.delete(l);refresh();};
          labels.append(labelled(tr("同时移除 ")+title,check));
        }else labels.append(el("div",title+tr(" · 只解除绑定")));
      }
      refresh();
      p.body.append(el("p",tr("每次列出最多 20 个失效绑定。默认保留原有内容。仅本次打开后生成、未修改且无连线的结果提供移除选项。")),labels,summary);
      p.foot.append(btn(tr("取消"),p.close),btn(tr("确认清理"),()=>{
        try{
          if(doc!==e.doc)throw new Error(tr("画板已更新，请重新预演"));
          const plan=e.prepareConfirmation(review.plan(host.native,selected));
          if(plan.losses?.length)throw new Error(tr("仍有其他绑定使用这些对象，请仅解除失效绑定"));
          plan.commit();p.close();d.close();host.notify(tr("已清理失效绑定，可一次撤销"));
        }catch(error){p.error(error);}
      },"primary"));
    }catch(error){d.error(error);}
  }
  function compare(){
    if(doc!==e.doc)return d.error(tr("画板已更新，请重新打开"));
    const conflicts=differences(get,saved.filter(l=>!e.isHidden(l.task.id)));
    if(!conflicts.length)return d.error(tr("所有有效绑定的值一致"));
    const check=dialog(host,tr("核对表格与任务差异")),choices=new Map<CellLink,Choice>();
    const list=el("div"),summary=el("span");
    let offset=0;
    const prev=btn(tr("上一页"),()=>{offset-=20;renderPage();}),more=btn(tr("下一页"),()=>{offset+=20;renderPage();});
    function count(){summary.textContent=conflicts.length+tr(" 个差异 · 已选 ")+choices.size+" · "+tr("第 {n} 页").replace("{n}",String(1+offset/20));}
    function select(l:CellLink,v:Choice){
      if(v==="skip")choices.delete(l);else if(v==="task"||l.both)choices.set(l,v);
      count();
    }
    function page(v:Choice){
      for(const l of conflicts.slice(offset,offset+20))select(l,v);
      renderPage();
    }
    function renderPage(){
      count();list.replaceChildren();prev.disabled=!offset;more.disabled=offset+20>=conflicts.length;
      for(const l of conflicts.slice(offset,offset+20)){
        const cell=readField(get,l.cell,"text")||tr("（空）"),value=display(l,readField(get,l.task,l.field)!)||tr("（空）");
        const pick=choose({skip:tr("暂不处理"),task:tr("采用任务值"),...(l.both?{cell:tr("采用表格值")}:{})},choices.get(l));
        pick.onchange=()=>select(l,pick.value as Choice);
        list.append(labelled(cellLocation(get,l.cell)+" · "+caption(l.task)+" · "+names[l.field]+
          tr("　表格「")+cell.slice(0,100)+tr("」　任务「")+value.slice(0,100)+"」",pick));
      }
    }
    check.body.append(el("p",tr("只会处理已选择的差异。采用表格值将修改关联任务，只读格只能采用任务值。")),
      row(summary,prev,more),row(btn(tr("本页采用任务值"),()=>page("task")),btn(tr("本页双向格采用表格值"),()=>page("cell")),btn(tr("清除本页选择"),()=>page("skip"))),list);
    renderPage();
    check.foot.append(btn(tr("返回"),check.close),btn(tr("预演核对结果"),()=>{
      try{
        if(doc!==e.doc)throw new Error(tr("画板已更新，请重新打开"));
        showPlan(reconcile(get,available,choices),check.close);
      }catch(error){check.error(error);}
    },"primary"));
  }
  function preview(request:RecordRequest){
    try{
      if(doc!==e.doc)throw new Error(tr("画板已更新，请重新打开"));
      const result=planRecords(get,available,request);
      if(!result.staged.size&&(result.reused||result.empty))
        return d.error(tr("没有新增 · 复用 ")+result.reused+tr(" · 值不同 ")+result.changed+tr(" · 跳过空行 ")+result.empty+tr("。有差异时可核对表格与任务。"));
      showPlan(result);
    }catch(error){d.error(error);}
  }
  function showPlan(result:ReturnType<typeof reconcile>|ReturnType<typeof planRecords>,close?:()=>void){
      const patches=Array.from(result.staged.values(),value=>({op:"putObject" as const,value}));
      if(!patches.length)throw new Error(tr("没有需要更新的记录"));
      const prepared=e.prepareConfirmation({label:tr("表格绑定"),patches});
      const p=dialog(host,tr("预演表格绑定")),after=lookup(prepared.after);
      const items=el("div","","mi-block");
      let from=0;
      const prev=btn(tr("上一页"),()=>{from-=20;show();}),more=btn(tr("下一页"),()=>{from+=20;show();});
      function show(){
        items.replaceChildren();
        const links=result.changes.slice(from,from+20);
        prev.disabled=from===0;more.disabled=from+20>=result.changes.length;
        for(const l of links){
          const text=(r:Reference,f:typeof l.field)=>{
            const a=readField(get,r,f),b=readField(after,r,f);
            return (a??tr("空")).slice(0,80)+(a!==b?" → "+(b??tr("空")).slice(0,80):"");
          };
          items.append(el("p",cellLocation(after,l.cell)+"　"+text(l.cell,"text")+"　"+caption(l.task)+" · "+names[l.field]+"　"+text(l.task,l.field)));
        }
      }
      show();
      const detail="reused" in result&&(result.reused||result.empty)?tr(" · 复用 ")+result.reused+tr(" · 值不同 ")+result.changed+tr(" · 跳过空行 ")+result.empty:"";
      p.body.append(el("p",result.changes.length+tr(" 个单元格 · 新增 ")+result.units+tr(" 项")+detail),items,row(prev,more));
      const confirm=()=>{
        try{
          prepared.commit();
          if("generated" in result&&result.generated.length)rememberGenerated(doc,prepared.after,result.generated);
          p.close();close?.();d.close();host.notify(tr("已应用表格绑定"));
        }
        catch(error){p.error(error);}
      };
      p.foot.append(btn(tr("返回"),p.close),btn(tr("应用绑定"),confirm,"primary"));
  }
  d.foot.append(btn(tr("关闭"),d.close),btn(tr("预演绑定"),()=>{
    const ref=cell.read(),generate=direction.hidden;
    if(!ref||ref.lost)return d.error(tr("请选择有效单元格"));
    let first=ref,limit=last.value?Number(last.value)-1:undefined;
    if(!end.hidden){
      const table=get(ref.id);
      if(table?.kind!=="table")return d.error(tr("请选择普通表格"));
      const col=table.bindingKeys?.cols.indexOf(ref.col!)??ref.col!;
      let row=table.bindingKeys?.rows.indexOf(ref.row!)??ref.row!;
      if(!useSelection.hidden&&selectedRows.checked&&edges){
        if(table.id!==start?.id)return d.error(tr("选区来自另一张表格"));
        row=edges.top;limit=edges.bottom;
      }
      if(header.checked&&row===0)row++;
      first=bindCell(table,row,col);
      if(first.lost)return d.error(tr("没有可处理的数据行"));
    }
    preview({cell:first,template:template.box.hidden?undefined:template.read(),task:task.box.hidden?undefined:task.read(),action:action.value as RecordRequest["action"],
      field:generate?"text":linkField(field.value),mode:generate?"both":mode.value as LinkMode,
      keyCol:Number(col.value)-1,end:limit,matchBy:matchBy.value,mirrors:mirrors.checked,
      labels:!custom.hidden&&labels.value?labels.value.split("|").map(s=>s.trim()):undefined});
  },"primary"));
}

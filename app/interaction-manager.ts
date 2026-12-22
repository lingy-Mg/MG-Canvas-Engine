import {tr} from "./i18n.ts";
import {componentName} from "../features/component-catalog.ts";
import {isComponent} from "../features/components.ts";
import {entries,getEntry,ownerId,topicOf,patchesFor,single} from "../features/interaction-entries.ts";
import {repairReference,repairSlots,renameAlias} from "../features/interaction-repair.ts";
import {referenceKey} from "../features/interaction-dependencies.ts";
import {authorizeScripts} from "./interaction-runner.ts";
import {mapReferences} from "../core/interactions.ts";
import type {Interaction,Reference} from "../core/interactions.ts";
import {readField,controlField} from "../features/interaction-values.ts";
import {lookup} from "../features/interaction-edits.ts";
import type {Activity} from "../features/interaction-edits.ts";
import {detach,problems} from "../features/interaction-templates.ts";
import {btn,choose,dialog,el,input,labelled,names,row} from "./interaction-ui.ts";
import type {Host} from "./interaction-ui.ts";
import {codeReference} from "./component-code.ts";
import {templates} from "./interaction-library.ts";

export function manage(host:Host,traces:ReadonlyMap<string,Activity>,edit:(id?:string,seed?:Interaction)=>void,run:(id:string)=>void){
  const e=host.editor,doc=e.doc,get=lookup(doc),generation=e.generation;
  const d=dialog(host,tr("组件列表")),selected=new Set<string>(),incoming=new Map<string,Set<string>>();
  const query=input("","search",tr("搜索名称、目标、别名、模板或编号")),items=el("div","","mi-block");
  const filter=choose({all:tr("全部状态"),active:tr("已启用"),disabled:tr("已停用"),broken:tr("引用失效"),auto:tr("自动动作"),templates:tr("模板实例")});
  const rows=Array.from(entries(doc)).flatMap(([id,config])=>{
    const c=single(config),owner=ownerId(id);
    if(e.isHidden(owner)||owner!==id||!isComponent(get(owner)))return [];
    const refs:Reference[]=[];
    // Many cells can point into one map. Show each mapping in the paginated
    // binding panel, retaining just the destination objects in this graph.
    const {links,...other}=c;
    const owners=new Set<string>();
    for(const {task} of links??[]){
      if(task.lost||owners.has(task.id))continue;
      owners.add(task.id);refs.push(task);
      let src=incoming.get(task.id);
      if(!src)incoming.set(task.id,src=new Set());
      src.add(id);
    }
    mapReferences(other,r=>{
      refs.push(r);
      if(!r.lost){
        let src=incoming.get(r.id);
        if(!src)incoming.set(r.id,src=new Set());
        src.add(id);
      }
      return r;
    });
    const title=componentName(c)+" · "+(readField(get,{id:owner,topicId:c.sourceTopic},"text")?.slice(0,60)||id);
    const bad=problems(c,get);
    const key=[title,id,c.template?.name,...Object.keys(c.aliases??{}),...refs.flatMap(r=>[r.topicId,r.id,readField(get,r,"text")?.slice(0,60)])].join(" ").toLowerCase();
    return [{id,title,c,refs,bad,key}];
  }).sort((a,b)=>(a.c.settings?.order??Infinity)-(b.c.settings?.order??Infinity));
  let page=0;
  const size=30,count=el("span"),pages=el("span");
  const prev=btn(tr("上一页"),()=>{page--;draw();}),next=btn(tr("下一页"),()=>{page++;draw();});
  const toggle=btn(tr("选择筛选结果"),()=>{for(const r of matches())selected.add(r.id);draw();});
  const matches=()=>rows.filter(({key,c,bad})=>key.includes(query.value.trim().toLowerCase())&&
      (filter.value==="all"||filter.value==="active"&&!c.disabled||filter.value==="disabled"&&c.disabled||
        filter.value==="broken"&&bad.length||filter.value==="templates"&&c.template||filter.value==="auto"&&(c.trigger||c.effects?.length||c.links?.length)));
  const selection=()=>{
    if(!selected.size)throw new Error(tr("请选择一个或多个控件"));
    if(doc!==e.doc)throw new Error(tr("画板已更新，请重新打开"));
    if([...selected].some(id=>e.isHidden(ownerId(id))||e.isLocked(ownerId(id))))throw new Error(tr("选中项中有锁定或隐藏的控件"));
    return [...selected];
  };
  const update=(label:string,change:(c:Interaction)=>Interaction|undefined)=>{
    try{
      const ids=selection();
      const patches=patchesFor(doc,new Map(ids.map(id=>[id,change(single(getEntry(doc,id)!))])));
      if(!window.confirm(label+tr("，共 ")+ids.length+tr(" 项。确认后可统一撤销。")))return;
      if(!e.commitEdit({label,patches},generation))throw new Error(tr("没有变化或控件受保护"));
      d.close();
    }catch(err){d.error(err);}
  };
  function rebind(rename=false){
    let keys:string[];
    try{keys=selection();}catch(err){return d.error(err);}
    const configs=keys.map(id=>single(getEntry(doc,id)!));
    const choices:Record<string,string>=Object.create(null);
    for(const c of configs)for(const [slot,r] of repairSlots(c)){
      if(rename&&!slot.startsWith("alias."))continue;
      const label=slot==="primary"?tr("主目标"):slot==="after"?tr("前置任务"):slot.startsWith("action.")?tr("动作 ")+(c.effects!.findIndex((a,i)=>slot==="action."+(a.slot??i))+1)+" · "+slot.slice(7):tr("引用 ")+slot.slice(6);
      choices[slot]=label;
      if(r.lost&&!rename)choices["lost."+referenceKey(r)]=tr("所有失效引用 · ")+referenceKey(r);
    }
    if(!Object.keys(choices).length)return d.error(tr("所选控件没有可修改的引用"));
    const detail=dialog(host,rename?tr("批量重命名引用"):tr("批量改绑")),which=choose(choices);
    const target=rename?undefined:codeReference(host,undefined,tr("新目标"));
    const name=input("","text",tr("新的英文名称")),summary=el("div","","mi-block");
    detail.body.append(labelled(tr("要修改的引用"),which),target?.box??labelled(tr("新名称"),name),summary);
    detail.foot.append(btn(tr("取消"),detail.close),btn(tr("预演更改"),async()=>{
      const slot=which.value,r=target?.read(),to=name.value.trim();
      summary.replaceChildren();detail.message.textContent="";
      try{
        if(!rename&&(!r||r.lost))throw new Error(tr("请选择有效目标"));
        const changes=new Map<string,Interaction>(),scripts:[string,Interaction][]=[];
        for(const [i,c] of configs.entries()){
          const id=keys[i];
          try{
            const next=rename?renameAlias(c,slot.slice(6),to):repairReference(c,slot,r!);
            const issues=problems(next,get,true);
            if(issues.length)throw new Error(issues.join("、"));
            if(next.script)scripts.push([id,next]);
            changes.set(id,next);
            summary.append(el("p",id+" · "+choices[slot]+" → "+(rename?to:referenceKey(r!))));
          }catch(err){summary.append(el("p",id+" · "+String(err)));}
        }
        if(changes.size!==keys.length)throw new Error(tr("部分控件无法修改，本次没有写入"));
        if(scripts.length)await authorizeScripts(scripts,get,detail.signal);
        if(!detail.panel.open)return;
        summary.append(btn(tr("确认更改 ")+changes.size+tr(" 项"),()=>{
          if(doc!==e.doc||which.value!==slot||to!==name.value.trim()||JSON.stringify(target?.read())!==JSON.stringify(r))
            return detail.error(tr("画板或选项已变化，请重新预演"));
          if(!e.commitEdit({label:rename?tr("重命名引用"):tr("改绑联动"),patches:patchesFor(doc,changes)},generation))return detail.error(tr("未能应用，请检查权限"));
          detail.close();d.close();
        },"primary"));
      }catch(err){detail.error(err);}
    },"primary"));
  }
  const locate=(r:Reference)=>{d.close();host.locate(r);};
  function draw(){
    const visible=matches();
    items.replaceChildren();
    page=Math.max(0,Math.min(page,Math.ceil(visible.length/size)-1));
    const tally=()=>{count.textContent=tr("已选 ")+selected.size;};
    tally();pages.textContent=visible.length+tr(" 项 · ")+(page+1)+"/"+Math.max(1,Math.ceil(visible.length/size));
    prev.disabled=page===0;next.disabled=(page+1)*size>=visible.length;
    for(const {id,c,title,refs,bad} of visible.slice(page*size,(page+1)*size)){
      const check=input("","checkbox");check.checked=selected.has(id);check.setAttribute("aria-label",tr("选择 ")+title);
      check.onchange=()=>{if(check.checked)selected.add(id);else selected.delete(id);tally();};
      const use=btn(title,()=>{d.close();run(id);},"mi-side");
      use.disabled=!!c.disabled||e.isLocked(ownerId(id))||["progress","display"].includes(c.kind);
      const info=el("details");
      info.append(el("summary",(bad.length?"⚠ "+bad.join("、"):c.disabled?tr("已停用"):names[controlField(c)])+
        (c.template?" · "+c.template.name+" v"+c.template.version:"")+tr(" · 关系与原始规则")));
      info.ontoggle=()=>{
        if(!info.open||info.childElementCount>1)return;
        const mark=traces.get(id);
        if(mark)info.append(el("p",tr("最近计算 · ")+names[mark.field]+" · "+mark.count+tr(" 项写入 · ")+mark.elapsed.toFixed(2)+" ms"));
        for(const [title,keys] of [[tr("引用了"),refs],[tr("被引用"),Array.from(incoming.get(ownerId(id))??[],key=>({id:ownerId(key),topicId:topicOf(key)}))]] as const){
          const links=row(el("small",title));
          for(const ref of keys.slice(0,100) as Reference[]){
            const link=btn(readField(get,ref,"text")?.slice(0,30)||ref.topicId||ref.id,()=>locate(ref));
            link.disabled=!!ref.lost||e.isHidden(ref.id);links.append(link);
          }
          if(keys.length>100)links.append(el("small",tr("仅显示前 100 项，共 ")+keys.length+tr(" 项")));
          info.append(links);
        }
        info.append(btn(tr("高亮关联元素"),()=>{
          const ids=new Set([ownerId(id),...refs.filter(r=>!r.lost).map(r=>r.id),...Array.from(incoming.get(ownerId(id))??[],ownerId)]);
          d.close();e.selectObjects([...ids].filter(k=>!e.isHidden(k)&&!!get(k)));
        }));
        if(c.kind!=="hotspot")info.append(btn(tr("复制并继续使用原目标"),()=>{d.close();edit(undefined,c.task?{...c,task:{}}:c);}));
        if(c.links)info.append(el("p",tr("表格绑定 ")+c.links.length+tr(" 项，在「表格绑定」中逐页查看或改绑。")));
        info.append(el("pre",JSON.stringify(c.links?{...c,links:undefined}:c,null,2)));
      };
      items.append(row(check,use,btn(tr("定位"),()=>locate({id:ownerId(id),topicId:topicOf(id)})),btn(tr("配置"),()=>{d.close();edit(id);})),info);
    }
    if(!visible.length)items.append(el("p",tr("没有匹配的控件")));
  }
  d.body.append(row(query,filter),row(toggle,btn(tr("清空选择"),()=>{selected.clear();draw();}),count,pages,prev,next),items);
  d.foot.append(btn(tr("启用"),()=>update(tr("启用控件"),({disabled,...c})=>c)),btn(tr("停用"),()=>update(tr("停用控件"),c=>({...c,disabled:true}))),
    btn(tr("改绑"),()=>rebind()),btn(tr("重命名引用"),()=>rebind(true)),btn(tr("模板版本"),()=>{try{templates(host,selection(),undefined,d.close);}catch(err){d.error(err);}}),
    btn(tr("脱离模板"),()=>update(tr("脱离模板"),detach)),btn(tr("解除联动"),()=>update(tr("解除联动并移除独立任务数据，保留图形"),()=>undefined)));
  query.oninput=filter.onchange=()=>{page=0;draw();};draw();
}

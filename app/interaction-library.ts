import {tr} from "./i18n.ts";
import {componentName} from "../features/component-catalog.ts";
import {getEntry,patchesFor,single,ownerId} from "../features/interaction-entries.ts";
import {library} from "../platform/interaction-library.ts";
import {createVersion,instantiate,upgrade,detach} from "../features/interaction-templates.ts";
import type {Interaction} from "../core/interactions.ts";
import {lookup,controlWrites,impacts,transactionFor} from "../features/interaction-edits.ts";
import {btn,choose,dialog,el,input,labelled,row} from "./interaction-ui.ts";
import type {Host} from "./interaction-ui.ts";
import {planCommands} from "../features/interaction-planner.ts";
import {authorizeScripts,evaluateScript,compileExtended} from "./interaction-runner.ts";

/** Only ever opened on explicit request. Instances are complete without this local catalog. */
export function templates(host:Host,ids:string[],use?:(seed:Interaction)=>void,done?:()=>void){
  const d=dialog(host,tr("本机联动模板")),e=host.editor,doc=e.doc,gen=e.generation;
  const current=ids.length===1?getEntry(doc,ids[0]):undefined;
  const title=input(current?.template?.name??"","text",tr("例如 验收交付"));
  const catalog=el("div","","mi-block");
  const report=(err:unknown)=>d.error(err);
  function draw(prefer=-1){
    const {versions,save}=library();
    function publish(append:boolean){
      try{
        if(doc!==e.doc)throw new Error(tr("画板已更新，请重新打开"));
        const next=createVersion(versions,current!,title.value,append);
        save([...versions,next]);draw(versions.length);
        d.message.textContent=tr("模板已保存。点「套用到配置」并保存，可将当前控件固定到此版本。");
      }catch(err){report(err);}
    }
    d.body.replaceChildren();
    if(current){
      d.body.append(el("p",tr("仅发布已保存的配置，包含脚本、参数与默认值。目标需另行指定，不保存任务排期和对象编号。")),
        row(labelled(tr("模板名称"),title),btn(tr("存为新模板"),()=>publish(false))));
      if(current.template)d.body.append(row(btn(tr("发布下一版"),()=>publish(true)),btn(tr("脱离模板"),()=>apply([detach(current)]))));
    }
    if(!versions.length){d.body.append(el("p",tr("本机尚无模板。请先保存控件，再打开模板库。")));return;}
    const pin=versions.findLastIndex(v=>v.template.id===current?.template?.id);
    const select=choose(Object.fromEntries(versions.map((c,i)=>[i,c.template.name+" · v"+c.template.version+" · "+componentName(c)])),
      String(prefer>=0?prefer:pin<0?versions.length-1:pin));
    const actions=row(),preview=el("div","","mi-block");
    catalog.replaceChildren(labelled(tr("模板版本"),select),actions,preview);
    d.body.append(catalog);
    function apply(values:Interaction[]){
      if(doc!==e.doc)return report(tr("画板已变化，请重新打开"));
      const patches=patchesFor(doc,new Map(ids.map((id,i)=>[id,values[i]])));
      if(!e.commitEdit({label:tr("更改联动模板"),patches},gen))return report(tr("没有改动或包含受保护的对象"));
      d.close();done?.();
    }
    function update(){
      const v=versions[Number(select.value)];
      actions.replaceChildren();preview.replaceChildren(el("pre",JSON.stringify(v,null,2)));
      if(use&&(v.kind!=="variable"||current?.kind==="variable"))actions.append(btn(tr("套用到配置"),()=>{d.close();use(instantiate(v,current));},"primary"));
      if(ids.length)actions.append(btn(tr("预览升级或回退"),()=>{
        try{
          const next=ids.map(id=>upgrade(v,getEntry(doc,id)!,lookup(doc)));
          preview.replaceChildren(el("p",tr("共 ")+ids.length+tr(" 个实例。保留相同类型的参数、主目标、同名引用和对应编号的动作目标，请核对差异。")));
          for(const [i,id] of ids.entries()){
            const before=single(getEntry(doc,id)!),after=next[i],diff=el("details");
            const changes=Object.fromEntries([...new Set([...Object.keys(before),...Object.keys(after)])]
              .filter(k=>JSON.stringify(Reflect.get(before,k))!==JSON.stringify(Reflect.get(after,k)))
              .map(k=>[k,[Reflect.get(before,k),Reflect.get(after,k)]]));
            diff.append(el("summary",id+" · v"+before.template!.version+" → v"+v.template.version),el("pre",JSON.stringify(changes,null,2)));
            const overrides=Object.entries(after.parameters??{}).filter(([key,vv])=>vv!==v.parameters?.[key]);
            if(overrides.length)diff.append(el("p",tr("保留的实例参数")),el("pre",JSON.stringify(Object.fromEntries(overrides),null,2)));
            preview.append(diff);
          }
          const results=el("div","","mi-block");
          const test=btn(tr("逐项试算（含脚本）"),async()=>{
            results.replaceChildren();test.disabled=true;
            const get=lookup(doc),available=(id:string)=>!!get(id)&&!e.isLocked(id)&&!e.isHidden(id);
            try{
              for(const [i,c] of next.entries()){
                if(doc!==e.doc||d.signal.aborted||versions[Number(select.value)]!==v)return;
                const id=ownerId(ids[i]);
                try{
                  if(!available(id))throw new Error(tr("控件已锁定或隐藏"));
                  if(c.disabled)throw new Error(tr("该实例已停用，跳过试算"));
                  if(!c.script&&(!["button","hotspot","checkbox","task","switch"].includes(c.kind)||
                      ["gantt","focus","outline","filter","child","locate"].includes(c.command??"")))
                    throw new Error(tr("仅校验配置，实际输入或窗口操作请在控件内试用"));
                  if(c.script&&c.version===2){
                    const program=await compileExtended(c,get,d.signal);
                    if(doc!==e.doc||d.signal.aborted)return;
                    const staged=planCommands(doc,ids[i],c,program,available,host.native,{automatic:!!c.trigger,selection:host.selection});
                    const plan=e.prepareConfirmation(staged.tx);
                    results.append(el("p",ids[i]+tr(" · 新增 ")+plan.change.added.length+tr(" · 修改 ")+plan.change.updated.length+tr(" · 移除 ")+plan.change.removed.length),
                      el("pre",staged.details.join("\n")));
                    continue;
                  }
                  const writes=c.script?await evaluateScript(c,get,available,d.signal):controlWrites(get,id,undefined,undefined,undefined,c);
                  if(writes.some(w=>!available(w.target.id)))throw new Error(tr("写入目标已锁定或隐藏"));
                  const plan=transactionFor(get,writes);
                  results.append(el("p",ids[i]+" · "+plan.patches.length+tr(" 个对象")),el("pre",JSON.stringify(impacts(get,plan,writes),null,2)));
                }catch(error){results.append(el("p",ids[i]+" · "+String(error)));}
                if(i%24===23)await new Promise<void>(done=>requestAnimationFrame(()=>done()));
              }
            }finally{test.disabled=false;}
          });
          preview.append(el("p",tr("按当前画板逐项模拟直接动作，自动脚本模拟一次字段变化，结果互不写入。")),test,results);
          preview.append(btn(tr("确认更新 ")+ids.length+tr(" 个实例"),async()=>{
            try{
              const scripts:[string,Interaction][]=[];
              for(const [i,c] of next.entries())if(c.script)scripts.push([ids[i],c]);
              if(scripts.length)await authorizeScripts(scripts,lookup(doc),d.signal);
              if(d.panel.open&&versions[Number(select.value)]===v)apply(next);
            }catch(error){report(error);}
          },"primary"));
        }catch(error){report(String(error)+tr("。旧版多动作或新增目标请先逐项套用到配置并重新指定。"));}
      }));
      actions.append(btn(tr("删除本机版本"),()=>{
        if(!window.confirm(tr("仅删除此本机模板版本，已保存的实例仍可运行。")))return;
        try{save(versions.filter(x=>x!==v));draw();}catch(err){report(err);}
      }));
    }
    select.onchange=update;update();
  }
  try{draw();}catch(error){report(error);}
}

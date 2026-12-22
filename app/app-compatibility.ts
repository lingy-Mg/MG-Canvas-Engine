import {tr} from "./i18n.ts";
import {compatibilityReport,repairParameterTypes,syncAppParameters} from "../features/app-compatibility.ts";
import type {Component} from "../features/components.ts";
import {btn,el,type Host} from "./interaction-ui.ts";

type Guard=(action:()=>void|Promise<void>)=>()=>void;

/** Open on demand: creating the property panel must not compile a whole
 * dependency graph. Sync always prepares fresh patches against the live board. */
export function appCompatibility(host:Host,item:Component,act:Guard){
  const {editor:e}=host,{id}=item;
  const root=el("details","","mc-compat"),head=el("summary",tr("检查参数与关联脚本")),body=el("div");
  root.append(head,body);
  const usable=(key:string)=>!!e.doc.objects[key]&&!e.isLocked(key)&&!e.isHidden(key)&&!host.covered(key);
  function sync(){
    const patches=syncAppParameters(e.doc,id,usable);
    if(!patches.length){refresh();return;}
    if(!e.commitEdit({label:tr("补齐副本参数"),patches},e.generation,[id]))throw new Error(tr("无法补齐，请检查组件是否可编辑"));
    host.notify(tr("已为 ")+patches.length+tr(" 个副本补齐参数，可一次撤销"),true);
    if(root.isConnected)refresh();
  }
  function offerRepair(){
    const doc=e.doc;
    try{
      const {backups}=repairParameterTypes(doc,id,usable);
      body.append(el("p",tr("冲突项可改用原件的默认值，原值另存为副本参数。")));
      for(const {name,backup,type} of backups)body.append(el("p",name+tr(" 改为")+type+tr("，旧值存入 ")+backup));
      body.append(btn(tr("按原件修复类型"),act(()=>{
        if(e.doc!==doc)throw new Error(tr("原件或画板已更新，请重新检查"));
        const {patches}=repairParameterTypes(e.doc,id,usable);
        if(!e.commitEdit({label:tr("修复副本参数类型"),patches},e.generation,[id]))throw new Error(tr("未能修改副本，请检查可编辑范围"));
        host.notify(tr("已按原件修复类型，原值另存为副本参数，可一次撤销"),true);
      }),"mc-link"));
    }catch(err){body.append(el("p",(err as Error).message));}
  }
  function refresh(){
    const result=compatibilityReport(e.doc,id,usable);
    const missing=result.members.filter(m=>m.missing.length);
    const headline=result.valid?tr("检查通过 · ")+result.members.length+tr(" 个应用"):
      result.repairable?missing.length+tr(" 个副本缺少参数"):tr("关联脚本需要调整");
    const note=el("p",headline);
    note.setAttribute("role","status");
    body.replaceChildren(note);
    const details=result.issues.slice(0,5);
    for(const member of result.members)if(member.extra.length&&details.length<6)
      details.push(member.id+tr(" · 仅副本保留 ")+member.extra.join("、"));
    for(const text of details)body.append(el("p",text));
    if(result.issues.length>5)body.append(el("p",tr("另有 ")+(result.issues.length-5)+tr(" 项需检查")));
    if(result.repairable)body.append(el("p",tr("只补原件的新参数，保留所有自定义值。")),
      btn(tr("补齐缺失参数"),act(sync),"mc-link"));
    if(result.members.some(m=>m.id===id&&m.incompatible.length))offerRepair();
    else if(!result.valid&&!result.repairable)body.append(el("p",tr("未更改任何组件。请先修复参数类型或脚本引用。")));
    body.append(btn(tr("重新检查"),act(refresh)));
  }
  root.ontoggle=act(()=>{if(root.open)refresh();});
  return root;
}

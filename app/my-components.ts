import {tr} from "./i18n.ts";
import {legacyIds,upgradeLegacyPrograms} from "../features/legacy-programs.ts";
import {allocateId} from "../core/id.ts";
import type {BoardDocument} from "../core/document.ts";
import type {Interaction} from "../core/interactions.ts";
import {app} from "../features/app-members.ts";
import {inspectProgram} from "../features/program-inspection.ts";
import {describeMembers} from "../features/app-inspection.ts";
import {parameterLabel} from "../features/interaction-values.ts";
import {componentPatches,insertComponent,removeComponent,defineComponent} from "../features/component-definitions.ts";
import {btn,dialog,el,input,labelled,row,type Host} from "./interaction-ui.ts";

export function parameterLabels(doc:BoardDocument,c:Interaction){
  return (c.definition?doc.componentDefinitions?.[c.definition]?.labels:undefined)??c.parameterLabels;
}

export function parameterNames(doc:BoardDocument,id:string){
  const c=doc.objects[id].interaction!;
  const existing=parameterLabels(doc,c);
  const root=el("details","","mc-param-names"),fields=new Map<string,HTMLInputElement>();
  root.append(el("summary",tr("参数显示名（可选）")),el("p",tr("给参数起一个容易理解的名字。脚本仍使用原来的参数名。")));
  for(const key of Object.keys(c.parameters??{})){
    const field=input(existing?.[key]??"","text",key==="step"?tr("例如 每次增加数量"):tr("留空使用 ")+key);
    field.maxLength=64;
    fields.set(key,field);
    root.append(labelled("param."+key,field));
  }
  root.hidden=!fields.size;
  return {root,read(){
    const labels=Object.fromEntries([...fields].filter(([,f])=>f.value.trim()).map(([k,f])=>[k,f.value.trim()]));
    return Object.keys(labels).length?labels:undefined;
  }};
}

/** All data comes from the stored snapshot. Never locate a template member by
 * its old canvas ID, which may now belong to an unrelated object. */
function structure(members:BoardDocument,owner:string){
  const root=el("details","","mc-definition-details");
  root.append(el("summary",tr("组件结构")));
  root.ontoggle=()=>{
    if(!root.open||root.childElementCount>1)return;
    try{
      const info=inspectProgram(members,owner,{includeSource:true},id=>Object.hasOwn(members.objects,id));
      const elements=describeMembers(members,owner,members.order);
      const byId=new Map(elements.map(m=>[m.id,m]));
      const section=(name:string,lines:string[])=>{
        const block=el("details"),list=el("ul");
        block.append(el("summary",name+" · "+lines.length));
        block.ontoggle=()=>{
          if(block.open&&!list.childElementCount)for(const line of lines)list.append(el("li",line));
        };
        block.append(list);root.append(block);
      };
      const label=(id:string)=>{
        const item=members.objects[id];
        if(item?.kind==="shape"&&item.interaction)return parameterLabel(item.label,item.interaction);
        return byId.get(id)?.name||id;
      };
      section(tr("内部元素"),elements.map(m=>[label(m.id),m.number,m.aliases?.join(" / ")].filter(Boolean).join(" · ")));
      if("events" in info){
        section(tr("内部变量"),info.state);
        const events=info.events.map(h=>(h.target?label(h.target):h.event)+" · "+tr("第 {n} 行").replace("{n}",String(h.line)));
        const reset=info.clock?.reset;
        if(reset&&!info.events.some(h=>h.event==="reset")&&members.objects[owner].interaction?.aliases?.[reset])
          events.push(label(members.objects[owner].interaction!.aliases![reset].id)+tr(" · 复位"));
        section(tr("事件"),events);
        if(info.libraries.length)section(tr("共享代码库"),info.libraries);
      }
      const code=el("details");
      code.append(el("summary",tr("脚本")),el("pre",info.source??""));
      root.append(code);
    }catch(error){root.append(el("p",(error as Error).message));}
  };
  return root;
}

/** Legacy parameterized app templates have their own programming editor.
 * A plain material never needs an entry point, script or parameter schema. */
export function openAppTemplates(host:Host){
  const e=host.editor;
  if(!e.programmingEnabled)return;
  const d=dialog(host,tr("应用模板"),"mc-my-components");
  const available=(id:string)=>!!e.doc.objects[id]&&!e.isHidden(id)&&!e.isLocked(id)&&!host.covered(id);
  const search=input("","search",tr("搜索应用模板")),list=el("div","","mc-saved-list");
  search.setAttribute("aria-label",tr("搜索应用模板"));
  const selection=e.selectedIds;
  function render(){
    const doc=e.doc,revision=e.generation;
    const matches=(name:string)=>name.toLowerCase().includes(search.value.trim().toLowerCase());
    list.replaceChildren();
    const counts=new Map<string,number>();
    for(const id of doc.order){
      const name=doc.objects[id].interaction?.definition;
      if(name)counts.set(name,(counts.get(name)??0)+1);
    }
    if(selection.length>1&&!search.value){
      const apps=selection.filter(id=>app(doc.objects[id]?.interaction)&&available(id));
      if(apps.length){
        const create=el("details"),name=input("","text",tr("例如 计价器")),owner=el("select");
        name.maxLength=48;
        for(const id of apps){
          const button=doc.objects[id];
          if(button.kind==="shape")owner.add(new Option(parameterLabel(button.label,button.interaction!)+" · "+id,id));
        }
        const drafts=new Map<string,ReturnType<typeof parameterNames>>();
        let names=parameterNames(doc,owner.value);
        drafts.set(owner.value,names);
        owner.onchange=()=>{
          const next=drafts.get(owner.value)??parameterNames(doc,owner.value);
          names.root.replaceWith(next.root);
          drafts.set(owner.value,next);names=next;
        };
        create.append(el("summary",tr("将选中的 ")+selection.length+tr(" 个元素封装为组件")),
          labelled(tr("主按钮"),owner),labelled(tr("组件名称"),name),names.root,btn(tr("保存选区"),()=>{
            try{
              if(e.doc!==doc)throw new Error(tr("画板已变化，请重新打开应用模板"));
              const changes=defineComponent(doc,owner.value,name.value.trim(),available,selection,names.read());
              if(!e.commitEdit({label:tr("保存选区为组件"),patches:changes},revision,[owner.value]))throw new Error(tr("无法保存组件"));
              d.error(tr("已保存到应用模板"));render();
            }catch(error){d.error(error);}
          },"primary"));
        list.append(create);
      }
    }
    const legacy=legacyIds(doc).length;
    if(legacy){
      const note=el("section");
      note.append(el("strong",tr("旧版脚本引用 · ")+legacy+tr(" 个")),
        el("p",tr("转为独立脚本后，按钮不再依赖其他按钮提供代码。保留每份参数和共享代码库，可一次撤销。")),
        btn(tr("全部转为独立脚本"),()=>{
          try{
            if(e.doc!==doc)throw new Error(tr("画板已变化，请重新打开应用模板"));
            if(e.commitEdit({label:tr("升级旧版脚本"),patches:upgradeLegacyPrograms(doc,available)},revision)){
              d.error(tr("已升级 ")+legacy+tr(" 个脚本，可撤销"));render();
            }
          }catch(error){d.error(error);}
        }));
      list.append(note);
    }
    for(const [name,def] of Object.entries(doc.componentDefinitions??{})){
      if(def.kind==="fragment"||!matches(name))continue;
      const {owner,members,labels}=def;
      const group=el("section"),title=el("strong",name),count=counts.get(name)??0;
      const fields=new Map<string,HTMLInputElement>();
      const linked=input("","checkbox"),link=el("label");
      link.append(linked,tr(" 跟随组件脚本更新"));
      linked.setAttribute("aria-label",tr("跟随组件脚本更新"));
      const place=btn(tr("放置"),()=>{
        try{
          if(doc!==e.doc)throw new Error(tr("画板已变化，请重新打开应用模板"));
          const parameters=Object.fromEntries([...fields].map(([k,f])=>[k,f.type==="checkbox"?f.checked:f.type==="number"?f.valueAsNumber:f.value]));
          const newId=allocateId("control");
          const result=insertComponent(doc,{name,newId,parameters,linked:linked.checked},available);
          if(!e.commitEdit({label:tr("放置")+name,patches:componentPatches(doc,result)},revision,[newId]))throw new Error(tr("放置失败，画板已变化"));
          d.close();host.locate({id:newId});
        }catch(error){d.error(error);}
      },"primary");
      const remove=btn(tr("移除定义"),()=>{
        try{
          if(doc!==e.doc)throw new Error(tr("画板已变化，请重新打开应用模板"));
          if(!e.commitEdit({label:tr("移除组件定义"),patches:removeComponent(doc,name)},revision))throw new Error(tr("无法移除该定义"));
          d.error(tr("已移除 ")+name+tr("，可撤销"));render();
        }catch(error){d.error(error);}
      });
      remove.disabled=!!count;
      if(count)remove.title=tr("请先解除所有关联");
      group.append(row(title,el("small",members.order.length+tr(" 个对象 · ")+count+tr(" 份关联"),"mi-side")));
      const params=el("div","","mc-definition-params");
      for(const [k,v] of Object.entries(members.objects[owner].interaction?.parameters??{})){
        const f=input(String(v),typeof v==="number"?"number":typeof v==="boolean"?"checkbox":"text");
        if(f.type==="number")f.step="any";
        if(f.type==="checkbox")f.checked=!!v;
        fields.set(k,f);
        params.append(labelled(labels?.[k]??members.objects[owner].interaction?.parameterLabels?.[k]??k,f));
      }
      if(fields.size)group.append(params);
      group.append(structure(members,owner),row(link,remove,place));list.append(group);
    }
    if(!list.childElementCount)list.append(el("p",search.value?tr("没有匹配的组件"):
      tr("在开发工作台中保存可配置的应用模板。"),"mc-empty-catalog"));
  }
  search.oninput=render;
  d.body.append(search,list);
  d.foot.append(el("small",tr("应用模板带有参数和事件。普通素材请使用组件面板。")));
  render();
}

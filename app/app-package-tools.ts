import {tr} from "./i18n.ts";
import type {Patch} from "../core/history.ts";
import type {Interaction} from "../core/interactions.ts";
import {allocateId} from "../core/id.ts";
import {appMembers,changeParameter,detachApp,instantiateApp,portableApp,withAppParameters} from "../features/app-package.ts";
import {moduleLinks} from "../features/interaction-modules.ts";
import {scriptObjects} from "../features/script-objects.ts";
import type {Component} from "../features/components.ts";
import {placeApp} from "../features/app-layout.ts";
import {appUpdatePatches} from "../features/app-compatibility.ts";
import {appCompatibility} from "./app-compatibility.ts";
import {openLibrary} from "./code-library.ts";
import {defineComponent,detachComponent} from "../features/component-definitions.ts";
import {openAppTemplates,parameterLabels,parameterNames} from "./my-components.ts";
import {parameterLabel} from "../features/interaction-values.ts";
import {memberPreview} from "./app-members.ts";
import {btn,choose,el,input,labelled,row,type Host} from "./interaction-ui.ts";

export function appPackageTools(host:Host,item:Component,goToLine:(line:number,sourceId?:string)=>void,hasDraft:()=>boolean){
  const root=el("section","","mc-package"),e=host.editor,{id,interaction:c}=item;
  const body=el("div"),error=el("output");
  const generation=e.generation;
  root.append(body,error);
  error.setAttribute("role","status");
  const usable=(key:string)=>!!e.doc.objects[key]&&!e.isLocked(key)&&!e.isHidden(key)&&!host.covered(key);
  const act=(fn:()=>void|Promise<void>)=>async()=>{
    try{
      if(e.generation!==generation||e.doc.objects[id]!==item||!usable(id)||e.busy)throw new Error(tr("组件已变化或不可用，请重新选择"));
      if(hasDraft())throw new Error(tr("请先保存正在编辑的脚本"));
      error.textContent="";
      await fn();
    }catch(err){error.textContent=(err as Error).message;}
  };
  function apply(changes:Patch[],label:string){
    if(!e.commitEdit({label,patches:changes},generation,[id]))throw new Error(tr("组件未更改"));
    host.notify(label,true);
  }
  function update(interaction:Interaction,label:string){
    apply(appUpdatePatches(e.doc,id,interaction,usable),label);
  }
  function render(){
    const doc=e.doc,links=moduleLinks(c);
    const labels=parameterLabels(doc,c);
    const library=btn(tr("应用模板"),act(()=>openAppTemplates(host)),"mc-module");
    const caption=el("strong",c.definition?tr("已关联 · ")+c.definition:tr("自定义组件"));
    body.append(row(caption,library));
    if(c.definition){
      body.append(el("p",tr("参数值只影响当前组件。需要增删参数时可解除关联，保留本地代码和数据。")),
        btn(tr("解除关联"),act(()=>apply(detachComponent(e.doc,id,usable),tr("已解除关联")))));
    }else{
      const name=input(parameterLabel(item.label,c).replace(/\s+/g,"").slice(0,48),"text",tr("例如 计价器"));
      name.maxLength=48;
      name.setAttribute("aria-label",tr("自定义组件名称"));
      const names=parameterNames(doc,id);
      body.append(el("p",tr("把这套控件和脚本存入画板。之后可以重复放置，各自保留参数和数据。")),names.root);
      const save=btn(tr("保存为自定义组件"),act(()=>{
        apply(defineComponent(e.doc,id,name.value.trim(),usable,[],names.read()),tr("已保存到应用模板"));
      }),"mc-link");
      body.append(row(name,save));
    }
    body.append(appCompatibility(host,item,act));
    const ids=appMembers(doc,id,usable);
    body.append(memberPreview(doc,id,ids,key=>act(()=>host.locate({id:key}))()));
    for(const name of links.libraries??[])body.append(btn(tr("共享代码库 · ")+name,act(()=>openLibrary(host,name)),"mc-module"));
    const direction=el("select");
    direction.setAttribute("aria-label",tr("放置位置"));
    direction.add(new Option(tr("放在右侧"),"right"));direction.add(new Option(tr("放在下方"),"below"));
    function renderDependencies(){
      if(!links.instance){
        const dependents=doc.order.filter(key=>{
          const other=doc.objects[key].interaction;
          if(!other?.script||!other.aliases||!usable(key)||!Object.values(other.aliases).some(ref=>ref.id===id))return false;
          try{
            const link=moduleLinks(other);
            return (link.instance?[link.instance]:link.uses).some(slot=>{
              const ref=other.aliases?.[slot];return ref?.id===id&&!ref.lost;
            });
          }catch{return false;}
        });
        if(dependents.length){
          const used=el("details"),index=scriptObjects(doc);
          used.append(el("summary",tr("直接使用此脚本的按钮 · ")+dependents.length));
          for(const key of dependents.slice(0,32)){
            const entry=index.identify({id:key});
            used.append(btn((entry?.name||key)+" · "+(entry?.id??key),act(()=>goToLine(1,key)),"mc-module"));
          }
          body.append(used);
        }
      }
      if(!c.definition&&(links.instance||links.uses.length)){
        const index=scriptObjects(doc);
        for(const key of links.instance?[links.instance]:links.uses){
          const ref=c.aliases?.[key];
          if(!ref||ref.lost||!usable(ref.id))throw new Error(tr("代码来源不可用 · ")+key);
          const entry=index.identify(ref);
          const focus=btn((links.instance?tr("查看原件"):tr("查看共享代码"))+" · "+(entry?.name||key),act(()=>goToLine(1,ref.id)),"mc-module");
          focus.title=entry?.id??ref.id;body.append(focus);
        }
        body.append(btn(tr("转为独立脚本"),act(()=>update(detachApp(e.doc,id,usable),tr("已转为独立脚本")))));
      }
    }
    renderDependencies();
    const params=new Map<string,HTMLInputElement>();
    body.append(el("h3",tr("本组件参数")));
    function values(){
      const result:Record<string,number|boolean|string>={};
      for(const [key,node] of params){
        if(node.type==="number"&&!Number.isFinite(node.valueAsNumber))throw new Error(tr("请输入有效数值 · ")+(labels?.[key]??key));
        result[key]=node.type==="checkbox"?node.checked:node.type==="number"?node.valueAsNumber:node.value;
      }
      return result;
    }
    for(const [key,value] of Object.entries(c.parameters??{})){
      const field=input(String(value),typeof value==="number"?"number":typeof value==="boolean"?"checkbox":"text");
      if(field.type==="checkbox")field.checked=!!value;
      if(field.type==="number")field.step="any";
      const title=labels?.[key],label=labelled(title??key,field);
      if(title)label.firstElementChild!.append(el("code","param."+key));
      params.set(key,field);body.append(label);
    }
    if(params.size)body.append(btn(tr("更新本组件参数"),act(()=>update(withAppParameters(e.doc,id,values(),usable),tr("已更新组件参数")))));
    if(!links.instance&&!c.definition){
      const manage=el("details");
      const key=input("","text",tr("例如 step")),kind=choose({number:tr("数字"),text:tr("文字"),checkbox:tr("开关")},"number");
      const initial=input("1","number");
      kind.onchange=()=>{initial.type=kind.value;initial.value=kind.value==="number"?"1":"";initial.checked=false;};
      const add=btn(tr("添加参数"),act(()=>{
        const value=initial.type==="checkbox"?initial.checked:initial.type==="number"?initial.valueAsNumber:initial.value;
        if(typeof value==="number"&&!Number.isFinite(value))throw new Error(tr("请输入有效的数字初值"));
        update(changeParameter(e.doc,id,key.value.trim(),value,usable),tr("已添加参数"));
      }));
      manage.append(el("summary",tr("管理参数")),el("p",tr("脚本中写 param.step，标题中写 {param.step}。封装前可为参数设置显示名。")),
        labelled(tr("参数名"),key),row(labelled(tr("类型"),kind),labelled(tr("初值"),initial)),add);
      for(const name of params.keys())manage.append(btn(tr("移除 ")+(labels?.[name]??name),act(()=>{
        update(changeParameter(e.doc,id,name,undefined,usable),tr("已移除参数"));
      })));
      body.append(manage);
    }
    const make=btn(tr("创建副本"),act(()=>{
      const doc=e.doc;
      const newId=allocateId("app");
      const {objects,groups,automationPatches}=instantiateApp(doc,{id,newId,...placeApp(doc,{id,direction:direction.value==="below"?"down":"right"},usable),
        ...(params.size?{parameters:values()}:{}),linked:false},usable);
      const patches:Patch[]=objects.map(value=>({op:"putObject",value}));
      if(Object.keys(groups).length)patches.push({op:"setFlowGroups",members:{...doc.flowGroups?.members,...groups}});
      patches.push(...automationPatches??[]);
      if(!e.commitEdit({label:tr("创建应用副本"),patches},generation,[newId]))throw new Error(tr("未能放置，请检查可编辑范围"));
      host.locate({id:newId});host.notify(tr("已复制 ")+objects.length+tr(" 个对象，可一次撤销"),true);
    }),"mc-link");
    const actions=row(direction,make);
    if(host.copyPackage)actions.append(btn(tr("跨画板复制"),act(async()=>{
      await host.copyPackage!(portableApp(e.doc,id,usable));
      host.notify(tr("已复制整套组件和独立脚本，可在其他画板粘贴"),true);
    })));
    body.append(el("h3",tr("独立复制")),el("p",tr("整套 ")+ids.length+tr(" 个对象，带上面填写的参数。副本可以单独修改。")),actions);
  }
  try{render();}catch(err){error.textContent=(err as Error).message;}
  return root;
}

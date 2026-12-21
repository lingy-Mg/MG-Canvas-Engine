import type {BoardDocument} from "../core/document.ts";
import type {Patch} from "../core/history.ts";
import type {Interaction} from "../core/interactions.ts";
import {allocateId} from "../core/id.ts";
import {appMembers,changeParameter,detachApp,instantiateApp,portableApp,withAppParameters} from "../features/app-package.ts";
import {moduleLinks} from "../features/interaction-modules.ts";
import {scriptObjects} from "../features/script-objects.ts";
import type {Component} from "../features/components.ts";
import {buildScene,groupBounds} from "../scene/board.ts";
import {btn,choose,el,input,labelled,row,type Host} from "./interaction-ui.ts";

/** A single click should place the next copy clear of the preceding one. */
function nextPosition(doc:BoardDocument,item:Component,ids:string[],down:boolean){
  const scene=buildScene(doc),bounds=groupBounds(scene,new Set(ids));
  if(!bounds)throw new Error("没有可见的组件范围");
  const left=down?"y":"x",cross=down?"x":"y",gap=36;
  const start=bounds.min[left],length=bounds.max[left]-start;
  let cursor=bounds.max[left]+gap;
  const blockers=scene.map(s=>s.bounds).filter(b=>b.max[cross]>bounds.min[cross]&&b.min[cross]<bounds.max[cross])
    .sort((a,b)=>a.min[left]-b.min[left]);
  for(const b of blockers){
    if(b.min[left]>=cursor+length+gap)break;
    if(b.max[left]+gap>cursor)cursor=b.max[left]+gap;
  }
  return {...item.at,[left]:Math.round(item.at[left]+cursor-start)};
}

export function appPackageTools(host:Host,item:Component,goToLine:(line:number,sourceId?:string)=>void,hasDraft:()=>boolean){
  const root=el("details","","mc-package"),e=host.editor,{id,interaction:c}=item;
  if(!/^(?:\s|\/\/[^\n]*\n)*(?:app|instance)\b/.test(c.script??"")){root.hidden=true;return root;}
  const summary=el("summary","复用组件"),body=el("div"),error=el("output");
  const generation=e.generation;
  root.append(summary,body,error);
  error.setAttribute("role","status");
  const usable=(key:string)=>!!e.doc.objects[key]&&!e.isLocked(key)&&!e.isHidden(key)&&!host.covered(key);
  const act=(fn:()=>void|Promise<void>)=>async()=>{
    try{
      if(e.generation!==generation||e.doc.objects[id]!==item||!usable(id)||e.busy)throw new Error("组件已变化或不可用，请重新选择");
      if(hasDraft())throw new Error("请先保存正在编辑的脚本");
      error.textContent="";
      await fn();
    }catch(err){error.textContent=(err as Error).message;}
  };
  function update(interaction:Interaction,label:string){
    const changes:Patch[]=[{op:"putObject",value:{...item,interaction}}];
    if(!e.commitEdit({label,patches:changes},generation,[id]))throw new Error("组件未更改");
    host.notify(label,true);
  }
  function render(){
    const doc=e.doc,links=moduleLinks(c);
    const ids=appMembers(doc,id,usable);
    const options=el("div","","mc-package-options");
    const direction=el("select");
    direction.setAttribute("aria-label","放置位置");
    direction.add(new Option("放在右侧","right"));direction.add(new Option("放在下方","below"));
    const linked=input("","checkbox");linked.checked=true;
    linked.setAttribute("aria-label","跟随原件脚本");
    const label=el("label");label.append(linked," 跟随原件脚本");
    const note=el("p");
    function explain(){note.textContent=linked.checked?"原件修改脚本后，副本也会更新。输入、数据和运行状态各自独立。":"副本带完整脚本，之后可以单独修改。";}
    linked.onchange=explain;explain();
    options.append(label,direction);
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
        used.append(el("summary","直接使用此脚本的按钮 · "+dependents.length));
        for(const key of dependents.slice(0,32)){
          const entry=index.identify({id:key});
          used.append(btn((entry?.name||key)+" · "+(entry?.id??key),act(()=>goToLine(1,key)),"mc-module"));
        }
        body.append(used);
      }
    }
    if(links.instance||links.uses.length){
      const index=scriptObjects(doc);
      for(const key of links.instance?[links.instance]:links.uses){
        const ref=c.aliases?.[key];
        if(!ref||ref.lost||!usable(ref.id))throw new Error("代码来源不可用 · "+key);
        const entry=index.identify(ref);
        const focus=btn((links.instance?"查看原件":"查看共享代码")+" · "+(entry?.name||key),act(()=>goToLine(1,ref.id)),"mc-module");
        focus.title=entry?.id??ref.id;body.append(focus);
      }
      body.append(btn("转为独立脚本",act(()=>update(detachApp(e.doc,id,usable),"已转为独立脚本"))));
    }
    const params=new Map<string,HTMLInputElement>();
    function values(){
      const result:Record<string,number|boolean|string>={};
      for(const [key,node] of params){
        if(node.type==="number"&&!Number.isFinite(node.valueAsNumber))throw new Error("请输入有效数值 · "+key);
        result[key]=node.type==="checkbox"?node.checked:node.type==="number"?node.valueAsNumber:node.value;
      }
      return result;
    }
    for(const [key,value] of Object.entries(c.parameters??{})){
      const field=input(String(value),typeof value==="number"?"number":typeof value==="boolean"?"checkbox":"text");
      if(field.type==="checkbox")field.checked=!!value;
      if(field.type==="number")field.step="any";
      params.set(key,field);body.append(labelled(key,field));
    }
    if(params.size)body.append(btn("更新本组件参数",act(()=>update(withAppParameters(e.doc,id,values(),usable),"已更新组件参数"))));
    if(!links.instance){
      const manage=el("details");
      const key=input("","text","例如 step"),kind=choose({number:"数字",text:"文字",checkbox:"开关"},"number");
      const initial=input("1","number");
      kind.onchange=()=>{initial.type=kind.value;initial.value=kind.value==="number"?"1":"";initial.checked=false;};
      const add=btn("添加参数",act(()=>{
        const value=initial.type==="checkbox"?initial.checked:initial.type==="number"?initial.valueAsNumber:initial.value;
        if(typeof value==="number"&&!Number.isFinite(value))throw new Error("请输入有效的数字初值");
        update(changeParameter(e.doc,id,key.value.trim(),value,usable),"已添加参数");
      }));
      manage.append(el("summary","管理参数"),el("p","脚本中写 param.step，标题中写 {param.step}。新参数只添加到当前组件。"),
        labelled("参数名",key),row(labelled("类型",kind),labelled("初值",initial)),add);
      for(const name of params.keys())manage.append(btn("移除 "+name,act(()=>{
        update(changeParameter(e.doc,id,name,undefined,usable),"已移除参数");
      })));
      body.append(manage);
    }
    const make=btn("创建副本",act(()=>{
      const doc=e.doc,members=appMembers(doc,id,usable);
      const newId=allocateId("app");
      const {objects,groups}=instantiateApp(doc,{id,newId,...nextPosition(doc,item,members,direction.value==="below"),
        ...(params.size?{parameters:values()}:{}),linked:linked.checked},usable);
      const patches:Patch[]=objects.map(value=>({op:"putObject",value}));
      if(Object.keys(groups).length)patches.push({op:"setFlowGroups",members:{...doc.flowGroups?.members,...groups}});
      if(!e.commitEdit({label:"创建应用副本",patches},generation,[newId]))throw new Error("未能放置，请检查可编辑范围");
      host.locate({id:newId});host.notify("已复制 "+objects.length+" 个对象，可一次撤销",true);
    }),"mc-link");
    const actions=row(make);
    if(host.copyPackage)actions.append(btn("跨画板复制",act(async()=>{
      await host.copyPackage!(portableApp(e.doc,id,usable));
      host.notify("已复制整套组件和独立脚本，可在其他画板粘贴",true);
    })));
    body.append(el("p","整套 "+ids.length+" 个对象，包含引用的数据和分组。"),options,note,actions);
  }
  root.ontoggle=()=>{
    if(!root.open)return;
    body.replaceChildren();error.textContent="";
    try{render();}catch(err){error.textContent=(err as Error).message;}
  };
  return root;
}

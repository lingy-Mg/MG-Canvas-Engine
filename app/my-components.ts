import {legacyIds,upgradeLegacyPrograms} from "../features/legacy-programs.ts";
import {allocateId} from "../core/id.ts";
import type {BoardDocument,ComponentDefinition} from "../core/document.ts";
import type {Interaction} from "../core/interactions.ts";
import {app} from "../features/app-members.ts";
import {inspectProgram} from "../features/program-inspection.ts";
import {describeMembers} from "../features/app-inspection.ts";
import {parameterLabel} from "../features/interaction-values.ts";
import type {Point} from "../core/geometry.ts";
import {boundsOf,copyToLocal,tile,useLocal,dragFromCatalogue} from "./component-catalog-ui.ts";
import {componentName} from "../core/script-library.ts";
import {localComponents,renameLocalComponent,deleteLocalComponent,readLocalComponent,addLocalComponent,type LocalComponentLabel} from "../platform/component-catalog.ts";
import {componentPatches,insertComponent,removeComponent,defineComponent,selectionDefinition,renameComponent} from "../features/component-definitions.ts";
import {btn,dialog,el,input,labelled,row,type Host} from "./interaction-ui.ts";

export function parameterLabels(doc:BoardDocument,c:Interaction){
  return (c.definition?doc.componentDefinitions?.[c.definition]?.labels:undefined)??c.parameterLabels;
}

export function parameterNames(doc:BoardDocument,id:string){
  const c=doc.objects[id].interaction!;
  const existing=parameterLabels(doc,c);
  const root=el("details","","mc-param-names"),fields=new Map<string,HTMLInputElement>();
  root.append(el("summary","参数显示名（可选）"),el("p","给参数起一个容易理解的名字。脚本仍使用原来的参数名。"));
  for(const key of Object.keys(c.parameters??{})){
    const field=input(existing?.[key]??"","text",key==="step"?"例如 每次增加数量":"留空使用 "+key);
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
  root.append(el("summary","组件结构"));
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
      section("内部元素",elements.map(m=>[label(m.id),m.number,m.aliases?.join(" / ")].filter(Boolean).join(" · ")));
      if("events" in info){
        section("内部变量",info.state);
        const events=info.events.map(h=>(h.target?label(h.target):h.event)+" · 第 "+h.line+" 行");
        const reset=info.clock?.reset;
        if(reset&&!info.events.some(h=>h.event==="reset")&&members.objects[owner].interaction?.aliases?.[reset])
          events.push(label(members.objects[owner].interaction!.aliases![reset].id)+" · 复位");
        section("事件",events);
        if(info.libraries.length)section("共享代码库",info.libraries);
      }
      const code=el("details");
      code.append(el("summary","脚本"),el("pre",info.source??""));
      root.append(code);
    }catch(error){root.append(el("p",(error as Error).message));}
  };
  return root;
}

export function openComponents(host:Host,saveSelection=false){
  const e=host.editor,d=dialog(host,"我的组件","mc-my-components");
  const available=(id:string)=>!!e.doc.objects[id]&&!e.isHidden(id)&&!e.isLocked(id)&&!host.covered(id);
  const search=input("","search","搜索组件");
  search.setAttribute("aria-label","搜索我的组件");
  const list=el("div","","mc-saved-list"),tools=el("div","","mc-catalog-tools");
  const capture=el("form","","mc-capture");
  const field=input("","text","填写组件名");
  field.maxLength=48;field.setAttribute("aria-label","保存名称");
  const selection=e.selectedIds,topics=e.selectedTopics;
  const canCapture=selection.length>0;
  if(canCapture){
    const item=e.doc.objects[selection[0]];
    const caption=item?.kind==="section"?item.title:item?.kind==="attachment"?item.name:
      item?.kind==="text"?item.text:item?.kind==="shape"?item.label:
      item?.kind==="mindmap"?item.topics[topics.get(item.id)?.values().next().value??item.rootId]?.text:"";
    const initial=(selection.length===1?caption?.split("\n")[0].trim():"")||"组件";
    const prefix=initial.slice(0,44).trim();
    let proposed=componentName(prefix)?prefix:"组件",suffix=1;
    const base=proposed;
    while(e.doc.componentDefinitions?.[proposed])proposed=base+" "+(++suffix);
    field.value=proposed;
  }
  const captureButton=btn("＋ 保存为组件",()=>{
    capture.hidden=!capture.hidden;
    if(!capture.hidden){field.focus();field.select();}
  },"mc-catalog-capture");
  captureButton.hidden=!canCapture;
  let rows:LocalComponentLabel[]=[],local=false,request=0;
  const projectTab=btn("项目组件",()=>switchTo(false)),localTab=btn("全局组件",()=>switchTo(true));
  const heading=el("div","","mc-catalog-tabs");
  heading.append(projectTab,localTab);
  tools.append(heading,search,captureButton);
  const note=el("small"),undo=btn("撤销移除",()=>{});
  undo.hidden=true;undo.onclick=null;
  function success(text:string){
    d.message.classList.add("mc-success");
    d.error(text);
  }
  const safe=(fn:()=>void|Promise<void>)=>async()=>{
    d.message.classList.remove("mc-success");
    try{d.error("");await fn();}
    catch(err){d.error(err);}
  };
  function requireCurrent(doc:BoardDocument){
    if(!d.panel.open||e.doc!==doc)throw new Error("画板已变化，请重新打开组件库");
  }
  async function reload(){
    const token=++request;
    try{
      const result=await localComponents();
      if(token!==request||!d.panel.open)return;
      rows=result;render();
    }catch(error){if(local)d.error(error);}
  }
  function switchTo(global:boolean){
    local=global;
    request++;
    search.value="";
    d.error("");
    render();
    if(global)void reload();
  }
  const save=safe(async()=>{
    const name=field.value.trim(),doc=e.doc;
    if(!componentName(name))throw new Error("请填写 1 到 48 字的组件名");
    if(!local&&doc.componentDefinitions?.[name])throw new Error("项目中已有同名组件");
    const def=selectionDefinition(doc,selection,available,topics);
    if(local)await copyToLocal(host,doc,name,def);
    else if(!e.commitEdit({label:"保存选区为组件",patches:[{op:"setComponentDefinition",name,value:def}]},e.generation,selection))
      throw new Error("未能保存，请重新选择组件");
    capture.hidden=true;field.value=search.value="";
    if(local)await reload();else render();
    success("已保存「"+name+"」");
  });
  const saveButton=btn("保存到项目",save,"primary");
  capture.append(el("strong","已选 "+selection.length+" 项"),field,saveButton);
  capture.hidden=!canCapture||!saveSelection;
  capture.onsubmit=event=>{event.preventDefault();void save();};
  function actions(name:string,def?:ComponentDefinition,record?:LocalComponentLabel){
    const doc=e.doc,revision=e.generation;
    const title=input(name,"text");
    title.maxLength=48;
    title.setAttribute("aria-label","新组件名");
    const rename=btn("重命名",safe(async()=>{
      requireCurrent(doc);
      const next=title.value.trim();
      if(next===name)return;
      if(def){
        const patches=renameComponent(doc,name,next,available);
        if(!e.commitEdit({label:"重命名组件",patches},revision))throw new Error("未能重命名组件");
      }else await renameLocalComponent(name,next);
      search.value="";
      if(record)await reload();else render();
    }));
    const toggle=el("details","","mc-tile-more");
    toggle.append(el("summary","管理"),row(title,rename));
    if(record)toggle.append(btn("移除全局组件",safe(async()=>{
      const stored=await readLocalComponent(name);
      await deleteLocalComponent(name);
      undo.hidden=false;
      undo.onclick=safe(async()=>{
        await addLocalComponent(record,stored);
        undo.hidden=true;undo.onclick=null;
        await reload();
      });
      await reload();
      success("已从全局库移除「"+name+"」");
    })));
    return toggle;
  }
  function transfer(name:string,def?:ComponentDefinition){
    const doc=e.doc;
    return btn(def?"存入全局":"存入项目",safe(async()=>{
      requireCurrent(doc);
      if(def)await copyToLocal(host,doc,name,def);
      else await useLocal(host,name,true);
      switchTo(!!def);
      success("已复制「"+name+"」");
    }));
  }
  function card(name:string,def?:ComponentDefinition,record?:LocalComponentLabel){
    const doc=e.doc,revision=e.generation;
    const count=def?.members.order.length??record!.count;
    const group=el("section","","mc-tile");
    const place=(position?:Point)=>safe(async()=>{
      requireCurrent(doc);
      const newId=allocateId("element");
      if(!def){
        const target=await useLocal(host,name,false,position);
        d.close();if(!position)host.locate({id:target});return;
      }
      const copy=insertComponent(doc,{name,newId,...position},available);
      if(!e.commitEdit({label:"放置"+name,patches:componentPatches(doc,copy)},revision,copy.objects.map(o=>o.id)))
        throw new Error("未能放置组件");
      d.close();if(!position)host.locate({id:newId});
    });
    const put=place(),thumb=btn("",put,"mc-catalog-thumb");
    thumb.title="点击放置或拖到画布 · "+name;
    thumb.append(tile(host,name,def??record!.preview));
    dragFromCatalogue(host,d.panel,thumb,()=>def?boundsOf(def.members):record!,point=>void place(point)());
    const more=actions(name,def,record);
    if(def)more.append(btn("移除项目组件",safe(()=>{
      requireCurrent(doc);
      if(!e.commitEdit({label:"移除组件",patches:removeComponent(doc,name)},revision))throw new Error("未能移除组件");
      render();success("已移除「"+name+"」，可撤销");
    })));
    group.append(thumb,row(el("strong",name),el("small",count+" 个对象","mi-side")),
      row(btn("放置",put,"primary"),transfer(name,def),more));
    return group;
  }
  function render(){
    undo.hidden=!local||!undo.onclick;
    saveButton.textContent=local?"保存到全局":"保存到项目";
    projectTab.setAttribute("aria-pressed",String(!local));
    localTab.setAttribute("aria-pressed",String(local));
    note.textContent=local?"全局组件保存在本机当前应用或浏览器站点，可跨项目使用。":"项目组件随画板保存。点击缩略图自动放置，或直接拖到画布。";
    const doc=e.doc,revision=e.generation;
    const counts=new Map<string,number>();
    for(const id of doc.order){
      const name=doc.objects[id].interaction?.definition;
      if(name)counts.set(name,(counts.get(name)??0)+1);
    }
    list.replaceChildren();
    const tiles=el("div","","mc-catalog-grid");
    const matches=(name:string)=>name.toLowerCase().includes(search.value.trim().toLowerCase());
    if(local){
      for(const entry of rows)if(matches(entry.name))tiles.append(card(entry.name,undefined,entry));
      list.append(tiles.childElementCount?tiles:el("p",search.value?"没有匹配的组件":"暂无全局组件。选中素材后保存到全局，或从项目组件中点「存入全局」。","mc-empty-catalog"));
      return;
    }
    for(const [name,def] of Object.entries(doc.componentDefinitions??{})){
      if(def.kind==="fragment"&&matches(name))tiles.append(card(name,def));
    }
    if(tiles.childElementCount)list.append(tiles);
    if(selection.length>1&&!search.value){
      const apps=selection.filter(id=>app(doc.objects[id]?.interaction)&&available(id));
      if(apps.length){
        const create=el("details"),name=input("","text","例如 计价器"),owner=el("select");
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
        create.append(el("summary","将选中的 "+selection.length+" 个元素封装为组件"),
          labelled("主按钮",owner),labelled("组件名称",name),names.root,btn("保存选区",()=>{
            try{
              if(e.doc!==doc)throw new Error("画板已变化，请重新打开我的组件");
              const changes=defineComponent(doc,owner.value,name.value.trim(),available,selection,names.read());
              if(!e.commitEdit({label:"保存选区为组件",patches:changes},revision,[owner.value]))throw new Error("无法保存组件");
              d.error("已保存到我的组件");render();
            }catch(error){d.error(error);}
          },"primary"));
        list.append(create);
      }
    }
    const legacy=legacyIds(doc).length;
    if(legacy){
      const note=el("section");
      note.append(el("strong","旧版脚本引用 · "+legacy+" 个"),
        el("p","转为独立脚本后，按钮不再依赖其他按钮提供代码。保留每份参数和共享代码库，可一次撤销。"),
        btn("全部转为独立脚本",()=>{
          try{
            if(e.doc!==doc)throw new Error("画板已变化，请重新打开我的组件");
            if(e.commitEdit({label:"升级旧版脚本",patches:upgradeLegacyPrograms(doc,available)},revision)){
              d.error("已升级 "+legacy+" 个脚本，可撤销");render();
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
      link.append(linked," 跟随组件脚本更新");
      linked.setAttribute("aria-label","跟随组件脚本更新");
      const place=btn("放置",()=>{
        try{
          if(doc!==e.doc)throw new Error("画板已变化，请重新打开我的组件");
          const parameters=Object.fromEntries([...fields].map(([k,f])=>[k,f.type==="checkbox"?f.checked:f.type==="number"?f.valueAsNumber:f.value]));
          const newId=allocateId("control");
          const result=insertComponent(doc,{name,newId,parameters,linked:linked.checked},available);
          if(!e.commitEdit({label:"放置"+name,patches:componentPatches(doc,result)},revision,[newId]))throw new Error("放置失败，画板已变化");
          d.close();host.locate({id:newId});
        }catch(error){d.error(error);}
      },"primary");
      const remove=btn("移除定义",()=>{
        try{
          if(doc!==e.doc)throw new Error("画板已变化，请重新打开我的组件");
          if(!e.commitEdit({label:"移除组件定义",patches:removeComponent(doc,name)},revision))throw new Error("无法移除该定义");
          d.error("已移除 "+name+"，可撤销");render();
        }catch(error){d.error(error);}
      });
      remove.disabled=!!count;
      if(count)remove.title="请先解除所有关联";
      group.append(row(title,el("small",members.order.length+" 个对象 · "+count+" 份关联","mi-side")));
      const params=el("div","","mc-definition-params");
      for(const [k,v] of Object.entries(members.objects[owner].interaction?.parameters??{})){
        const f=input(String(v),typeof v==="number"?"number":typeof v==="boolean"?"checkbox":"text");
        if(f.type==="number")f.step="any";
        if(f.type==="checkbox")f.checked=!!v;
        fields.set(k,f);
        params.append(labelled(labels?.[k]??members.objects[owner].interaction?.parameterLabels?.[k]??k,f));
      }
      if(fields.size)group.append(params);
      group.append(structure(members,owner),row(link,actions(name,def),transfer(name,def),remove,place));list.append(group);
    }
    if(!list.childElementCount)list.append(el("p",search.value?"没有匹配的组件":
      canCapture?"选区可直接保存，放置后仍可逐个编辑。":"选中图片、附件或任意画布元素，右键「保存为组件」。","mc-empty-catalog"));
  }
  search.oninput=render;
  d.body.append(tools,capture,list);d.foot.append(note,undo);
  render();
  if(!capture.hidden){field.focus();field.select();}
}

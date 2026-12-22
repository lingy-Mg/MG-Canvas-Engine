import {allocateId} from "../core/id.ts";
import type {ComponentDefinition} from "../core/document.ts";
import type {Point} from "../core/geometry.ts";
import {boundsOf,copyToLocal,tile,useLocal,dragFromCatalogue} from "./component-catalog-ui.ts";
import {componentName} from "../core/script-library.ts";
import {localComponents,renameLocalComponent,deleteLocalComponent,readLocalComponent,addLocalComponent,type LocalComponentLabel} from "../platform/component-catalog.ts";
import {componentPatches,insertComponent,removeComponent,selectionDefinition,renameComponent} from "../features/component-definitions.ts";
import {btn,el,input,row,type Host} from "./interaction-ui.ts";

/** One modeless sidebar per canvas. Closing or switching documents releases
 * all observers and pending placements. No selection is held by the sidebar. */
const drawers=new WeakMap<HTMLCanvasElement,()=>void>();
function drawer(host:Host){
  const {canvas,editor:e}=host,life=new AbortController(),signal=life.signal;
  const panel=el("aside","","mi-panel mc-my-components mc-drawer");
  panel.id="component-drawer";panel.setAttribute("aria-label","组件面板");
  const header=el("header"),body=el("div","","mi-body"),foot=el("footer"),message=el("output");
  const close=()=>{
    if(signal.aborted)return;
    life.abort();panel.remove();drawers.delete(canvas);
    if(!host.signal.aborted&&generation===e.generation&&document.activeElement===document.body)
      canvas.focus({preventScroll:true});
  };
  const generation=e.generation;
  const x=btn("×",close,"mi-close");x.setAttribute("aria-label","关闭");
  header.append(el("h2",host.browseControls?"组件面板":"素材库"),x);
  message.setAttribute("role","status");
  panel.append(header,body,message,foot);
  if(host.browseControls){
    const modes=el("div","","mc-drawer-modes"),controls=el("div","","mc-drawer-controls");
    function switchPage(show:boolean){
      body.hidden=foot.hidden=message.hidden=show;controls.hidden=!show;
      materials.setAttribute("aria-pressed",String(!show));builtins.setAttribute("aria-pressed",String(show));
      if(show&&!controls.childElementCount)host.browseControls?.(controls,close,signal);
    }
    const materials=btn("素材库",()=>switchPage(false)),builtins=btn("可编程控件",()=>switchPage(true));
    modes.append(materials,builtins);header.after(modes);panel.append(controls);switchPage(false);
  }
  canvas.parentElement!.append(panel);drawers.set(canvas,close);
  host.reserveDrawer?.(panel,signal);
  host.signal.addEventListener("abort",close,{once:true});
  signal.addEventListener("abort",()=>host.signal.removeEventListener("abort",close),{once:true});
  panel.addEventListener("keydown",event=>{
    if(event.key!=="Escape"||event.isComposing)event.stopPropagation();
  });
  window.addEventListener("keydown",event=>{
    if(event.key!=="Escape"||event.isComposing||event.defaultPrevented||document.querySelector("dialog[open]"))return;
    const target=event.target as HTMLElement;
    if(!panel.contains(target)&&target!==canvas&&target!==document.body)return;
    event.preventDefault();event.stopImmediatePropagation();
    if(target instanceof HTMLInputElement&&target.type==="search"&&target.value){
      target.value="";target.dispatchEvent(new Event("input"));return;
    }
    close();
  },{capture:true,signal});
  const error=(value:unknown)=>{message.textContent=value instanceof Error?value.message:String(value);};
  return {panel,header,body,foot,message,close,signal,error};
}

export function openComponents(host:Host,saveSelection=false){
  const e=host.editor,existing=drawers.get(host.canvas);
  if(existing){existing();if(!saveSelection)return;}
  const d=drawer(host);
  const available=(id:string)=>!!e.doc.objects[id]&&!e.isHidden(id)&&!e.isLocked(id)&&!host.covered(id);
  const search=input("","search","搜索素材");
  search.setAttribute("aria-label",search.placeholder);
  const list=el("div","","mc-saved-list"),tools=el("div","","mc-catalog-tools");
  const capture=el("form","","mc-capture");
  const field=input("","text","填写组件名");
  field.maxLength=48;field.setAttribute("aria-label","保存名称");
  let selection=e.selectedIds,topics=e.selectedTopics;
  function suggest(){
    const item=e.doc.objects[selection[0]];
    const caption=item?.kind==="section"?item.title:item?.kind==="attachment"?item.name:
      item?.kind==="image"?"图片":item?.kind==="text"?item.text:item?.kind==="shape"?item.label:
      item?.kind==="mindmap"?item.topics[topics.get(item.id)?.values().next().value??item.rootId]?.text:"";
    const initial=(selection.length===1?caption?.split("\n")[0].trim():"")||"素材";
    const prefix=initial.slice(0,44).trim();
    let proposed=componentName(prefix)?prefix:"素材",suffix=1;
    const base=proposed;
    while(local?rows.some(row=>row.name===proposed):e.doc.componentDefinitions?.[proposed])proposed=base+" "+(++suffix);
    field.value=proposed;
  }
  const captureButton=btn("＋ 保存为组件",()=>{
    capture.hidden=!capture.hidden;
    if(!capture.hidden){suggest();field.focus();field.select();}
  },"mc-catalog-capture");
  captureButton.hidden=!selection.length;
  let rows:LocalComponentLabel[]=[],local:boolean|undefined,request=0;
  const allTab=btn("全部",()=>switchTo()),projectTab=btn("项目组件",()=>switchTo(false)),localTab=btn("全局组件",()=>switchTo(true));
  const heading=el("div","","mc-catalog-tabs");
  heading.append(allTab,projectTab,localTab);
  tools.append(heading,captureButton,search);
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
  async function reload(){
    const token=++request;
    try{
      const result=await localComponents();
      if(token!==request||!d.panel.isConnected)return;
      rows=result;render();
    }catch(error){if(local)d.error(error);}
  }
  function switchTo(global?:boolean){
    local=global;
    request++;
    search.value="";
    d.error("");
    render();
    if(global!==false)void reload();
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
  const summary=el("strong","已选 "+selection.length+" 项");
  capture.append(summary,field,saveButton);
  capture.hidden=!selection.length||!saveSelection;
  capture.onsubmit=event=>{event.preventDefault();void save();};
  function actions(name:string,def?:ComponentDefinition,record?:LocalComponentLabel){
    const title=input(name,"text");
    title.maxLength=48;
    title.setAttribute("aria-label","新组件名");
    const rename=btn("重命名",safe(async()=>{
      const doc=e.doc,revision=e.generation;
      if(def&&doc.componentDefinitions?.[name]!==def)return;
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
    return btn(def?"存入全局":"存入项目",safe(async()=>{
      const doc=e.doc;
      if(def&&doc.componentDefinitions?.[name]!==def)return;
      if(def)await copyToLocal(host,doc,name,def);
      else await useLocal(host,name,true);
      switchTo(!!def);
      success("已复制「"+name+"」");
    }));
  }
  function card(name:string,def?:ComponentDefinition,record?:LocalComponentLabel){
    const count=def?.members.order.length??record!.count;
    const group=el("section","","mc-tile");
    const place=(position?:Point)=>safe(async()=>{
      const doc=e.doc,revision=e.generation;
      if(!d.panel.isConnected||def&&doc.componentDefinitions?.[name]!==def)return;
      const newId=allocateId("element");
      if(!def){
        const target=await useLocal(host,name,false,position);
        if(window.innerWidth<720)d.close();if(!position)host.locate({id:target});return;
      }
      // Legacy templates position their controller relative to the group centre.
      const anchor=def.members.objects[def.owner];
      if(position&&def.kind!=="fragment"&&anchor&&"at" in anchor){
        const {bounds}=boundsOf(def.members);
        position={x:Math.round(position.x+anchor.at.x-bounds.min.x),y:Math.round(position.y+anchor.at.y-bounds.min.y)};
      }
      const copy=insertComponent(doc,{name,newId,...position},available);
      if(!e.commitEdit({label:"放置"+name,patches:componentPatches(doc,copy)},revision,def.kind==="fragment"?copy.objects.map(o=>o.id):[newId]))
        throw new Error("未能放置组件");
      if(window.innerWidth<720)d.close();if(!position)host.locate({id:newId});
    });
    const put=place(),thumb=btn("",put,"mc-catalog-thumb");
    thumb.title="点击放置或拖到画布 · "+name;
    thumb.append(tile(host,name,def??record!.preview));
    dragFromCatalogue(host,d.panel,thumb,()=>def?boundsOf(def.members):record!,point=>void place(point)());
    const more=actions(name,def,record);
    if(def)more.append(btn("移除项目组件",safe(()=>{
      const doc=e.doc,revision=e.generation;
      if(doc.componentDefinitions?.[name]!==def)return;
      if(!e.commitEdit({label:"移除组件",patches:removeComponent(doc,name)},revision))throw new Error("未能移除组件");
      render();success("已移除「"+name+"」，可撤销");
    })));
    if(def)thumb.dataset.definition=name;else thumb.dataset.global=name;
    group.append(thumb,row(el("strong",name),el("small",(local===undefined?(def?"项目 · ":"全局 · "):"")+count+" 个对象","mi-side")),
      row(btn("放置",put,"primary"),transfer(name,def),more));
    return group;
  }
  function render(){
    undo.hidden=local===false||!undo.onclick;
    saveButton.textContent=local?"保存到全局":"保存到项目";
    allTab.setAttribute("aria-pressed",String(local===undefined));
    projectTab.setAttribute("aria-pressed",String(local===false));
    localTab.setAttribute("aria-pressed",String(local===true));
    note.textContent=local===undefined?"点击放置，或把素材拖到画布。新素材默认存入项目。":local?"全局组件保存在本机当前应用或浏览器站点，可跨项目使用。":"项目组件随画板保存。点击缩略图自动放置，或直接拖到画布。";
    const doc=e.doc;
    list.replaceChildren();
    const tiles=el("div","","mc-catalog-grid");
    const matches=(name:string)=>name.toLowerCase().includes(search.value.trim().toLowerCase());
    if(!local)for(const [name,def] of Object.entries(doc.componentDefinitions??{})){
      if(matches(name))tiles.append(card(name,def));
    }
    if(local!==false)for(const entry of rows)if(matches(entry.name))tiles.append(card(entry.name,undefined,entry));
    list.append(tiles.childElementCount?tiles:el("p",search.value?"没有匹配的素材":local?
        "暂无全局组件。选中素材后保存到全局，或从项目组件中点「存入全局」。":
        "选中一张图片、一张脑图或多个元素，点「保存为组件」加入素材库。","mc-empty-catalog"));
  }
  search.oninput=render;
  d.body.append(tools,capture,list);d.foot.append(note,undo);
  {
    let definitions=e.doc.componentDefinitions;
    const generation=e.generation;
    const unlisten=e.listen(()=>{
      if(e.generation!==generation){d.close();return;}
      if(selection!==e.selectedIds||topics!==e.selectedTopics){
        const changed=selection.length!==e.selectedIds.length||selection.some((key,i)=>key!==e.selectedIds[i]);
        selection=e.selectedIds;topics=e.selectedTopics;
        captureButton.hidden=!selection.length;
        if(changed){capture.hidden=true;summary.textContent="已选 "+selection.length+" 项";d.error("");}
      }
      if(definitions!==e.doc.componentDefinitions){definitions=e.doc.componentDefinitions;if(!local)render();}
    });
    d.signal.addEventListener("abort",unlisten,{once:true});
  }
  render();
  void reload();
  if(!capture.hidden){suggest();field.focus();field.select();}
}

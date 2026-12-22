import {panelGlyph,panelSearch} from "./component-glyphs.ts";
import {allocateId} from "../core/id.ts";
import type {ComponentDefinition} from "../core/document.ts";
import type {Point} from "../core/geometry.ts";
import {boundsOf,copyToLocal,tile,useLocal,dragFromCatalogue} from "./component-catalog-ui.ts";
import {componentName} from "../core/script-library.ts";
import {localComponents,deleteLocalComponent,readLocalComponent,addLocalComponent,type LocalComponentLabel} from "../platform/component-catalog.ts";
import {componentPatches,insertComponent,removeComponent,selectionDefinition} from "../features/component-definitions.ts";
import {btn,el,input,type Host} from "./interaction-ui.ts";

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
  const x=btn("",close,"mi-close");x.setAttribute("aria-label","关闭");x.append(panelGlyph("close"));
  if(!host.browseControls)header.append(panelGlyph("assets"),el("h2","素材库"));
  header.append(x);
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
    materials.prepend(panelGlyph("assets"));builtins.prepend(panelGlyph("controls"));
    modes.append(materials,builtins);header.prepend(modes);panel.append(controls);switchPage(false);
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
  const captureButton=btn("保存",()=>{
    capture.hidden=!capture.hidden;
    captureButton.setAttribute("aria-expanded",String(!capture.hidden));
    if(!capture.hidden){suggest();field.focus();field.select();}
  },"mc-catalog-capture");
  captureButton.prepend(panelGlyph("add"));
  captureButton.title="将选区保存为组件";
  captureButton.setAttribute("aria-label","保存为组件");
  captureButton.hidden=!selection.length;
  let rows:LocalComponentLabel[]=[],local:boolean|undefined,request=0;
  const allTab=btn("全部",()=>switchTo()),projectTab=btn("项目",()=>switchTo(false)),localTab=btn("全局",()=>switchTo(true));
  const heading=el("div","","mc-catalog-tabs");
  projectTab.setAttribute("aria-label","项目组件");
  localTab.setAttribute("aria-label","全局组件");
  heading.append(allTab,projectTab,localTab);
  tools.append(panelSearch(search),heading,captureButton);
  const note=el("small"),undo=btn("撤销删除",()=>{});
  undo.hidden=true;undo.onclick=null;
  let notice=0;
  function success(text:string){
    window.clearTimeout(notice);
    d.message.classList.add("mc-success");
    d.error(text);
    notice=window.setTimeout(()=>{
      if(d.message.classList.contains("mc-success"))d.error("");
    },2600);
  }
  d.signal.addEventListener("abort",()=>window.clearTimeout(notice),{once:true});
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
    capture.hidden=true;captureButton.setAttribute("aria-expanded","false");field.value=search.value="";
    if(local)await reload();else render();
    success("已保存「"+name+"」");
  });
  const saveButton=btn("保存到项目",save,"primary");
  const summary=el("strong","已选 "+selection.length+" 项");
  capture.append(summary,field,saveButton);
  capture.hidden=!selection.length||!saveSelection;
  captureButton.setAttribute("aria-expanded",String(!capture.hidden));
  capture.onsubmit=event=>{event.preventDefault();void save();};
  function card(name:string,def?:ComponentDefinition,record?:LocalComponentLabel){
    const count=def?.members.order.length??record!.count;
    const group=el("section","","mc-tile");
    const drop=(position:Point)=>safe(async()=>{
      const doc=e.doc,revision=e.generation;
      if(!d.panel.isConnected||def&&doc.componentDefinitions?.[name]!==def)return;
      if(!def){
        await useLocal(host,name,position);
        if(window.innerWidth<=720)d.close();
        return;
      }
      // Legacy templates position their controller relative to the group centre.
      const anchor=def.members.objects[def.owner];
      if(def.kind!=="fragment"&&anchor&&"at" in anchor){
        const {bounds}=boundsOf(def.members);
        position={x:Math.round(position.x+anchor.at.x-bounds.min.x),y:Math.round(position.y+anchor.at.y-bounds.min.y)};
      }
      const newId=allocateId("element");
      const copy=insertComponent(doc,{name,newId,...position},available);
      if(!e.commitEdit({label:"放置"+name,patches:componentPatches(doc,copy)},revision,def.kind==="fragment"?copy.objects.map(o=>o.id):[newId]))
        throw new Error("未能放置组件");
      if(window.innerWidth<=720)d.close();
    });
    const thumb=el("div","","mc-catalog-thumb");
    thumb.title="拖到画布 · "+name;
    const meta=(local===undefined?(def?"项目 · ":"全局 · "):"")+count+" 个对象";
    const caption=el("span","","mc-tile-caption");
    caption.append(el("strong",name),el("small",meta));
    thumb.append(tile(host,name,def??record!.preview),caption);
    dragFromCatalogue(host,d.panel,thumb,()=>def?boundsOf(def.members):record!,point=>void drop(point)());
    const remove=btn("",safe(async()=>{
      if(def){
        const doc=e.doc,revision=e.generation;
        if(doc.componentDefinitions?.[name]!==def)return;
        if(!e.commitEdit({label:"删除项目组件",patches:removeComponent(doc,name)},revision))throw new Error("未能删除组件");
        render();success("已删除，可撤销");
      }else if(record){
        const stored=await readLocalComponent(name);
        await deleteLocalComponent(name);
        undo.hidden=false;
        undo.onclick=safe(async()=>{
          await addLocalComponent(record,stored);
          undo.hidden=true;undo.onclick=null;
          await reload();success("已恢复");
        });
        await reload();success("已从全局库删除");
      }
    }),"mc-tile-delete");
    remove.append(panelGlyph("trash"));
    remove.setAttribute("aria-label","删除 "+name);
    remove.title="删除 · "+name;
    if(def)thumb.dataset.definition=name;else thumb.dataset.global=name;
    group.append(thumb,remove);
    return group;
  }
  function render(){
    undo.hidden=local===false||!undo.onclick;
    saveButton.textContent=local?"保存到全局":"保存到项目";
    allTab.setAttribute("aria-pressed",String(local===undefined));
    projectTab.setAttribute("aria-pressed",String(local===false));
    localTab.setAttribute("aria-pressed",String(local===true));
    note.textContent="将素材拖到画布";
    const doc=e.doc;
    list.replaceChildren();
    const tiles=el("div","","mc-catalog-grid");
    const matches=(name:string)=>name.toLowerCase().includes(search.value.trim().toLowerCase());
    if(!local)for(const [name,def] of Object.entries(doc.componentDefinitions??{})){
      if(matches(name))tiles.append(card(name,def));
    }
    if(local!==false)for(const entry of rows)if(matches(entry.name))tiles.append(card(entry.name,undefined,entry));
    list.append(tiles.childElementCount?tiles:el("p",search.value?"没有匹配的素材":local?
        "选中素材后保存到全局，即可跨画板复用。":
        "选中画布上的元素，点「＋ 保存」加入素材库。","mc-empty-catalog"));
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
        if(changed){capture.hidden=true;captureButton.setAttribute("aria-expanded","false");summary.textContent="已选 "+selection.length+" 项";d.error("");}
      }
      if(definitions!==e.doc.componentDefinitions){definitions=e.doc.componentDefinitions;if(!local)render();}
    });
    d.signal.addEventListener("abort",unlisten,{once:true});
  }
  render();
  void reload();
  if(!capture.hidden){suggest();field.focus();field.select();}
}

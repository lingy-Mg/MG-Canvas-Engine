import {rememberDock} from "./component-dock.ts";
import {webSize} from "../features/web-component.ts";
import {language,subscribeLanguage,tr} from "./i18n.ts";
import {panelGlyph,panelSearch} from "./component-glyphs.ts";
import {allocateId} from "../core/id.ts";
import type {ComponentDefinition} from "../core/document.ts";
import type {Point} from "../core/geometry.ts";
import {boundsOf,catalogThumbnails,copyToLocal,useLocal,dragFromCatalogue} from "./component-catalog-ui.ts";
import {componentName} from "../core/script-library.ts";
import {localComponents,deleteLocalComponent,readLocalComponent,addLocalComponent,type LocalComponentLabel} from "../platform/component-catalog.ts";
import {componentPatches,insertComponent,removeComponent,selectionDefinition} from "../features/component-definitions.ts";
import {btn,el,input,type Host} from "./interaction-ui.ts";

// Both orientations share the same tabs, material list, selection and lifetime.
type Panel={close:()=>void;save:()=>void;focus:()=>void};
const drawers=new WeakMap<HTMLCanvasElement,Panel>();
const openers="#tool-interactions,#phone-interactions";
export function dismissShelf(host:Host){
  if(host.componentDock.dock==="bottom")drawers.get(host.canvas)?.close();
}

function drawer(host:Host,saveSelection:boolean){
  const {canvas}=host,life=new AbortController(),signal=life.signal;
  const state=host.componentDock;
  const panel=el("aside","","mi-panel mc-my-components mc-drawer");
  panel.setAttribute("aria-label",tr("组件面板"));
  const header=el("header"),body=el("div","","mi-body"),foot=el("footer"),message=el("output");
  const modes=el("div","","mc-drawer-modes"),controls=el("div","","mc-drawer-controls");
  // Leave room for the three panel buttons in the narrow sidebar.
  const controlsLabel=()=>language()==="en"?"Controls":"可编程控件";
  const materials=btn(tr("素材库"),()=>switchPage(false)),builtins=btn(controlsLabel(),()=>switchPage(true));
  const orient=btn("",()=>{
    state.dock=state.dock==="left"?"bottom":"left";
    layout();
  },"mc-dock-toggle");
  let reservation:AbortController|undefined;
  panel.append(header,body,message,foot,controls);
  const browser=host.browseControls?.(controls,signal);
  const expanded=(value:boolean)=>{
    for(const b of document.querySelectorAll(openers)){
      b.setAttribute("aria-expanded",String(value));b.setAttribute("aria-controls",panel.id);
    }
  };
  function destroy(){
    if(signal.aborted)return;
    drawers.delete(canvas);life.abort();panel.remove();reservation?.abort();expanded(false);
    if(!host.signal.aborted&&document.activeElement===document.body)canvas.focus({preventScroll:true});
  }
  function close(){rememberDock(state,false);destroy();}
  const x=btn("",close,"mi-close mc-close");x.setAttribute("aria-label",tr("关闭"));x.append(panelGlyph("close"));
  materials.prepend(panelGlyph("assets"));builtins.prepend(panelGlyph("controls"));
  if(browser){modes.append(materials,builtins);header.append(modes,browser.menu);}
  else header.append(panelGlyph("assets"),el("h2",tr("素材库")));
  if(!state.desktop)header.append(orient);
  header.append(x);
  const refresh=subscribeLanguage(()=>{
    panel.setAttribute("aria-label",tr("组件面板"));
    x.setAttribute("aria-label",tr("关闭"));
    materials.replaceChildren(panelGlyph("assets"),tr("素材库"));
    builtins.replaceChildren(panelGlyph("controls"),controlsLabel());
    if(!browser)header.querySelector("h2")!.textContent=tr("素材库");
    orient.title=state.dock==="left"?tr("切换到底部横条"):tr("切换到左侧面板");
    orient.setAttribute("aria-label",orient.title);
  });
  signal.addEventListener("abort",refresh,{once:true});
  message.setAttribute("role","status");
  function switchPage(show:boolean){
    browser?.cancel();
    show=!!browser&&show;
    if(browser){
      state.page=show?"controls":"assets";
      browser.menu.open=false;
      browser.menu.hidden=!show;
    }
    body.hidden=foot.hidden=message.hidden=show;controls.hidden=!show;
    materials.setAttribute("aria-pressed",String(!show));builtins.setAttribute("aria-pressed",String(show));
    panel.dataset.page=show?"controls":"assets";
    rememberDock(state,true);
  }
  function layout(){
    const left=state.dock==="left";
    panel.id=left?"component-drawer":"component-shelf";
    panel.dataset.dock=state.dock;
    orient.title=left?tr("切换到底部横条"):tr("切换到左侧面板");
    orient.setAttribute("aria-label",orient.title);
    orient.replaceChildren(panelGlyph(left?"bottom":"left"));
    browser?.layout(left);
    reservation?.abort();reservation=undefined;
    if(left){
      reservation=new AbortController();
      host.reserveDrawer?.(panel,reservation.signal);
    }
    rememberDock(state,true);expanded(true);
  }
  canvas.parentElement!.append(panel);
  switchPage(!saveSelection&&state.page==="controls");layout();
  host.signal.addEventListener("abort",destroy,{once:true});
  signal.addEventListener("abort",()=>host.signal.removeEventListener("abort",destroy),{once:true});
  panel.addEventListener("keydown",event=>{
    if(event.key!=="Escape"||event.isComposing)event.stopPropagation();
  });
  window.addEventListener("keydown",event=>{
    if(event.key!=="Escape"||event.isComposing||event.defaultPrevented||document.querySelector("dialog[open]"))return;
    const target=event.target as HTMLElement;
    if(!panel.contains(target)&&target!==canvas&&target!==document.body)return;
    if(!panel.contains(target)&&state.dock==="left"&&!browser?.menu.open)return;
    event.preventDefault();event.stopImmediatePropagation();
    if(target instanceof HTMLInputElement&&target.type==="search"&&target.value){
      target.value="";target.dispatchEvent(new Event("input"));return;
    }
    if(browser?.menu.open){browser.menu.open=false;return;}
    if(state.dock==="bottom")close();else canvas.focus({preventScroll:true});
  },{capture:true,signal});
  window.addEventListener("pointerdown",event=>{
    const target=event.target as Element;
    if(browser&&!browser.menu.contains(target))browser.menu.open=false;
    if(state.dock==="bottom"&&!panel.contains(target)&&!target.closest(openers)&&
        !canvas.parentElement?.hasAttribute("data-component-pick"))close();
  },{capture:true,signal});
  const error=(value:unknown)=>{message.textContent=value instanceof Error?value.message:String(value);};
  function focus(){
    panel.querySelector<HTMLInputElement>('input[type=search]:not([hidden] *)')?.focus({preventScroll:true});
  }
  return {panel,header,body,foot,message,close,focus,switchPage,signal,error};
}

export function openComponents(host:Host,saveSelection=false,restore=false){
  const e=host.editor,existing=drawers.get(host.canvas);
  if(!restore)host.componentDock.desktop?.select("components");
  if(existing){
    if(saveSelection)existing.save();
    else if(!restore){
      if(host.componentDock.dock==="bottom")existing.close();else existing.focus();
    }
    return;
  }
  const d=drawer(host,saveSelection);
  const thumbnails=catalogThumbnails(host,d.signal);
  const webIcon=URL.createObjectURL(new Blob(['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 44"><rect x="1" y="1" width="62" height="42" rx="6" fill="#ffebdd" stroke="#b54200"/><path d="M1 11h62M8 6h3m4 0h3m8 13-7 7 7 7m12-14 7 7-7 7m-4-15-4 16" fill="none" stroke="#923500" stroke-width="2"/></svg>'],{type:"image/svg+xml"}));
  d.signal.addEventListener("abort",()=>URL.revokeObjectURL(webIcon),{once:true});
  const available=(id:string)=>!!e.doc.objects[id]&&!e.isHidden(id)&&!e.isLocked(id)&&!host.covered(id);
  const search=input("","search",tr("搜索素材"));
  search.setAttribute("aria-label",search.placeholder);
  const list=el("div","","mc-saved-list"),tools=el("div","","mc-catalog-tools");
  list.addEventListener("wheel",ev=>{
    if(host.componentDock.dock!=="bottom"||ev.ctrlKey||!ev.deltaY||list.scrollWidth<=list.clientWidth)return;
    list.scrollLeft+=ev.deltaY;ev.preventDefault();
  },{passive:false});
  const capture=el("form","","mc-capture");
  const field=input("","text",tr("填写组件名"));
  field.maxLength=48;field.setAttribute("aria-label",tr("保存名称"));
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
  const captureButton=btn(tr("保存"),()=>{
    capture.hidden=!capture.hidden;
    captureButton.setAttribute("aria-expanded",String(!capture.hidden));
    if(!capture.hidden){suggest();field.focus();field.select();}
  },"mc-catalog-capture");
  captureButton.prepend(panelGlyph("add"));
  captureButton.title=tr("将选区保存为组件");
  captureButton.setAttribute("aria-label",tr("保存为组件"));
  captureButton.hidden=!selection.length;
  let rows:LocalComponentLabel[]=[],local:boolean|undefined,request=0;
  const allTab=btn(tr("全部"),()=>switchTo()),projectTab=btn(tr("项目"),()=>switchTo(false)),localTab=btn(tr("全局"),()=>switchTo(true));
  const heading=el("div","","mc-catalog-tabs");
  projectTab.setAttribute("aria-label",tr("项目组件"));
  localTab.setAttribute("aria-label",tr("全局组件"));
  heading.append(allTab,projectTab,localTab);
  tools.append(panelSearch(search),heading,captureButton);
  const note=el("small"),undo=btn(tr("撤销删除"),()=>{});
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
    if(!componentName(name))throw new Error(tr("请填写 1 到 48 字的组件名"));
    if(!local&&doc.componentDefinitions?.[name])throw new Error(tr("项目中已有同名组件"));
    const def=selectionDefinition(doc,selection,available,topics);
    if(local)await copyToLocal(host,doc,name,def);
    else if(!e.commitEdit({label:tr("保存选区为组件"),patches:[{op:"setComponentDefinition",name,value:def}]},e.generation,selection))
      throw new Error(tr("未能保存，请重新选择组件"));
    capture.hidden=true;captureButton.setAttribute("aria-expanded","false");field.value=search.value="";
    if(local)await reload();else filter();
    success(tr("已保存「")+name+"」");
  });
  const saveButton=btn(tr("保存到项目"),save,"primary");
  const summary=el("strong",tr("已选 ")+selection.length+tr(" 项"));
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
        dismissShelf(host);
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
      if(!e.commitEdit({label:tr("放置")+name,patches:componentPatches(doc,copy)},revision,def.kind==="fragment"?copy.objects.map(o=>o.id):[newId]))
        throw new Error(tr("未能放置组件"));
      dismissShelf(host);
    });
    const thumb=el("div","","mc-catalog-thumb");
    thumb.title=tr("拖到画布 · ")+name;
    const meta=(local===undefined?(def?tr("项目 · "):tr("全局 · ")):"")+count+tr(" 个对象");
    const caption=el("span","","mc-tile-caption");
    caption.append(el("strong",name),el("small",meta));
    thumb.append(thumbnails.tile(name,def??record!.preview),caption);
    dragFromCatalogue(host,d.panel,thumb,()=>def?boundsOf(def.members):record!,point=>void drop(point)());
    const remove=btn("",safe(async()=>{
      if(def){
        const doc=e.doc,revision=e.generation;
        if(doc.componentDefinitions?.[name]!==def)return;
        if(!e.commitEdit({label:tr("删除项目组件"),patches:removeComponent(doc,name)},revision))throw new Error(tr("未能删除组件"));
        success(tr("已删除，可撤销"));
      }else if(record){
        const stored=await readLocalComponent(name);
        await deleteLocalComponent(name);
        undo.hidden=false;
        undo.onclick=safe(async()=>{
          await addLocalComponent(record,stored);
          undo.hidden=true;undo.onclick=null;
          await reload();success(tr("已恢复"));
        });
        await reload();success(tr("已从全局库删除"));
      }
    }),"mc-tile-delete");
    remove.append(panelGlyph("trash"));
    remove.setAttribute("aria-label",tr("删除 ")+name);
    remove.title=tr("删除 · ")+name;
    if(def)thumb.dataset.definition=name;else thumb.dataset.global=name;
    group.append(thumb,remove);
    return group;
  }
  // Retain cards only for the current tab and library snapshot. Project and
  // device components may share a name but have different actions and images.
  type Entry={key:string;make:()=>HTMLElement;node?:HTMLElement};
  const entries:Entry[]=[],tiles=el("div","","mc-catalog-grid"),empty=el("p","","mc-empty-catalog");
  let web:HTMLButtonElement|undefined;
  function filter(){
    const query=search.value.trim().toLowerCase();
    if(web){
      if(("Web HTML 网页 "+tr("Web 组件")).toLowerCase().includes(query)){
        if(!web.parentNode)list.prepend(web);
      }else web.remove();
    }
    let previous:HTMLElement|undefined;
    for(const entry of entries){
      if(!entry.key.includes(query)){entry.node?.remove();continue;}
      const node=entry.node??=entry.make();
      if(!node.parentNode)tiles.insertBefore(node,previous?previous.nextSibling:tiles.firstChild);
      previous=node;
    }
    if(previous){
      if(!tiles.parentNode)list.append(tiles);
    }else tiles.remove();
    if(previous||web?.parentNode)empty.remove();
    else{
      empty.textContent=query?tr("没有匹配的素材"):local?tr("选中素材后保存到全局，即可跨画板复用。"):
        tr("选中画布上的元素，点「＋ 保存」加入素材库。");
      list.append(empty);
    }
  }
  function render(){
    undo.hidden=local===false||!undo.onclick;
    saveButton.textContent=local?tr("保存到全局"):tr("保存到项目");
    allTab.setAttribute("aria-pressed",String(local===undefined));
    projectTab.setAttribute("aria-pressed",String(local===false));
    localTab.setAttribute("aria-pressed",String(local===true));
    note.textContent=tr("将素材拖到画布");
    const doc=e.doc;
    thumbnails.reset();
    list.replaceChildren();tiles.replaceChildren();entries.length=0;web=undefined;
    if(host.placeWeb&&!host.browseControls&&local===undefined){
      const button=el("button","","web-tile"),icon=el("img");
      button.type="button";icon.alt="";icon.draggable=false;
      icon.src=webIcon;
      button.append(icon,el("strong",tr("Web 组件")));
      let moved=false;
      dragFromCatalogue(host,d.panel,button,()=>webSize,p=>{moved=true;host.placeWeb?.(p);dismissShelf(host);});
      button.addEventListener("pointerdown",()=>moved=false);
      button.onclick=e=>{if(!moved||!e.detail){host.placeWeb?.();dismissShelf(host);}};
      web=button;
    }
    if(!local)for(const [name,def] of Object.entries(doc.componentDefinitions??{})){
      entries.push({key:name.toLowerCase(),make:()=>card(name,def)});
    }
    if(local!==false)for(const row of rows)entries.push({key:row.name.toLowerCase(),make:()=>card(row.name,undefined,row)});
    filter();
  }
  search.oninput=filter;
  d.body.append(tools,capture,list);d.foot.append(note,undo);
  {
    let definitions=e.doc.componentDefinitions;
    let generation=e.generation;
    const unlisten=e.listen(()=>{
      if(e.generation!==generation){
        if(host.componentDock.dock==="bottom"){d.close();return;}
        generation=e.generation;definitions=e.doc.componentDefinitions;
        field.value="";capture.hidden=true;captureButton.setAttribute("aria-expanded","false");
        d.error("");render();void reload();
      }
      if(selection!==e.selectedIds||topics!==e.selectedTopics){
        const changed=selection.length!==e.selectedIds.length||selection.some((key,i)=>key!==e.selectedIds[i]);
        selection=e.selectedIds;topics=e.selectedTopics;
        captureButton.hidden=!selection.length;
        if(changed){capture.hidden=true;captureButton.setAttribute("aria-expanded","false");summary.textContent=tr("已选 ")+selection.length+tr(" 项");d.error("");}
      }
      if(definitions!==e.doc.componentDefinitions){definitions=e.doc.componentDefinitions;if(!local)render();}
    });
    d.signal.addEventListener("abort",unlisten,{once:true});
  }
  function saveSelectionHere(){
    d.switchPage(false);capture.hidden=false;captureButton.setAttribute("aria-expanded","true");
    suggest();field.focus();field.select();
  }
  const refresh=subscribeLanguage(()=>{
    search.placeholder=tr("搜索素材");search.setAttribute("aria-label",search.placeholder);
    field.placeholder=tr("填写组件名");field.setAttribute("aria-label",tr("保存名称"));
    captureButton.replaceChildren(panelGlyph("add"),tr("保存"));
    captureButton.title=tr("将选区保存为组件");captureButton.setAttribute("aria-label",tr("保存为组件"));
    allTab.textContent=tr("全部");projectTab.textContent=tr("项目");localTab.textContent=tr("全局");
    projectTab.setAttribute("aria-label",tr("项目组件"));localTab.setAttribute("aria-label",tr("全局组件"));
    summary.textContent=tr("已选 ")+selection.length+tr(" 项");
    undo.textContent=tr("撤销删除");
    render();
  });
  d.signal.addEventListener("abort",refresh,{once:true});
  drawers.set(host.canvas,{close:d.close,save:saveSelectionHere,focus:d.focus});
  render();
  void reload();
  if(!capture.hidden)saveSelectionHere();
}

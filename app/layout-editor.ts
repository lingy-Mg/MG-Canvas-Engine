import {classicOverride,dockDisplay} from "./dock-style.ts";
import type {WorkspaceUI} from "./react/workspace-ui.ts";
import {toolOrganizer} from "./tool-organizer.ts";
import {canBox,moreActions} from "./toolbox.ts";
import {hidePopup,openPopover} from "./popovers.ts";
import type {DesktopLayout,LayoutItem,ZoneId} from "./desktop-layout.ts";

type Preset={name:string;layout:DesktopLayout};
export type LayoutEditorHost={
  workspace:HTMLElement;
  dockStyle:WorkspaceUI["dockStyle"];
  layout:DesktopLayout;
  defaults:DesktopLayout;
  items:readonly LayoutItem[];
  preview:(value:DesktopLayout)=>void;
  apply:(value:DesktopLayout)=>Promise<boolean>;
  cancel:()=>void;
  latest?:()=>DesktopLayout;
  presets:Preset[];
  savePresets:(presets:Preset[])=>boolean;
  english:boolean;
};

type Panel="components"|"properties";
const zones:ZoneId[]=["menuLeft","menuRight","topLeft","topRight","bottomLeft","bottomRight","center"];
export const layoutPositions=["topLeft","topCenter","topRight","bottomLeft","bottomCenter","bottomRight","menuLeft","menuRight"] as const;
type Position=typeof layoutPositions[number];
type Destination=ZoneId|"toolbox"|"more";
function contents(layout:DesktopLayout,zone:Destination){
  return zone==="more"?layout.more!:zone==="toolbox"?layout.toolbox:layout.zones[zone];
}
function positionOf(layout:DesktopLayout,zone:Destination):Position|"toolbox"|"more"{
  return zone==="center"?(layout.edge==="top"?"topCenter":"bottomCenter"):zone;
}
// After applying a reset, keep one way back in this window without
// persisting an extra layout or changing any of the user's named presets.
const beforeReset=new WeakMap<HTMLElement,DesktopLayout>();
function zoneOf(layout:DesktopLayout,id:string):Destination|undefined{
  if(layout.more?.includes(id))return "more";
  return layout.toolbox.includes(id)?"toolbox":zones.find(zone=>layout.zones[zone].includes(id));
}

// An insertion is relative to a visible neighbour, even when the source
// precedes that neighbour, or the stored order contains hidden items.
export function placeLayoutItem(layout:DesktopLayout,id:string,destination:Destination|Position,before?:string):DesktopLayout{
  if(id===before||destination==="toolbox"&&!canBox(id))return layout;
  if(destination==="more"&&(!layout.more||!moreActions.includes(id)))return layout;
  const next=structuredClone(layout),from=zoneOf(next,id);
  // The two center targets share one ordered toolbar. Moving an existing
  // member to the opposite edge keeps its neighbours and takes one undo.
  let zone:Destination;
  if(destination==="topCenter"||destination==="bottomCenter"){
    zone="center";
    next.edge=destination==="topCenter"?"top":"bottom";
    if(from==="center"&&!before){
      next.hidden=next.hidden.filter(key=>key!==id);
      return next;
    }
  }else zone=destination;
  if(from){
    const old=contents(next,from);
    old.splice(old.indexOf(id),1);
  }
  if(zone==="toolbox")next.hidden=next.hidden.filter(key=>key!=="tool-table");
  const row=contents(next,zone),at=before?row.indexOf(before):-1;
  row.splice(at<0?row.length:at,0,id);
  next.hidden=next.hidden.filter(key=>key!==id);
  return next;
}

export function hideLayoutItem(layout:DesktopLayout,id:string):DesktopLayout{
  if(id==="settings"||!zoneOf(layout,id)||layout.hidden.includes(id))return layout;
  return {...layout,hidden:[...layout.hidden,id]};
}

function node<K extends keyof HTMLElementTagNameMap>(tag:K,cls="",text=""){
  const el=document.createElement(tag);
  if(cls)el.className=cls;
  if(text)el.textContent=text;
  return el;
}
function glyph(name:string){
  const ns="http://www.w3.org/2000/svg",icon=document.createElementNS(ns,"svg"),ref=document.createElementNS(ns,"use");
  icon.classList.add("ui-icon");
  icon.setAttribute("viewBox","0 0 24 24");
  icon.setAttribute("aria-hidden","true");
  ref.setAttribute("href","#glyph-"+name);
  icon.append(ref);
  return icon;
}
function button(text:string,fn:()=>void,cls="",icon?:string){
  const b=node("button",cls);
  b.type="button";
  if(icon)b.append(glyph(icon));
  if(cls.includes("le-icon")){
    b.title=text;
    b.setAttribute("aria-label",text);
  }else b.append(text);
  b.onclick=fn;
  return b;
}

// Keep the palette's own state (search, picked control, position) outside
// the undo stack. History is local to one edit session and one window.
export function openLayoutEditor(host:LayoutEditorHost):()=>void{
  const {workspace}=host,life=new AbortController(),{signal}=life;
  const t=(cn:string,en:string)=>host.english?en:cn;
  const items=new Map(host.items.map(item=>[item.id,item]));
  const positionNames:Record<Position|"toolbox"|"more",string>={
    more:t("右上角更多","More menu"),
    toolbox:t("工具箱","Toolbox"),
    menuLeft:t("菜单栏左侧","Menu left"),menuRight:t("菜单栏右侧","Menu right"),
    topLeft:t("左上角","Top left"),topRight:t("右上角","Top right"),
    bottomLeft:t("左下角","Bottom left"),bottomRight:t("右下角","Bottom right"),
    topCenter:t("上中","Top center"),bottomCenter:t("下中","Bottom center"),
  };
  const centerBar=workspace.querySelector<HTMLElement>("#layout-center")!;
  const moreMenu=workspace.querySelector<HTMLElement>("#desktop-more-menu");
  const moreButton=workspace.querySelector<HTMLElement>("#desktop-more");
  const barLabel=centerBar.getAttribute("aria-label")!;
  const centerDrop=node("div","le-center-drop");
  centerDrop.setAttribute("aria-hidden","true");
  centerBar.after(centerDrop);
  function refreshCenter(){
    const top=draft.edge==="top";
    centerBar.setAttribute("aria-label",positionNames[positionOf(draft,"center")]);
    centerDrop.dataset.leCenterDrop=top?"bottom":"top";
    centerDrop.textContent=positionNames[top?"bottomCenter":"topCenter"];
    centerDrop.title=top?t("拖到这里，工具栏一起移到底部","Drop here to move the toolbar to the bottom"):
      t("拖到这里，工具栏一起移到顶部","Drop here to move the toolbar to the top");
  }
  const panelNames={components:t("组件面板","Components"),properties:t("属性面板","Properties")};
  const visibilityKey={components:"hideComponents",properties:"hideProperties"} as const;
  let draft=host.layout,history=[draft],index=0;
  let selected="",filter=false,busy=false;
  type Section="organize"|"tools"|"layout"|"presets";
  const organizer=toolOrganizer({items:host.items,dockStyle:host.dockStyle,liveRail:centerBar,english:host.english,move(id,drop){
    selected=id;
    change(drop.tray==="hidden"?hideLayoutItem(draft,id):
      placeLayoutItem(draft,id,drop.tray==="box"?"toolbox":"center",drop.before));
  }});
  const organize=organizer.root;
  const dialog=node("section");
  dialog.id="layout-editor";
  dialog.setAttribute("role","dialog");
  dialog.setAttribute("aria-labelledby","layout-editor-title");
  const header=node("header"),title=node("h2","",t("自定义界面","Customize workspace"));
  title.id="layout-editor-title";
  const undo=button(t("撤销调整","Undo change"),()=>step(-1),"le-icon","undo");
  const redo=button(t("重做调整","Redo change"),()=>step(1),"le-icon","redo");
  const collapse=button(t("收起编辑器","Collapse"),()=>compact(!collapsed()),"le-icon le-collapse","chevron");
  const close=button(t("关闭","Close"),exit,"le-icon","close");
  header.append(node("i","le-grip"),title,undo,redo,collapse,close);
  const nav=node("nav"),tools=node("section","le-tools"),layout=node("section","le-layout"),library=node("section","le-presets");
  const parts:Record<Section,HTMLElement>={organize,tools,layout,presets:library};
  const tabNames={organize:t("工具栏","Toolbar"),tools:t("菜单与命令","Commands"),layout:t("布局与显示","Display"),presets:t("我的方案","Layouts")};
  for(const key of Object.keys(parts) as Section[]){
    const tab=button(tabNames[key],()=>show(key));
    tab.dataset.leTab=key;
    parts[key].setAttribute("aria-label",tabNames[key]);
    nav.append(tab);
  }
  function show(key:Section){
    if(collapsed())compact(false);
    for(const [name,section] of Object.entries(parts))section.hidden=name!==key;
    for(const b of nav.querySelectorAll("button"))b.setAttribute("aria-pressed",String(b.dataset.leTab===key));
    dialog.dataset.section=key;
    workspace.toggleAttribute("data-organizing",key==="organize");
    if(key==="presets")refreshPresets();
    fit();
  }
  const status=node("div","le-status"),message=node("span"),reload=button(t("载入最新布局","Reload latest"),()=>{
    if(!host.latest)return;
    history=[host.latest()];index=0;
    notice("");activate();
  });
  status.setAttribute("role","alert");
  status.append(message,reload);status.hidden=true;
  function notice(text:string,conflict=false){
    status.hidden=!text;
    message.textContent=text;
    reload.hidden=!(host.latest&&conflict);
    if(text&&collapsed())compact(false);
  }
  const footer=node("footer"),reset=button(t("恢复默认","Reset"),()=>{selected="";change(host.defaults);show("organize");},"le-reset","history");
  reset.title=t("预览默认布局，可撤销。应用后在本机生效。","Preview defaults. Undo or apply to all windows.");
  const cancel=button(t("取消","Cancel"),exit,"le-cancel");
  const apply=button(t("应用","Apply"),()=>commit(),"le-primary");
  apply.title=t("应用到所有窗口","Apply to all windows");
  footer.append(reset,cancel,apply);
  dialog.append(header,nav,organize,tools,layout,library,status,footer);

  function activate(){
    draft=history[index];
    host.preview(draft);
    refreshCenter();
    fit();refresh();
  }
  function step(delta:number){
    if(busy||!history[index+delta])return;
    index+=delta;activate();
  }
  function change(next:DesktopLayout){
    if(busy||JSON.stringify(draft)===JSON.stringify(next))return;
    history.splice(index+1);
    history.push(next);
    index++;activate();
  }
  async function commit(){
    if(busy||signal.aborted)return;
    busy=true;dialog.inert=true;dialog.setAttribute("aria-busy","true");
    const failed=t("保存失败，草稿已保留，请重试。","Couldn’t save. Your draft is intact. Try again.");
    try{
      // Apply directly so a conflict or write failure leaves the draft intact.
      if(await host.apply(draft)){
        if(JSON.stringify(draft)===JSON.stringify(host.defaults)&&JSON.stringify(history[0])!==JSON.stringify(host.defaults)){
          beforeReset.set(workspace,history[0]);
        }
        dispose();return;
      }
      notice(failed);
    }catch(error){
      if(!signal.aborted)notice(error instanceof Error?error.message:failed,true);
    }finally{
      busy=false;
      if(!signal.aborted){
        dialog.inert=false;dialog.removeAttribute("aria-busy");
        apply.focus({preventScroll:true});
      }
    }
  }
  function exit(){
    if(busy||signal.aborted)return;
    dispose();host.cancel();
  }

  // Search controls, placed shortcuts and not-yet-pinned commands together.
  const filters=node("div","le-filters"),searchBox=node("label"),search=node("input");
  search.id="layout-editor-search";
  search.type="search";search.autocomplete="off";
  search.placeholder=t("搜索工具或菜单命令","Find tools or commands");
  search.setAttribute("aria-label",search.placeholder);
  searchBox.append(glyph("search"),search);
  const hidden=button("",()=>{filter=!filter;selected="";refresh();list.scrollTop=0;},"le-filter");
  const list=node("div","le-list");
  filters.append(searchBox,hidden);
  const rows=new Map<string,{group:HTMLElement;entry:HTMLElement;pick:HTMLButtonElement;quick:HTMLButtonElement;where:HTMLElement;keywords:string}>();
  const groups=new Map<string,HTMLElement>();
  for(const {id,label,icon,group:name} of items.values()){
    let group=groups.get(name);
    if(!group){
      group=node("section");
      group.append(node("h3","",name));groups.set(name,group);list.append(group);
    }
    const entry=node("div","le-row"),pick=button("",()=>selectItem(id),"le-pick");
    const where=node("small");
    pick.dataset.leTool=id;
    pick.title=label;
    pick.append(node("i","le-grip"),glyph(icon||"menu"),node("span","",label),where);
    const quick=button("",()=>{selected=id;toggle(id);},"le-icon le-quick");
    quick.dataset.leQuick=id;
    entry.append(pick,quick);
    group.append(entry);
    const alias=id==="zen"?t(" 专注模式"," focus mode"):"";
    rows.set(id,{group,entry,pick,quick,where,keywords:(name+" "+label+alias).toLowerCase()});
  }
  const empty=node("p","le-empty");
  list.append(empty);
  const hint=node("p","le-hint",moreMenu?
    t("点右上角「更多」拖出按钮，拖回「更多」即可收起。","Open More at the top right to drag buttons out. Drop them back on More to tuck them away."):
    t("拖动或点选按钮。上中和下中共用一条工具栏。","Drag or select a button. Both center positions share one toolbar."));
  const inspector=node("div","le-inspector"),chosen=node("strong"),position=node("select");
  position.setAttribute("aria-label",t("放置位置","Position"));
  const placeholder=new Option(t("添加到…","Add to…"),"");placeholder.disabled=true;position.add(placeholder);
  position.title=t("选择上中或下中会一起移动居中工具栏","Choosing a center position moves the entire toolbar");
  for(const key of layoutPositions)position.add(new Option(positionNames[key],key));
  const moreOption=new Option(positionNames.more,"more");
  if(moreMenu)position.add(moreOption);
  const boxOption=new Option(positionNames.toolbox,"toolbox");position.add(boxOption);
  const prev=button(t("前移","Move earlier"),()=>nudge(-1),"le-icon le-prev","chevron");
  const next=button(t("后移","Move later"),()=>nudge(1),"le-icon le-next","chevron");
  const visibility=button("",()=>toggle(selected),"le-visibility");
  inspector.append(chosen,position,prev,next,visibility);
  tools.append(filters,list,hint,inspector);
  search.oninput=()=>{selected="";refresh();list.scrollTop=0;};
  position.onchange=()=>{
    if(selected&&position.value)assign(selected,position.value as Position|Destination);
  };
  function pickVisible(id:string){
    const row=rows.get(id);
    if(!row||row.entry.hidden)return;
    row.entry.scrollIntoView({block:"nearest",inline:"nearest"});
  }
  function selectItem(id:string){
    if(!items.has(id))return;
    selected=id;
    show("tools");
    if(rows.get(id)?.entry.hidden){filter=false;search.value="";}
    refresh();pickVisible(id);
  }
  function assign(id:string,zone:Destination|Position,before?:string){
    const nextDraft=placeLayoutItem(draft,id,zone,before);
    selected=id;filter=false;
    if(rows.get(id)?.entry.hidden)search.value="";
    show("tools");
    change(nextDraft);refreshSelection();pickVisible(id);
  }
  function toggle(id:string){
    if(!items.has(id)||id==="settings")return;
    if(!zoneOf(draft,id)){assign(id,"center");return;}
    if(draft.hidden.includes(id)){
      change({...draft,hidden:draft.hidden.filter(key=>key!==id)});
      if(filter)hidden.focus();
    }else change(hideLayoutItem(draft,id));
  }
  function visible(zone:Destination){return contents(draft,zone).filter(id=>!draft.hidden.includes(id));}
  function nudge(delta:number){
    const zone=zoneOf(draft,selected);
    if(!zone||draft.hidden.includes(selected))return;
    const ids=visible(zone),at=ids.indexOf(selected),dest=Math.max(0,Math.min(ids.length-1,at+delta));
    if(dest!==at)assign(selected,zone,ids[dest<at?dest:dest+1]);
  }
  function refreshSelection(){
    const item=items.get(selected),zone=zoneOf(draft,selected);
    const on=zone&&!draft.hidden.includes(selected);
    inspector.hidden=!item;hint.hidden=!!item;
    for(const el of workspace.querySelectorAll("[data-layout-selected]"))el.removeAttribute("data-layout-selected");
    if(!item)return;
    for(const el of workspace.querySelectorAll<HTMLElement>("[data-layout-id]")){
      if(el.dataset.layoutId===selected){
        el.setAttribute("data-layout-selected","");
        el.scrollIntoView({block:"nearest",inline:"nearest"});
      }
    }
    chosen.textContent=chosen.title=item.label;
    const order=on?visible(zone):[];
    boxOption.disabled=!canBox(selected);
    moreOption.disabled=!moreActions.includes(selected);
    position.value=on?positionOf(draft,zone):"";
    prev.disabled=!on||order[0]===selected;
    next.disabled=!on||order.at(-1)===selected;
    visibility.disabled=selected==="settings";
    visibility.textContent=selected==="settings"?t("保留","Keep"):on?t("隐藏","Hide"):zone?t("显示","Show"):t("添加","Add");
  }
  function refreshRows(){
    const query=search.value.trim().toLowerCase();
    hidden.textContent=t("已隐藏","Hidden")+" "+draft.hidden.length;
    hidden.setAttribute("aria-pressed",String(filter));
    const visibleGroups=new Set<HTMLElement>();
    let shown=0;
    const current=rows.get(selected);
    const retain=current&&(!filter||draft.hidden.includes(selected))&&current.keywords.includes(query);
    for(const [id,{group,entry,pick,where,quick,keywords}] of rows){
      const off=draft.hidden.includes(id);
      entry.hidden=(filter&&!off)||!keywords.includes(query);
      if(entry.hidden)continue;
      // Arrow keys browse the catalogue. Keep Tab one step from the editor,
      // even when the search matches every available command.
      pick.tabIndex=quick.tabIndex=(retain?id===selected:!shown)?0:-1;
      shown++;visibleGroups.add(group);
      const zone=zoneOf(draft,id),label=items.get(id)!.label;
      pick.setAttribute("aria-pressed",String(id===selected));
      where.textContent=off?t("已隐藏","Hidden"):zone?positionNames[positionOf(draft,zone)]:t("未添加","Available");
      const action=id==="settings"?"lock":off||!zone?"plus":"minus";
      const hint=action==="lock"?t("设置不能隐藏","Settings cannot be hidden"):
        (off?t("显示 ","Show "):!zone?t("添加到居中工具栏 ","Add to center bar "):t("隐藏 ","Hide "))+label;
      quick.title=hint;quick.setAttribute("aria-label",hint);
      quick.disabled=action==="lock";
      if(quick.dataset.action!==action){
        quick.replaceChildren(glyph(action));quick.dataset.action=action;
      }
    }
    for(const group of groups.values())group.hidden=!visibleGroups.has(group);
    empty.hidden=shown>0;
    empty.textContent=filter&&!query?t("没有已隐藏的按钮","No hidden buttons"):t("没有匹配的工具或命令","No matches");
  }

  // Bar placement is a single choice, independent of the two panel sides.
  function choices(label:string,icon:string){
    const wrap=node("div","le-option"),name=node("span","",label),group=node("div","le-segment");
    group.setAttribute("role","group");group.setAttribute("aria-label",label);
    wrap.append(glyph(icon),name,group);layout.append(wrap);
    return group;
  }
  layout.append(node("h3","",t("居中工具栏","Center toolbar")));
  const edges=choices(t("停靠位置","Position"),"display");
  for(const edge of ["top","bottom"] as const){
    const b=button(edge==="top"?t("顶部","Top"):t("底部","Bottom"),()=>change({...draft,edge}));
    b.dataset.leEdge=edge;edges.append(b);
  }
  const flags={labels:t("工具名称","Tool names"),keys:t("快捷键提示","Shortcut hints")};
  for(const flag of ["labels","keys"] as const){
    const row=node("label","le-option"),field=node("input");
    field.type="checkbox";field.dataset.flag=flag;
    field.onchange=()=>{
      const style=host.dockStyle.read();
      if(style==="classic")change({...draft,classic:classicOverride({...dockDisplay(draft,style),[flag]:field.checked})});
      else change({...draft,[flag]:field.checked});
    };
    row.append(glyph(flag==="labels"?"text":"keyboard"),node("span","",flags[flag]),field);
    layout.append(row);
  }
  layout.append(node("h3","",t("侧边面板","Side panels")));
  function setPanel(panel:Panel,side:"left"|"right"|"off"){
    const panels={...draft.panels,[visibilityKey[panel]]:side==="off"};
    if(side!=="off")panels[panel]=side;
    change({...draft,panels});
  }
  for(const panel of ["components","properties"] as const){
    const row=choices(panelNames[panel],panel==="components"?"interactions":"properties");
    row.dataset.lePanel=panel;
    for(const side of ["left","right","off"] as const){
      const b=button(side==="left"?t("左侧","Left"):side==="right"?t("右侧","Right"):t("关闭","Off"),()=>setPanel(panel,side));
      b.dataset.side=side;row.append(b);
    }
  }
  const minimal=button(t("仅保留设置","Keep only Settings"),()=>{
    const panels={...draft.panels,hideComponents:true,hideProperties:true};
    const next=draft.more?.includes("settings")?placeLayoutItem(draft,"settings","menuRight"):draft;
    const hidden=[...zones.flatMap(z=>next.zones[z]),...(next.more??[])].filter(id=>id!=="settings");
    change({...next,panels,hidden});
  },"le-minimal","visibility");
  layout.append(node("p","le-note",t("两块面板停靠在同一侧时，用标签切换。","Panels on the same side share tabs.")),minimal);
  function refreshLayout(){
    for(const b of edges.querySelectorAll("button"))b.setAttribute("aria-pressed",String(b.dataset.leEdge===draft.edge));
    const display=dockDisplay(draft,host.dockStyle.read());
    for(const field of layout.querySelectorAll("input"))field.checked=display[field.dataset.flag as keyof typeof flags];
    for(const section of layout.querySelectorAll<HTMLElement>("[data-le-panel]")){
      const panel=section.dataset.lePanel as Panel;
      const side=draft.panels[visibilityKey[panel]]?"off":draft.panels[panel];
      for(const b of section.querySelectorAll("button"))b.setAttribute("aria-pressed",String(side===b.dataset.side));
    }
  }

  let presets=host.presets,editing:Preset|undefined;
  const form=node("form","le-form"),name=node("input");
  name.type="text";name.maxLength=40;name.placeholder=t("方案名称","Layout name");
  name.setAttribute("aria-label",name.placeholder);name.autocomplete="off";
  const save=node("button","le-save");
  save.type="submit";
  const back=button(t("取消编辑","Cancel edit"),()=>editPreset(),"le-icon","close");
  const replace=node("input"),update=node("label","le-replace");
  replace.type="checkbox";
  update.append(replace,t("用当前预览更新方案","Replace with current preview"));
  const feedback=node("p","le-note");
  feedback.setAttribute("role","status");
  const presetList=node("div","le-saved");
  const previews=node("div","le-previews");
  previews.append(button(t("预览默认布局","Preview defaults"),()=>change(host.defaults),"le-default-preview","history"));
  const previous=beforeReset.get(workspace);
  if(previous)previews.append(button(t("载入重置前的布局","Load previous layout"),()=>change(previous),"le-before-reset","undo"));
  form.append(name,save,back);library.append(form,update,feedback,previews,presetList);
  function editPreset(preset?:Preset){
    editing=preset;name.value=preset?.name??"";
    replace.checked=false;update.hidden=back.hidden=!preset;
    validateName();
    if(preset){name.focus();name.select();}
  }
  function validateName(){
    const text=name.value.trim(),duplicate=presets.some(p=>p!==editing&&p.name===text);
    save.textContent=editing?t("保存修改","Save changes"):t("保存方案","Save layout");
    save.disabled=!text||duplicate;
    name.setAttribute("aria-invalid",String(duplicate));
    feedback.textContent=duplicate?t("已有同名方案。","Choose a different name."):
      t("方案单独存入本机，点「应用」才会切换所有窗口。","Saved locally. Apply to switch all windows.");
  }
  function saveLibrary(values:Preset[]){
    if(!host.savePresets(values)){
      feedback.textContent=t("未能保存方案，请重试。","Couldn’t save your layouts. Try again.");
      return;
    }
    presets=values;
    editPreset();refreshPresets();
  }
  name.oninput=validateName;
  form.onsubmit=event=>{
    event.preventDefault();
    if(save.disabled||busy)return;
    const value={name:name.value.trim(),layout:editing&&!replace.checked?editing.layout:draft};
    saveLibrary(editing?presets.map(p=>p===editing?value:p):[value,...presets]);
  };
  function refreshPresets(){
    presetList.replaceChildren();
    if(!presets.length){
      presetList.append(node("p","le-empty",t("还没有保存的方案","No saved layouts")));
      return;
    }
    const current=JSON.stringify(draft);
    for(const preset of presets){
      const row=node("div","le-preset"),load=button("",()=>change(preset.layout),"le-load");
      const active=current===JSON.stringify(preset.layout);
      load.setAttribute("aria-pressed",String(active));load.title=preset.name;
      load.append(glyph(active?"check":"layers"),node("span","",preset.name));
      const edit=button(t("编辑方案 ","Edit layout ")+preset.name,()=>editPreset(preset),"le-icon","edit");
      const remove=button(t("删除方案 ","Delete layout ")+preset.name,()=>{
        const confirm=button(t("确认删除","Delete"),()=>saveLibrary(presets.filter(p=>p!==preset)),"le-danger");
        const keep=button(t("取消","Cancel"),()=>{refreshPresets();name.focus();});
        row.replaceChildren(load,confirm,keep);
        keep.focus();
      },"le-icon","delete");
      row.append(load,edit,remove);presetList.append(row);
    }
  }
  editPreset();
  function refresh(){
    undo.disabled=index===0;redo.disabled=index===history.length-1;
    organizer.update({rail:visible("center"),box:visible("toolbox"),hidden:draft.hidden.filter(id=>{
      const zone=zoneOf(draft,id);return zone==="center"||zone==="toolbox";
    })});
    refreshRows();refreshSelection();refreshLayout();
    if(!library.hidden)refreshPresets();
  }
  function collapsed(){return dialog.hasAttribute("data-collapsed");}
  function compact(value:boolean){
    dialog.toggleAttribute("data-collapsed",value);
    collapse.setAttribute("aria-expanded",String(!value));
    collapse.title=value?t("展开编辑器","Expand"):t("收起编辑器","Collapse");
    collapse.setAttribute("aria-label",collapse.title);
    fit();
  }
  function shift(x:number,y:number){
    dialog.style.left=Math.max(4,Math.min(x,window.innerWidth-dialog.offsetWidth-4))+"px";
    dialog.style.top=Math.max(4,Math.min(y,window.innerHeight-dialog.offsetHeight-4))+"px";
  }
  // A narrow workspace puts the center bar on its own row. Leave both that
  // row and the panel handles exposed until the user positions the palette.
  function fit(){
    if(signal.aborted)return;
    dialog.style.maxHeight="";
    if(dialog.style.left){shift(dialog.offsetLeft,dialog.offsetTop);return;}
    dialog.style.top="";
    if(collapsed())return;
    const {left,right,height,top:preferred}=dialog.getBoundingClientRect();
    let top=0,bottom=innerHeight;
    for(const el of workspace.querySelectorAll<HTMLElement>("[data-layout-zone],[data-layout-panel],[data-le-center-drop]")){
      const box=el.getBoundingClientRect();
      if(box.right<=left||box.left>=right||!box.height)continue;
      const zone=el.dataset.layoutZone;
      if(zone?.startsWith("bottom")||zone==="center"&&draft.edge==="bottom"||el.dataset.leCenterDrop==="bottom")bottom=Math.min(bottom,box.top);
      else top=Math.max(top,box.bottom);
    }
    const space=bottom-top-24;
    if(space<(window.matchMedia("(any-pointer: coarse)").matches?332:268))return;
    dialog.style.maxHeight=space+"px";
    dialog.style.top=Math.max(top+12,Math.min(preferred,bottom-12-height))+"px";
  }

  // Pointer capture keeps drags local to the editor. Hit-test the live workspace
  // on release so docking still works after scrolling a crowded group.
  type Target={kind:"item";id:string}|{kind:"panel";panel:Panel}|{kind:"dialog";left:number;top:number};
  type Drag={target:Target;pointer:number;x:number;y:number;active:boolean};
  let drag:Drag|undefined;
  const marker=node("div","le-marker"),ghost=node("div","le-ghost");
  const side=node("div","le-side-drop"),hide=node("div","le-hide-drop",t("拖到这里隐藏","Drop here to hide"));
  hide.prepend(glyph("visibility"));
  function stopDrag(){
    const prev=drag;drag=undefined;
    if(prev&&dialog.hasPointerCapture(prev.pointer))dialog.releasePointerCapture(prev.pointer);
    ghost.remove();marker.remove();side.remove();hide.remove();organizer.clearMark();
    dialog.removeAttribute("data-dragging");
    for(const el of workspace.querySelectorAll("[data-layout-over]"))el.removeAttribute("data-layout-over");
  }
  function down(e:PointerEvent){
    const el=e.target;
    if(!(el instanceof Element)||el.closest(".desktop-window-controls"))return;
    const onBoard=workspace.contains(el);
    if(onBoard){
      e.stopImmediatePropagation();
      e.preventDefault();
    }
    if(drag||!e.isPrimary||e.button!==0||busy)return;
    const source=el.closest<HTMLElement>("[data-le-tool]");
    if(source&&e.pointerType==="touch"&&!el.closest(".le-grip"))return;
    const id=onBoard?el.closest<HTMLElement>("[data-layout-id]")?.dataset.layoutId:source?.dataset.leTool;
    const panel=onBoard&&el.closest<HTMLElement>("[data-layout-panel]")?.dataset.layoutPanel;
    let target:Target;
    if(panel==="components"||panel==="properties")target={kind:"panel",panel};
    else if(id&&items.has(id))target={kind:"item",id};
    else if(header.contains(el)&&!el.closest("button"))target={kind:"dialog",left:dialog.offsetLeft,top:dialog.offsetTop};
    else return;
    drag={target,pointer:e.pointerId,x:e.clientX,y:e.clientY,active:false};
  }
  function insertion(x:number,y:number,id:string){
    const el=document.elementFromPoint(x,y);
    if(moreButton&&moreActions.includes(id)&&el?.closest("#desktop-more,#desktop-more-menu")){
      const rect=moreButton.getBoundingClientRect();
      return {zone:moreButton,key:"more" as const,before:undefined,left:rect.left,rect};
    }
    if(el===centerDrop){
      const key:Position=draft.edge==="top"?"bottomCenter":"topCenter";
      const rect=centerDrop.getBoundingClientRect();
      return {zone:centerDrop,key,before:undefined,left:rect.left,rect};
    }
    const zone=el?.closest<HTMLElement>("[data-layout-zone]"),key=zone?.dataset.layoutZone as ZoneId;
    if(!zone||!workspace.contains(zone)||!zones.includes(key))return;
    const rect=zone.getBoundingClientRect();
    const order=Array.from(zone.querySelectorAll<HTMLElement>("[data-layout-id]"))
      .filter(control=>control.dataset.layoutId!==id&&control.getClientRects().length);
    const before=order.find(control=>{
      const box=control.getBoundingClientRect();return x<box.left+box.width/2;
    });
    const line=before?.getBoundingClientRect().left??order.at(-1)?.getBoundingClientRect().right??rect.left+rect.width/2;
    return {zone,key,before:before?.dataset.layoutId,left:Math.min(rect.right-2,Math.max(rect.left+2,line)),rect};
  }
  function activateDrag(current:Drag,x:number,y:number){
    if(Math.hypot(x-current.x,y-current.y)<5)return false;
    try{dialog.setPointerCapture(current.pointer);}catch{stopDrag();return false;}
    current.active=true;
    const {target}=current;
    if(target.kind==="dialog")return true;
    hidePopup(moreMenu);
    dialog.setAttribute("data-dragging","");
    ghost.textContent=target.kind==="panel"?panelNames[target.panel]:items.get(target.id)!.label;
    document.body.append(ghost);
    if(organize.hidden&&target.kind==="item"&&target.id!=="settings"&&zoneOf(draft,target.id)&&!draft.hidden.includes(target.id)){
      dialog.append(hide);
    }
    return true;
  }
  function markToolDrop(id:string,x:number,y:number){
    hide.toggleAttribute("data-over",document.elementFromPoint(x,y)===hide);
    const destination=!organize.hidden&&organizer.hit(id,x,y);
    const over=destination?undefined:insertion(x,y,id);
    for(const el of workspace.querySelectorAll("[data-layout-over]"))if(el!==over?.zone)el.removeAttribute("data-layout-over");
    if(!over){marker.remove();return;}
    over.zone.setAttribute("data-layout-over","");
    if(over.zone===centerDrop||over.zone===moreButton){marker.remove();return;}
    const {rect}=over;
    if(over.zone.scrollWidth>over.zone.clientWidth)over.zone.scrollLeft+=x<rect.left+18?-10:x>rect.right-18?10:0;
    Object.assign(marker.style,{top:rect.top+3+"px",left:over.left-1+"px",height:rect.height-6+"px"});
    document.body.append(marker);
  }
  function move(e:PointerEvent){
    if(!drag||e.pointerId!==drag.pointer){
      if(e.target instanceof Element&&workspace.contains(e.target)&&!e.target.closest(".desktop-window-controls"))e.stopImmediatePropagation();
      return;
    }
    const {target}=drag,x=e.clientX,y=e.clientY;
    e.stopImmediatePropagation();
    if(!drag.active&&!activateDrag(drag,x,y))return;
    if(target.kind==="dialog"){
      shift(target.left+x-drag.x,target.top+y-drag.y);return;
    }
    ghost.style.left=Math.max(4,Math.min(innerWidth-ghost.offsetWidth-4,x+14))+"px";
    ghost.style.top=Math.max(4,Math.min(innerHeight-ghost.offsetHeight-4,y+14))+"px";
    if(target.kind==="panel"){
      const left=x<innerWidth/2;
      side.dataset.side=left?"left":"right";
      side.textContent=left?t("停靠到左侧","Dock left"):t("停靠到右侧","Dock right");
      document.body.append(side);return;
    }
    markToolDrop(target.id,x,y);
  }
  function pickTool(e:PointerEvent,id:string){
    if(e.target instanceof Node&&workspace.contains(e.target)){
      if(!organize.hidden&&["center","toolbox"].includes(zoneOf(draft,id)??""))organizer.select(id);
      else{selectItem(id);rows.get(id)?.pick.focus({preventScroll:true});}
    }
  }
  function up(e:PointerEvent){
    if(!drag||e.pointerId!==drag.pointer){
      if(e.target instanceof Element&&workspace.contains(e.target)&&!e.target.closest(".desktop-window-controls"))e.stopImmediatePropagation();
      return;
    }
    const {target,active}=drag,x=e.clientX,y=e.clientY;
    // The translucent palette accepts drops on its hide target only.
    // Hit-test before restoring its pointer events in narrow windows.
    const remove=active&&document.elementFromPoint(x,y)===hide;
    const drop=active&&target.kind==="item"&&!organize.hidden?organizer.hit(target.id,x,y):undefined;
    const hit=active&&target.kind==="item"&&!remove&&!drop?insertion(x,y,target.id):undefined;
    stopDrag();
    e.stopImmediatePropagation();
    if(target.kind==="dialog")return;
    if(target.kind==="panel"){
      if(active&&x>=0&&x<innerWidth&&y>=0&&y<innerHeight)setPanel(target.panel,x<innerWidth/2?"left":"right");
      show("layout");return;
    }
    if(!active)return pickTool(e,target.id);
    if(drop){organizer.commit(target.id,drop);return;}
    if(remove){
      selectItem(target.id);change(hideLayoutItem(draft,target.id));
    }else if(hit)assign(target.id,hit.key,hit.before);
    else return;
    rows.get(target.id)?.pick.focus({preventScroll:true});
  }
  function blockWorkspace(e:Event){
    const el=e.target;
    if(!(el instanceof Element)||!workspace.contains(el)||el.closest(".desktop-window-controls"))return;
    if(e.type==="click"&&moreButton?.contains(el)){
      show("tools");
      return;
    }
    e.stopImmediatePropagation();
    if(e.type==="wheel"){
      if(moreMenu?.contains(el))return;
      const zone=el.closest<HTMLElement>("[data-layout-zone]");
      if(zone&&zone.scrollWidth>zone.clientWidth)zone.scrollLeft+=(e as WheelEvent).deltaY||(e as WheelEvent).deltaX;
    }
    if(e.type==="click"&&(e as MouseEvent).detail===0){
      const id=el.closest<HTMLElement>("[data-layout-id]")?.dataset.layoutId;
      if(id)selectItem(id);
    }
    if(e.cancelable)e.preventDefault();
  }
  function dialogKey(e:KeyboardEvent,el:Element){
    if(e.key==="Escape"){
      e.preventDefault();
      if(drag)stopDrag();
      else if(moreMenu?.matches(openPopover)){hidePopup(moreMenu);moreButton?.focus({preventScroll:true});}
      else if(el===search&&search.value){search.value="";refreshRows();}
      else if(editing&&!library.hidden)editPreset();
      else if(!e.repeat)exit();
    }else if(e.key==="Tab"){
      const controls=Array.from(dialog.querySelectorAll<HTMLElement>("button:not(:disabled),input,select"))
        .filter(n=>n.tabIndex>=0&&n.getClientRects().length);
      if(!dialog.contains(el)||el===controls[e.shiftKey?0:controls.length-1]){
        e.preventDefault();controls[e.shiftKey?controls.length-1:0]?.focus();
      }
    }else return false;
    return true;
  }
  function toolKey(e:KeyboardEvent,el:Element){
    const tool=el.closest<HTMLElement>("[data-le-tool],[data-layout-id]");
    const id=tool?.dataset.leTool??tool?.dataset.layoutId;
    if(id||el===search){
      if(e.key==="ArrowDown"||e.key==="ArrowUp"){
        const choices=Array.from(rows.values()).filter(row=>!row.entry.hidden);
        if(!choices.length)return;
        e.preventDefault();
        const i=choices.findIndex(row=>row.pick===el),last=choices.length-1;
        const row=choices[e.key==="ArrowDown"?Math.min(last,i+1):i<0?last:Math.max(0,i-1)];
        selectItem(row.pick.dataset.leTool!);row.pick.focus();return;
      }
      if(!id)return;
      if(e.key==="Delete"||e.key==="Backspace"){
        e.preventDefault();selected=id;change(hideLayoutItem(draft,id));return;
      }
      if(["ArrowLeft","ArrowRight","Home","End"].includes(e.key)){
        e.preventDefault();selected=id;
        nudge(e.key==="Home"?-Infinity:e.key==="End"?Infinity:e.key==="ArrowLeft"?-1:1);return;
      }
      if(e.key==="Enter"||e.key===" "){
        e.preventDefault();selectItem(id);position.focus();return;
      }
    }
    if(workspace.contains(el))e.preventDefault();
  }
  function key(e:KeyboardEvent){
    const el=e.target;
    if(!(el instanceof Element)||el.closest(".desktop-window-controls"))return;
    if(!dialog.contains(el)&&!workspace.contains(el)&&el!==document.body)return;
    if(organize.contains(el)&&!e.ctrlKey&&!e.metaKey&&e.key!=="Escape"&&e.key!=="Tab")return;
    e.stopImmediatePropagation();
    if(e.isComposing||e.keyCode===229||e.getModifierState("AltGraph"))return;
    const field=el instanceof HTMLInputElement&&el.type!=="checkbox";
    const command=e.ctrlKey||e.metaKey;
    if(dialogKey(e,el))return;
    if(drag){e.preventDefault();return;}
    if(!field&&command&&!e.altKey&&/^[yz]$/i.test(e.key)){
      e.preventDefault();step(e.shiftKey||e.key.toLowerCase()==="y"?1:-1);return;
    }
    if(command||e.altKey||e.shiftKey)return;
    toolKey(e,el);
  }
  function dispose(){
    if(signal.aborted)return;
    stopDrag();life.abort();organizer.dispose();dialog.remove();workspace.removeAttribute("data-organizing");
    centerDrop.remove();
    centerBar.setAttribute("aria-label",barLabel);
    for(const el of workspace.querySelectorAll("[data-layout-selected]"))el.removeAttribute("data-layout-selected");
  }
  const capture={signal,capture:true};
  window.addEventListener("pointerdown",down,capture);
  window.addEventListener("pointermove",move,capture);
  window.addEventListener("pointerup",up,capture);
  // Chromium can treat a fast touch drop as a fling and consume the next tap.
  // Ordinary touch swipes in the catalogue still scroll the list.
  window.addEventListener("touchmove",e=>{
    if(drag?.active&&e.cancelable)e.preventDefault();
  },{...capture,passive:false});
  const interrupted=(e:PointerEvent)=>{if(e.pointerId===drag?.pointer)stopDrag();};
  window.addEventListener("pointercancel",interrupted,capture);
  dialog.addEventListener("lostpointercapture",e=>{if(e.target===dialog)interrupted(e);},{signal});
  window.addEventListener("blur",stopDrag,{signal});
  window.addEventListener("resize",()=>requestAnimationFrame(fit),{signal});
  window.addEventListener("keydown",key,capture);
  for(const event of ["click","dblclick","contextmenu","dragstart","wheel","mousedown","pointerenter","cut","paste","copy"]){
    window.addEventListener(event,blockWorkspace,{...capture,passive:false});
  }
  signal.addEventListener("abort",host.dockStyle.subscribe(refreshLayout),{once:true});
  document.body.append(dialog);refreshCenter();compact(false);show("organize");refresh();
  collapse.focus({preventScroll:true});
  return dispose;
}

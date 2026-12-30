import {memo,useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore,type KeyboardEvent} from "react";
import {createPortal} from "react-dom";
import {softwareUpdates} from "../desktop-software-update.ts";
import {SoftwareUpdate} from "./SoftwareUpdate.tsx";
import {tr} from "../i18n.ts";
import {isMacApp} from "../native-clipboard.ts";
import {recoverySettings,settingsFor,visibleSettings,type Setting,type SettingsPage,type SettingsSurface} from "../settings-catalog.ts";
import {BrandMark} from "./BrandMark.tsx";
import {Control,useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";
import {ModeSwitch,SettingsSection} from "./SettingsSection.tsx";

const SettingsProject=memo(function SettingsProject(){
  const ui=useWorkspace(),title=useView(ui.control("project-title")),status=useView(ui.control("status"));
  return <div className="settings-project" title={[title.caption,status.caption].join("\n")}>
    <HeaderGlyph name="document"/>
    <div>
      <Control as="strong" id="project-title" dir="auto">{tr("画板")}</Control>
      <Control as="span" id="status" role="status" aria-live="polite"/>
    </div>
  </div>;
});

function navigate(event:KeyboardEvent<HTMLElement>){
  const links=Array.from(event.currentTarget.querySelectorAll("button"));
  const at=links.indexOf(event.target as HTMLButtonElement);
  if(at<0||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey||event.nativeEvent.isComposing)return;
  const next=event.key==="Home"?0:event.key==="End"?links.length-1:
    event.key==="ArrowUp"||event.key==="ArrowLeft"?at-1:
    event.key==="ArrowDown"||event.key==="ArrowRight"?at+1:undefined;
  if(next===undefined)return;
  event.preventDefault();
  const target=links.at(next%links.length)!;
  target.focus();target.click();
}

function focusFirst(root:HTMLElement){
  const fields=root.querySelectorAll<HTMLElement>("input:checked:enabled,input:not([type=radio]):enabled,button:enabled,select:enabled,summary");
  const field=Array.from(fields).find(el=>el.getClientRects().length);
  field?.focus({preventScroll:true});
  (field??root).scrollIntoView({block:"nearest"});
}

type PanelProps={surface:SettingsSurface;showProject?:boolean;phone?:boolean};

export function SettingsPanel({surface,showProject=true,phone=false}:PanelProps){
  const ui=useWorkspace(),active=useView(ui.settingsPage),lite=useView(ui.mode)==="lite";
  const updates=useSyncExternalStore(softwareUpdates.subscribe,softwareUpdates.supported);
  const recovery=lite&&(surface==="windows"||surface==="native"&&isMacApp())&&active==="save";
  return <div className="settings-layout" data-surface={surface} data-recovery={recovery||undefined}>
    {active&&(!lite||recovery)&&<SettingsSession active={active} surface={surface} phone={phone} recovery={recovery} updates={updates}/>}
    {surface==="windows"&&updates&&createPortal(<SoftwareUpdate/>,document.getElementById("root")!)}
    {/* These live outputs also serve the workspace while the dialog is closed. */}
    {!phone&&showProject&&<SettingsProject/>}
  </div>;
}

// All temporary state lives for exactly one visit, including search, scroll offsets,
// disclosures and unsaved form input. Switching sections keeps the original fields.
function SettingsSession({active,surface,phone,recovery,updates}:PanelProps&{active:SettingsPage;recovery:boolean;updates:boolean}){
  const ui=useWorkspace(),apple=ui.shortcuts.read().apple;
  const fieldSurface=surface==="native"&&!apple?"web":surface;
  const all=settingsFor(surface==="native"&&isMacApp()?"mac":surface,updates);
  const pages=useMemo(()=>!recovery?all:surface==="native"?all.filter(page=>page.id==="save"):recoverySettings(all),[all,recovery,surface]);
  const selected=pages.find(page=>page.id===active)??pages[0];
  const search=useRef<HTMLInputElement>(null),body=useRef<HTMLDivElement>(null);
  const offsets=useRef(new Map<SettingsPage,number>()),reveal=useRef<Setting["id"]|undefined>(undefined);
  const loaded=useRef(new Set<"project"|"drafts">());
  const [value,setValue]=useState(""),query=value.trim(),canClear=!!value;
  const visible=useMemo(()=>visibleSettings(pages,selected.id,query),[pages,selected.id,query]);

  useEffect(()=>{
    if(!ui.refreshSettings)return;
    for(const key of ["project","drafts"] as const){
      const needed=key==="drafts"?visible.items.has(key):visible.pages.has(key);
      if(needed&&!loaded.current.has(key)){
        loaded.current.add(key);
        ui.refreshSettings(key);
      }
    }
  },[ui,visible]);

  function show(page:SettingsPage,target?:Setting["id"]){
    reveal.current=target;
    setValue("");
    ui.settingsPage.set(page);
  }
  function clear(){
    setValue("");
    search.current?.focus({preventScroll:true});
  }
  function close(){body.current?.closest("dialog")?.close();}
  useLayoutEffect(()=>{
    const scroll=body.current!;
    scroll.scrollTop=query?0:offsets.current.get(selected.id)??0;
    if(!reveal.current)return;
    const field=scroll.querySelector<HTMLElement>(`[data-setting="${reveal.current}"]`);
    reveal.current=undefined;
    if(field){
      field.scrollIntoView({block:"center"});
      focusFirst(field);
    }
  },[selected.id,query]);
  useLayoutEffect(()=>{
    const host=body.current!.closest("dialog")!;
    const reset=()=>{if(!host.open)ui.settingsPage.set(undefined);};
    host.addEventListener("close",reset);
    return ()=>host.removeEventListener("close",reset);
  },[ui]);
  useLayoutEffect(()=>{
    if(recovery)return;
    const host=body.current!.closest("dialog")!;
    const keyDown=(event:globalThis.KeyboardEvent)=>{
      if(event.isComposing||event.keyCode===229||event.defaultPrevented)return;
      if((event.ctrlKey||event.metaKey)&&!event.altKey&&event.key.toLowerCase()==="f"){
        event.preventDefault();search.current?.select();
      }else if(event.key==="Escape"&&canClear){
        event.preventDefault();clear();
      }else if(event.target===search.current&&(event.key==="ArrowDown"||event.key==="Enter")){
        event.preventDefault();
        const first=body.current!.querySelector<HTMLElement>(".settings-field:not([hidden])");
        if(first)focusFirst(first);
      }
    };
    const cancel=(event:Event)=>{if(canClear){event.preventDefault();clear();}};
    host.addEventListener("keydown",keyDown,true);
    host.addEventListener("cancel",cancel,true);
    return ()=>{
      host.removeEventListener("keydown",keyDown,true);
      host.removeEventListener("cancel",cancel,true);
    };
  },[canClear,recovery]);

  return <>
    <h2 id={phone?"phone-settings-title":"desktop-settings-title"} className="settings-title">
      {!phone&&<BrandMark/>}{recovery?selected.title:tr("设置")}
    </h2>
    {!phone&&<div className="settings-close">
      <button type="button" className="icon-button" aria-label={tr("关闭设置")} onClick={close}><HeaderGlyph name="close"/></button>
    </div>}
    {!recovery&&<>
      <div className="settings-search">
        <HeaderGlyph name="search"/>
        <input ref={search} type="search" aria-label={tr("搜索设置")} aria-keyshortcuts="Control+f Meta+f" placeholder={tr("搜索设置")}
          value={value} autoComplete="off" spellCheck={false} onChange={event=>setValue(event.currentTarget.value)}/>
        {canClear?<button type="button" className="icon-button" aria-label={tr("清空搜索")} onClick={clear}><HeaderGlyph name="close"/></button>:
          <kbd aria-hidden="true">{apple?"⌘ F":"Ctrl F"}</kbd>}
      </div>
      <ModeSwitch close={close}/>
    </>}
    {!recovery&&<nav className="settings-nav" aria-label={tr("设置分类")} onKeyDown={navigate}>
      {pages.map(page=><button type="button" key={page.id} data-settings-page={page.id} aria-label={page.title} title={page.title}
        aria-current={!query&&page===selected?"page":undefined} onClick={()=>show(page.id)}>
        <HeaderGlyph name={page.icon}/><span>{page.title}<small>{page.summary}</small></span>
        <span className="settings-short">{page.short}</span>
        {query&&visible.pages.has(page.id)&&<span className="settings-count">{visible.matches.get(page.id)?.length}</span>}
      </button>)}
    </nav>}
    <div className="settings-content" ref={body} onScroll={event=>{
      if(!query)offsets.current.set(selected.id,event.currentTarget.scrollTop);
    }}>
      {query&&<div className="settings-heading" role="status">{tr("搜索结果 ")}<span>{visible.items.size}</span></div>}
      {!visible.items.size&&<div className="settings-empty">
        <HeaderGlyph name="search"/><strong>{tr("没有找到匹配的设置")}</strong>
        <button type="button" className="button" onClick={clear}>{tr("返回「")}{selected.title}{tr("」")}</button>
      </div>}
      {pages.map(page=><section key={page.id} aria-label={page.title} className="settings-page" hidden={!visible.pages.has(page.id)}>
        {page.groups.map(group=><SettingsSection key={group.items[0].id} group={group} surface={fieldSurface}
          items={visible.items} origin={query?page.title:undefined} onReveal={id=>show(page.id,id)}/>)}
        {page.id==="creation"&&<Control id="creation-status" className="settings-message" role="status" hidden/>}
        {page.id==="project"&&<Control id="file-display-error" className="settings-message" role="status" hidden/>}
      </section>)}
    </div>
    {!phone&&<Control id="desktop-settings-status" className="settings-message" role="status" hidden/>}
  </>;
}

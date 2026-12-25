import {tr} from "../i18n.ts";
import {memo,useEffect,useLayoutEffect,useMemo,useRef,useState,type KeyboardEvent} from "react";
import {recoverySettings,settingsFor,visibleSettings,type SettingsPage,type SettingsSurface} from "../settings-catalog.ts";
import {BrandMark} from "./BrandMark.tsx";
import {Control,useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";
import {SettingsField} from "./SettingsFields.tsx";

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

function SettingsFooter({native,lite}:{native:boolean;lite:boolean}){
  const ui=useWorkspace();
  return <div className="settings-footer">
    {!lite&&<button type="button" id="switch-workspace-mode" className="settings-mode" onClick={event=>{
      const host=event.currentTarget.closest("dialog,details");
      if(host instanceof HTMLDialogElement)host.close();
      if(host instanceof HTMLDetailsElement)host.open=false;
      ui.dispatch("switch-workspace-mode","click",event.nativeEvent);
    }}><HeaderGlyph name="layers"/>{tr("切换到轻量模式")}</button>}
    {native&&<SettingsProject key="project"/>}
  </div>;
}

export function SettingsPanel({surface,showProject=true}:{surface:SettingsSurface;showProject?:boolean}){
  const native=surface==="windows"||surface==="native"||surface==="offline",web=surface==="web";
  const ui=useWorkspace(),active=useView(ui.settingsPage);
  // An embedded desktop dialog can run on Windows or Linux as well as macOS.
  const fieldSurface=surface==="native"&&!ui.shortcuts.read().apple?"web":surface;
  const lite=useView(ui.mode)==="lite";
  const draftsOnly=lite&&surface==="windows"&&active==="save";
  const ready=draftsOnly||!lite&&(active!==undefined||surface==="android");
  const deferred=(surface==="windows"||surface==="offline")&&!ready;
  const loaded=useRef(new Set<string>());
  const search=useRef<HTMLInputElement>(null),body=useRef<HTMLDivElement>(null);
  const [value,setValue]=useState(""),query=value.trim();
  const all=deferred?undefined:settingsFor(surface);
  const pages=useMemo(()=>!all?[]:draftsOnly?recoverySettings(all):all,[all,draftsOnly]);
  const titleId=web?"view-settings-title":native?"desktop-settings-title":"phone-settings-title";
  const selected=pages.find(page=>page.id===active)??pages[0];
  const visible=useMemo(()=>visibleSettings(pages,ready?selected.id:undefined,query),[pages,selected,ready,query]);

  useEffect(()=>{
    if(!ui.refreshSettings)return;
    for(const key of ["project","drafts"] as const){
      if(loaded.current.has(key))continue;
      const needed=key==="drafts"?visible.items.has(key):visible.pages.has(key);
      if(needed){loaded.current.add(key);ui.refreshSettings(key);}
    }
  },[ui,visible]);

  function show(page:SettingsPage){
    setValue("");
    ui.settingsPage.set(page);
  }
  function clear(){
    setValue("");
    search.current?.focus({preventScroll:true});
  }
  useLayoutEffect(()=>{
    if(ready)body.current!.scrollTop=0;
  },[active,query,ready]);
  useLayoutEffect(()=>{
    if(deferred){loaded.current.clear();setValue("");return;}
    const host=search.current!.closest<HTMLElement>(web?"details":"dialog")!;
    const focusSearch=(event:globalThis.KeyboardEvent)=>{
      if(!host.hasAttribute("open")||event.isComposing||event.keyCode===229||event.defaultPrevented)return;
      if((event.ctrlKey||event.metaKey)&&!event.altKey&&event.key.toLowerCase()==="f"){
        event.preventDefault();search.current?.select();
      }
    };
    const sync=()=>{
      if(host.hasAttribute("open")){
        if(web&&!ui.settingsPage.read())ui.settingsPage.set("appearance");
        return;
      }
      loaded.current.clear();
      setValue("");
      ui.settingsPage.set("appearance");
      body.current!.scrollTop=0;
      body.current!.querySelectorAll("details[open]").forEach(el=>el.removeAttribute("open"));
    };
    const event=web?"toggle":"close";
    host.addEventListener(event,sync);
    host.addEventListener("keydown",focusSearch,true);
    return ()=>{
      host.removeEventListener(event,sync);
      host.removeEventListener("keydown",focusSearch,true);
    };
  },[web,ui,deferred]);
  useLayoutEffect(()=>{
    if(deferred||!value||web)return;
    const dialog=search.current!.closest("dialog")!;
    const cancel=(event:Event)=>{event.preventDefault();clear();};
    dialog.addEventListener("cancel",cancel,true);
    return ()=>dialog.removeEventListener("cancel",cancel,true);
  },[!!value,web,deferred]);

  function keyDown(event:KeyboardEvent){
    if(event.nativeEvent.isComposing||event.keyCode===229||event.defaultPrevented)return;
    if(event.key==="Escape"&&value){
      event.preventDefault();clear();
    }else if(event.target===search.current&&(event.key==="ArrowDown"||event.key==="Enter")){
      event.preventDefault();
      const fields=body.current!.querySelectorAll<HTMLElement>("input:checked:enabled,input:not([type=radio]):enabled,button:enabled,select:enabled,summary");
      Array.from(fields).find(el=>el.getClientRects().length)?.focus();
    }
  }
  function navigate(event:KeyboardEvent<HTMLElement>){
    const links=Array.from(event.currentTarget.querySelectorAll("button"));
    const at=links.indexOf(event.target as HTMLButtonElement);
    if(at<0||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey)return;
    const next=event.key==="Home"?0:event.key==="End"?links.length-1:
      event.key==="ArrowUp"||event.key==="ArrowLeft"?at-1:
      event.key==="ArrowDown"||event.key==="ArrowRight"?at+1:undefined;
    if(next===undefined)return;
    event.preventDefault();
    const target=links.at(next%links.length)!;
    target.focus();target.click();
  }

  // The workspace exposes these live outputs before the first settings visit.
  if(deferred)return <div className="settings-layout" data-surface={surface}><SettingsFooter key="footer" native={native&&showProject} lite={lite}/></div>;
  return <div className="settings-layout" data-surface={surface} data-recovery={draftsOnly||undefined} onKeyDownCapture={keyDown}>
    <h2 id={titleId} className="settings-title">{native&&<BrandMark/>}{web?tr("视图设置"):tr("设置")}</h2>
    {native&&<div className="settings-close">
      <button type="button" className="icon-button" aria-label={tr("关闭设置")}
        onClick={event=>event.currentTarget.closest("dialog")?.close()}><HeaderGlyph name="close"/></button>
    </div>}
    {web&&<Control as="button" id="view-settings-close" className="icon-button settings-close" type="button" aria-label={tr("关闭视图设置")}><HeaderGlyph name="close"/></Control>}
    <div className="settings-search" hidden={draftsOnly}>
      <HeaderGlyph name="search"/>
      <input ref={search} type="search" aria-label={tr("搜索设置")} aria-keyshortcuts="Control+f Meta+f" placeholder={tr("搜索设置")}
        value={value} autoComplete="off" spellCheck={false} onChange={event=>setValue(event.currentTarget.value)}/>
      {value?<button type="button" className="icon-button" aria-label={tr("清空搜索")} onClick={clear}><HeaderGlyph name="close"/></button>:
        (surface==="windows"||surface==="offline")&&<kbd aria-hidden="true">Ctrl F</kbd>}
    </div>
    <nav className="settings-nav" aria-label={tr("设置分类")} onKeyDown={navigate}>
      {pages.map(page=><button type="button" key={page.id} data-settings-page={page.id}
        aria-current={!query&&page===selected?"page":undefined}
        onClick={()=>show(page.id)}>
        <HeaderGlyph name={page.icon}/><span>{page.title}</span>
      </button>)}
    </nav>
    <SettingsFooter key="footer" native={native&&showProject} lite={lite}/>
    <div className="settings-heading" role="status">
      {query?<>{tr("搜索结果 ")}<span>{visible.items.size}{tr(" 项")}</span></>:selected.title}
    </div>
    <div className="settings-content" ref={body}>
      {ready&&!visible.items.size&&<div className="settings-empty">
        <HeaderGlyph name="search"/><strong>{tr("没有找到匹配的设置")}</strong>
        <button type="button" className="button" onClick={clear}>{tr("返回「")}{selected.title}{tr("」")}</button>
      </div>}
      {ready&&pages.map(page=><section key={page.id} aria-label={page.title} className="settings-page"
        hidden={!visible.pages.has(page.id)}>
        {page.groups.map(group=><div className="settings-group" key={group.items[0]?.id} hidden={!visible.groups.has(group)}>
          <h3>{query&&<span>{page.title}<HeaderGlyph name="chevron"/></span>}{group.title}</h3>
          <div className="settings-fields">
            {group.items.map(item=><SettingsField key={item.id} visible={visible.items.has(item.id)} item={item} surface={fieldSurface}/>)}
          </div>
        </div>)}
        {page.id==="creation"&&<Control id="creation-status" className="settings-message" role="status" hidden/>}
        {page.id==="project"&&<Control id="file-display-error" className="settings-message" role="status" hidden/>}
      </section>)}
    </div>
    {native&&<Control id="desktop-settings-status" className="settings-message" role="status" hidden/>}
  </div>;
}

import {useLayoutEffect,useMemo,useRef,useState,type KeyboardEvent} from "react";
import {matchesSetting,settingsFor,type SettingsPage,type SettingsSurface} from "../settings-catalog.ts";
import {BrandMark} from "./BrandMark.tsx";
import {Control,useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";
import {SettingsField} from "./SettingsFields.tsx";

function SettingsProject(){
  const ui=useWorkspace(),title=useView(ui.control("project-title")),status=useView(ui.control("status"));
  return <div className="settings-project" title={[title.caption,status.caption].join("\n")}>
    <HeaderGlyph name="document"/>
    <div>
      <Control as="strong" id="project-title" dir="auto">画板</Control>
      <Control as="span" id="status" role="status" aria-live="polite"/>
    </div>
  </div>;
}

export function SettingsPanel({surface}:{surface:SettingsSurface}){
  const native=surface==="windows"||surface==="native",web=surface==="web";
  const ui=useWorkspace(),active=useView(ui.settingsPage);
  const pages=useMemo(()=>settingsFor(surface),[surface]);
  const search=useRef<HTMLInputElement>(null),body=useRef<HTMLDivElement>(null);
  const [value,setValue]=useState(""),query=value.trim();
  const titleId=web?"view-settings-title":native?"desktop-settings-title":"phone-settings-title";
  const selected=pages.find(page=>page.id===active)??pages[0];
  const visible=new Set<string>();
  for(const page of pages){
    if(!query&&page!==selected)continue;
    for(const group of page.groups)for(const item of group.items){
      if(!query||matchesSetting(query,page.title,group.title,item))visible.add(item.id);
    }
  }

  function show(page:SettingsPage){
    setValue("");
    ui.settingsPage.set(page);
  }
  function clear(){
    setValue("");
    search.current?.focus({preventScroll:true});
  }
  useLayoutEffect(()=>{
    body.current!.scrollTop=0;
  },[active,query]);
  useLayoutEffect(()=>{
    const host=search.current!.closest(web?"details":"dialog")!;
    const reset=()=>{
      if(host.hasAttribute("open"))return;
      setValue("");
      ui.settingsPage.set("canvas");
      body.current!.scrollTop=0;
      body.current!.querySelectorAll("details[open]").forEach(el=>el.removeAttribute("open"));
    };
    const event=web?"toggle":"close";
    host.addEventListener(event,reset);
    return ()=>host.removeEventListener(event,reset);
  },[web,ui]);
  useLayoutEffect(()=>{
    if(!value||web)return;
    const dialog=search.current!.closest("dialog")!;
    const cancel=(event:Event)=>{event.preventDefault();clear();};
    dialog.addEventListener("cancel",cancel,true);
    return ()=>dialog.removeEventListener("cancel",cancel,true);
  },[!!value,web]);

  function keyDown(event:KeyboardEvent){
    if(event.nativeEvent.isComposing||event.keyCode===229||event.defaultPrevented)return;
    if((event.ctrlKey||event.metaKey)&&!event.altKey&&event.key.toLowerCase()==="f"){
      event.preventDefault();search.current?.select();
    }else if(event.key==="Escape"&&value){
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

  return <div className="settings-layout" data-surface={surface} onKeyDownCapture={keyDown}>
    <h2 id={titleId} className="settings-title">{native&&<BrandMark/>}{web?"视图设置":"设置"}</h2>
    {native&&<form className="settings-close" method="dialog">
      <button className="icon-button" aria-label="关闭设置"><HeaderGlyph name="close"/></button>
    </form>}
    {web&&<Control as="button" id="view-settings-close" className="icon-button settings-close" type="button" aria-label="关闭视图设置"><HeaderGlyph name="close"/></Control>}
    <div className="settings-search">
      <HeaderGlyph name="search"/>
      <input ref={search} type="search" aria-label="搜索设置" aria-keyshortcuts="Control+f Meta+f" placeholder="搜索设置"
        value={value} autoComplete="off" spellCheck={false} onChange={event=>setValue(event.currentTarget.value)}/>
      {value?<button type="button" className="icon-button" aria-label="清空搜索" onClick={clear}><HeaderGlyph name="close"/></button>:
        surface==="windows"&&<kbd aria-hidden="true">Ctrl F</kbd>}
    </div>
    <nav className="settings-nav" aria-label="设置分类" onKeyDown={navigate}>
      {pages.map(page=><button type="button" key={page.id} data-settings-page={page.id}
        aria-current={!query&&page===selected?"page":undefined}
        onClick={()=>show(page.id)}>
        <HeaderGlyph name={page.icon}/><span>{page.title.slice(0,2)}<span>{page.title.slice(2)}</span></span>
      </button>)}
    </nav>
    {native&&<SettingsProject/>}
    <div className="settings-heading" role="status">
      {query?<>搜索结果 <span>{visible.size} 项</span></>:selected.title}
    </div>
    <div className="settings-content" ref={body}>
      {!visible.size&&<div className="settings-empty">
        <HeaderGlyph name="search"/><strong>没有找到匹配的设置</strong>
        <button type="button" className="button" onClick={clear}>返回「{selected.title}」</button>
      </div>}
      {/* Keep control identities stable across searches, including unsaved name input and native radio groups. */}
      {pages.map(page=><section key={page.id} aria-label={page.title} className="settings-page"
        hidden={!page.groups.some(group=>group.items.some(item=>visible.has(item.id)))}>
        {page.groups.map(group=><div className="settings-group" key={group.title} hidden={!group.items.some(item=>visible.has(item.id))}>
          <h3>{query&&<span>{page.title}<HeaderGlyph name="chevron"/></span>}{group.title}</h3>
          <div className="settings-fields">
            {group.items.map(item=><div className="settings-field" data-setting={item.id} hidden={!visible.has(item.id)} key={item.id}>
              <SettingsField item={item} surface={surface}/>
            </div>)}
          </div>
        </div>)}
        {page.id==="creation"&&<Control id={surface==="phone"?"phone-creation-status":"creation-status"} className="settings-message" role="status" hidden/>}
        {page.id==="project"&&<Control id="file-display-error" className="settings-message" role="status" hidden/>}
      </section>)}
    </div>
    {native&&<Control id="desktop-settings-status" className="settings-message" role="status" hidden/>}
  </div>;
}

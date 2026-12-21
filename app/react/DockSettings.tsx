import {useLayoutEffect,useRef,useState} from "react";
import {
  applyDockPreset,creationSections,dockGroups,dockPresets,dockTools,saveDockPreferences,setDockVisible,
  type DockKey,type DockPreferences,
} from "../dock-preferences.ts";
import {useShortcut,useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";

function currentPreset(hidden:DockPreferences){
  return dockPresets.find(preset=>dockTools.every(({id})=>preset.tools.includes(id)===!hidden.includes(id)));
}

export function DockEntry({label}:{label:string}){
  const ui=useWorkspace(),hidden=useView(ui.dockPreferences);
  return <button type="button" className="settings-row dock-entry" aria-haspopup="dialog" aria-label={label}
    onClick={event=>{
      const menu=event.currentTarget.closest<HTMLDetailsElement>("#diagnostics");
      if(menu){menu.open=false;menu.querySelector("summary")?.focus({preventScroll:true});}
      ui.dockDialog.set(true);
    }}>
    {label}<span>{currentPreset(hidden)?.label??"自定义"}<HeaderGlyph name="chevron"/></span>
  </button>;
}

type PresetId=typeof dockPresets[number]["id"];
function PresetArt({id}:{id:PresetId}){
  return <svg className="dock-art" aria-hidden="true" viewBox="0 0 56 48">
    {id==="all"&&<g transform="rotate(-10 28 24)"><rect x="9" y="7" width="17" height="17" rx="5" fill="#ff853b"/><circle cx="37" cy="15" r="8" fill="#86b4fe"/><path d="M16 27L25 41H7Z" fill="#61cab6"/><rect x="29" y="27" width="16" height="14" rx="4" fill="#ffcd65"/></g>}
    {id==="notes"&&<><rect x="19" y="7" width="28" height="35" rx="4" fill="#e59140" transform="rotate(10 33 24)"/><g transform="rotate(-10 24 23)"><path d="M12 4h25v25L27 39H9V7Z" fill="#ffdd80"/><path d="M27 39V29H37" fill="#fff2d2"/><path d="M15 14H31M15 20H26" stroke="#a16212" strokeWidth="2.4" strokeLinecap="round"/></g></>}
    {id==="flow"&&<><path d="M12 24H20C29 24 23 10 35 10M20 24C29 24 23 37 35 37" fill="none" stroke="#608cdd" strokeWidth="3"/><circle cx="11" cy="24" r="8" fill="#5794ff"/><rect x="31" y="4" width="21" height="12" rx="4" fill="#8cc2ff"/><rect x="31" y="31" width="17" height="12" rx="4" fill="#8187ef"/></>}
    {id==="draw"&&<><path d="M5 37Q7 24 19 32T43 38" stroke="#54be99" strokeWidth="3" fill="none" strokeLinecap="round"/><g transform="rotate(39 30 24)"><rect x="24" y="0" rx="4" width="12" height="31" fill="#65d4b7"/><path d="M24 30H36L30 41Z" fill="#ffcd88"/><path d="M24 7H36" stroke="#e3fff8" strokeWidth="3"/><path d="M27 36L30 41L33 36Z" fill="#2c705d"/></g></>}
  </svg>;
}

function PreviewTool({id,label,icon}:{id:string;label:string;icon:string}){
  const shortcut=useShortcut(id==="undo"||id==="redo"?id:"tool-"+id);
  return <span data-tool={id} title={label}>
    <HeaderGlyph name={icon}/><span>{label}</span>
    {shortcut&&shortcut.keycap.length<=2&&<kbd>{shortcut.keycap}</kbd>}
  </span>;
}

function DockPreview({hidden}:{hidden:DockPreferences}){
  const ui=useWorkspace(),platform=ui.shortcuts.read().platform,android=platform==="android";
  const navigation=useView(ui.control("show-android-navigation"))["aria-checked"];
  const showNav=!android||navigation;
  const sections=creationSections.map(section=>section.filter(tool=>!hidden.includes(tool.id))).filter(section=>section.length);
  return <div className="dock-preview" aria-hidden="true"
    data-icons-only={hidden.includes("labels")||undefined} data-no-keys={android||hidden.includes("keys")||undefined}>
    <div className="dock-sample">
      {showNav&&<div>
        <PreviewTool id="select" label="选择" icon="pointer"/>
        {(android||!hidden.includes("hand"))&&<PreviewTool id="hand" label="平移" icon="hand"/>}
      </div>}
      {sections.map(section=><div key={section[0].id}>
        {section.map(tool=><PreviewTool key={tool.id} {...tool}/>)}
      </div>)}
      {!hidden.includes("element-notes")&&<PreviewTool id="element-notes" label="备注" icon="note"/>}
      {platform!=="desktop"&&!hidden.includes("history")&&<div>
        <PreviewTool id="undo" label="撤销" icon="undo"/><PreviewTool id="redo" label="重做" icon="redo"/>
      </div>}
      {(!android||!sections.length)&&<div><PreviewTool id="customize" label="自定义" icon="sliders"/></div>}
    </div>
  </div>;
}

export function DockDialog(){
  return useView(useWorkspace().dockDialog)?<DockEditor/>:null;
}

function DockEditor(){
  const ui=useWorkspace(),dialog=useRef<HTMLDialogElement>(null);
  const platform=ui.shortcuts.read().platform,android=platform==="android";
  const saved=useView(ui.dockPreferences);
  const [draft,setDraft]=useState<DockPreferences>();
  const [failed,setFailed]=useState(false);
  const hidden=draft??saved,selected=currentPreset(hidden);
  const count=dockTools.filter(tool=>!hidden.includes(tool.id)).length;
  useLayoutEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    return ()=>el.close();
  },[]);
  function apply(){
    if(!failed&&!saveDockPreferences(hidden)){setFailed(true);return;}
    ui.dockPreferences.set(hidden);
    dialog.current?.close();
  }
  function option(id:DockKey,label:string,icon:string){
    const visible=!hidden.includes(id);
    return <button key={id} type="button" className="view-snap" role="switch" aria-checked={visible}
      data-option={id} onClick={()=>setDraft(setDockVisible(hidden,[id],!visible))}>
      <HeaderGlyph name={icon}/><span>{label}
        {id==="table"&&<small>含甘特图、日历</small>}
        {android&&id==="element-notes"&&<small>仅平板底栏</small>}
      </span>
      <span className="view-switch" aria-hidden="true"/>
    </button>;
  }
  return <dialog id="dock-settings" className="workspace-dialog workspace-overlay" ref={dialog}
    aria-labelledby="dock-title" onClose={()=>ui.dockDialog.set(false)} onKeyDown={e=>e.stopPropagation()}>
    <header>
      <div><h2 id="dock-title">自定义底部工具栏</h2>
        <p>{android?"同时设置手机「添加」菜单和平板底栏。":"选择常用工具。隐藏按钮不会更改快捷键或画板内容。"}</p>
      </div>
      <button type="button" className="icon-button" aria-label="关闭工具栏设置" onClick={()=>dialog.current?.close()}>
        <HeaderGlyph name="close"/>
      </button>
    </header>
    <div className="dock-body">
      <DockPreview hidden={hidden}/>
      <div className="dock-heading">
        <h3 id="dock-presets-label">工具方案</h3>
        <span role="status">{!selected&&"自定义 · "}已选 {count} / {dockTools.length} 项</span>
      </div>
      <div className="dock-presets" role="group" aria-labelledby="dock-presets-label">
        {dockPresets.map(preset=><button key={preset.id} type="button" data-preset={preset.id}
          aria-pressed={selected===preset} onClick={()=>setDraft(applyDockPreset(hidden,preset.tools))}>
          <PresetArt id={preset.id}/>{preset.label}
          {selected===preset&&<HeaderGlyph name="check"/>}
        </button>)}
      </div>
      <div className="dock-columns">
        {dockGroups.map(group=>{
          const all=group.tools.every(id=>!hidden.includes(id)),action=all?"全关":"全开";
          return <section key={group.label} aria-label={group.label}>
            <div className="dock-heading">
              <h3>{group.label}</h3>
              <button type="button" className="flat" aria-label={group.label+action}
                onClick={()=>setDraft(setDockVisible(hidden,group.tools,!all))}>{action}</button>
            </div>
            {group.tools.map(id=>{
              const tool=dockTools.find(tool=>tool.id===id)!;
              return option(id,tool.label,tool.icon);
            })}
          </section>;
        })}
      </div>
      <div className="dock-options" role="group" aria-label="底栏显示">
        {!android&&option("hand","平移","hand")}
        {platform!=="desktop"&&option("history","撤销与重做","undo")}
        {option("labels","工具名称","text")}
        {!android&&option("keys","快捷键提示","keyboard")}
      </div>
    </div>
    {failed&&<div role="alert">无法保存到本机。可选择仅在当前窗口应用。</div>}
    <footer>
      <button type="button" className="flat" onClick={()=>setDraft([])}><HeaderGlyph name="history"/>恢复默认</button>
      <button type="button" className="button" onClick={()=>dialog.current?.close()}>取消</button>
      <button type="button" className="button primary" onClick={apply}>{failed?"仅本次应用":"应用"}</button>
    </footer>
  </dialog>;
}

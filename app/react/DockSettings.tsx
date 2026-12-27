import {classicOverride,dockDisplay} from "../dock-style.ts";
import {tr} from "../i18n.ts";
import {useLayoutEffect,useRef,useState,type KeyboardEvent} from "react";
import {
  applyDockPreset,defaultDockLayout,sameDockLayout,dockGroups,dockPresets,dockTools,saveDockPreferences,setDockVisible,
  type DockKey,type DockPreferences,type DockSettings,type SavedDockLayout,
} from "../dock-preferences.ts";
import {DockPreview} from "./DockPreview.tsx";
import {DockLayouts,LayoutForm} from "./DockLayouts.tsx";
import {useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";

function currentPreset(hidden:DockPreferences){
  return dockPresets.find(preset=>dockTools.every(({id})=>preset.tools.includes(id)===!hidden.includes(id)));
}

export function DockEntry({label}:{label:string}){
  const ui=useWorkspace(),settings=useView(ui.dockPreferences);
  if(ui.desktop)return <button type="button" className="settings-row dock-entry" id="customize-interface"
    onClick={()=>ui.customizeInterface()}><HeaderGlyph name="sliders"/>{label}<span><HeaderGlyph name="chevron"/></span></button>;
  const name=settings.layouts.find(layout=>sameDockLayout(layout,settings))?.name??
    (!settings.order.length&&!settings.toolbox&&currentPreset(settings.hidden)?.label||tr("自定义"));
  return <button type="button" className="settings-row dock-entry" aria-haspopup="dialog" aria-label={label}
    onClick={event=>{
      const menu=event.currentTarget.closest<HTMLDetailsElement>("#diagnostics");
      if(menu){menu.open=false;menu.querySelector("summary")?.focus({preventScroll:true});}
      ui.dockDialog.set(true);
    }}>
      <HeaderGlyph name="sliders"/>{label}<span><b>{name}</b><HeaderGlyph name="chevron"/></span>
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

export function DockDialog(){
  return useView(useWorkspace().dockDialog)?<DockEditor/>:null;
}

function DockEditor(){
  const ui=useWorkspace(),dialog=useRef<HTMLDialogElement>(null);
  const platform=ui.shortcuts.read().platform,android=platform==="android";
  const saved=useView(ui.dockPreferences),style=useView(ui.dockStyle);
  const [history,setHistory]=useState<{steps:DockSettings[];at:number}>();
  const {steps,at}=history??{steps:[saved],at:0};
  const draft=steps[at],{hidden,layouts}=draft,selected=draft.toolbox?undefined:currentPreset(hidden);
  const [personal,setPersonal]=useState(false);
  const [tab,setTab]=useState<"organize"|"display"|"layouts">("organize");
  const [editor,setEditor]=useState<SavedDockLayout|null>();
  const editing=editor!==undefined;
  const [failed,setFailed]=useState(false);
  const conflict=steps[0]!==saved;
  useLayoutEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    return ()=>el.close();
  },[]);
  function apply(){
    if(!failed&&!saveDockPreferences(draft)){setFailed(true);return;}
    ui.dockPreferences.set(draft);
    dialog.current?.close();
  }
  function change(update:Partial<DockSettings>){
    const next={...draft,...update};
    if(next.layouts===layouts&&sameDockLayout(draft,next))return;
    setHistory({steps:[...steps.slice(0,at+1),next],at:at+1});
  }
  function step(delta:number){
    if(steps[at+delta])setHistory({steps,at:at+delta});
  }
  function key(e:KeyboardEvent){
    e.stopPropagation();
    if(editing||e.nativeEvent.isComposing||e.keyCode===229||!(e.ctrlKey||e.metaKey)||e.altKey)return;
    const key=e.key.toLowerCase();
    if(key==="z"||key==="y"){
      e.preventDefault();
      step(key==="y"||e.shiftKey?1:-1);
    }
  }
  function openEditor(original:SavedDockLayout|null){
    // Keep the snapshot stable while the name field has focus, even if a peer window applies changes.
    setHistory({steps,at});
    setEditor(original);
  }
  function finish(next?:readonly SavedDockLayout[]){
    if(next){
      change({layouts:next});
      setPersonal(true);
    }
    setEditor(undefined);
    requestAnimationFrame(()=>dialog.current?.querySelector<HTMLButtonElement>(next||personal?"[data-library=personal]":"[data-save-layout]")?.focus());
  }
  const display=dockDisplay(draft,style);
  function option(id:DockKey,label:string,icon:string){
    const visible=id==="labels"||id==="keys"?display[id]:
      !hidden.includes(id)&&(id!=="history"||!hidden.includes("undo")||!hidden.includes("redo"));
    function toggle(){
      if(style==="classic"&&(id==="labels"||id==="keys"))change({classic:classicOverride({...display,[id]:!visible})});
      else change({hidden:setDockVisible(hidden,id==="history"&&!visible?["history","undo","redo"]:[id],!visible)});
    }
    return <button key={id} type="button" className="view-snap" role="switch" aria-checked={visible}
      data-option={id} onClick={toggle}>
      <HeaderGlyph name={icon}/><span>{label}
        {android&&id==="element-notes"&&<small>{tr("仅平板底栏")}</small>}
      </span>
      <span className="view-switch" aria-hidden="true"/>
    </button>;
  }
  return <dialog id="dock-settings" className="workspace-dialog workspace-overlay" ref={dialog}
    aria-labelledby="dock-title" onClose={()=>ui.dockDialog.set(false)} onKeyDown={key}
    onCancel={e=>{if(editing){e.preventDefault();finish();}}}>
    <header>
      <h2 id="dock-title">{tr("自定义底部工具栏")}</h2>
      <div className="dock-edit-history">
        <button type="button" className="icon-button" aria-label={tr("撤销调整")} title={tr("撤销调整")} disabled={editing||!at} onClick={()=>step(-1)}><HeaderGlyph name="undo"/></button>
        <button type="button" className="icon-button" aria-label={tr("重做调整")} title={tr("重做调整")} disabled={editing||at===steps.length-1} onClick={()=>step(1)}><HeaderGlyph name="redo"/></button>
        <button type="button" className="icon-button" aria-label={tr("关闭工具栏设置")} onClick={()=>dialog.current?.close()}><HeaderGlyph name="close"/></button>
      </div>
    </header>
    <nav inert={editing}>
      <button type="button" data-dock-tab="organize" aria-pressed={tab==="organize"} onClick={()=>setTab("organize")}>{tr("工具栏")}</button>
      <button type="button" data-dock-tab="display" aria-pressed={tab==="display"} onClick={()=>setTab("display")}>{tr("显示设置")}</button>
      <button type="button" data-dock-tab="layouts" aria-pressed={tab==="layouts"} onClick={()=>setTab("layouts")}>{tr("我的方案")}</button>
    </nav>
    {tab==="organize"&&<DockPreview layout={draft} change={change}/>}
    <div className="dock-body" hidden={tab!=="layouts"} data-editing={editing||undefined}>
      <div className="dock-heading" inert={editing}>
        <div className="dock-library" role="group" aria-label={tr("工具方案")}>
          <button type="button" className="flat" data-library="builtin" aria-pressed={!personal} onClick={()=>setPersonal(false)}>{tr("内置方案")}</button>
          <button type="button" className="flat" data-library="personal" aria-pressed={personal} onClick={()=>setPersonal(true)}>{tr("我的方案")}{!!layouts.length&&<small>{layouts.length}</small>}
          </button>
        </div>
        <button type="button" className="flat" data-save-layout="" onClick={()=>openEditor(null)}><HeaderGlyph name="plus"/>{tr("保存方案")}</button>
      </div>
      {editing?<LayoutForm settings={draft} original={editor} finish={finish}/>:
        personal?<DockLayouts settings={draft} edit={openEditor} load={({hidden,order,toolbox,classic})=>{change({hidden,order,toolbox,classic});setTab("organize");}}/>:
        <div className="dock-presets" role="group" aria-label={tr("内置方案")}>
          {dockPresets.map(preset=><button key={preset.id} type="button" data-preset={preset.id}
            aria-pressed={selected===preset} onClick={()=>{change({hidden:applyDockPreset(hidden,preset.tools),order:[],toolbox:undefined});setTab("organize");}}>
            <PresetArt id={preset.id}/>{preset.label}
            {selected===preset&&<HeaderGlyph name="check"/>}
          </button>)}
        </div>}
    </div>
    <div className="dock-body" hidden={tab!=="display"}>
      <div className="dock-columns">
        {dockGroups.map(group=>{
          const all=group.tools.every(id=>!hidden.includes(id)),action=all?tr("全关"):tr("全开");
          return <section key={group.label} aria-label={group.label}>
            <div className="dock-heading">
              <h3>{group.label}</h3>
              <button type="button" className="flat" aria-label={group.label+action}
                onClick={()=>change({hidden:setDockVisible(hidden,group.tools,!all)})}>{action}</button>
            </div>
            {group.tools.map(id=>{
              const tool=dockTools.find(tool=>tool.id===id)!;
              return option(id,tool.label,tool.icon);
            })}
          </section>;
        })}
      </div>
      <div className="dock-options" inert={editing} role="group" aria-label={tr("底栏显示")}>
        {!android&&option("hand",tr("平移"),"hand")}
        {platform!=="desktop"&&option("history",tr("撤销与重做"),"undo")}
        {option("labels",tr("工具名称"),"text")}
        {!android&&option("keys",tr("快捷键提示"),"keyboard")}
      </div>
    </div>
    {conflict?<div role="alert">{tr("另一窗口已更改工具栏。")}<button className="flat" type="button" onClick={()=>{setHistory(undefined);setEditor(undefined);}}>{tr("载入最新设置")}</button>
      <button className="flat" type="button" onClick={()=>setHistory({steps:[saved,draft],at:1})}>{tr("保留当前草稿")}</button>
    </div>:failed&&<div role="alert">{tr("无法保存到本机。可选择仅在当前窗口应用。")}</div>}
    <footer>
      <button type="button" className="flat" disabled={editing} onClick={()=>{change({...defaultDockLayout(android),toolbox:undefined,classic:undefined});setTab("organize");}}><HeaderGlyph name="history"/>{tr("恢复默认")}</button>
      <button type="button" className="button" onClick={()=>dialog.current?.close()}>{tr("取消")}</button>
      <button type="button" className="button primary" disabled={editing||conflict} onClick={apply}>{failed?tr("仅本次应用"):tr("应用")}</button>
    </footer>
  </dialog>;
}

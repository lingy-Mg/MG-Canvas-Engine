import {language,subscribeLanguage,tr} from "../i18n.ts";
import {useCallback,useState,useSyncExternalStore} from "react";
import {CanvasViewport} from "./CanvasViewport.tsx";
import type {BindCanvasViewport} from "./CanvasViewport.tsx";
import {imageFileTypes} from "../picture-target.ts";
import {startEditor} from "../editor-runtime.ts";
import type {WorkspaceSource} from "../workspace-source.ts";
import type {WorkspaceMode} from "../workspace-mode.ts";
import {WorkspaceUI} from "./workspace-ui.ts";
import {Control,WorkspaceContext,useView,useWorkspace} from "./Controls.tsx";
import {QuickSettings} from "./QuickSettings.tsx";
import {LayersPanel} from "./LayersPanel.tsx";
import {BoardSearch} from "./BoardSearch.tsx";
import {ToolDock} from "./ToolDock.tsx";
import {DockDialog} from "./DockSettings.tsx";
import {ObjectEditingLayer} from "./ObjectEditingLayer.tsx";
import {ShortcutDialog} from "./ShortcutSettings.tsx";
import {PressureDialog} from "./PressureSettings.tsx";
import {LatexDialog} from "./LatexSettings.tsx";
import {WorkspaceDialogs} from "./WorkspaceDialogs.tsx";
import {SoftwareUpdate} from "./SoftwareUpdate.tsx";
import {PngExportDialog} from "./PngExportDialog.tsx";
import {WorkspacePrint} from "./PrintDialog.tsx";
import {NativeCanvasControls} from "./NativeCanvasControls.tsx";
import {FrameMeterDisplay,HeaderGlyph} from "./HeaderCanvasActions.tsx";
import {DesktopHistory,DesktopWorkspaceChrome} from "./DesktopWorkspaceChrome.tsx";
import {CanvasAnnouncement} from "./CanvasAnnouncement.tsx";
import {ZenToolbar} from "./ZenToolbar.tsx";
import {isMacApp} from "../native-clipboard.ts";
import {DesktopOnboarding} from "./DesktopOnboarding.tsx";
import {MindOutlineWorkbench} from "./MindOutlineWorkbench.tsx";
import {MindQuickPanel} from "./MindQuickPanel.tsx";
import {openDesktopLink,openNativeStickyLink,usesNativeWorkspace,usesWindowsProjectFiles} from "../desktop-bridge.ts";
import {isAndroidApp} from "../android-files.ts";
import {PhoneCommandSheet} from "./PhoneCommandSheet.tsx";
import {ElementNotes,InlineElementNote} from "./ElementNotes.tsx";

function IsolationPath(){
  const scope=useView(useWorkspace().isolation);
  if(!scope)return null;
  const {path,back}=scope;
  const exit=path.length>1?tr("返回上级"):tr("退出隔离");
  return <nav className="isolation-path" aria-label={tr("分组隔离")}>
    <strong><HeaderGlyph name="enter"/>{tr("隔离中")}</strong>
    <button type="button" onClick={()=>back(-1)}>{tr("画布")}</button>
    <div key={path.length} ref={node=>{if(node)node.scrollLeft=node.scrollWidth;}}>
      {path.map((name,i)=><button type="button" key={i} title={name} aria-current={i===path.length-1?"location":undefined}
        disabled={i===path.length-1} onClick={()=>back(i)}>{name}</button>)}
    </div>
    <button type="button" title={exit} aria-label={exit} onClick={()=>back()}><HeaderGlyph name="leave"/></button>
  </nav>;
}

function ContextMenu({submenu=false}:{submenu?:boolean}){
  const ui=useWorkspace(),items=useView(submenu?ui.submenu:ui.menu);
  const quick=items.filter(item=>item.quick).length;
  // A late contextmenu can land on the menu that pointerup just opened under the cursor.
  return <Control as="div" id={submenu?"arrange-submenu":"arrange-menu"} className="arrange-menu" role="menu" aria-label={tr("画布操作")} tabIndex={-1} hidden
    style={quick?{gridTemplateColumns:`repeat(${quick},minmax(0,1fr))`}:undefined}
    onContextMenuCapture={event=>event.preventDefault()}>
    {items.map(item=>item.separator?<div key={item.key} role="separator" hidden={item.hidden} aria-label={item.label}>{item.label}</div>:
      item.status?<p key={item.key} id="flow-layout-feedback" className="layout-feedback" role="status" hidden={item.hidden}>{item.label}</p>:
      <button key={item.key} type="button" role={item.checked===undefined?"menuitem":"menuitemcheckbox"} aria-checked={item.checked}
        tabIndex={-1} hidden={item.hidden} disabled={item.disabled}
        data-menu-key={item.key} data-quick={item.quick} data-danger={item.danger}
        aria-haspopup={item.children?"menu":undefined} aria-expanded={item.children?false:undefined} aria-controls={item.children?"arrange-submenu":undefined}
        data-arrange={item.arrange} data-group-action={item.group} data-visibility-action={item.key==="visibility"?"toggle":undefined} data-flow-layout={item.flowLayout} data-drop-node={item.dropNode}
        aria-label={item.label} aria-keyshortcuts={item.shortcut} aria-describedby={item.description} onClick={item.run}>
        {item.key==="submenu-return"&&<span className="menu-chevron back" aria-hidden="true"/>}
        {item.quick?<><HeaderGlyph name={item.quick}/>
          <span className="quick-hint" aria-hidden="true">{item.label}{item.shortcut&&" · "+item.shortcut}</span>
        </>:<><span className="menu-label">{item.label}</span>{item.shortcut&&<kbd>{item.shortcut}</kbd>}</>}
        {item.swatch&&<span className="menu-swatch" aria-hidden="true" style={{background:item.swatch.fill,borderColor:item.swatch.stroke}}/>}
        {item.pageTitle&&<span className="menu-page-title" aria-hidden="true">{item.pageTitle}</span>}
        {item.children&&<span className="menu-chevron" aria-hidden="true"/>}
        {item.checked!==undefined&&<span className="menu-switch" aria-hidden="true"/>}
      </button>)}
  </Control>;
}
function workspacePlatform(source:WorkspaceSource){
  const native=usesNativeWorkspace(source);
  const android=isAndroidApp();
  const obsidian=source.kind==="local"?source.portable?.obsidian:undefined;
  // File access belongs to the host. All full-size editors share one workbench.
  const webGuest=source.kind==="local"&&!!source.webJoin;
  const offline=!native&&!android&&source.kind==="local"&&!source.portable&&!webGuest;
  const windows=native&&usesWindowsProjectFiles();
  const mac=native&&isMacApp();
  const desktop=windows||mac||!native&&!obsidian;
  return {native,android,obsidian,webGuest,offline,windows,mac,desktop};
}
type WorkspacePlatform=ReturnType<typeof workspacePlatform>;

function WorkspaceAnnouncement({platform}:{platform:WorkspacePlatform}){
  const {obsidian,windows,native,android}=platform;
  if(obsidian?.preview)return null;
  return <CanvasAnnouncement embedded={!!obsidian}
    openLink={obsidian?.openResource??(windows?openDesktopLink:native||android?(_key,url)=>openNativeStickyLink(url):undefined)}/>;
}

export function WorkspaceApp({source}:{source:WorkspaceSource}){
  // Refresh labels without remounting the viewport, editor or text inputs.
  useSyncExternalStore(subscribeLanguage,language);
  const platform=workspacePlatform(source);
  const {native,android,obsidian,webGuest,offline,windows,mac,desktop}=platform;
  const [ui]=useState(()=>{
    const state=new WorkspaceUI(offline?"offline":windows?"desktop":mac?"mac":native?"native":android?"android":"web",webGuest);
    if(obsidian)state.mode.set(obsidian.mode);
    return state;
  });
  const mode=useView(ui.mode),phone=useView(ui.phone);
  const bind=useCallback<BindCanvasViewport>(hosts=>startEditor(hosts,ui,source),[ui,source]);
  return <WorkspaceContext.Provider value={ui}>
    <div id="workspace" data-web-guest={webGuest||undefined} data-mode={mode} data-phone={phone||undefined} data-android={android||undefined} data-mac={mac||undefined}
      data-windows={windows||undefined} className={phone?"android-workspace":desktop?"native-workspace windows-workspace":"native-workspace"}>
      {desktop&&<DesktopWorkspaceChrome cli={source.kind==="cli"} onPreview={source.kind==="local"?source.portable?.preview:undefined}/>}
      {!android&&!obsidian&&<ZenToolbar desktop={desktop}/>}
      {(windows||mac||offline)&&<DesktopOnboarding/>}
      {!native&&<LayersPanel/>}
      <CanvasViewport bind={bind}>
        <NativeCanvasControls phone={phone} floatingSettings={!desktop} obsidian={obsidian?.menu}/>
        <WorkspaceAnnouncement platform={platform}/>
        {desktop&&<DesktopHistory/>}
        {desktop&&!webGuest&&<Control as="button" id="desktop-theme-toggle" className="workspace-command" type="button" aria-label={tr("切换明暗模式")}>
          <HeaderGlyph name="sun"/><HeaderGlyph name="moon"/>
        </Control>}
        <FrameMeterDisplay/>
        <IsolationPath/>
        <span id="selection-count" role="status" aria-atomic="true" hidden></span>
        <div id="selection-actions" role="group" aria-label={tr("分组与锁定")} hidden>
          {["leave","group","ungroup","enter","lock","unlock"].map(key=>
            <Control as="button" id={"selection-"+key} key={key} type="button" hidden>
              <HeaderGlyph name={key}/>
            </Control>)}
        </div>
        {desktop&&<span id="practice-target" aria-hidden="true" hidden/>}
        <div id="topic-quick-add" role="group" aria-label={tr("脑图快捷添加")} hidden>
          <Control as="button" id="topic-quick-child-left" className="topic-quick-add" type="button"
            aria-label={tr("在左侧添加子主题")} title={tr("在左侧添加子主题")} hidden>
            <HeaderGlyph name="plus"/>
          </Control>
          <Control as="button" id="topic-quick-child" className="topic-quick-add" type="button"
            aria-label={tr("添加子主题")} title={tr("添加子主题")} hidden>
            <HeaderGlyph name="plus"/>
          </Control>
          <Control as="button" id="topic-quick-sibling" className="topic-quick-add" type="button"
            aria-label={tr("在下方添加同级主题")} title={tr("在下方添加同级主题")} hidden>
            <HeaderGlyph name="plus"/>
          </Control>
          <Control as="button" id="topic-quick-sibling-before" className="topic-quick-add" type="button"
            aria-label={tr("在上方添加同级主题")} title={tr("在上方添加同级主题")} hidden>
            <HeaderGlyph name="plus"/>
          </Control>
        </div>
        <Control as="output" id="flow-help" className="flow-help" aria-live="polite" hidden/>
        <ToolDock phoneMenus={android}/>
        <Control id="empty-board-hint" hidden aria-hidden="true"/>
        <ObjectEditingLayer/>
        <MindOutlineWorkbench desktop={desktop&&!phone}/>
        <InlineElementNote/>
        <MindQuickPanel desktop={desktop}/>
        <BoardSearch/>
      </CanvasViewport>
    </div>
    <WorkspaceOverlays platform={platform} mode={mode}/>
  </WorkspaceContext.Provider>;
}

function WorkspaceOverlays({platform,mode}:{platform:WorkspacePlatform;mode:WorkspaceMode}){
  const {native,android,obsidian,webGuest,offline,windows,mac}=platform;
  return <>
    <Control as="input" id="image-picker" type="file" accept={imageFileTypes} hidden/>
    <Control as="input" id="tier-image-picker" type="file" accept={imageFileTypes} multiple hidden/>
    <Control as="input" id="project-picker" type="file" accept={android?undefined:mode==="lite"?".mgcanvas,application/json":".mgcanvas,.md,.markdown,application/json,text/markdown"} hidden/>
    <Control as="input" id="markdown-picker" type="file" accept=".md,.markdown,text/markdown,text/plain" hidden/>
    <Control as="input" id="mind-file-picker" type="file" accept=".md,.markdown,.opml,.docx" hidden/>
    <ContextMenu/><ContextMenu submenu/>
    {mode==="lite"&&!webGuest&&<QuickSettings/>}
    <WorkspaceDialogs android={android} native={native} desktop={windows} offline={offline} obsidian={!!obsidian}/>
    <ElementNotes/>
    {!webGuest&&<><PngExportDialog/><WorkspacePrint/></>}
    {android&&<PhoneCommandSheet/>}
    {!webGuest&&<><DockDialog/><ShortcutDialog/><PressureDialog/><LatexDialog/></>}
    {!webGuest&&!obsidian&&(windows||mac||android)&&<SoftwareUpdate/>}
  </>;
}

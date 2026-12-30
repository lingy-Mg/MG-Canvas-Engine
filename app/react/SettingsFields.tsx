import {chooseLanguage,language,optionLabel,tr} from "../i18n.ts";
import {englishMode as attachmentEnglish} from "../i18n.ts";
import {referenceMode,setReferenceMode,subscribeAttachmentMode} from "../attachment-mode.ts";
import {desktopDockEnabled,setDesktopDockEnabled,subscribeDesktopDock} from "../desktop-embed-preference.ts";
import {softwareUpdates} from "../desktop-software-update.ts";
import {hidePopup} from "../popovers.ts";
import {memo,useId,useLayoutEffect,useRef,useState,useSyncExternalStore,type ReactNode} from "react";
import {DefaultFontSetting} from "./DefaultFontSetting.tsx";
import {styleKeys,styleNames} from "../../features/creation-styles.ts";
import {frameRates} from "../frame-pace.ts";
import {placementLevels} from "../text-placement.ts";
import {backgrounds,dockStyles,noteStyles,themes,type Setting,type SettingsSurface} from "../settings-catalog.ts";
import {contrastInk,type CanvasBackground} from "../../platform/theme.ts";
import {drawingThemes,type DrawingTheme} from "../../renderers/drawing-theme.ts";
import {onWritingReady,refreshWriting,subscribeWriting,writingState} from "../handwriting.ts";
import {downloadsWriting} from "../../platform/windows-writing.ts";
import {CanvasView} from "../../renderers/canvas2d/canvas.ts";
import {connectorArrows} from "../../scene/connector-arrows.ts";
import {ISO_SLOPE} from "../../scene/canvas-grid.ts";
import {Control,useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";
import {ShortcutEntry} from "./ShortcutSettings.tsx";
import {DockEntry} from "./DockSettings.tsx";
import {PressureEntry} from "./PressureSettings.tsx";
import {LatexEntry} from "./LatexSettings.tsx";
import {ShareName} from "./ShareName.tsx";
import {SoundSettings} from "./SoundSettings.tsx";
import {MarqueeChoices,IsolationOpacity} from "./SelectionSettings.tsx";
import {SurfaceSettingsField,SurfaceSample} from "./SurfaceSettings.tsx";
import {surfaceTone} from "../../renderers/canvas2d/texture.ts";

function ThemePreview({mode,background}:{mode:string;background:CanvasBackground}){
  return <span className="theme-preview" data-mode={mode} aria-hidden="true">
    <BackgroundPattern mode={background}/>
    {(mode==="system"?["light","dark"]:[mode]).map(tone=>
      <svg key={tone} data-tone={tone} viewBox="0 0 160 86" fill="none">
        <g fill="var(--preview-panel)" stroke="var(--preview-border)">
          <rect x="16" y="9" width="128" height="68" rx="7"/>
          <path d="M16 24H144"/>
        </g>
        <g fill="var(--preview-ink)">
          <circle cx="24" cy="17" r="2" fill="var(--brand)"/><circle cx="31" cy="17" r="2"/><circle cx="38" cy="17" r="2"/>
          <rect x="118" y="15" width="18" height="4" rx="2"/>
        </g>
        <path d="M66 50C85 50 73 38 94 38M66 50C85 50 73 62 94 62" stroke="var(--preview-ink)" strokeWidth="1.8"/>
        <rect x="35" y="40" width="34" height="20" rx="5" fill="var(--brand)"/>
        <path d="M44 50h16" stroke="var(--on-brand)" strokeWidth="2.5" strokeLinecap="round"/>
        <rect x="92" y="31" width="33" height="14" rx="4" fill="var(--preview-node)"/>
        <rect x="92" y="55" width="26" height="14" rx="4" fill="var(--preview-node)"/>
        <path d="M99 38h19M99 62h12" stroke="var(--preview-ink)" strokeWidth="2.5" strokeLinecap="round"/>
      </svg>)}
    <span className="theme-check"><HeaderGlyph name="check"/></span>
  </span>;
}

function LanguageChoice({label,compact}:{label:string;compact?:boolean}){
  const [notice,setNotice]=useState("");
  function change(value:string){
    setNotice(chooseLanguage(value)?"":tr("无法保存到本机，设置仅在当前窗口有效。"));
  }
  return <label className="settings-row">
    <svg className="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c-5 4-5 14 0 18 5-4 5-14 0-18"/></svg>
    <span>{label}{notice&&<small role="status">{notice}</small>}</span>
    <span className="settings-select">
      <select id={compact?"quick-language":"workspace-language"} aria-label={label} value={language()}
        onChange={event=>change(event.currentTarget.value)}>
        <option value="zh-CN" lang="zh-CN">简体中文</option>
        <option value="en" lang="en">English</option>
      </select>
      <HeaderGlyph name="chevron"/>
    </span>
  </label>;
}

function DockStyleChoices({label,compact}:{label:string;compact?:boolean}){
  const tools=[["pointer",tr("选择")],["hand",tr("平移")],["shapes",tr("图形")],["image",tr("图片")]];
  return <>
    {compact&&<div className="dock-style-title">{label}</div>}
    <div className="settings-themes dock-styles" role="radiogroup" aria-label={label}>
      {dockStyles.map(([mode,title])=><label key={mode}>
        <Control as="input" id={"dock-style-"+mode} type="radio" name="dock-style" value={mode}/>
        <span className="dock-sample" data-style={mode} aria-hidden="true">
          <span className="dock-sample-rail">
            {tools.map(([icon,text])=><span key={icon}>
              <svg className="ui-icon" viewBox="0 0 24 24"><use href={(mode==="classic"?"#glyph-":"#dock-")+icon}/></svg>
              {mode==="classic"&&text}
            </span>)}
          </span>
          <span className="theme-check"><HeaderGlyph name="check"/></span>
        </span>
        <span className="theme-label">{title}</span>
      </label>)}
    </div>
  </>;
}

function NoteStyleChoices({label}:{label:string}){
  return <div className="settings-themes note-styles" role="radiogroup" aria-label={label}>
    {noteStyles.map(([mode,title])=><label key={mode}>
      <Control as="input" id={"note-style-"+mode} type="radio" name="note-style" value={mode}/>
      <span className="note-style-preview" data-note-style={mode} aria-hidden="true">
        <span className="note-style-sample"><HeaderGlyph name="note"/>{tr("备注内容")}</span>
        <span className="theme-check"><HeaderGlyph name="check"/></span>
      </span>
      <span className="theme-label">{title}</span>
    </label>)}
  </div>;
}

function Appearance(){
  const background=useView(useWorkspace().canvasBackground);
  return <div className="settings-themes" id="workspace-theme" role="radiogroup" aria-label={tr("外观")}>
    {themes.map(([mode,label,icon])=><label key={mode}>
      <Control as="input" id={"theme-"+mode} type="radio" name="appearance" value={mode} defaultChecked={mode==="dark"}/>
      <ThemePreview mode={mode} background={background}/><span className="theme-label"><HeaderGlyph name={icon}/>{label}</span>
    </label>)}
  </div>;
}

// Use the real pens so a new theme automatically gets a matching sample.
function DrawingPreview({token}:{token:string}){
  const ref=useRef<HTMLCanvasElement>(null);
  useLayoutEffect(()=>{
    const view=new CanvasView(ref.current!,{background:"dots"});
    view.size(172,64,2);view.setDrawingTheme(token);
    const points=[{x:65,y:32},{x:108,y:32}];
    const paint=()=>view.draw([{id:"preview",drawing:"shape",bounds:{min:{x:0,y:0},max:{x:172,y:64}},picks:[],items:[
      {kind:"box",shape:"rect",box:{at:{x:9,y:15},width:54,height:34,rotation:0},radius:6,fill:"#ffdfbf",stroke:"#bf581e",strokeWidth:1.8},
      {kind:"nodeLabel",box:{at:{x:9,y:15},width:54,height:34,rotation:0},text:"字A2",fontSize:18,weight:500,color:"#4c3525",maxLines:1},
      {kind:"path",points,width:2,color:"#55596a",arrow:"end",arrows:connectorArrows(points,2,"end","open")},
      {kind:"box",shape:"diamond",box:{at:{x:110,y:8},width:52,height:48,rotation:0},radius:0,fill:"#d4e4ff",stroke:"#3c64ad",strokeWidth:1.8},
    ]}],{zoom:1,offset:{x:0,y:0}});
    paint();
    return onWritingReady(token,paint);
  },[token]);
  return <span className="drawing-preview" aria-hidden="true">
    <canvas ref={ref}/><span className="theme-check"><HeaderGlyph name="check"/></span>
  </span>;
}

function DrawingChoice({theme:{id,label,pen}}:{theme:DrawingTheme}){
  const state=useSyncExternalStore(subscribeWriting,()=>writingState(pen?.handwriting));
  const badge=state==="missing"?tr("下载字体"):state==="downloading"?tr("下载中…"):state==="failed"?tr("点击重试"):undefined;
  return <label data-writing={badge?state:undefined}>
    <Control as="input" id={"drawing-theme-"+id} type="radio" name="drawing-theme" value={id}
      aria-label={optionLabel(label)} aria-busy={state==="downloading"} aria-describedby={badge?"writing-"+id:undefined}/>
    <DrawingPreview token={id}/><span className="theme-label">{optionLabel(label)}</span>
    {badge&&<span id={"writing-"+id} className="writing-status" role="status">{badge}</span>}
  </label>;
}

function DrawingChoices({label,hint}:{label:string;hint:string}){
  useLayoutEffect(()=>{
    if(!downloadsWriting)return;
    void refreshWriting();
    window.addEventListener("focus",refreshWriting);
    return ()=>window.removeEventListener("focus",refreshWriting);
  },[]);
  return <>
    <div className="settings-themes drawing-themes" role="radiogroup" aria-label={label} aria-describedby="drawing-theme-hint">
      {drawingThemes.map(theme=><DrawingChoice key={theme.id} theme={theme}/>)}
    </div>
    <small id="drawing-theme-hint">{downloadsWriting&&<>{tr("点击灰色风格会从 GitHub 下载字体，完成后自动切换。已下载的字体可离线使用。")}<br/></>}{hint}</small>
  </>;
}

const isoHeight=24*ISO_SLOPE;
const sampleLines={
  grid:"M0 6.5H12M6.5 0V12",
  lines:"M0 6.5H12",
  cross:"M3.5 6.5H9.5M6.5 3.5V9.5",
  isometric:`M0 0V${isoHeight}M12 0V${isoHeight}M24 0V${isoHeight}M0 0L24 ${isoHeight}M0 ${isoHeight}L24 0`,
};
const BackgroundPattern=memo(function BackgroundPattern({mode}:{mode:CanvasBackground}){
  const tile=useId();
  if(mode==="none")return null;
  return <svg className="background-pattern" width="100%" height="100%">
    <defs>
      <pattern id={tile} width={mode==="isometric"?24:12} height={mode==="isometric"?isoHeight:12} patternUnits="userSpaceOnUse">
        {mode==="dots"?<circle cx="6" cy="6" r="1.15" fill="currentColor"/>:
          <path stroke="currentColor" fill="none" d={sampleLines[mode]}/>}
      </pattern>
    </defs>
    <rect width="100%" height="100%" fill={"url(#"+tile+")"}/>
  </svg>;
});

function BackgroundChoices({label,hint}:{label:string;hint:string}){
  const ui=useWorkspace(),background=useView(ui.canvasBackground),paper=useView(ui.canvasSurface);
  const preview=paper&&{backgroundColor:paper.color,color:contrastInk(surfaceTone(paper.color,paper.surface?.texture))+"5"};
  return <>
    <div className="settings-themes settings-backgrounds" role="radiogroup" aria-label={label} aria-describedby="background-hint">
      {backgrounds.map(([mode,title])=><label key={mode}>
        <Control as="input" id={"background-"+mode} type="radio" name="canvas-background" value={mode} checked={background===mode}/>
        <span className="background-preview" aria-hidden="true" style={preview}>
          {paper?.surface?.texture&&<SurfaceSample {...paper.surface.texture}/>}
          <BackgroundPattern mode={mode}/>
          <span className="theme-check"><HeaderGlyph name="check"/></span>
        </span>
        <span className="theme-label">{title}</span>
      </label>)}
    </div>
    <small id="background-hint">{hint}</small>
  </>;
}

function RestoreOptions({field}:{field:string}){
  return field==="boardView"?<>
    <option value="local">{tr("本机按文件记住")}</option>
    <option value="file">{tr("写入画板")}</option>
    <option value="fit">{tr("适配全部内容")}</option>
  </>:<>
    <option value="global">{tr("全局共享")}</option>
    <option value="local">{tr("按文件记住")}</option>
    <option value="off">{tr("不记住")}</option>
  </>;
}
function Choice({id,label,hint,children}:{id:string;label:string;hint?:string;children:ReactNode}){
  return <label className="settings-row">
    <span>{label}{hint&&<small id={id+"-hint"}>{hint}</small>}</span>
    <span className="settings-select">
      <Control as="select" id={id} aria-label={label} aria-describedby={hint?id+"-hint":undefined}>{children}</Control>
      <HeaderGlyph name="chevron"/>
    </span>
  </label>;
}

function Toggle({id,label,hint}:{id:string;label:string;hint?:string}){
  return <Control as="button" id={id} className="settings-row view-snap" type="button" role="switch" aria-checked={false}
    aria-label={label} aria-describedby={hint?id+"-hint":undefined}>
    <span>{label}{hint&&<small id={id+"-hint"}>{hint}</small>}</span>
    <span className="view-switch" aria-hidden="true"/>
  </Control>;
}

function Performance({label,hint}:{label:string;hint:string}){
  const ui=useWorkspace(),enabled=useView(ui.control("frame-debug"))["aria-checked"];
  const row=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    if(enabled&&row.current?.matches(":focus-within"))row.current.scrollIntoView({block:"nearest"});
  },[enabled]);
  return <div ref={row}>
    <Toggle id="frame-debug" label={label} hint={hint}/>
    {enabled&&<Choice id="frame-rate" label={tr("最大帧率")}>
      {frameRates.map(rate=><option key={rate} value={rate}>{rate==="unlimited"?tr("无限制"):rate+" FPS"}</option>)}
    </Choice>}
  </div>;
}

function DefaultStyles({label}:{label:string}){
  return <details className="creation-styles" onToggle={event=>{
    if(event.currentTarget.open)event.currentTarget.querySelector("button")?.scrollIntoView({block:"nearest"});
  }}>
    <summary className="settings-row">{label}<HeaderGlyph name="chevron"/></summary>
    <p>{tr("先选中一个元素，再保存它的样式。所有画板中新建的同类元素都会沿用，已有元素保持原样。")}</p>
    <Control as="button" id="save-creation-style" type="button" className="button" disabled>{tr("使用所选元素的样式")}</Control>
    {styleKeys.map(key=><Control as="button" key={key} id={"reset-style-"+key} type="button" className="settings-row"
      aria-label={tr("恢复")+optionLabel(styleNames[key])+tr("的内置样式")} hidden>
      <span>{optionLabel(styleNames[key])}</span><span>{tr("恢复内置样式")}</span>
    </Control>)}
  </details>;
}

function FileIcons({label}:{label:string}){
  const disabled=useView(useWorkspace().control("file-icon-branch")).disabled;
  return <fieldset className="settings-options">
    <legend>{label}</legend>
    <div className="file-icons">
      {([["face",tr("品牌笑脸")],["branch",tr("橙色分支")],["tag",tr("MG 文件签")]] as const).map(([style,title])=>
        <label key={style}>
          <Control as="input" id={"file-icon-"+style} type="radio" name="file-icon" value={style} checked={style==="branch"} disabled/>
          <img src={"./board-"+style+".ico"} width="48" height="48" alt=""/>
          <span>{title}</span><HeaderGlyph name="check"/>
        </label>)}
    </div>
    {disabled&&<p className="settings-icon-hint">{tr("请在 Windows 安装版中更改文件显示方式。")}</p>}
  </fieldset>;
}

function AttachmentMode({label}:{label:string}){
  const link=useSyncExternalStore(subscribeAttachmentMode,referenceMode);
  return <div className="settings-row">
    <span>{label}<small>{link?tr("只记录位置，跟随源文件更新。"):tr("原件保存在画板内，发送画板即可。")}</small></span>
    <div role="radiogroup" aria-label={label} style={{display:"flex",gap:14,whiteSpace:"nowrap"}}>
      {[false,true].map(value=><label key={String(value)}>
        <input name="attachmentMode" type="radio" checked={link===value} onChange={()=>setReferenceMode(value)}/>
        {value?attachmentEnglish?"Link":"引用":tr("附加")}
      </label>)}
    </div>
  </div>;
}
function SaveMode({label}:{label:string}){
  return <div id="desktop-save-settings">
    <div className="settings-row recovery-location">
      <span>{tr("自动保存位置")}<Control as="small" id="desktop-recovery-path" dir="auto">{tr("应用数据目录（默认）")}</Control></span>
      <div>
        <Control as="button" type="button" className="button" id="desktop-recovery-choose">{tr("选择文件夹…")}</Control>
        <Control as="button" type="button" className="button" id="desktop-recovery-default" disabled>{tr("恢复默认")}</Control>
      </div>
      <small>{tr("更改时会迁移临时笔记、回收站和工程恢复记录。自定义位置使用 MG-Canvas-Recovery 子文件夹，原工程仍在原处保存。")}</small>
      <Control as="small" id="desktop-recovery-status" role="status" hidden/>
    </div>
    <label className="settings-row"><span>{tr("自动写回原文件")}<small>{tr("连续编辑时每分钟尝试保存。未确认的文字保留在本机草稿中。")}</small></span>
      <Control as="select" id="desktop-save-interval" defaultValue="5" aria-label={tr("自动写回原文件")}>
        <option value="0">{tr("关闭")}</option>
        {["5","10","30"].map(n=><option key={n} value={n}>{n} {tr("秒")}</option>)}
      </Control>
    </label>
    <Toggle id="desktop-clear-protect" label={tr("防止空白画板覆盖原件")} hint={tr("清空所有对象后，需确认才会覆盖上次保存的内容。")}/>
    <Toggle id="desktop-zip-history" label={tr("工程内保留最近 3 版")} hint={tr("关闭后，下次写入 ZIP 工程时仅保留当前内容。")}/>
    <Toggle id="desktop-local-history" label={tr("应用内另存每张画板最近 10 版")} hint={tr("默认关闭。开启后占用本机空间，关闭后保留已有历史。")}/>
    <fieldset className="settings-options">
      <legend>{label}</legend>
      <div className="save-option-list">
        <label><Control as="input" id="close-to-local" type="radio" name="untitled-close" value="local" defaultChecked aria-labelledby="close-local-label" aria-describedby="close-local-hint"/>
          <span><strong id="close-local-label">{tr("保存在应用内")}</strong><small id="close-local-hint">{tr("关窗保留临时笔记，启动时继续最近一份。按保存键选择文件位置。")}</small></span>
          <HeaderGlyph name="check"/>
        </label>
        <label><Control as="input" id="close-to-desktop" type="radio" name="untitled-close" value="desktop" aria-labelledby="close-to-desktop-label" aria-describedby="close-to-desktop-hint"/>
          <span><strong id="close-to-desktop-label">{tr("自动保存到桌面")}</strong><small id="close-to-desktop-hint">{tr("确认首节点名称后保存，文件名随节点更新。")}</small></span>
          <HeaderGlyph name="check"/>
        </label>
        <label><Control as="input" id="close-choose-path" type="radio" name="untitled-close" value="choose" aria-labelledby="close-choose-path-label" aria-describedby="close-choose-path-hint"/>
          <span><strong id="close-choose-path-label">{tr("询问保存位置")}</strong><small id="close-choose-path-hint">{tr("关闭未命名画板时先确认是否保存。")}</small></span>
          <HeaderGlyph name="check"/>
        </label>
      </div>
    </fieldset>
  </div>;
}

function Drafts(){
  const ui=useWorkspace(),drafts=useView(ui.desktopDrafts),message=useView(ui.desktopNoteMessage);
  const size=drafts?.reduce((n,d)=>n+(d.size??0),0)??0;
  return <>
    <div className="settings-row"><span>{tr("临时笔记与回收站")}<small>{(size/1024/1024).toFixed(2)} MiB</small></span>
      <button className="button" type="button" onClick={event=>{
        event.currentTarget.closest("dialog")?.close();
        ui.dispatch("board-versions","click",event.nativeEvent);
      }}>{tr("历史版本")}</button>
    </div>
    {ui.windows&&<div className="settings-row">
      <Control as="button" className="button" type="button" id="desktop-migrate-history">{tr("导入当前工程旁的旧版备份")}</Control>
      <Control as="button" className="button" type="button" id="desktop-clean-history">{tr("清理已导入的备份")}</Control>
    </div>}
    <p role="status">{message}</p>
    {!drafts?.length?<p className="settings-no-drafts"><HeaderGlyph name="history"/>{drafts?tr("暂无可恢复的草稿"):tr("正在读取草稿…")}</p>:
      <ul className="draft-list">{drafts.map(draft=><li key={draft.id+(draft.deleted??"")} className="settings-row">
        <span>{draft.deleted?tr("回收站 · 保留 30 天"):draft.title||tr("未命名画板")}<small>{new Date(draft.modified).toLocaleString()}</small></span>
        {!draft.deleted&&<button className="button" type="button" onClick={draft.restore}>{tr("恢复")}</button>}
        <button className="button" type="button" onClick={draft.move}>{draft.deleted?tr("还原"):tr("移入回收站")}</button>
      </li>)}</ul>}
  </>;
}

type FieldProps={item:Setting;surface:SettingsSurface;compact?:boolean;searching:boolean};

// Mount on first use. Keep expanded controls and unfinished text when a filter hides them.
export const SettingsField=memo(function SettingsField({visible,...props}:FieldProps&{visible:boolean}){
  const [visited,markVisited]=useState(visible);
  if(!visited){
    if(!visible)return null;
    markVisited(true);
  }
  return <div className="settings-field" data-setting={props.item.id} hidden={!visible}>
    <FieldControl {...props}/>
  </div>;
});

function ManageSharing(){
  const ui=useWorkspace();
  return <button type="button" className="settings-row" onClick={event=>{
    event.currentTarget.closest("dialog")?.close();
    ui.dispatch("desktop-share","click",event.nativeEvent);
  }}>{tr("管理共享")}<HeaderGlyph name="people"/></button>;
}

function DesktopDockSwitch({label,hint}:{label:string;hint:string}){
  const enabled=useSyncExternalStore(subscribeDesktopDock,desktopDockEnabled);
  const [saved,setSaved]=useState(true);
  return <button id="desktop-auto-dock" className="settings-row view-snap" type="button" role="switch"
    aria-checked={enabled} aria-label={label} aria-describedby="desktop-auto-dock-hint"
    onClick={()=>setSaved(setDesktopDockEnabled(!enabled))}>
    <span>{label}<small id="desktop-auto-dock-hint" role="status">{saved?hint:tr("无法保存到本机，设置仅在当前窗口有效。")}</small></span>
    <span className="view-switch" aria-hidden="true"/>
  </button>;
}

function DesktopAndStorageSettings({item,compact}:Pick<FieldProps,"item"|"compact">){
  const label=item.label;
  switch(item.id){
    case "boardView":case "windowSize":case "windowPosition":
      return <Choice id={item.id} label={label} hint={compact?undefined:item.hint}><RestoreOptions field={item.id}/></Choice>;
    case "desktopDock":return <DesktopDockSwitch label={label} hint={item.hint}/>;
    case "softwareUpdate":return <button type="button" className="settings-row" aria-haspopup="dialog"
      onClick={event=>{
        event.currentTarget.closest("dialog")?.close();
        hidePopup(event.currentTarget.closest("#quick-settings"));
        softwareUpdates.settings();
      }}>{label}<HeaderGlyph name="chevron"/></button>;
    case "startup":return <Choice id="desktop-startup" label={label}>
      <option value="blank">{tr("最近的临时笔记或空白画板")}</option><option value="lastProject">{tr("打开上次使用的工程")}</option>
    </Choice>;
    case "openMode":return <Choice id="desktop-open-mode" label={label}>
      <option value="newWindow">{tr("在新窗口打开")}</option><option value="reuseWindow">{tr("复用当前窗口")}</option>
    </Choice>;
    case "prewarm":return <Control as="button" id="desktop-prewarm" className="settings-row view-snap" type="button"
      role="switch" aria-checked={false} disabled aria-label={label} aria-describedby="desktop-prewarm-hint">
      <span>{label}<Control as="small" id="desktop-prewarm-hint" role="status"/></span>
      <span className="view-switch" aria-hidden="true"/>
    </Control>;
    case "startAtLogin":return <Control as="button" id="desktop-start-login" className="settings-row view-snap" type="button"
      role="switch" aria-checked={false} disabled aria-label={label} aria-describedby="desktop-login-hint">
      <span>{label}<Control as="small" id="desktop-login-hint" role="status"/></span>
      <span className="view-switch" aria-hidden="true"/>
    </Control>;
    case "watchExternalChanges":return <Control as="button" id="desktop-watch-external" className="settings-row view-snap" type="button"
      role="switch" aria-checked={true} disabled aria-label={label} aria-describedby="desktop-watch-external-hint">
      <span>{label}<small id="desktop-watch-external-hint">{tr("画板没有待保存的编辑时，自动载入其他程序的修改。关闭后，保存时仍会检查冲突。")}</small></span>
      <span className="view-switch" aria-hidden="true"/>
    </Control>;
    case "icons":return <FileIcons label={label}/>;
    case "thumbnails":return <Control as="button" id="file-thumbnails" className="settings-row view-snap" type="button"
      role="switch" aria-checked={false} disabled aria-label={label} aria-describedby="file-display-hint">
      <span>{label}<Control as="small" id="file-display-hint"/></span><span className="view-switch" aria-hidden="true"/>
    </Control>;
    case "attachmentMode":return <AttachmentMode label={label}/>;
    case "saveMode":return <SaveMode label={label}/>;
    case "drafts":return <Drafts/>;
    case "name":return <><ShareName/><ManageSharing/></>;
  }
}

const FieldControl=memo(function FieldControl({item,surface,compact,searching}:FieldProps){
  const label=item.label;
  switch(item.id){
    case "theme":return <Appearance/>;
    case "sounds":return <SoundSettings searching={searching}/>;
    case "marquee":return <MarqueeChoices label={label} directionHint={item.hint}/>;
    case "flowDirection":return <Choice id="flow-creation-direction" label={label} hint={item.hint}>
      <option value="default">{tr("默认")}</option>
      <option value="pointer">{tr("鼠标朝向")}</option>
    </Choice>;
    case "groupClick":return <Choice id="group-double-click" label={label}>
      <option value="isolate">{tr("进入隔离（默认）")}</option>
      <option value="direct">{tr("直接选中元素，保留全画布")}</option>
    </Choice>;
    case "outsideOpacity":return <IsolationOpacity label={label}/>;
    case "dockStyle":return <DockStyleChoices label={label} compact={compact}/>;
    case "noteStyle":return <NoteStyleChoices label={label}/>;
    case "drawingTheme":return <DrawingChoices label={label} hint={item.hint}/>;
    case "language":return <LanguageChoice label={compact?tr("语言"):label} compact={compact}/>;
    case "dock":return <DockEntry label={label}/>;
    case "background":return <BackgroundChoices label={label} hint={item.hint}/>;
    case "surface":return <SurfaceSettingsField/>;
    default:return <CanvasSettings item={item} surface={surface} compact={compact}/>;
  }
});

function CanvasSettings({item,surface,compact}:Omit<FieldProps,"searching">){
  const label=item.label;
  switch(item.id){
    case "gridSnap":return <Toggle id="settings-grid-snap" label={label} hint={item.hint}/>;
    case "navigation":return <Toggle id="show-android-navigation" label={label}/>;
    case "wheel":return <Choice id="wheel-mode" label={label} hint={surface==="native"?item.hint.replace("Ctrl","⌘"):item.hint}>
      <option value="pan">{tr("平移画布")}</option><option value="zoom">{tr("缩放画布")}</option>
    </Choice>;
    case "smoothZoom":return <Toggle id="smooth-zoom" label={label} hint={item.hint}/>;
    case "programming":return <Toggle id="programmable-controls" label={label} hint={item.hint}/>;
    case "avoidance":return <Toggle id="object-avoidance" label={label} hint={item.hint}/>;
    case "deleteConnectedLines":return <Toggle id="delete-connected-lines" label={label} hint={item.hint}/>;
    case "snap":return <Toggle id="settings-drag-snap" label={label} hint={surface==="android"?undefined:surface==="native"?item.hint.replace("Alt","Option"):item.hint}/>;
    case "placement":return <Choice id="placement-level" label={label} hint={item.hint}>
      {placementLevels.map(({value,label})=><option key={value} value={value}>{label}</option>)}
    </Choice>;
    case "motion":return <Toggle id="reduce-motion" label={label} hint={item.hint}/>;
    case "performance":return <Performance label={label} hint={item.hint}/>;
    case "doubleClick":return <Choice id="canvas-double-click" label={label} hint={item.hint}>
      <option value="text">{tr("创建文本")}</option><option value="sticky">{tr("创建便签")}</option>
    </Choice>;
    case "keepEmpty":return <Toggle id="keep-empty-text" label={label} hint={item.hint}/>;
    case "defaultFont":return <DefaultFontSetting label={label}/>;
    case "styles":return <DefaultStyles label={label}/>;
    case "shortcuts":return <ShortcutEntry/>;
    case "pressure":return <PressureEntry/>;
    case "latex":return <LatexEntry/>;
    default:return <DesktopAndStorageSettings item={item} compact={compact}/>;
  }
}

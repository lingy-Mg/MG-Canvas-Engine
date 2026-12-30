import {AndroidBoards} from "./AndroidBoards.tsx";
import {localized,tr} from "../i18n.ts";
import {memo,useEffect,useRef,useState} from "react";
import {autoPopup,hidePopup,openPopover} from "../popovers.ts";
import {getDesktopVersion} from "../desktop-bridge.ts";
import type {DesktopMenuKind} from "../desktop-menus.ts";
import {BrandDiagram,BrandMark,BrandWordmark} from "./BrandMark.tsx";
import {Control,useShortcut,useView,useWorkspace} from "./Controls.tsx";
import {DesktopAiGuide} from "./DesktopAiGuide.tsx";
import {BoardFindButton} from "./BoardSearch.tsx";
import {FullscreenButton,HeaderGlyph,ZenButton} from "./HeaderCanvasActions.tsx";
import {alternateCopyButtons,type DesktopFilePage} from "./workspace-ui.ts";

const pages:Record<DesktopFilePage,{label:string;title:string;glyph:string}>=localized(()=>({
  start:{label:tr("最近打开"),title:tr("最近打开"),glyph:"history"},
  recover:{label:tr("恢复"),title:tr("恢复画板"),glyph:"layers"},
  export:{label:tr("导出"),title:tr("导出画板"),glyph:"upload"},
  ai:{label:tr("AI 使用指南"),title:tr("如何使用 AI"),glyph:"sparkles"},
}));

function DesktopAction({command,label,glyph,description,icon=false,primary=false}:{
  command:string;label:string;glyph:string;description?:string;icon?:boolean;primary?:boolean;
}){
  const ui=useWorkspace(),binding=useShortcut(command==="open-project"?"desktop-open":command),shortcut=binding?.keycap;
  const open=ui.projectFiles?"desktop-open":"project-open";
  const {disabled}=useView(ui.control(command==="open-project"?open:command));
  return <button type="button" className={icon?"workspace-command desktop-icon":description?`desktop-file-card${primary?" primary-card":""}`:"desktop-menu-item"}
    disabled={disabled} data-workbench-command={command} aria-label={icon?label:undefined}
    title={shortcut?`${label}（${shortcut}）`:icon?label:undefined} aria-keyshortcuts={binding?.keys.split(" ")[0]}
    onClick={event=>ui.dispatch("workbench-command-"+command,"click",event.nativeEvent)}>
    <span className="desktop-action-glyph"><HeaderGlyph name={glyph}/></span>
    {!icon&&(description?<span><strong>{label}</strong><small>{description}</small></span>:<span>{label}</span>)}
    {!icon&&shortcut&&<kbd aria-hidden="true">{shortcut}</kbd>}
  </button>;
}

export function DesktopHistory(){
  const ui=useWorkspace(),{hidden}=useView(ui.dockPreferences);
  return <div id="desktop-history" hidden={ui.android&&hidden.includes("history")} role="group" aria-label={tr("撤销与重做")} data-canvas-bottom>
    <DesktopAction command="undo" label={tr("撤销")} glyph="undo" icon/>
    <DesktopAction command="redo" label={tr("重做")} glyph="redo" icon/>
  </div>;
}

function DesktopCanvasMenu({kind,label}:{kind:DesktopMenuKind;label:string}){
  const ui=useWorkspace(),menu=useView(ui.desktopMenu),shortcuts=useView(ui.shortcuts);
  return <details className="header-disclosure" name="workspace-header" data-desktop-menu={kind}>
    <summary className="workspace-command">{label}<HeaderGlyph name="chevron"/></summary>
    <div className="header-popover desktop-toolbar-popover" role="group" aria-label={label}>
      {menu?.kind===kind&&menu.blocked&&<div className="desktop-menu-heading">{menu.blocked}</div>}
      {menu?.kind===kind&&menu.sections.map(({title,hint,layout,items},index)=>
        <div key={index} className="desktop-menu-group" data-layout={layout} role={title?"group":undefined} aria-label={title}>
          {title&&<div className="desktop-menu-heading">{title}<span>{hint}</span></div>}
          {items.map(({command,label,disabled,pressed})=>{
            const binding=shortcuts.binding(command==="leave"?"cancel":command),shortcut=binding?.keycap;
            return <button type="button" className="desktop-menu-item" key={command} data-workbench-command={command}
              disabled={disabled||!!menu.blocked} aria-keyshortcuts={binding?.keys}
              aria-pressed={pressed} title={layout==="align"&&shortcut?`${label}（${shortcut}）`:undefined} onClick={()=>menu.run(command)}>
              <span className="desktop-action-glyph"><HeaderGlyph name={command==="board-find"?"search":command==="lock"&&label.startsWith(tr("解锁"))?"unlock":command}/></span>
              <span>{label}</span>
              {layout!=="align"&&shortcut&&<kbd aria-hidden="true">{shortcut}</kbd>}
            </button>;
          })}
        </div>)}
    </div>
  </details>;
}

function BrowserCopy({id}:{id:string}){
  const ui=useWorkspace(),state=useView(ui.control(id));
  if(state.hidden)return null;
  return <li><button type="button" id={id} className="desktop-recent-row" disabled={!!state.disabled}
    onClick={event=>{
      event.currentTarget.closest("dialog")?.close();
      ui.dispatch(id,"click",event.nativeEvent);
    }}>
    <span className="desktop-action-glyph"><HeaderGlyph name="document"/></span>
    <strong>{state.caption}</strong><small>{ui.android?tr("此设备"):tr("此浏览器")}</small><HeaderGlyph name="chevron"/>
  </button></li>;
}

function BrowserCopies({history}:{history:boolean}){
  const ui=useWorkspace(),boards=useView(ui.androidBoards);
  const {hidden}=useView(ui.control("open"));
  return <section className="desktop-file-section desktop-projects" aria-labelledby="desktop-file-title">
    {ui.android&&<AndroidBoards/>}
    {hidden?boards.length?null:<div className="desktop-file-empty"><BrandDiagram/><span>{history?tr("没有可恢复的未命名画板。"):tr("新建画板或打开本地工程后，就能在这里继续编辑。")}</span></div>:
    <ul className="desktop-recent-list">
      <BrowserCopy id="open"/>
      {history&&alternateCopyButtons.map(id=><BrowserCopy key={id} id={id}/>)}
    </ul>}
  </section>;
}

function RecentProjects(){
  const ui=useWorkspace(),recent=useView(ui.desktopRecent),opening=useView(ui.control("desktop-open")).disabled;
  return <section className="desktop-file-section desktop-projects" aria-labelledby="desktop-file-title">
    {recent?.length?<><div className="desktop-project-columns" aria-hidden="true"><span>{tr("画板名称")}</span><span>{tr("所在位置")}</span></div>
    <ul className="desktop-recent-list">
      {recent.map(path=>{
        const display=path.startsWith("\\\\?\\UNC\\")?"\\\\"+path.slice(8):path.startsWith("\\\\?\\")?path.slice(4):path;
        const split=Math.max(display.lastIndexOf("\\"),display.lastIndexOf("/"));
        const name=display.slice(split+1),folder=display.slice(0,split);
        return <li key={path}><button type="button" className="desktop-recent-row" title={display} aria-label={name+" · "+folder} disabled={opening}
          onClick={event=>ui.dispatch("desktop-recent-project","click",event.nativeEvent)} data-recent-project={path}>
          <span className="desktop-action-glyph"><HeaderGlyph name="document"/></span>
          <strong dir="auto">{name.replace(/\.mgcanvas$/i,"")||name}</strong>
          <small><bdi>{folder}</bdi></small>
          <HeaderGlyph name="chevron"/>
        </button></li>;
      })}
    </ul></>:<div className="desktop-file-empty">
      {recent?<><BrandDiagram/><span>{tr("新建画板或打开本地工程后，就能在这里继续编辑。")}</span></>:tr("正在读取最近工程…")}
    </div>}
  </section>;
}

function NoteList({recent=false}:{recent?:boolean}){
  const ui=useWorkspace(),all=useView(ui.desktopDrafts),message=useView(ui.desktopNoteMessage);
  const notes=all?.filter(item=>!item.deleted),trash=all?.filter(item=>item.deleted);
  if(recent&&!notes?.length)return null;
  return <section className="desktop-file-section desktop-notes">
    <h2>{tr("临时笔记")}</h2>
    {notes?.length?<ul className="desktop-recent-list">
      {notes.map(draft=><li key={draft.id} className="desktop-note-row">
        <button type="button" className="desktop-recent-row" onClick={event=>{
          event.currentTarget.closest("dialog")?.close();draft.restore();
        }}>
          <span className="desktop-action-glyph">{draft.thumbnail?<img alt="" src={"data:image/png;base64,"+draft.thumbnail}/>:<HeaderGlyph name="history"/>}</span>
          <span><strong dir="auto">{draft.title||tr("恢复未命名画板")}</strong><small>{new Date(draft.modified).toLocaleString()}</small></span>
          <HeaderGlyph name="chevron"/>
        </button>
        <button type="button" className="button" onClick={draft.move}>{tr("移入回收站")}</button>
      </li>)}
    </ul>:<p className="desktop-file-empty">{all?tr("没有可恢复的未命名画板。"):tr("正在读取恢复文件…")}</p>}
    <small role="status">{message}</small>
    {!recent&&!!trash?.length&&<><h2>{tr("回收站 · 保留 30 天")}</h2>
      <ul className="desktop-recent-list">{trash.map(note=><li key={note.id+note.deleted} className="desktop-note-row">
        <span>{tr("临时笔记")} · {new Date(note.modified).toLocaleString()}</span>
        <button type="button" className="button" onClick={note.move}>{tr("还原")}</button>
      </li>)}</ul></>}
  </section>;
}

function RecoverProjects(){
  return <>
    <NoteList/>
    <div className="desktop-file-cards">
      <DesktopAction command="desktop-legacy-open" label={tr("打开旧版现场")} glyph="history" description={tr("读取此设备上的旧版保存记录")}/>
    </div>
  </>;
}

function ExportProjects(){
  return <>
    <div className="desktop-file-cards">
      <DesktopAction command="project-export" label={tr("导出工程文件")} glyph="file" description={tr("含最近 3 版，可能保留已删除的文字和附件")} primary/>
      <DesktopAction command="project-export-editable" label={tr("导出易读工程")} glyph="file" description={tr("仅当前版，可用文本编辑器查看")}/>
      <DesktopAction command="project-export-markdown" label={tr("导出为 Markdown")} glyph="upload" description={tr("将整板内容写入 Markdown 文档")}/>
      <DesktopAction command="project-export-png" label={tr("导出画板为 PNG")} glyph="upload" description={tr("预览并设置背景、尺寸和留白")}/>
      <DesktopAction command="project-export-html" label={tr("导出画板为 HTML")} glyph="upload" description={tr("离线打开，可缩放的只读画板")}/>
    </div>
    <section className="desktop-file-section" aria-labelledby="desktop-mind-export-title">
      <h2 id="desktop-mind-export-title">{tr("导出脑图")}</h2>
      <div className="desktop-export-formats">
        <DesktopAction command="mind-export-pdf" label="PDF" glyph="upload"/>
        <DesktopAction command="mind-export-svg" label="SVG" glyph="upload"/>
        <DesktopAction command="mind-export-pptx" label="PowerPoint" glyph="upload"/>
      </div>
    </section>
  </>;
}

function DesktopFileCenter(){
  const page=useView(useWorkspace().desktopFilePage);
  return <dialog id="desktop-file-center" className="desktop-file-center" aria-labelledby="desktop-file-title">
    {page&&<FileCenterContent page={page}/>}
  </dialog>;
}

function StartFileActions({lite}:{lite:boolean}){
  const ui=useWorkspace();
  return <div className="desktop-file-actions">
    {!lite&&ui.projectFiles&&<DesktopAction command="project-open" label={tr("导入为副本")} glyph="import"/>}
    {ui.android&&<DesktopAction command="android-pick" label={tr("打开原文件")} glyph="file"/>}
    <DesktopAction command="open-project" label={ui.android?tr("导入为副本"):tr("打开文件")} glyph={ui.android?"import":"file"}/>
    {(ui.projectFiles||ui.offline||ui.android)&&<DesktopAction command="project-new" label={tr("新建画板")} glyph="plus"/>}
  </div>;
}

function FileCenterContent({page}:{page:DesktopFilePage}){
  const ui=useWorkspace(),title=useView(ui.control("project-title")).caption;
  const lite=useView(ui.mode)==="lite";
  const [version,setVersion]=useState<string>();
  const link=(id:DesktopFilePage)=><button type="button" className="desktop-menu-item"
    aria-current={page===id?"page":undefined} data-file-page={id}
    onClick={()=>{ui.desktopFilePage.set(id);document.getElementById("desktop-file-content")?.scrollTo(0,0);}}>
    <span className="desktop-action-glyph"><HeaderGlyph name={pages[id].glyph}/></span><span>{pages[id].label}</span>
  </button>;
  useEffect(()=>{
    if(ui.projectFiles)void getDesktopVersion().then(setVersion,()=>setVersion(tr("未知")));
  },[ui]);
  return (
    <div className="desktop-file-layout">
      <nav className="desktop-file-sidebar" aria-label={tr("文件操作")}>
        <form method="dialog">
          <button id="desktop-file-return" className="desktop-file-return" aria-label={tr("返回画板")} title={title}>
            <HeaderGlyph name="chevron"/><span>{tr("返回画板")}</span><kbd aria-hidden="true">Esc</kbd>
          </button>
        </form>
        <div className="desktop-file-links">
          {link("start")}{link("recover")}
          {!ui.webGuest&&<DesktopAction command="board-versions" label={tr("历史版本")} glyph="history"/>}
        </div>
        <div className="desktop-file-secondary">
          <span className="desktop-file-label">{tr("当前画板")}</span>
          <DesktopAction command="save" label={ui.android?tr("保存到应用内"):tr("保存")} glyph="save"/>
          {(ui.projectFiles||ui.offline||ui.android)&&<DesktopAction command="desktop-save-as" label={tr("另存为…")} glyph="file"/>}
          {ui.windows&&<DesktopAction command="desktop-pins" label={tr("钉到桌面…")} glyph="sticker-pin"/>}
          {ui.projectFiles&&<DesktopAction command="board-security" label={tr("画板安全")} glyph="lock"/>}
          {lite?<><DesktopAction command="tool-image" label={tr("插入图片")} glyph="image"/>
            <DesktopAction command="project-export-png" label={tr("导出图片")} glyph="upload"/></>:<>
            <DesktopAction command="mind-import-file" label={tr("导入脑图…")} glyph="mind"/>
            {link("export")}</>}
          {!ui.android&&<DesktopAction command="project-print" label={tr("打印…")} glyph="print"/>}
        </div>
        <div className="desktop-file-secondary desktop-file-help">
          {(ui.projectFiles||ui.offline)&&<DesktopAction command="practice-start" label={tr("入门练习")} glyph="layers"/>}
          {!lite&&!ui.android&&link("ai")}
          <DesktopAction command="desktop-settings-open" label={tr("设置")} glyph="settings"/>
          {ui.projectFiles&&<DesktopAction command="window-close" label={tr("关闭窗口")} glyph="close"/>}
          {version&&<p className="desktop-app-version">{tr("版本 ")}{version}</p>}
        </div>
      </nav>
      <div id="desktop-file-content" className="desktop-file-content">
        <div className="desktop-file-inner">
          <header className="desktop-file-heading">
            <h1 id="desktop-file-title">{pages[page].title}</h1>
            {page==="start"&&<StartFileActions lite={lite}/>}
          </header>
          {(page==="start"||page==="recover")&&(!ui.projectFiles?<BrowserCopies history={page==="recover"}/>:page==="start"?<><NoteList recent/><RecentProjects/></>:<RecoverProjects/>)}
          {page==="export"&&<ExportProjects/>}
          {page==="ai"&&<DesktopAiGuide/>}
        </div>
      </div>
    </div>
  );
}

function SettingsButton({lite}:{lite:boolean}){
  return <Control as="button" id="desktop-settings-open" type="button" className="workspace-command desktop-icon"
    aria-label={tr("设置")} title={tr("设置")} aria-controls={lite?"quick-settings":"desktop-settings"} aria-haspopup={lite?undefined:"dialog"}><HeaderGlyph name="settings"/></Control>;
}

function DesktopMore({lite,fullscreen}:{lite:boolean;fullscreen:boolean}){
  const ui=useWorkspace();
  const trigger=useRef<HTMLButtonElement>(null),[open,setOpen]=useState(false);
  const embedded=useView(ui.control("desktop-embed"))["aria-pressed"]===true;
  const onTop=useView(ui.control("desktop-always-on-top"))["aria-pressed"]===true;
  function close(menu:HTMLElement){
    const restore=menu.contains(document.activeElement);
    hidePopup(menu);
    if(restore)trigger.current?.focus({preventScroll:true});
  }
  function choices(menu:HTMLElement){
    return Array.from(menu.querySelectorAll<HTMLButtonElement>("button:enabled")).filter(b=>b.getClientRects().length);
  }
  return <>
    <button type="button" id="desktop-more" ref={trigger} className="workspace-command desktop-icon"
      title={tr("更多")} aria-label={tr("更多")} aria-expanded={open} aria-controls="desktop-more-menu" popoverTarget="desktop-more-menu">
      <HeaderGlyph name="more"/>
    </button>
    <div id="desktop-more-menu" {...autoPopup} role="group" aria-label={tr("更多")}
      onToggleCapture={event=>{
        const menu=event.currentTarget,visible=menu.matches(openPopover);
        setOpen(visible);
        // Keep the caret when a pointer opened More during an in-place edit.
        if(visible&&document.activeElement===trigger.current)choices(menu)[0]?.focus();
      }}
      onClickCapture={event=>{
        // A customized button can live outside this menu while React still owns it here.
        if(event.target instanceof Element&&event.currentTarget.contains(event.target)&&event.target.closest("button"))close(event.currentTarget);
      }}
      onKeyDown={event=>{
        const menu=event.currentTarget;
        if(!menu.contains(event.target as Node)||event.defaultPrevented||event.nativeEvent.isComposing)return;
        if(event.key==="Escape"){event.preventDefault();close(menu);return;}
        if(!["ArrowDown","ArrowUp","Home","End"].includes(event.key))return;
        event.preventDefault();
        const buttons=choices(menu),at=buttons.indexOf(document.activeElement as HTMLButtonElement);
        const index=event.key==="Home"?0:event.key==="End"?-1:at+(event.key==="ArrowDown"?1:-1);
        buttons.at(index%buttons.length)?.focus();
      }}>
      <ZenButton/><FullscreenButton/><SettingsButton lite={lite}/>
      <Control as="button" id="desktop-embed" className="workspace-command desktop-icon" type="button" hidden={fullscreen}
        aria-label={tr("嵌入桌面")} aria-pressed={embedded} title={embedded?tr("退出桌面嵌入"):tr("将整个画板嵌入桌面")}>
        <HeaderGlyph name="display"/>
      </Control>
      <Control as="button" id="desktop-always-on-top" className="workspace-command desktop-icon" type="button" hidden={fullscreen}
        aria-label={tr("始终置顶")} aria-pressed={onTop} title={onTop?tr("取消窗口置顶"):tr("始终置顶")}>
        <HeaderGlyph name="sticker-pin"/>
      </Control>
    </div>
  </>;
}

function DesktopWindowControls(){
  const ui=useWorkspace();
  const embedded=useView(ui.control("desktop-embed"))["aria-pressed"]===true;
  const maximized=useView(ui.control("desktop-maximize"))["data-maximized"]==="true";
  const maximizeLabel=maximized?tr("还原窗口"):tr("最大化");
  return <div className="desktop-window-controls" role="group" aria-label={tr("窗口控制")}>
    <Control as="button" id="desktop-minimize" className="desktop-window-button" type="button" title={tr("最小化")} aria-label={tr("最小化")}>
      <HeaderGlyph name="minus"/>
    </Control>
    <Control as="button" id="desktop-maximize" className="desktop-window-button" type="button" title={maximizeLabel} aria-label={maximizeLabel}>
      <HeaderGlyph name={maximized?"window-restore":"window-maximize"}/>
    </Control>
    <Control as="button" id="desktop-close" className="desktop-window-button desktop-window-close" type="button" title={embedded?tr("关闭编辑窗口后返回桌面"):tr("关闭窗口")} aria-label={embedded?tr("关闭编辑窗口后返回桌面"):tr("关闭窗口")}>
      <HeaderGlyph name="close"/>
    </Control>
  </div>;
}

const ShareButton=memo(function ShareButton(){
  const {caption,active,panel}=useView(useWorkspace().shareButton);
  return <><Control as="button" type="button" id="desktop-share" className="workspace-command desktop-icon"
    aria-haspopup="dialog" aria-controls="desktop-share-panel" aria-label={active?tr("共享 · ")+caption:tr("共享")} title={active?caption+tr(" · 管理共享"):tr("共享画板")}
    data-active={active?"true":undefined}>
    <HeaderGlyph name="people"/>
    <span>{caption}</span>
  </Control>{panel}</>;
});

function DesktopFileName(){
  const ui=useWorkspace(),{caption=tr("画板"),disabled}=useView(ui.control("desktop-rename"));
  const encrypted=useView(ui.control("board-security"))["aria-pressed"];
  const [original,edit]=useState<string>();
  if(original===undefined)return <button type="button" className="desktop-file-name" dir="auto"
    disabled={disabled} title={caption+tr(" · 点击重命名")} aria-label={tr("重命名文件，")+caption}
    onClick={()=>edit(caption)}>
    {encrypted&&<span className="board-secure-label">{tr("已加密")}</span>}{caption}
    <HeaderGlyph name="ink-pen"/>
  </button>;
  return <input id="desktop-filename" className="desktop-file-name" aria-label={tr("文件名")} dir="auto"
    defaultValue={original} autoFocus autoComplete="off" spellCheck={false}
    onFocus={event=>event.currentTarget.select()}
    onKeyDown={event=>{
      event.stopPropagation();
      if(event.nativeEvent.isComposing||event.keyCode===229)return;
      if(event.key!=="Enter"&&event.key!=="Escape")return;
      event.preventDefault();
      if(event.key==="Escape")event.currentTarget.value=original;
      ui.dispatch("desktop-rename","keydown",event.nativeEvent);
    }}
    onBlur={event=>{
      edit(undefined);
      if(event.currentTarget.value!==original)ui.dispatch("desktop-rename","blur",event.nativeEvent);
    }}/>;
}

function OutlineSettings(){
  const ui=useWorkspace();
  if(!useView(ui.mindOutline)?.body)return null;
  return <button type="button" className="workspace-command layout-outline-settings" title={tr("设置")} aria-label={tr("设置")}
    onClick={e=>ui.dispatch("desktop-settings-open","click",e.nativeEvent)}><HeaderGlyph name="settings"/></button>;
}

function ProjectName(){
  const ui=useWorkspace(),title=useView(ui.control("project-title")).caption;
  return <span id={ui.android?"project-title":undefined} className="desktop-file-name" dir="auto">{title}</span>;
}

export function DesktopWorkspaceChrome({cli,onPreview}:{cli:boolean;onPreview?:()=>void}){
  const ui=useWorkspace(),status=useView(ui.control("status"));
  const lite=useView(ui.mode)==="lite";
  const fullscreen=useView(ui.control("fullscreen"))["aria-pressed"]===true;
  const dragRegion=ui.windows&&!fullscreen?"":undefined;
  return <>
    <header className="desktop-toolbar" aria-label={tr("工作台菜单")} data-tauri-drag-region={dragRegion}>
      <Control as="button" id="desktop-start" className="workspace-command desktop-brand" type="button" title={tr("查看最近画板")}
        aria-label={tr("图个明白，查看最近画板")} aria-haspopup="dialog" aria-controls="desktop-file-center">
        <BrandMark/><BrandWordmark/>
      </Control>
      <nav className="desktop-toolbar-nav" aria-label={tr("主菜单")}>
        <Control as="button" id="desktop-file" className="workspace-command" type="button" aria-haspopup="dialog" aria-controls="desktop-file-center">{tr("文件")}</Control>
        <DesktopCanvasMenu kind="edit" label={tr("编辑")}/>
        <DesktopCanvasMenu kind="arrange" label={tr("排列")}/>
      </nav>
      <div className="desktop-toolbar-tools" role="group" aria-label={tr("快捷操作")}>
        {onPreview&&<button className="workspace-command" type="button" onClick={onPreview}>{tr("预览")}</button>}
        {(onPreview||cli)&&<DesktopAction command="save" label={onPreview?tr("另存为"):tr("保存到工程文件")} glyph="save" icon/>}
        <Control as="button" id="desktop-export" className="workspace-command desktop-icon" type="button"
          title={lite?tr("导出图片"):tr("导出")} aria-label={lite?tr("导出图片"):tr("导出")} aria-haspopup="dialog" aria-controls={lite?"png-export-dialog":"desktop-file-center"}><HeaderGlyph name="upload"/></Control>
      </div>
      <div className="desktop-toolbar-project" data-tauri-drag-region={dragRegion} title={status.caption}>
        <span className="desktop-name-anchor" style={{display:"contents"}}>
          {ui.projectFiles||ui.offline?<DesktopFileName/>:<ProjectName/>}
        </span>
        <span id={ui.android?"status":undefined} role="status" data-workspace={status["data-workspace"]} className="desktop-save-state" data-tauri-drag-region={dragRegion}>{status["data-save-label"]}</span>
      </div>
      <div className="desktop-toolbar-settings" role="group" aria-label={tr("工作台设置")}>
        {ui.android&&<BoardFindButton/>}
        {!ui.projectFiles&&<Control as="button" id="toggle-layers" className="workspace-command desktop-icon" type="button" aria-label={tr("图层")}
          title={tr("图层")} aria-controls="layers-panel" aria-expanded="false"><HeaderGlyph name="layers"/></Control>}
        {(ui.projectFiles||ui.android||ui.webGuest)&&<ShareButton/>}
        {!ui.windows&&!ui.android&&<><ZenButton/><FullscreenButton/></>}
        {!ui.windows&&<SettingsButton lite={lite}/>}
      </div>
      {ui.windows&&<DesktopMore lite={lite} fullscreen={fullscreen}/>}
      <OutlineSettings/>
      {ui.windows&&!fullscreen&&<DesktopWindowControls/>}
    </header>
    <DesktopFileCenter/>
  </>;
}

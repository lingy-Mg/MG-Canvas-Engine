import {useEffect,useState} from "react";
import {getDesktopVersion} from "../desktop-bridge.ts";
import {BrandMark} from "./BrandMark.tsx";
import {Control,useView,useWorkspace} from "./Controls.tsx";
import {DesktopAiGuide} from "./DesktopAiGuide.tsx";
import {HeaderGlyph,WorkspaceViewMenu} from "./HeaderCanvasActions.tsx";
import type {DesktopFilePage} from "./workspace-ui.ts";

const pages:Record<DesktopFilePage,{label:string;title:string;glyph:string}>={
  start:{label:"最近打开",title:"最近打开",glyph:"history"},
  recover:{label:"恢复",title:"恢复画板",glyph:"layers"},
  export:{label:"导出",title:"导出画板",glyph:"upload"},
  ai:{label:"AI 使用指南",title:"如何使用 AI",glyph:"sparkles"},
};

function DesktopAction({command,label,glyph,shortcut,description,icon=false,primary=false}:{
  command:string;label:string;glyph:string;shortcut?:string;description?:string;icon?:boolean;primary?:boolean;
}){
  const ui=useWorkspace(),{disabled}=useView(ui.control(command==="open-project"?"desktop-open":command));
  return <button type="button" className={icon?"workspace-command desktop-icon":description?`desktop-file-card${primary?" primary-card":""}`:"desktop-menu-item"}
    disabled={disabled} data-workbench-command={command} aria-label={icon?label:undefined}
    title={shortcut?`${label}（${shortcut}）`:icon?label:undefined} aria-keyshortcuts={shortcut?.replace("Ctrl","Control")}
    onClick={event=>ui.dispatch("workbench-command-"+command,"click",event.nativeEvent)}>
    <span className="desktop-action-glyph"><HeaderGlyph name={glyph}/></span>
    {!icon&&(description?<span><strong>{label}</strong><small>{description}</small></span>:<span>{label}</span>)}
    {!icon&&shortcut&&<kbd aria-hidden="true">{shortcut}</kbd>}
  </button>;
}

function RecentProjects(){
  const ui=useWorkspace(),recent=useView(ui.desktopRecent),opening=useView(ui.control("desktop-open")).disabled;
  return <section className="desktop-file-section desktop-projects" aria-labelledby="desktop-file-title">
    {recent?.length?<><div className="desktop-project-columns" aria-hidden="true"><span>画板名称</span><span>所在位置</span></div>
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
    </ul></>:<p className="desktop-file-empty">{recent?"还没有最近画板。新建画板或打开本地工程后，会在这里显示。":"正在读取最近工程…"}</p>}
  </section>;
}

function RecoverProjects(){
  const ui=useWorkspace(),drafts=useView(ui.desktopDrafts);
  return <>
    <section className="desktop-file-section" aria-labelledby="desktop-drafts-title">
      <h2 id="desktop-drafts-title">未命名画板</h2>
      {drafts?.length?<ul className="desktop-recent-list">
        {drafts.map(draft=><li key={draft.id}><button type="button" className="desktop-recent-row" onClick={event=>{
          event.currentTarget.closest("dialog")?.close();
          draft.restore();
        }}><span className="desktop-action-glyph"><HeaderGlyph name="history"/></span>
          <span><strong>恢复未命名画板</strong><small>{new Date(draft.modified).toLocaleString()}</small></span>
        </button></li>)}
      </ul>:<p className="desktop-file-empty">{drafts?"没有可恢复的未命名画板。":"正在读取恢复文件…"}</p>}
    </section>
    <div className="desktop-file-cards">
      <DesktopAction command="desktop-legacy-open" label="打开旧版现场" glyph="history" description="读取此设备上的旧版保存记录"/>
    </div>
  </>;
}

function ExportProjects(){
  return <>
    <div className="desktop-file-cards">
      <DesktopAction command="project-export" label="导出工程文件" glyph="file" description="含画板、图片和附件的 .mgcanvas 工程副本" primary/>
      <DesktopAction command="project-export-editable" label="导出易读工程" glyph="file" description="可用文本编辑器查看的 .mgcanvas 工程"/>
      <DesktopAction command="project-export-markdown" label="导出为 Markdown" glyph="upload" description="将整板内容写入 Markdown 文档"/>
      <DesktopAction command="project-export-png" label="导出画板为 PNG" glyph="upload" description="选择倍率，保存整板图像"/>
      <DesktopAction command="project-export-html" label="导出画板为 HTML" glyph="upload" description="离线打开，可缩放的只读画板"/>
    </div>
    <section className="desktop-file-section" aria-labelledby="desktop-mind-export-title">
      <h2 id="desktop-mind-export-title">导出脑图</h2>
      <div className="desktop-export-formats">
        <DesktopAction command="mind-export-pdf" label="PDF" glyph="upload"/>
        <DesktopAction command="mind-export-svg" label="SVG" glyph="upload"/>
        <DesktopAction command="mind-export-pptx" label="PowerPoint" glyph="upload"/>
      </div>
    </section>
  </>;
}

function DesktopFileCenter(){
  const ui=useWorkspace(),page=useView(ui.desktopFilePage),title=useView(ui.control("project-title")).caption;
  const [version,setVersion]=useState<string>();
  const link=(id:DesktopFilePage)=><button type="button" className="desktop-menu-item"
    aria-current={page===id?"page":undefined} data-file-page={id}
    onClick={()=>{ui.desktopFilePage.set(id);document.getElementById("desktop-file-content")?.scrollTo(0,0);}}>
    <span className="desktop-action-glyph"><HeaderGlyph name={pages[id].glyph}/></span><span>{pages[id].label}</span>
  </button>;
  useEffect(()=>{
    void getDesktopVersion().then(setVersion,()=>setVersion("未知"));
  },[]);
  return <dialog id="desktop-file-center" className="desktop-file-center" aria-labelledby="desktop-file-title">
    <div className="desktop-file-layout">
      <nav className="desktop-file-sidebar" aria-label="文件操作">
        <form method="dialog">
          <button id="desktop-file-return" className="desktop-file-return" aria-label="返回画板" title={title}>
            <HeaderGlyph name="chevron"/><span>返回画板</span><kbd aria-hidden="true">Esc</kbd>
          </button>
        </form>
        <div className="desktop-file-links">
          {link("start")}{link("recover")}
        </div>
        <div className="desktop-file-secondary">
          <span className="desktop-file-label">当前画板</span>
          <DesktopAction command="save" label="保存" glyph="save" shortcut="Ctrl+S"/>
          <DesktopAction command="desktop-save-as" label="另存为…" glyph="file" shortcut="Ctrl+Shift+S"/>
          <DesktopAction command="mind-import-file" label="导入脑图…" glyph="mind"/>
          {link("export")}
        </div>
        <div className="desktop-file-secondary desktop-file-help">
          <DesktopAction command="practice-start" label="入门练习" glyph="layers"/>
          {link("ai")}
          <DesktopAction command="desktop-settings-open" label="设置" glyph="settings"/>
          <DesktopAction command="window-close" label="关闭窗口" glyph="close" shortcut="Ctrl+W"/>
          {version&&<p className="desktop-app-version">版本 {version}</p>}
        </div>
      </nav>
      <div id="desktop-file-content" className="desktop-file-content">
        <div className="desktop-file-inner">
          <header className="desktop-file-heading">
            <h1 id="desktop-file-title">{pages[page].title}</h1>
            {page==="start"&&<div className="desktop-file-actions">
              <DesktopAction command="project-open" label="导入为副本" glyph="import"/>
              <DesktopAction command="open-project" label="打开文件" glyph="file" shortcut="Ctrl+O"/>
              <DesktopAction command="project-new" label="新建画板" glyph="plus" shortcut="Ctrl+N"/>
            </div>}
          </header>
          {page==="start"&&<RecentProjects/>}
          {page==="recover"&&<RecoverProjects/>}
          {page==="export"&&<ExportProjects/>}
          {page==="ai"&&<DesktopAiGuide/>}
        </div>
      </div>
    </div>
  </dialog>;
}

function DesktopWindowControls(){
  const ui=useWorkspace();
  const maximized=useView(ui.control("desktop-maximize"))["data-maximized"]==="true";
  const maximizeLabel=maximized?"还原窗口":"最大化";
  return <div className="desktop-window-controls" role="group" aria-label="窗口控制">
    <Control as="button" id="desktop-minimize" className="desktop-window-button" type="button" title="最小化" aria-label="最小化">
      <HeaderGlyph name="minus"/>
    </Control>
    <Control as="button" id="desktop-maximize" className="desktop-window-button" type="button" title={maximizeLabel} aria-label={maximizeLabel}>
      <HeaderGlyph name={maximized?"window-restore":"window-maximize"}/>
    </Control>
    <Control as="button" id="desktop-close" className="desktop-window-button desktop-window-close" type="button" title="关闭窗口" aria-label="关闭窗口">
      <HeaderGlyph name="close"/>
    </Control>
  </div>;
}

export function DesktopWorkspaceChrome(){
  const ui=useWorkspace(),title=useView(ui.control("project-title")),status=useView(ui.control("status"));
  return <>
    <header className="desktop-toolbar" aria-label="工作台菜单">
      <Control as="button" id="desktop-start" className="workspace-command desktop-brand" type="button" title="开始"
        aria-label="开始" aria-haspopup="dialog" aria-controls="desktop-file-center"><BrandMark/><span>图个明白</span></Control>
      <nav className="desktop-toolbar-nav" aria-label="主菜单">
        <Control as="button" id="desktop-file" className="workspace-command" type="button" aria-haspopup="dialog" aria-controls="desktop-file-center">文件</Control>
        <details className="header-disclosure" name="workspace-header">
          <summary className="workspace-command">编辑<HeaderGlyph name="chevron"/></summary>
          <div className="header-popover desktop-toolbar-popover">
            <DesktopAction command="undo" label="撤销画布编辑" glyph="undo" shortcut="Ctrl+Z"/>
            <DesktopAction command="redo" label="重做画布编辑" glyph="redo" shortcut="Ctrl+Y"/>
          </div>
        </details>
        <details className="header-disclosure" name="workspace-header">
          <summary className="workspace-command">视图<HeaderGlyph name="chevron"/></summary>
          <div className="header-popover desktop-toolbar-popover">
            <DesktopAction command="zoom-in" label="放大" glyph="plus"/>
            <DesktopAction command="zoom-out" label="缩小" glyph="minus"/>
            <DesktopAction command="zoom-reset" label="实际大小 (100%)" glyph="display"/>
            <DesktopAction command="fit" label="适配画布" glyph="fit"/>
            <DesktopAction command="view-options" label="视图设置…" glyph="sliders"/>
          </div>
        </details>
      </nav>
      <div className="desktop-toolbar-tools" role="group" aria-label="快捷操作">
        <DesktopAction command="save" label="保存到工程文件" glyph="save" shortcut="Ctrl+S" icon/>
        <DesktopAction command="undo" label="撤销" glyph="undo" shortcut="Ctrl+Z" icon/>
        <DesktopAction command="redo" label="重做" glyph="redo" shortcut="Ctrl+Y" icon/>
      </div>
      <div className="desktop-toolbar-project" data-tauri-drag-region="deep"
        title={status.caption?`${title.caption??"画板"} · ${status.caption}`:title.caption}>
        <strong dir="auto">{title.caption??"画板"}</strong>
        <span className="desktop-save-state">{status["data-save-label"]}</span>
      </div>
      <div className="desktop-toolbar-settings" role="group" aria-label="工作台设置">
        <Control as="button" id="desktop-export" className="workspace-command" type="button" aria-haspopup="dialog" aria-controls="desktop-file-center">
          <HeaderGlyph name="upload"/>导出
        </Control>
        <Control as="button" id="toggle-mind-properties" type="button" className="workspace-command desktop-icon"
          title="属性面板（Alt+F10）" aria-label="属性面板" aria-controls="mind-quick-panel" aria-keyshortcuts="Alt+F10" disabled><HeaderGlyph name="properties"/></Control>
        <Control as="button" id="desktop-settings-open" type="button" className="workspace-command desktop-icon"
          aria-label="设置" title="设置" aria-haspopup="dialog" aria-controls="desktop-settings"><HeaderGlyph name="settings"/></Control>
        <WorkspaceViewMenu floating/>
      </div>
      <DesktopWindowControls/>
    </header>
    <DesktopFileCenter/>
  </>;
}

import {AndroidBoards} from "./AndroidBoards.tsx";
import {tr} from "../i18n.ts";
import {BrandMark} from "./BrandMark.tsx";
import {Control,useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";
import {SettingsPanel} from "./SettingsPanel.tsx";
import {liteCommand} from "../workspace-mode.ts";

const recoveryCopies=["other","legacy","fourth","fifth","sixth","seventh","eighth","ninth","tenth","eleventh"];

function PhoneAction({command,label,icon,hint,accessibleLabel}:{
  command:string;label:string;icon:string;hint?:string;accessibleLabel?:string;
}){
  const ui=useWorkspace(),state=useView(ui.control(command));
  if(useView(ui.mode)==="lite"&&!liteCommand(command))return null;
  return <button type="button" className="phone-action" data-command={command}
    aria-label={accessibleLabel} disabled={state.disabled} hidden={state.hidden}
    aria-pressed={state["aria-pressed"]??state.selected}
    onClick={event=>{
      event.currentTarget.closest("dialog")?.close();
      ui.dispatch(command,"click",event.nativeEvent);
    }}>
    <span className="phone-action-icon"><HeaderGlyph name={icon}/></span>
    <span className="phone-action-label">{state.caption??label}</span>
    {hint&&<small>{hint}</small>}
  </button>;
}

function PhoneMenuDocument(){
  const ui=useWorkspace(),title=useView(ui.control("project-title")).caption??tr("画板");
  const status=useView(ui.control("status"));
  return <div className="phone-menu-document">
    <div className="phone-document-type">{tr("当前画板")}</div>
    <h1 dir="auto" title={title}>{title}</h1>
    <span className="phone-document-status" role="status" title={status.caption} data-state={status["data-workspace"]}>
      {status.caption??tr("未保存")}
    </span>
    <div className="phone-board-mark" aria-hidden="true"><BrandMark/></div>
  </div>;
}

function PhoneEdit(){
  const zoom=useView(useWorkspace().control("zoom-read")).caption;
  return <section className="phone-edit-section" aria-labelledby="phone-edit-title">
    <div className="phone-section-heading">
      <h2 id="phone-edit-title">{tr("编辑")}</h2>
      <span className="phone-edit-scale">{tr("缩放 ")}<output aria-label={tr("当前缩放比例")}>{zoom??"100%"}</output></span>
    </div>
    <div className="phone-edit-tools">
      <PhoneAction command="toggle-layers" label={tr("图层")} icon="layers"/>
      <PhoneAction command="phone-copy" label={tr("复制")} accessibleLabel={tr("复制所选对象")} icon="copy"/>
      <PhoneAction command="phone-paste" label={tr("粘贴")} icon="import"/>
      <PhoneAction command="undo" label={tr("撤销")} icon="undo"/>
      <PhoneAction command="redo" label={tr("重做")} icon="redo"/>
    </div>
    <PhoneAction command="board-find" label={tr("查找画板")} icon="search"/>
    <PhoneAction command="tool-multi" label={tr("多选")} icon="select"/>
    <PhoneAction command="phone-object-actions" label={tr("所选对象的操作")} icon="sliders"/>
    <PhoneAction command="tool-element-notes" label={tr("备注")} icon="note"/>
  </section>;
}

function PhoneExports(){
  return <section className="phone-export-section" aria-labelledby="phone-export-title">
    <div className="phone-section-heading"><h2 id="phone-export-title">{tr("导出")}</h2></div>
    <div className="phone-action-list phone-export-list">
      <PhoneAction command="project-export" icon="save" label={tr("工程文件")} accessibleLabel={tr("导出工程文件")} hint={tr("含历史和旧附件")}/>
      <PhoneAction command="project-export-png" icon="image" label={tr("画板图片")} accessibleLabel={tr("导出画板图片为 PNG")} hint=".png"/>
      <PhoneAction command="project-export-html" icon="document" label={tr("只读画板")} accessibleLabel={tr("导出画板为 HTML")} hint=".html"/>
      <PhoneAction command="project-export-markdown" icon="document" label={tr("Markdown 文档")} accessibleLabel={tr("导出 Markdown 文档")} hint=".md"/>
      <PhoneAction command="project-export-editable" icon="edit" label={tr("易读工程")} accessibleLabel={tr("导出易读工程")} hint={tr("仅当前版")}/>
    </div>
  </section>;
}

function PhoneRecovery(){
  const {hidden}=useView(useWorkspace().control("file-recovery"));
  return <details className="phone-menu-history" hidden={hidden}>
    <summary><HeaderGlyph name="history"/>{tr("本地保存历史")}<HeaderGlyph name="chevron"/></summary>
    <div className="phone-action-list">
      <PhoneAction command="open" label={tr("重开最近保存")} icon="history"/>
      {recoveryCopies.map(copy=><PhoneAction key={copy} command={"open-"+copy} label={tr("打开已保存的画板")} icon="history"/>)}
    </div>
  </details>;
}

function PhoneOverview(){
  return <div className="phone-menu-overview">
    <section className="phone-board-section" aria-label={tr("画板文件")}>
      <PhoneMenuDocument/>
      <div className="phone-file-actions">
        <PhoneAction command="project-new" label={tr("新建画板")} icon="plus"/>
        <PhoneAction command="android-pick" label={tr("打开原文件")} icon="file"/>
        <PhoneAction command="project-open" label={tr("导入为副本")} icon="import"/>
        <PhoneAction command="board-versions" label={tr("历史版本")} icon="history"/>
        {useView(useWorkspace().mode)==="lite"&&<PhoneAction command="tool-image" label={tr("插入图片")} icon="image"/>}
      </div>
    </section>
    <AndroidBoards/>
    <PhoneEdit/>
    <PhoneExports/>
    <PhoneRecovery/>
  </div>;
}

export function PhoneCommandSheet(){
  const ui=useWorkspace(),page=useView(ui.androidMenuPage),share=useView(ui.shareButton);
  return <dialog id="phone-menu" className="phone-sheet" aria-label={tr("菜单")} data-settings={page!=="menu"||undefined}>
    <header className="phone-menu-header">
      <div className="phone-menu-toolbar">
        <Control as="button" id="phone-menu-close" className="phone-back" type="button" autoFocus>
          <HeaderGlyph name="chevron"/>{page==="settings"?tr("返回菜单"):tr("返回画板")}
        </Control>
        {page==="menu"&&<Control as="button" id="phone-menu-share" className="phone-settings-entry" type="button"
          aria-haspopup="dialog" aria-controls="desktop-share-panel">
          <HeaderGlyph name="people"/>{share.active?share.caption:tr("共享")}</Control>}
        {page==="menu"&&<Control as="button" id="phone-menu-settings" className="phone-settings-entry" type="button">
          <HeaderGlyph name="settings"/>{tr("设置")}</Control>}
      </div>
    </header>
    <div className="phone-menu-content" id="phone-menu-content">
      {page==="settings"?<SettingsPanel surface="android" phone/>:<PhoneOverview/>}
    </div>
  </dialog>;
}

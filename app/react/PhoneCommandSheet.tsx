import {BrandMark} from "./BrandMark.tsx";
import {Control,useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";
import {SettingsPanel} from "./SettingsPanel.tsx";

const recoveryCopies=["other","legacy","fourth","fifth","sixth","seventh","eighth","ninth","tenth","eleventh"];

function PhoneAction({command,label,icon,hint,accessibleLabel}:{
  command:string;label:string;icon:string;hint?:string;accessibleLabel?:string;
}){
  const ui=useWorkspace(),state=useView(ui.control(command));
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
  const ui=useWorkspace(),title=useView(ui.control("project-title")).caption??"画板";
  const status=useView(ui.control("status"));
  return <div className="phone-menu-document">
    <div className="phone-document-type">当前画板</div>
    <h1 dir="auto" title={title}>{title}</h1>
    <span className="phone-document-status" role="status" title={status.caption} data-state={status["data-workspace"]}>
      {status.caption??"未保存"}
    </span>
    <div className="phone-board-mark" aria-hidden="true"><BrandMark/></div>
  </div>;
}

function PhoneEdit(){
  const zoom=useView(useWorkspace().control("zoom-read")).caption;
  return <section className="phone-edit-section" aria-labelledby="phone-edit-title">
    <div className="phone-section-heading">
      <h2 id="phone-edit-title">编辑</h2>
      <span className="phone-edit-scale">缩放 <output aria-label="当前缩放比例">{zoom??"100%"}</output></span>
    </div>
    <div className="phone-edit-tools">
      <PhoneAction command="toggle-layers" label="图层" icon="layers"/>
      <PhoneAction command="phone-copy" label="复制" accessibleLabel="复制所选对象" icon="copy"/>
      <PhoneAction command="phone-paste" label="粘贴" icon="import"/>
      <PhoneAction command="undo" label="撤销" icon="undo"/>
      <PhoneAction command="redo" label="重做" icon="redo"/>
    </div>
    <PhoneAction command="tool-multi" label="多选" icon="select"/>
    <PhoneAction command="phone-object-actions" label="所选对象的操作" icon="sliders"/>
    <PhoneAction command="tool-element-notes" label="备注" icon="note"/>
  </section>;
}

function PhoneExports(){
  return <section className="phone-export-section" aria-labelledby="phone-export-title">
    <div className="phone-section-heading"><h2 id="phone-export-title">导出</h2></div>
    <div className="phone-action-list phone-export-list">
      <PhoneAction command="project-export" icon="save" label="工程文件" accessibleLabel="导出工程文件" hint=".mgcanvas"/>
      <PhoneAction command="project-export-png" icon="image" label="画板图片" accessibleLabel="导出画板图片为 PNG" hint=".png"/>
      <PhoneAction command="project-export-html" icon="document" label="只读画板" accessibleLabel="导出画板为 HTML" hint=".html"/>
      <PhoneAction command="project-export-markdown" icon="document" label="Markdown 文档" accessibleLabel="导出 Markdown 文档" hint=".md"/>
      <PhoneAction command="project-export-editable" icon="edit" label="易读工程" accessibleLabel="导出易读工程" hint="文本格式"/>
    </div>
  </section>;
}

function PhoneRecovery(){
  const {hidden}=useView(useWorkspace().control("file-recovery"));
  return <details className="phone-menu-history" hidden={hidden}>
    <summary><HeaderGlyph name="history"/>本地保存历史<HeaderGlyph name="chevron"/></summary>
    <div className="phone-action-list">
      <PhoneAction command="open" label="重开最近保存" icon="history"/>
      {recoveryCopies.map(copy=><PhoneAction key={copy} command={"open-"+copy} label="打开已保存的画板" icon="history"/>)}
    </div>
  </details>;
}

function PhoneOverview(){
  return <div className="phone-menu-overview">
    <section className="phone-board-section" aria-label="画板文件">
      <PhoneMenuDocument/>
      <div className="phone-file-actions">
        <PhoneAction command="project-new" label="新建画板" icon="plus"/>
        <PhoneAction command="project-open" label="打开文件" icon="file"/>
      </div>
    </section>
    <PhoneEdit/>
    <PhoneExports/>
    <PhoneRecovery/>
  </div>;
}

export function PhoneCommandSheet(){
  const page=useView(useWorkspace().androidMenuPage);
  return <dialog id="phone-menu" className="phone-sheet" aria-label="菜单" data-settings={page!=="menu"||undefined}>
    <header className="phone-menu-header">
      <div className="phone-menu-toolbar">
        <Control as="button" id="phone-menu-close" className="phone-back" type="button" autoFocus>
          <HeaderGlyph name="chevron"/>{page==="settings"?"返回菜单":"返回画板"}
        </Control>
        {page==="menu"&&<Control as="button" id="phone-menu-settings" className="phone-settings-entry" type="button">
          <HeaderGlyph name="settings"/>设置
        </Control>}
      </div>
    </header>
    <div className="phone-menu-content" id="phone-menu-content">
      {page==="menu"?<PhoneOverview/>:<SettingsPanel surface="android"/>}
    </div>
  </dialog>;
}

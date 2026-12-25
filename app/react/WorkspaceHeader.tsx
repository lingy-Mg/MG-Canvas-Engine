import {tr} from "../i18n.ts";
import {Control,useView,useWorkspace} from "./Controls.tsx";
import {BrandMark} from "./BrandMark.tsx";
import {HeaderCanvasActions,HeaderGlyph} from "./HeaderCanvasActions.tsx";
import {alternateCopyButtons} from "./workspace-ui.ts";
import type {EmbeddedWorkspace} from "../embedded-workspace.ts";

export function WorkspaceHeader({android=false,portable}:{android?:boolean;portable?:EmbeddedWorkspace}){
  const ui=useWorkspace(),lite=useView(ui.mode)==="lite";
  const onPreview=portable?.preview;
  const saveLabel=portable&&!portable.obsidian?tr("另存为"):android?tr("保存工程副本"):tr("保存");
  return <header className="header">
    <div className="header-document" role="group" aria-label={tr("文件")}>
      <Control as="details" id="file-history" className="header-disclosure" name="workspace-header">
        <summary className="workspace-command" title={tr("文件")} aria-label={tr("文件")} aria-controls="file-actions">
          <BrandMark/><span className="header-command-label">{tr("文件")}</span><HeaderGlyph name="chevron"/>
        </summary>
        <div id="file-actions" className="header-popover header-file-actions">
          {lite&&<button type="button" className="header-file-action" onClick={event=>{
            event.currentTarget.closest("details")!.open=false;
            ui.dispatch("tool-image","click",event.nativeEvent);
          }}><HeaderGlyph name="image"/>{tr("插入图片")}</button>}
          <Control as="button" id="project-new" className="header-file-action" type="button" hidden title={android||lite?tr("新建画板"):tr("在新窗口新建文件")}><HeaderGlyph name="plus"/>{android||lite?tr("新建画板"):tr("新建文件")}</Control>
          <Control as="button" id="desktop-open" className="header-file-action" type="button" hidden><HeaderGlyph name="file"/>{tr("打开工程…")}</Control>
          <Control as="button" id="project-open" className="header-file-action" type="button" title={tr("导入项目文件")} aria-label={tr("导入")}><HeaderGlyph name="import"/>{tr("导入文件…")}</Control>
          <Control as="button" id="project-export" className="header-file-action" type="button" title={tr("导出项目文件")} aria-label={tr("导出")} hidden={android}><HeaderGlyph name="upload"/>{tr("导出工程文件…")}</Control>
          <Control as="button" id="project-export-editable" className="header-file-action" type="button"><HeaderGlyph name="upload"/>{tr("导出易读工程…")}</Control>
          <Control as="button" id="project-export-markdown" className="header-file-action" type="button"><HeaderGlyph name="upload"/>{tr("导出为 Markdown…")}</Control>
          <Control as="button" id="project-export-png" className="header-file-action" type="button"><HeaderGlyph name="upload"/>{tr("导出画板为 PNG…")}</Control>
          <Control as="button" id="project-export-html" className="header-file-action" type="button"><HeaderGlyph name="upload"/>{tr("导出画板为 HTML…")}</Control>
          {!android&&<Control as="button" id="project-print" className="header-file-action" type="button"><HeaderGlyph name="print"/>{tr("打印…")}</Control>}
          <Control as="button" id="desktop-save-as" className="header-file-action" type="button" hidden><HeaderGlyph name="save"/>{tr("另存为…")}</Control>
          <Control as="button" id="desktop-settings-open" className="header-file-action" type="button" hidden><HeaderGlyph name="sliders"/>{tr("设置")}</Control>
          {android&&<Control as="button" id="tablet-settings-open" className="header-file-action" type="button"
            aria-haspopup="dialog" aria-controls="phone-menu"><HeaderGlyph name="settings"/>{tr("设置")}</Control>}
          <Control as="button" id="desktop-drafts-open" className="header-file-action" type="button" hidden><HeaderGlyph name="history"/>{tr("恢复未命名画板…")}</Control>
          <Control as="button" id="desktop-legacy-open" className="header-file-action" type="button" hidden><HeaderGlyph name="history"/>{tr("打开旧版现场…")}</Control>
          <Control id="file-recovery" className="header-file-history">
            <div className="header-section-label">{tr("保存历史")}</div>
            <Control as="button" id="open" className="header-file-action" type="button" title={tr("打开最近保存的画板")}>{tr("重开最近保存")}</Control>
            {alternateCopyButtons.map(id=><Control key={id} as="button" id={id} className="header-file-action" type="button" hidden/>)}
          </Control>
        </div>
      </Control>
      <div className="header-project">
        <Control as="strong" id="project-title" dir="auto">{tr("画板")}</Control>
        <Control as="span" id="status" role="status" aria-live="polite">{tr("未保存")}</Control>
      </div>
      {onPreview&&<button className="workspace-command" type="button" onClick={onPreview}>{tr("预览")}</button>}
      <Control as="button" id="save" className="workspace-command header-save" type="button" aria-label={saveLabel} title={android?tr("保存工程副本…"):saveLabel}>
        <HeaderGlyph name="save"/><span className="header-command-label">{android?tr("保存副本"):saveLabel}</span>
      </Control>
    </div>
    {lite&&<LiteAction command="project-export-png" label={tr("导出图片")} icon="upload"/>}
    <HeaderCanvasActions android={android}/>
  </header>;
}
function LiteAction({command,label,icon}:{command:string;label:string;icon:string}){
  const ui=useWorkspace(),state=useView(ui.control(command));
  return <button type="button" className="workspace-command lite-action" title={label} aria-label={label}
    disabled={!!state.disabled} onClick={e=>ui.dispatch(command,"click",e.nativeEvent)}><HeaderGlyph name={icon}/></button>;
}

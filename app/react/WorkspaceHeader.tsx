import {Control} from "./Controls.tsx";
import {BrandMark} from "./BrandMark.tsx";
import {HeaderCanvasActions,HeaderGlyph} from "./HeaderCanvasActions.tsx";

const localCopies=["other","legacy","fourth","fifth","sixth","seventh","eighth","ninth"] as const;

export function WorkspaceHeader({android=false}:{android?:boolean}){
  return <header className="header">
    <div className="header-document" role="group" aria-label="文件">
      {android&&<span className="phone-brand"><BrandMark/></span>}
      <Control as="details" id="file-history" className="header-disclosure" name="workspace-header">
        <summary className="workspace-command" title="文件" aria-label="文件" aria-controls="file-actions">
          <BrandMark/><span className="header-command-label">文件</span><HeaderGlyph name="chevron"/>
        </summary>
        <div id="file-actions" className="header-popover header-file-actions">
          <Control as="button" id="project-new" className="header-file-action" type="button" hidden title={android?"新建画板":"在新窗口新建文件（Ctrl+N）"} aria-keyshortcuts={android?undefined:"Control+N"}><HeaderGlyph name="plus"/>{android?"新建画板":"新建文件"}</Control>
          <Control as="button" id="desktop-open" className="header-file-action" type="button" hidden><HeaderGlyph name="file"/>打开工程…</Control>
          <Control as="button" id="project-open" className="header-file-action" type="button" title="导入项目文件" aria-label="导入"><HeaderGlyph name="import"/>导入文件…</Control>
          <Control as="button" id="project-export" className="header-file-action" type="button" title="导出项目文件" aria-label="导出" hidden={android}><HeaderGlyph name="upload"/>导出工程文件…</Control>
          <Control as="button" id="project-export-editable" className="header-file-action" type="button"><HeaderGlyph name="upload"/>导出易读工程…</Control>
          <Control as="button" id="project-export-markdown" className="header-file-action" type="button"><HeaderGlyph name="upload"/>导出为 Markdown…</Control>
          <Control as="button" id="project-export-png" className="header-file-action" type="button"><HeaderGlyph name="upload"/>导出画板为 PNG…</Control>
          <Control as="button" id="desktop-save-as" className="header-file-action" type="button" hidden><HeaderGlyph name="save"/>另存为…</Control>
          <Control as="button" id="desktop-settings-open" className="header-file-action" type="button" hidden><HeaderGlyph name="sliders"/>设置</Control>
          {android&&<Control as="button" id="tablet-settings-open" className="header-file-action" type="button"
            aria-haspopup="dialog" aria-controls="phone-menu"><HeaderGlyph name="settings"/>设置</Control>}
          <Control as="button" id="desktop-drafts-open" className="header-file-action" type="button" hidden><HeaderGlyph name="history"/>恢复未命名画板…</Control>
          <Control as="button" id="desktop-legacy-open" className="header-file-action" type="button" hidden><HeaderGlyph name="history"/>打开旧版现场…</Control>
          <Control id="file-recovery" className="header-file-history">
            <div className="header-section-label">保存历史</div>
            <Control as="button" id="open" className="header-file-action" type="button" title="打开最近保存的画板">重开最近保存</Control>
            {localCopies.map(copy=><Control key={copy} as="button" id={"open-"+copy} className="header-file-action" type="button" hidden/>)}
          </Control>
        </div>
      </Control>
      <div className="header-project">
        <Control as="strong" id="project-title" dir="auto">画板</Control>
        <Control as="span" id="status" role="status" aria-live="polite">未保存</Control>
      </div>
      <Control as="button" id="save" className="workspace-command header-save" type="button" aria-label={android?"保存工程副本":"保存"} title={android?"保存工程副本…":"保存（Ctrl+S）"}>
        <HeaderGlyph name="save"/><span className="header-command-label">{android?"保存副本":"保存"}</span>
      </Control>
      {android&&<Control as="button" id="phone-menu-open" type="button" className="workspace-command phone-menu-open"
        aria-label="菜单" title="菜单" aria-haspopup="dialog" aria-controls="phone-menu">
        <HeaderGlyph name="menu"/>
      </Control>}
    </div>
    <HeaderCanvasActions/>
  </header>;
}

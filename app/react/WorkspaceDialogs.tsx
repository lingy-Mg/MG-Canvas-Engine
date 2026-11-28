import {Control,useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./HeaderCanvasActions.tsx";

export function WorkspaceDialogs({native}:{native:boolean}){
  const drafts=useView(useWorkspace().desktopDrafts);
  return <>
    <dialog id="desktop-settings" className={native?"workspace-dialog canvas-settings":"workspace-dialog"} aria-labelledby="desktop-settings-title">
      <div className="workspace-dialog-heading">
        <h2 id="desktop-settings-title">设置</h2>
        <form method="dialog"><button className="icon-button dialog-close" aria-label="关闭设置"><HeaderGlyph name="close"/></button></form>
      </div>
      {native&&<div className="settings-project">
        <Control as="strong" id="project-title" dir="auto">画板</Control>
        <Control as="span" id="status" role="status" aria-live="polite"/>
      </div>}
      <Control as="section" id="desktop-save-settings" className="settings-section" aria-labelledby="desktop-save-title">
        <h3 id="desktop-save-title">自动保存</h3>
        <p>编辑时保存恢复文件。正常关闭时将最新内容写入工程。</p>
        <fieldset className="save-options">
          <legend>未命名画板的保存位置</legend>
          <label><Control as="input" id="close-to-desktop" type="radio" name="untitled-close" value="desktop" defaultChecked/>
            <span><strong>自动保存到桌面</strong><small>重名时自动使用下一个可用文件名。</small></span></label>
          <label><Control as="input" id="close-choose-path" type="radio" name="untitled-close" value="choose"/>
            <span><strong>询问保存位置</strong><small>保存或关闭时选择文件夹和文件名。</small></span></label>
        </fieldset>
        <Control id="desktop-settings-status" role="status" hidden/>
      </Control>
      <section className="settings-section" aria-labelledby="draft-recovery-title" hidden={!drafts?.length}>
        <h3 id="draft-recovery-title">恢复未命名画板</h3>
        <ul className="draft-list">{drafts?.map(draft=><li key={draft.id}>
          <span>未命名画板<small>{new Date(draft.modified).toLocaleString()}</small></span>
          <button className="button" type="button" onClick={draft.restore}>恢复</button>
        </li>)}</ul>
      </section>
    </dialog>
    {native&&<dialog id="native-project-picker" className="workspace-dialog" aria-labelledby="native-project-picker-title">
      <div className="workspace-dialog-heading"><h2 id="native-project-picker-title">打开工程</h2></div>
      <form method="dialog" className="workspace-dialog-actions">
        <button className="button" value="cancel">取消</button>
        <Control as="button" id="pick-native-project-file" className="button primary" type="button">选择文件…</Control>
      </form>
    </dialog>}
    <dialog id="desktop-project-recovery" className="workspace-dialog" aria-labelledby="project-recovery-title" aria-describedby="project-recovery-message">
      <div className="workspace-dialog-heading"><h2 id="project-recovery-title">发现工程恢复文件</h2></div>
      <Control as="p" id="project-recovery-message"/>
      <form method="dialog" className="workspace-dialog-actions">
        <button className="button" value="cancel">取消</button>
        <Control as="button" id="open-original-project" className="button" value="original">打开原工程</Control>
        <Control as="button" id="restore-project" className="button primary" value="restore">恢复编辑</Control>
      </form>
    </dialog>
    <dialog id="mind-outline-dialog" className="workspace-dialog outline-dialog" aria-labelledby="mind-outline-title">
      <div className="workspace-dialog-heading"><h2 id="mind-outline-title">粘贴导入脑图</h2></div>
      <form id="mind-outline-form">
        <label className="outline-field" htmlFor="mind-outline-text">粘贴按缩进排列的文本，每行开头可以带有短横线。</label>
        <textarea id="mind-outline-text" spellCheck={false} placeholder={"会议室预约\n  - 服务器\n    服务器迁移"} aria-describedby="mind-outline-status"/>
        <Control id="mind-outline-status" className="dialog-error" role="status"/>
        <div className="workspace-dialog-actions">
          <button className="button" formMethod="dialog" value="cancel">取消</button>
          <button className="button primary" type="submit" value="import">导入</button>
        </div>
      </form>
    </dialog>
  </>;
}

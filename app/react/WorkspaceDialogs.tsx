import {Control} from "./Controls.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";
import {SettingsPanel} from "./SettingsPanel.tsx";

export function WorkspaceDialogs({native,desktop}:{native:boolean;desktop:boolean}){
  return <>
    <dialog id="desktop-settings" className="workspace-dialog workspace-overlay canvas-settings" aria-labelledby="desktop-settings-title">
      {native&&<SettingsPanel surface={desktop?"windows":"native"}/>}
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
    {native&&<dialog id="desktop-close-unsaved" className="workspace-dialog" aria-labelledby="desktop-close-unsaved-title" aria-describedby="desktop-close-unsaved-message">
      <div className="workspace-dialog-heading"><h2 id="desktop-close-unsaved-title">保存当前画板？</h2></div>
      <p id="desktop-close-unsaved-message">选择「不保存」将丢弃当前修改和恢复草稿。</p>
      <form method="dialog" className="workspace-dialog-actions">
        <button className="button" value="cancel">取消</button>
        <button className="button" value="discard">不保存</button>
        <button className="button primary" value="save">保存…</button>
      </form>
    </dialog>}
    {native&&<dialog id="desktop-close-timeline" className="workspace-dialog" aria-labelledby="desktop-close-timeline-title" aria-describedby="desktop-close-timeline-message">
      <div className="workspace-dialog-heading"><h2 id="desktop-close-timeline-title">时间点尚未确认</h2></div>
      <p id="desktop-close-timeline-message">关闭窗口将放弃本次日期和主题输入。</p>
      <form method="dialog" className="workspace-dialog-actions">
        <button className="button primary" value="continue">继续编辑</button>
        <button className="button" value="discard">放弃输入并关闭</button>
      </form>
    </dialog>}
    {native&&<dialog id="desktop-close-note" className="workspace-dialog" aria-labelledby="desktop-close-note-title">
      <div className="workspace-dialog-heading"><h2 id="desktop-close-note-title">备注尚未保存</h2></div>
      <p>关闭窗口将放弃本次备注修改。</p>
      <form method="dialog" className="workspace-dialog-actions">
        <button className="button primary" value="continue">继续编辑</button>
        <button className="button" value="discard">放弃修改并关闭</button>
      </form>
    </dialog>}
    <dialog id="mind-outline-dialog" className="workspace-dialog workspace-overlay outline-dialog" aria-labelledby="mind-outline-title">
      <form id="mind-outline-form">
        <div className="overlay-heading">
          <h2 id="mind-outline-title">粘贴导入脑图</h2>
          <button className="icon-button overlay-close" formMethod="dialog" value="cancel" aria-label="关闭脑图导入"><HeaderGlyph name="close"/></button>
        </div>
        <p id="mind-outline-hint">每行一个主题，缩进分层，行首可加「-」。主题内用 <code>\n</code> 换行。</p>
        <textarea id="mind-outline-text" aria-label="脑图大纲" spellCheck={false} placeholder={"产品发布\n  - 准备\n    - 检查清单\n  - 宣传"} aria-describedby="mind-outline-hint mind-outline-status"/>
        <Control id="mind-outline-status" className="dialog-error" role="status"/>
        <div className="workspace-dialog-actions">
          <button className="button" formMethod="dialog" value="cancel">取消</button>
          <button className="button primary" type="submit" value="import">导入</button>
        </div>
      </form>
    </dialog>
    <dialog id="mind-timeline-dialog" className="workspace-dialog timeline-dialog" aria-labelledby="mind-timeline-title">
      <form id="mind-timeline-form">
        <div className="workspace-dialog-heading"><Control as="h2" id="mind-timeline-title"/></div>
        <Control as="p" id="mind-timeline-current" dir="auto" hidden/>
        <div className="transform-fields appearance-fields">
          <label><span>日期</span><input id="mind-timeline-date" type="text" placeholder="YYYY-MM-DD" autoComplete="off" spellCheck={false} required aria-describedby="mind-timeline-status"/></label>
          <Control as="label" id="mind-timeline-name" hidden><span>主题</span><input id="mind-timeline-text" type="text" placeholder="新主题" autoComplete="off"/></Control>
        </div>
        <Control id="mind-timeline-status" className="timeline-error" role="status"/>
        <div className="workspace-dialog-actions">
          <Control as="button" id="mind-timeline-clear" className="button" type="button" hidden>清除日期</Control>
          <Control as="button" id="mind-timeline-cancel" className="button" type="button">取消</Control>
          <button className="button primary" type="submit">确定</button>
        </div>
      </form>
    </dialog>
  </>;
}

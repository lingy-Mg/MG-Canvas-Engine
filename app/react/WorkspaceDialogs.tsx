import {ShortcutEntry} from "./ShortcutSettings.tsx";
import {ShareName} from "./ShareName.tsx";
import {Control,useView,useWorkspace} from "./Controls.tsx";
import {BrandMark} from "./BrandMark.tsx";
import {CanvasPreferences,HeaderGlyph} from "./HeaderCanvasActions.tsx";
import {DESKTOP_IDLE_SAVE_MS} from "../desktop-autosave.ts";
import {PressureEntry} from "./PressureSettings.tsx";
import {LatexEntry} from "./LatexSettings.tsx";

export function WorkspaceDialogs({native,desktop}:{native:boolean;desktop:boolean}){
  const drafts=useView(useWorkspace().desktopDrafts);
  return <>
    <dialog id="desktop-settings" className={"workspace-dialog workspace-overlay"+(native?" canvas-settings":"")} aria-labelledby="desktop-settings-title">
      <div className="overlay-heading">
        <h2 id="desktop-settings-title"><BrandMark/>设置</h2>
        <form method="dialog"><button className="icon-button overlay-close" aria-label="关闭设置"><HeaderGlyph name="close"/></button></form>
      </div>
      {native&&<div className="settings-project">
        <HeaderGlyph name="file"/>
        <div>
          <Control as="strong" id="project-title" dir="auto">画板</Control>
          <Control as="span" id="status" role="status" aria-live="polite"/>
        </div>
      </div>}
      {native&&!desktop&&<section className="settings-section" aria-label="画布">
        <h3 className="overlay-label">画布</h3>
        <PressureEntry/>
        <LatexEntry/>
      </section>}
      {desktop&&<section className="settings-section canvas-preferences" aria-label="画布">
        <h3 className="overlay-label">画布</h3>
        <CanvasPreferences snap desktop/>
        <ShortcutEntry/>
      </section>}
      {desktop&&<section className="settings-section" aria-label="共享">
        <h3 className="overlay-label">共享</h3>
        <ShareName/>
      </section>}
      {native&&<Control as="section" id="desktop-project-settings" className="settings-section project-preferences" hidden>
        {desktop&&<h3 className="overlay-label">工程与启动</h3>}
        <label className="frame-rate"><span className="overlay-label">打开不同工程时</span>
          <span className="frame-rate-control">
            <Control as="select" id="desktop-open-mode" defaultValue="newWindow">
              <option value="newWindow">在新窗口打开</option>
              <option value="reuseWindow">复用当前窗口</option>
            </Control>
            <HeaderGlyph name="chevron"/>
          </span>
        </label>
        <label className="frame-rate"><span className="overlay-label">启动时</span>
          <span className="frame-rate-control">
            <Control as="select" id="desktop-startup" defaultValue="blank">
              <option value="blank">新建空白画板</option>
              <option value="lastProject">打开上次使用的工程</option>
            </Control>
            <HeaderGlyph name="chevron"/>
          </span>
        </label>
      </Control>}
      {desktop&&<section className="settings-section file-display" aria-label="工程文件图标">
        <fieldset className="save-options">
          <legend className="overlay-label">工程文件图标</legend>
          <div className="file-icons">
            {([["face","品牌笑脸"],["branch","橙色分支"],["tag","MG 文件签"]] as const).map(([style,label])=>
              <label key={style}>
                <Control as="input" id={"file-icon-"+style} type="radio" name="file-icon" value={style}
                  checked={style==="branch"} disabled/>
                <img src={"./board-"+style+".ico"} width="36" height="36" alt=""/>
                <span>{label}</span>
              </label>)}
          </div>
        </fieldset>
        <Control as="button" id="file-thumbnails" className="view-snap" type="button" role="switch" aria-checked={false} disabled aria-describedby="file-display-hint">
          <span>显示画板缩略图</span><span className="view-switch" aria-hidden="true"/>
        </Control>
        <Control as="p" id="file-display-hint" className="settings-description"/>
        <Control id="file-display-error" role="status" hidden/>
      </section>}
      <Control as="section" id="desktop-save-settings" className="settings-section" aria-labelledby="desktop-save-title">
        <h3 id="desktop-save-title" className="overlay-label">自动保存</h3>
        <p className="settings-description">已有保存位置的画板，停止编辑 {DESKTOP_IDLE_SAVE_MS/1000} 秒后自动写回原文件。未确认的文字保留在恢复文件中。</p>
        <fieldset className="save-options">
          <legend className="overlay-label">未命名画板保存位置</legend>
          <div className="save-option-list">
            <label><Control as="input" id="close-to-desktop" type="radio" name="untitled-close" value="desktop" defaultChecked aria-labelledby="close-to-desktop-label" aria-describedby="close-to-desktop-hint"/>
              <span><strong id="close-to-desktop-label">自动保存到桌面</strong><small id="close-to-desktop-hint">确认首节点名称后保存，文件名随节点更新。</small></span>
              <HeaderGlyph name="check"/>
            </label>
            <label><Control as="input" id="close-choose-path" type="radio" name="untitled-close" value="choose" aria-labelledby="close-choose-path-label" aria-describedby="close-choose-path-hint"/>
              <span><strong id="close-choose-path-label">询问保存位置</strong><small id="close-choose-path-hint">关闭未命名画板时先确认是否保存。</small></span>
              <HeaderGlyph name="check"/>
            </label>
          </div>
        </fieldset>
        <Control id="desktop-settings-status" role="status" hidden/>
      </Control>
      <section className="settings-section" aria-labelledby="draft-recovery-title" hidden={!drafts?.length}>
        <h3 id="draft-recovery-title" className="overlay-label">恢复未命名画板</h3>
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
  </>;
}

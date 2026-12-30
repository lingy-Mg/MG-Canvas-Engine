import {tr} from "../i18n.ts";
import {isMacApp} from "../native-clipboard.ts";
import {Control,useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";
import {SettingsPanel} from "./SettingsPanel.tsx";
import {GanttDialog} from "./GanttDialog.tsx";
import {TimelineDialog} from "./TimelineDialog.tsx";

export function WorkspaceDialogs({native,desktop,offline,obsidian=false,android=false}:{android?:boolean;native:boolean;desktop:boolean;offline:boolean;obsidian?:boolean}){
  const ui=useWorkspace(),tabletSettings=useView(ui.androidMenuPage)==="tablet-settings";
  const projectFiles=desktop||native&&isMacApp();
  return <>
    <dialog id="desktop-settings" className="workspace-dialog workspace-overlay canvas-settings" aria-labelledby="desktop-settings-title">
      {tabletSettings&&<SettingsPanel surface="android" showProject={false}/>}
      {!android&&!ui.webGuest&&<SettingsPanel surface={offline?"offline":desktop?"windows":native||obsidian?"native":"web"} showProject={!obsidian}/>}
    </dialog>
    {native&&<dialog id="native-project-picker" className="workspace-dialog" aria-labelledby="native-project-picker-title">
      <div className="workspace-dialog-heading"><h2 id="native-project-picker-title">{tr("打开工程")}</h2></div>
      <form method="dialog" className="workspace-dialog-actions">
        <button className="button" value="cancel">{tr("取消")}</button>
        <Control as="button" id="pick-native-project-file" className="button primary" type="button">{tr("选择文件…")}</Control>
      </form>
    </dialog>}
    <dialog id="desktop-project-recovery" className="workspace-dialog" aria-labelledby="project-recovery-title" aria-describedby="project-recovery-message">
      <div className="workspace-dialog-heading"><h2 id="project-recovery-title">{tr("发现工程恢复文件")}</h2></div>
      <Control as="p" id="project-recovery-message"/>
      <form method="dialog" className="workspace-dialog-actions">
        <button className="button" value="cancel">{tr("取消")}</button>
        <Control as="button" id="open-original-project" className="button" value="original">{tr("打开原工程")}</Control>
        <Control as="button" id="restore-project" className="button primary" value="restore">{tr("恢复编辑")}</Control>
      </form>
    </dialog>
    {projectFiles&&<dialog id="desktop-project-deleted" className="workspace-dialog" aria-labelledby="desktop-deleted-title" aria-describedby="desktop-deleted-message">
      <div className="workspace-dialog-heading"><h2 id="desktop-deleted-title">{tr("外部已经被删除，是否关闭本工程？")}</h2></div>
      <p id="desktop-deleted-message">{tr("继续编辑后，可按 Ctrl+S 在原位置重新保存，或用「另存为」选择其他位置。").replace("Ctrl+S",desktop?"Ctrl+S":"⌘S")}</p>
      <form method="dialog" className="workspace-dialog-actions">
        <button className="button primary" value="keep">{tr("继续编辑")}</button>
        <button className="button" value="close">{tr("关闭工程")}</button>
      </form>
    </dialog>}
    {projectFiles&&<dialog id="desktop-history-cleanup" className="workspace-dialog" aria-labelledby="desktop-cleanup-title">
      <div className="workspace-dialog-heading"><h2 id="desktop-cleanup-title">{tr("清理已导入的备份")}</h2></div>
      <p>{tr("仅删除工程旁已有相同本机副本的旧备份。保留受保护版本、恢复记录和其他文件。本机历史会随保存轮换。")}</p>
      <form method="dialog" className="workspace-dialog-actions">
        <button className="button primary" value="cancel">{tr("取消")}</button>
        <button className="button" value="clean">{tr("确认清理")}</button>
      </form>
    </dialog>}
    {projectFiles&&<dialog id="desktop-confirm-clear" className="workspace-dialog" aria-labelledby="desktop-clear-title" aria-describedby="desktop-clear-message">
      <div className="workspace-dialog-heading"><h2 id="desktop-clear-title">{tr("画板内容已全部清空")}</h2></div>
      <p id="desktop-clear-message">{tr("上次保存的对象数")} · <strong id="desktop-clear-count"/>。{tr("要用空白画板覆盖原文件吗？")}</p>
      <form method="dialog" className="workspace-dialog-actions">
        <button className="button" value="cancel">{tr("取消")}</button>
        <button className="button primary" value="restore">{tr("恢复上次内容")}</button>
        <button className="button" value="copy">{tr("另存为空白画板")}</button>
        <button className="button" value="clear">{tr("确认清空")}</button>
      </form>
    </dialog>}
    {projectFiles&&<dialog id="desktop-close-wait" className="workspace-dialog" aria-labelledby="desktop-close-wait-title" aria-describedby="desktop-close-wait-message">
      <div className="workspace-dialog-heading"><h2 id="desktop-close-wait-title">{tr("仍在等待保存完成")}</h2></div>
      <p id="desktop-close-wait-message">{tr("可以继续等待，保存完成后会自动关闭。现在关闭可能丢失尚未写入的修改。")}</p>
      <form method="dialog" className="workspace-dialog-actions">
        <button className="button primary" value="cancel">{tr("取消退出")}</button>
        <button className="button" value="force">{tr("仍然关闭")}</button>
      </form>
    </dialog>}
    {projectFiles&&<dialog id="desktop-close-failed" className="workspace-dialog" aria-labelledby="desktop-close-failed-title" aria-describedby="desktop-close-failed-message">
      <div className="workspace-dialog-heading"><h2 id="desktop-close-failed-title">{tr("当前画板尚未保存")}</h2></div>
      <p id="desktop-close-failed-message">{tr("可以另存为新文件。选择「不保存」会放弃当前修改并关闭工程。")}</p>
      <form method="dialog" className="workspace-dialog-actions">
        <button className="button" value="cancel">{tr("取消")}</button>
        <button className="button" value="discard">{tr("不保存")}</button>
        <button className="button primary" value="save">{tr("另存为…")}</button>
      </form>
    </dialog>}
    {native&&<dialog id="desktop-close-unsaved" className="workspace-dialog" aria-labelledby="desktop-close-unsaved-title" aria-describedby="desktop-close-unsaved-message">
      <div className="workspace-dialog-heading"><h2 id="desktop-close-unsaved-title">{tr("保存当前画板？")}</h2></div>
      <p id="desktop-close-unsaved-message">{tr("选择「不保存」将丢弃当前修改和恢复草稿。")}</p>
      <form method="dialog" className="workspace-dialog-actions">
        <button className="button" value="cancel">{tr("取消")}</button>
        <button className="button" value="discard">{tr("不保存")}</button>
        <button className="button primary" value="save">{tr("保存…")}</button>
      </form>
    </dialog>}
    {native&&<dialog id="desktop-close-timeline" className="workspace-dialog" aria-labelledby="desktop-close-timeline-title" aria-describedby="desktop-close-timeline-message">
      <div className="workspace-dialog-heading"><h2 id="desktop-close-timeline-title">{tr("时间点尚未确认")}</h2></div>
      <p id="desktop-close-timeline-message">{tr("关闭窗口将放弃本次排期和主题输入。")}</p>
      <form method="dialog" className="workspace-dialog-actions">
        <button className="button primary" value="continue">{tr("继续编辑")}</button>
        <button className="button" value="discard">{tr("放弃输入并关闭")}</button>
      </form>
    </dialog>}
    {native&&<dialog id="desktop-close-gantt" className="workspace-dialog" aria-labelledby="desktop-close-gantt-title">
      <div className="workspace-dialog-heading"><h2 id="desktop-close-gantt-title">任务修改尚未应用</h2></div>
      <p>关闭窗口会放弃当前任务表单中的输入。</p>
      <form method="dialog" className="workspace-dialog-actions">
        <button className="button primary" value="continue">继续编辑</button>
        <button className="button" value="discard">放弃输入并关闭</button>
      </form>
    </dialog>}
    {native&&<dialog id="desktop-close-note" className="workspace-dialog" aria-labelledby="desktop-close-note-title">
      <div className="workspace-dialog-heading"><h2 id="desktop-close-note-title">{tr("备注尚未保存")}</h2></div>
      <p>{tr("关闭窗口将放弃本次备注修改。")}</p>
      <form method="dialog" className="workspace-dialog-actions">
        <button className="button primary" value="continue">{tr("继续编辑")}</button>
        <button className="button" value="discard">{tr("放弃修改并关闭")}</button>
      </form>
    </dialog>}
    <dialog id="mind-outline-dialog" className="workspace-dialog workspace-overlay outline-dialog" aria-labelledby="mind-outline-title">
      <form id="mind-outline-form">
        <div className="overlay-heading">
          <h2 id="mind-outline-title">{tr("粘贴导入脑图")}</h2>
          <button className="icon-button overlay-close" formMethod="dialog" value="cancel" aria-label={tr("关闭脑图导入")}><HeaderGlyph name="close"/></button>
        </div>
        <p id="mind-outline-hint">{tr("每行一个主题，缩进分层，行首可加「-」。主题内用 ")}<code>\n</code>{tr(" 换行。")}</p>
        <textarea id="mind-outline-text" aria-label={tr("脑图大纲")} spellCheck={false} placeholder={tr("产品发布\n  - 准备\n    - 检查清单\n  - 宣传")} aria-describedby="mind-outline-hint mind-outline-status"/>
        <pre id="mind-outline-preview" aria-label={tr("粘贴层级预览")} hidden/>
        <Control id="mind-outline-status" className="dialog-error" role="status"/>
        <div className="workspace-dialog-actions">
          <button className="button" formMethod="dialog" value="cancel">{tr("取消")}</button>
          <button id="mind-outline-submit" className="button primary" type="submit" value="import">{tr("导入")}</button>
        </div>
      </form>
    </dialog>
    <TimelineDialog/>
    <GanttDialog/>
  </>;
}

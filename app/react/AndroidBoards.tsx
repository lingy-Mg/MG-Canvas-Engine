import {tr} from "../i18n.ts";
import {useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";

function AndroidOriginal(){
  const ui=useWorkspace(),source=useView(ui.control("android-original")),status=useView(ui.control("status"));
  if(source.hidden||!source.title)return null;
  const state=source.title;
  const action=(id:string,label:string)=><button type="button" disabled={source.disabled} data-command={id}
    onClick={event=>{
      event.currentTarget.closest("dialog")?.close();
      ui.dispatch(id,"click",event.nativeEvent);
    }}>{label}</button>;
  return <section className="android-original">
    <strong dir="auto">{source.caption}</strong>
    <small>{status.caption}</small>
    {!source.selected&&state!=="checking"&&state!=="backup"&&<small>{tr("如需长期写回，请在系统选择器中选择同一份原文件。")}</small>}
    <div>
      {(state==="readonly"||state==="unavailable"||!source.selected&&state!=="backup"&&state!=="checking")&&
        action("android-authorize",tr("授权写回"))}
      {state==="conflict"&&action("android-reopen",tr("保留本地副本并重读原件"))}
      {(state==="backup"||source.checked)&&action("android-backup",tr("打开写入前的备份"))}
      {(state==="unavailable"||state==="failed"||state==="copy")&&action("android-retry",tr("重新检查"))}
      {action("project-export",tr("另存副本"))}
    </div>
  </section>;
}

export function AndroidBoards(){
  const ui=useWorkspace(),boards=useView(ui.androidBoards);
  const history=useView(ui.control("android-history")),source=useView(ui.control("android-original"));
  return <><AndroidOriginal/>
    {history.value&&<section className="android-original">
      <small>{tr("历史快照")} · {new Date(Number(history.title)).toLocaleString()}</small>
      <button type="button" data-command="android-history" disabled={source.disabled} onClick={event=>{
        event.currentTarget.closest("dialog")?.close();
        ui.dispatch("android-history","click",event.nativeEvent);
      }}>{tr("将快照另存到最近画板")}</button>
    </section>}
    {boards.length>0&&<details className="android-boards" open={!ui.phone.read()}>
    <summary><HeaderGlyph name="history"/>{tr("最近画板")} · {boards.length}</summary>
    <ul>{boards.map(board=><li key={board.id}>
      <button type="button" data-android-board={board.id}
        onClick={event=>ui.dispatch("android-board","click",event.nativeEvent)}>
        <strong>{board.title}</strong><small>{board.time?new Date(board.time).toLocaleString():tr("（恢复副本）")}</small>
      </button>
      <button type="button" data-android-board={board.id} data-remove="true" aria-label={tr("删除")+" "+board.title}
        onClick={event=>ui.dispatch("android-board","click",event.nativeEvent)}>
        <HeaderGlyph name="delete"/>
      </button>
    </li>)}</ul>
  </details>}</>;
}

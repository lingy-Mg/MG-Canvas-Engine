import {tr} from "../i18n.ts";
import {useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";

export function AndroidBoards(){
  const ui=useWorkspace(),boards=useView(ui.androidBoards);
  if(!boards.length)return null;
  return <details className="android-boards" open={!ui.phone.read()}>
    <summary><HeaderGlyph name="history"/>{tr("最近画板")} · {boards.length}</summary>
    <ul>{boards.map(board=><li key={board.id}>
      <button type="button" data-android-board={board.id}
        onClick={event=>ui.dispatch("android-board","click",event.nativeEvent)}>
        <strong>{board.title}</strong><small>{new Date(board.time).toLocaleString()}</small>
      </button>
      <button type="button" data-android-board={board.id} data-remove="true" aria-label={tr("删除")+" "+board.title}
        onClick={event=>ui.dispatch("android-board","click",event.nativeEvent)}>
        <HeaderGlyph name="delete"/>
      </button>
    </li>)}</ul>
  </details>;
}

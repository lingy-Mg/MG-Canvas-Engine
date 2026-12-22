import {tr} from "../i18n.ts";
import {BOARD_PNG_SCALES} from "../png-render.ts";
import {Control} from "./Controls.tsx";

export function PngExportDialog(){
  return <dialog id="png-export-dialog" className="workspace-dialog" aria-labelledby="png-export-title">
    <form id="png-export-form">
      <div className="workspace-dialog-heading"><Control as="h2" id="png-export-title">{tr("导出画板为 PNG")}</Control></div>
      <div className="transform-fields appearance-fields">
        <label><span>{tr("导出倍率")}</span>
          <Control as="select" id="png-export-scale" className="style-select" defaultValue={1} aria-describedby="png-export-size">
            {BOARD_PNG_SCALES.map(scale=><option key={scale} value={scale}>{scale*100}%（{scale}×）</option>)}
          </Control>
        </label>
      </div>
      <Control as="p" id="png-export-size" role="status"/>
      <Control as="p" id="png-export-status" role="status" hidden/>
      <div className="workspace-dialog-actions">
        <Control as="button" id="png-export-cancel" className="button" type="button">{tr("取消")}</Control>
        <Control as="button" id="png-export-submit" className="button primary" type="submit">{tr("导出…")}</Control>
      </div>
    </form>
  </dialog>;
}

import {useLayoutEffect,useRef} from "react";
import {tr} from "../i18n.ts";
import {mountPrintPreview} from "../print-controller.ts";
import type {PrintSource} from "../print-artwork.ts";
import {cropHandles} from "../../features/print-crop.ts";
import {useView,useWorkspace} from "./Controls.tsx";

export function WorkspacePrint(){
  const source=useView(useWorkspace().printSource);
  return source?<PrintDialog source={source}/>:null;
}

function PrintDialog({source}:{source:PrintSource}){
  const ref=useRef<HTMLDialogElement>(null);
  useLayoutEffect(()=>mountPrintPreview(ref.current!,source),[source]);
  return <dialog id="print-dialog" ref={ref} aria-labelledby="print-title">
    <header>
      <h1 id="print-title">{tr("打印预览")}</h1>
      <span className="print-name">{source.title}</span>
      <button id="print-close" aria-label={tr("关闭")} title={tr("关闭")}>×</button>
    </header>
    <main>
      <section aria-label={tr("页面预览")}>
        <nav><strong id="print-info"/><div className="print-row">
          <button id="print-less" aria-label={tr("缩小预览")}>−</button>
          <button id="print-zoom">{tr("适合窗口")}</button>
          <button id="print-more" aria-label={tr("放大预览")}>＋</button>
        </div></nav>
        <div id="print-stage"><div id="print-pages"/></div>
        <div id="print-batch" hidden>
          <button id="print-prev" aria-label={tr("上一批")}>‹</button>
          <label>{tr("从第")} <input id="print-first" inputMode="numeric" defaultValue="1"/> {tr("页起")}</label>
          <select id="print-limit" aria-label={tr("每批页数")}>{[12,6,4,2,1].map(n=><option key={n} value={n}>{n} {tr("页 / 批")}</option>)}</select>
          <button id="print-go">{tr("跳转")}</button>
          <button id="print-next" aria-label={tr("下一批")}>›</button>
          <button id="print-skip">{tr("跳到有内容的页")}</button>
        </div>
        <footer><small id="print-caption"/><small>{tr("虚线为页边距")}</small></footer>
      </section>
      <aside>
        <div className="print-field"><h2 id="print-scope-label">{tr("打印范围")}</h2>
          <div className="print-bar" id="print-scope" role="group" aria-labelledby="print-scope-label">
            <button value="all">{tr("整张画板")}</button><button value="view">{tr("当前视口")}</button>
            <button value="selected">{tr("选中对象")}</button><button value="crop">{tr("框选区域")}</button>
          </div>
          <p id="print-scope-hint"/><button id="print-reframe" hidden>{tr("重新框选…")}</button>
        </div>
        <div className="print-field"><h2 id="print-style-label">{tr("打印样式")}</h2>
          <div className="print-bar" id="print-style" role="group" aria-labelledby="print-style-label">
            <button value="color">{tr("彩色")}</button><button value="mono">{tr("黑白")}</button>
          </div>
          <p id="print-style-hint">{tr("保留配色，淡化深底，加深浅色字和细线。")}</p>
          <label id="print-marks" hidden><input type="checkbox" id="print-distinguish" defaultChecked/> {tr("用框顶短线区分原有色系")}</label>
        </div>
        <div className="print-field"><h2>{tr("纸张")}</h2>
          <select id="print-paper" aria-label={tr("纸张大小")}><option value="210,297">A4　210 × 297 mm</option><option value="297,420">A3　297 × 420 mm</option><option value="215.9,279.4">Letter　216 × 279 mm</option></select>
          <div className="print-row">
            <label>{tr("方向")}<select id="print-orientation"><option>{tr("横向")}</option><option>{tr("纵向")}</option></select></label>
            <label>{tr("页边距")}<select id="print-margin">{[10,5,15,20].map(n=><option key={n}>{n} mm</option>)}</select></label>
          </div>
        </div>
        <div className="print-field"><h2 id="print-mode-label">{tr("排版")}</h2>
          <div className="print-bar" id="print-mode" role="group" aria-labelledby="print-mode-label">
            <button value="fit">{tr("缩放至一页")}</button><button value="tiles">{tr("按比例拼页")}</button>
          </div>
          <div id="print-options" hidden><div className="print-row">
            <label>{tr("打印比例")}<select id="print-ratio" defaultValue="100%"><option value="budget">{tr("最多 2 × 2 页")}</option>
              {[25,50,75,100,125,150,200].map(n=><option key={n}>{n}%</option>)}</select></label>
            <label>{tr("拼接重叠")}<select id="print-overlap" defaultValue="5 mm"><option>0 mm</option><option>5 mm</option><option>10 mm</option></select></label>
          </div></div>
          <p id="print-tip"/><button hidden id="print-larger"/>
        </div>
        <div id="print-summary" aria-live="polite"><strong id="print-count"/>
          <p id="print-status" role="status"/>
          <p>{tr("请在系统打印中核对纸张和颜色，使用 100% 比例并关闭页眉页脚。")}</p>
          <button className="print-primary" id="print-submit" disabled>{tr("打印…")}</button>
        </div>
      </aside>
    </main>
    <dialog id="print-picker" aria-labelledby="print-pick">
      <div className="print-row print-pick-header">
        <h2 id="print-pick">{tr("拖框选取打印区域")}</h2>
        <label><input id="print-crop-view" type="checkbox"/> {tr("仅在当前视口框选")}</label>
      </div>
      <div className="print-row print-map-tools">
        <div className="print-row">
          <button id="print-draw">{tr("框选")}</button>
          <button id="print-pan">{tr("平移")}</button>
        </div>
        <div className="print-row">
          <button id="print-map-less" aria-label={tr("缩小预览")}>−</button>
          <button id="print-map-fit" title={tr("适合窗口")}/>
          <button id="print-map-more" aria-label={tr("放大预览")}>＋</button>
          <button id="print-map-locate">{tr("定位选区")}</button>
        </div>
      </div>
      <div id="print-source" tabIndex={0} aria-labelledby="print-pick" aria-describedby="print-map-help">
        <div id="print-crop">
          {cropHandles.map(handle=><i key={handle} data-edge={handle} aria-hidden="true"/>)}
        </div>
      </div>
      <p id="print-map-help">{tr("滚轮缩放，按住空格拖动画面。拖动选框移动，拖动控制点调整大小。")}</p>
      <div className="print-row">
        <small id="print-crop-empty" hidden>{tr("此范围没有可打印的内容。")}</small>
        <button id="print-cancel">{tr("取消")}</button><button id="print-apply" className="print-primary">{tr("使用此区域")}</button>
      </div>
    </dialog>
  </dialog>;
}

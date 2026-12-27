import {useLayoutEffect,useRef,type Ref} from "react";
import {englishMode,tr} from "../i18n.ts";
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
        <footer><small id="print-caption"/><small id="print-size"/><small>{tr("虚线为页边距")}</small></footer>
      </section>
      <aside>
        <div id="print-fields">
          <div className="print-field"><h2 id="print-scope-label">{tr("打印范围")}</h2>
            <div className="print-bar" id="print-scope" role="group" aria-labelledby="print-scope-label">
              <button value="all">{tr("整张画板")}</button><button value="view">{tr("当前视口")}</button>
              <button value="selected">{tr("选中对象")}</button><button value="crop">{tr("框选区域")}</button>
            </div>
            <p id="print-scope-hint"/><button id="print-reframe" hidden>{tr("重新框选…")}</button>
          </div>
          <div className="print-field"><h2 id="print-style-label">{tr("打印样式")}</h2>
            <label id="print-enhancement" title={tr("按纸上尺寸加固细线，在原有空间内将小字放大至约 8 pt。")}>
              <input id="print-enhance" type="checkbox" defaultChecked/> {tr("增强小字和细线")}
            </label>
            <div className="print-bar" id="print-style" role="group" aria-labelledby="print-style-label">
              <button value="color">{tr("彩色")}</button><button value="mono">{tr("黑白")}</button>
            </div>
            <p id="print-style-hint">{tr("保留画板原有配色和控件样式。")}</p>
            <label id="print-marks" hidden><input type="checkbox" id="print-distinguish" defaultChecked/> {tr("用框顶短线区分原有色系")}</label>
          </div>
          <div className="print-field"><h2>{tr("纸张")}</h2>
            <select id="print-paper" aria-label={tr("纸张大小")}><option value="210,297" data-paper="A4">A4　210 × 297 mm</option><option value="297,420" data-paper="A3">A3　297 × 420 mm</option><option value="215.9,279.4" data-paper="Letter">Letter　216 × 279 mm</option></select>
            <div className="print-row">
              <label>{tr("方向")}<select id="print-orientation">
                <option value="auto">{tr("自动")}</option>
                <option value="landscape">{tr("横向")}</option>
                <option value="portrait">{englishMode?"Portrait":"纵向"}</option>
              </select></label>
              <label>{tr("页边距")}<select id="print-margin">{[10,5,15,20].map(n=><option key={n}>{n} mm</option>)}</select></label>
            </div>
          </div>
          <div className="print-field"><h2 id="print-mode-label">{tr("排版")}</h2>
            <div className="print-bar" id="print-mode" role="group" aria-labelledby="print-mode-label">
              <button value="fit">{tr("缩放至一页")}</button><button value="tiles">{tr("按比例拼页")}</button>
            </div>
            <div id="print-single">
              <div className="print-row">
                <label>{tr("单页大小")}<select id="print-fill">
                  <option value="100">{tr("最大适配")}</option>
                  {[95,90,85,80,75,70,60,50,40,30,25].map(n=><option key={n} value={n}>{n}%</option>)}
                </select></label>
                <label>{tr("纸上位置")}<select id="print-position" defaultValue="4">
                  {[tr("左上"),tr("顶部居中"),tr("右上"),tr("居左"),tr("居中"),tr("居右"),tr("左下"),tr("底部居中"),tr("右下")]
                    .map((name,index)=><option key={index} value={index}>{name}</option>)}
                </select></label>
              </div>
            </div>
            <div id="print-options" hidden><div className="print-row">
              <label>{tr("打印比例")}<select id="print-ratio" defaultValue="100%"><option value="budget">{tr("最多 2 × 2 页")}</option>
                {[25,50,75,100,125,150,200].map(n=><option key={n}>{n}%</option>)}</select></label>
              <label>{tr("拼接重叠")}<select id="print-overlap" defaultValue="5 mm"><option>0 mm</option><option>5 mm</option><option>10 mm</option></select></label>
            </div></div>
          </div>
        </div>
        <div id="print-summary" aria-live="polite">
          <p id="print-tip"/><button hidden id="print-larger"/>
          <strong id="print-count"/>
          <p id="print-status" role="status"/>
          <p id="print-instructions"/>
          <button className="print-primary" id="print-submit" disabled>{tr("打印…")}</button>
        </div>
      </aside>
    </main>
    <RegionPicker title={tr("拖框选取打印区域")}/>
  </dialog>;
}

// Printing and PNG export are mutually exclusive. Both use the same map
// navigation, pointer capture and eight handles, with their own lifetime.
export function RegionPicker({title,picker}:{title:string;picker?:Ref<HTMLDialogElement>}){
  return <dialog id="print-picker" ref={picker} aria-labelledby="print-pick">
      <div className="print-row print-pick-header">
        <h2 id="print-pick">{title}</h2>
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
    </dialog>;
}

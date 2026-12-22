import {tr} from "../i18n.ts";
import {Control} from "./Controls.tsx";
import {LayerRows,LayerSearchField} from "./LayerRows.tsx";
import {TopicTreePanel} from "./TopicTreePanel.tsx";

export function LayersPanel(){
  return (
  <Control as="aside" id="layers-panel" className="floating-panel layers-panel" aria-label={tr("图层")} tabIndex="-1" hidden>
    <div className="panel-title"><strong><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-layers"/></svg>{tr("图层")}</strong><div className="layer-lock-actions">
      <Control as="button" id="layer-hide" type="button" title={tr("隐藏所选图层，仅限本次打开")} aria-label={tr("隐藏所选图层")} disabled>{tr("隐藏")}</Control>
      <Control as="button" id="layer-show-all" type="button" title={tr("显示当前画板的全部图层")} aria-label={tr("显示全部图层")} hidden>{tr("全显")}</Control>
      <Control as="button" id="layer-lock" type="button" title={tr("锁定所选图层，仅限本次打开")} aria-label={tr("临时锁定所选图层")} disabled>{tr("临时锁定")}</Control>
      <Control as="button" id="layer-unlock" type="button" title={tr("解锁所选图层")} aria-label={tr("解锁所选图层")} hidden>{tr("解锁")}</Control>
      <Control as="button" id="close-layers" className="icon-button" type="button" title={tr("收起图层面板")} aria-label={tr("收起图层面板")}><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-close"/></svg></Control>
    </div></div>
    <div className="layer-search" role="search" aria-label={tr("图层名称")}>
      <Control as="span" id="layer-search-field" className="layer-search-field"><LayerSearchField/></Control>
      <Control as="button" id="layer-search-clear" className="layer-search-clear" type="button" aria-label={tr("清空图层搜索")} title={tr("清空图层搜索")} hidden>×</Control>
    </div>
    <Control as="p" id="layer-results" className="layer-results" role="status" hidden></Control>
    <TopicTreePanel/>
    <Control as="div" id="layers" aria-label={tr("对象列表")}><LayerRows/></Control>
    <Control as="div" id="layer-paging" className="layer-paging" hidden>
      <Control as="div" id="layer-page-controls"><Control as="button" id="layer-newer" className="button" type="button">{tr("上一页")}</Control><Control as="span" id="layer-page-read" aria-live="polite"></Control><Control as="button" id="layer-older" className="button" type="button">{tr("下一页")}</Control></Control>
      <Control as="button" id="layer-locate" className="button" type="button">{tr("定位所选图层")}</Control>
    </Control>
  </Control>
  );
}

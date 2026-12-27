import {tr} from "../i18n.ts";
import {Control} from "./Controls.tsx";

function SummaryTool({id,label,path}:{id:string;label:string;path:string}){
  return <Control as="button" id={"mind-summary-"+id} type="button" className="tool" hidden title={label}>
    <svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><path d={path}/></svg><span>{label}</span>
  </Control>;
}

export function MindSummaryTools(){
  return <>
    <SummaryTool id="add" label={tr("添加概要")} path="M3 3h3c6 0 1 9 8 9-7 0-2 9-8 9H3m11-9h7"/>
    <SummaryTool id="list" label={tr("概要")} path="M3 6h2m4 0h12M3 12h2m4 0h12M3 18h2m4 0h12"/>
    <SummaryTool id="sources" label={tr("编辑来源")} path="M3 5h3c5 0 4 7 9 7-5 0-4 7-9 7H3m12-7h6"/>
    <SummaryTool id="rename" label={tr("修改文字")} path="m4 15-1 6 6-1L21 8l-5-5ZM13 6l5 5"/>
    <SummaryTool id="reset" label={tr("自动位置")} path="M4 5v14m16-14v14M2 12h5m10 0h5M9 9h6v6H9z"/>
    <SummaryTool id="copy" label={tr("复制文字")} path="M9 9h11v12H9zM5 15H3V3h11v2"/>
    <SummaryTool id="delete" label={tr("删除概要")} path="M4 6h16m-14 0 1 15h10l1-15M9 6V3h6v3m-5 4v7m4-7v7"/>
    <Control as="span" id="mind-summary-count" className="dock-control" role="status" hidden/>
    <SummaryTool id="apply" label={tr("完成")} path="m4 12 5 5L20 6"/>
    <SummaryTool id="close" label={tr("取消")} path="m6 6 12 12M6 18 18 6"/>
  </>;
}

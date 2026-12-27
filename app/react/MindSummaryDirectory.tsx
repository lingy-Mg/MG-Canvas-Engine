import {useMemo,useState} from "react";
import {tr} from "../i18n.ts";
import type {SummaryDirectoryView} from "../mind-summary-editor.ts";
import {SummaryDirectory,type DirectoryRow,type SummaryFilter} from "../mind-summary-directory.ts";
import {MindSummarySearch} from "./MindSummarySearch.tsx";

export function DirectoryRows({view,dismiss}:{view:SummaryDirectoryView;dismiss:()=>void}){
  const index=useMemo(()=>new SummaryDirectory(view.map,view.topicId),[view.map,view.topicId]);
  const [query,setQuery]=useState(""),[filter,setFilter]=useState<SummaryFilter>("all");
  const filters=useMemo(()=>{
    const choices:{id:SummaryFilter;label:string;count:number}[]=[{id:"all",label:tr("全部"),count:index.rows.length}];
    function add(id:Exclude<SummaryFilter,"all">,label:string){
      const count=index.rows.filter(row=>row[id]).length;
      if(count)choices.push({id,label,count});
    }
    add("related",tr("本主题"));add("missing",tr("待补"));add("hidden",tr("已隐藏"));
    return choices;
  },[index]);
  const active=filters.some(item=>item.id===filter)?filter:"all";
  const rows=useMemo(()=>index.filter(active,query),[index,active,query]);
  function choose(row:DirectoryRow){
    dismiss();
    view.choose(row.summary);
  }
  return <MindSummarySearch panel="mind-summary-directory" title={tr("脑图概要")} placeholder={tr("查找概要或来源主题")}
    rows={rows} choose={choose} query={query} setQuery={setQuery} empty={tr("没有匹配的概要")} filter={active}
    filters={filters.length>1&&filters.map(({id,label,count})=>
      <button key={id} type="button" aria-pressed={active===id} onClick={()=>setFilter(id)}>{label} <span>{count}</span></button>)}>
    {row=>{
      const {summary,missing,hidden,folded}=row;
      const sources=index.sources(row,query)||tr("暂无来源");
      return <button type="button" key={summary.id} data-summary-id={summary.id}
        aria-current={view.currentId===summary.id||undefined} title={summary.text+"\n"+sources} onClick={()=>choose(row)}>
        <span className="summary-directory-text"><b>{summary.text}</b><small>{sources}</small></span>
        <span className="summary-directory-tags">
          {missing>0&&<em data-missing="">{tr("待补 {n} 项").replace("{n}",String(missing))}</em>}
          {hidden&&<em>{tr("已隐藏")}</em>}
          {folded>0&&<em>{tr("折叠 {n} 项").replace("{n}",String(folded))}</em>}
        </span>
      </button>;
    }}
  </MindSummarySearch>;
}

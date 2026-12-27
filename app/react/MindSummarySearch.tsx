import {useLayoutEffect,useRef,useState,type ReactNode} from "react";
import {tr} from "../i18n.ts";
import {TOPIC_PAGE_SIZE} from "../topic-outline.ts";
import {HeaderGlyph} from "./GlyphLibrary.tsx";

type Props<T>={
  panel:string;title:string;placeholder:string;empty:string;
  query:string;setQuery:(text:string)=>void;filter:string;filters:ReactNode;
  rows:readonly T[];choose:(row:T)=>void;children:(row:T,focusSearch:()=>void)=>ReactNode;
};

/** Both pickers share one keyboard, composition and pagination policy. */
export function MindSummarySearch<T>({panel,title,placeholder,empty,query,setQuery,filter,filters,rows,choose,children}:Props<T>){
  const [page,setPage]=useState(0);
  const list=useRef<HTMLDivElement>(null),search=useRef<HTMLInputElement>(null),ended=useRef(-Infinity);
  const last=Math.max(0,Math.ceil(rows.length/TOPIC_PAGE_SIZE)-1),current=Math.min(last,page);
  const focusSearch=()=>search.current?.focus({preventScroll:true});
  useLayoutEffect(()=>{setPage(0);},[filter,query]);
  useLayoutEffect(()=>{if(list.current)list.current.scrollTop=0;},[current,filter,query]);
  useLayoutEffect(()=>{if(matchMedia("(pointer:fine)").matches)focusSearch();},[]);
  return <>
    <div className="summary-picker-header">
      <strong>{title}</strong>
      <button type="button" className="icon-button" aria-label={tr("关闭")} popoverTarget={panel}
        popoverTargetAction="hide"><HeaderGlyph name="close"/></button>
    </div>
    <label className="summary-picker-search">
      <HeaderGlyph name="search"/>
      <input type="search" autoComplete="off" ref={search} placeholder={placeholder}
        aria-label={placeholder} value={query} onChange={e=>setQuery(e.target.value)}
        onCompositionEnd={()=>{ended.current=performance.now();}}
        onKeyDown={e=>{
          if(e.nativeEvent.isComposing||e.keyCode===229)return;
          if(e.key==="ArrowDown"){e.preventDefault();list.current?.querySelector("button")?.focus();}
          if(e.key==="Enter"&&rows.length===1&&!e.repeat&&performance.now()-ended.current>=45){
            e.preventDefault();choose(rows[0]);
          }
        }}/>
    </label>
    {filters&&<div className="summary-picker-filter">{filters}</div>}
    <div className="summary-picker-list" ref={list} onKeyDown={e=>{
      if(e.key!=="ArrowUp"&&e.key!=="ArrowDown")return;
      const target=e.target as HTMLElement;
      const next=e.key==="ArrowUp"?target.previousElementSibling??search.current:target.nextElementSibling;
      e.preventDefault();
      if(next instanceof HTMLElement)next.focus();
    }}>
      {!rows.length&&<p role="status">{empty}</p>}
      {rows.slice(current*TOPIC_PAGE_SIZE,(current+1)*TOPIC_PAGE_SIZE).map(row=>children(row,focusSearch))}
    </div>
    {last>0&&<div className="summary-picker-pages">
      <button type="button" disabled={!current} onClick={()=>setPage(current-1)}>{tr("上一页")}</button>
      <span>{current+1} / {last+1}</span>
      <button type="button" disabled={current===last} onClick={()=>setPage(current+1)}>{tr("下一页")}</button>
    </div>}
  </>;
}

import {memo,useEffect,useId,useLayoutEffect,useMemo,useRef,useState} from "react";
import type {ReleaseNotes} from "../desktop-bridge.ts";
import {softwareUpdates} from "../desktop-software-update.ts";
import {groupNotes,installedNotes,type NoteKind} from "../software-update-notes.ts";
import {tr} from "../i18n.ts";
import {HeaderGlyph} from "./GlyphLibrary.tsx";

function Category({kind}:{kind:NoteKind}){
  const label={new:tr("新增"),improved:tr("优化"),fixed:tr("修复"),security:tr("安全")}[kind];
  return <span className="note-kind" data-kind={kind}>
    {kind==="new"?<HeaderGlyph name="sparkles"/>:kind==="security"?<HeaderGlyph name="lock"/>:
      <svg aria-hidden="true" className="ui-icon" viewBox="0 0 24 24">
        {kind==="improved"?<path d="M14 2 4 14h7l-1 8 10-12h-7l1-8Z"/>:
          <path d="M13 4a6 6 0 0 0-2 7l-7.4 7.4a2 2 0 0 0 2.9 2.8L14 14a6 6 0 0 0 7-7l-4 4-4-4 4-4a6 6 0 0 0-4 1Z"/>}
      </svg>}
    {label}
  </span>;
}

function NotesContent({notes}:{notes:ReleaseNotes}){
  const [expanded,setExpanded]=useState(false);
  const {platform}=softwareUpdates.snapshot();
  const {sections,more}=useMemo(()=>groupNotes(notes.changes,platform),[notes,platform]);
  const list=useRef<HTMLDivElement>(null);
  const id=useId();
  useLayoutEffect(()=>{
    const node=list.current!;
    function edges(){
      const overflow=node.scrollHeight-node.clientHeight;
      node.toggleAttribute("data-more-above",node.scrollTop>1);
      node.toggleAttribute("data-more-below",overflow-node.scrollTop>1);
      node.tabIndex=overflow>1?0:-1;
    }
    const observer=new ResizeObserver(edges);
    observer.observe(node);
    observer.observe(node.firstElementChild!);
    node.addEventListener("scroll",edges,{passive:true});
    edges();
    return ()=>{observer.disconnect();node.removeEventListener("scroll",edges);};
  },[expanded]);
  return <section className="update-notes" aria-labelledby={id+"-title"}>
    <header>
      <h3 id={id+"-title"}>{tr("本次更新")}</h3>
      {more&&<button type="button" className="flat notes-toggle" aria-expanded={expanded} aria-controls={id}
        onClick={()=>{if(list.current)list.current.scrollTop=0;setExpanded(!expanded);}}>
        {expanded?tr("收起"):tr("查看全部 {count} 条").replace("{count}",String(notes.changes.length))}
        <HeaderGlyph name="chevron"/>
      </button>}
    </header>
    <div ref={list} className="notes-scroll" id={id} role="region" aria-label={tr("更新日志")}>
      <div className="notes-content" key={String(expanded)}>
        <strong className="notes-title" lang="zh-CN">{notes.title}</strong>
        {sections.map(({kind,all,highlights})=>{
          const rows=expanded?all:highlights;
          return rows.length?<div className="notes-group" key={kind}>
            <Category kind={kind}/>
            <ul lang="zh-CN">{rows.map((text,i)=><li key={i}>{text}</li>)}</ul>
          </div>:null;
        })}
      </div>
    </div>
  </section>;
}

// Mount with a key based on both version and notes identity. Changing the
// package clears its previous content immediately, even before the next IPC.
export const UpdateNotes=memo(function UpdateNotes({version,id,installed=false}:{
  version:string;id?:string;installed?:boolean;
}){
  const [notes,setNotes]=useState<ReleaseNotes|null>();
  useEffect(()=>{
    let alive=true;
    const load=installed
      ?import("../announcements.json").then(({default:data})=>installedNotes(data.history,version))
      :id?softwareUpdates.notes(version,id):Promise.resolve(undefined);
    void load.then(value=>{if(alive)setNotes(value??null);},()=>{if(alive)setNotes(null);});
    return ()=>{alive=false;};
  },[version,id,installed]);
  if(notes)return <NotesContent notes={notes}/>;
  return <p role="status" className="update-notes-fallback">{notes===undefined?tr("正在加载更新日志…"):
    installed?tr("本机没有此版本的更新日志。"):tr("此版本暂无可显示的更新日志。")}</p>;
});

import {tr} from "../i18n.ts";
import {useMemo,useRef,useState} from "react";
import {MAX_ELEMENT_NOTE} from "../../core/document.ts";
import {elementNoteKey} from "../../features/element-notes.ts";
import {graphemePrefix} from "../../features/text-layout.ts";
import {layerQuery} from "../layer-search.ts";
import type {ElementNoteView} from "../element-note-view.ts";
import {Control,useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./HeaderCanvasActions.tsx";

const pageSize=60;

export function ElementNotes(){
  const view=useView(useWorkspace().elementNotes);
  return <dialog id="element-notes" className="workspace-dialog element-notes" aria-labelledby="element-notes-title">
    <div className="workspace-dialog-heading">
      <h2 id="element-notes-title">{tr("画板备注")}</h2>
      <form method="dialog"><button className="icon-button overlay-close" type="submit" aria-label={tr("关闭备注")}><HeaderGlyph name="close"/></button></form>
    </div>
    {view&&<NoteContents view={view}/>}
  </dialog>;
}

function NoteContents({view}:{view:ElementNoteView}){
  const [search,setSearch]=useState(""),[limit,setLimit]=useState(pageSize);
  const [selected,setSelected]=useState<ReadonlySet<string>>(new Set()),[error,setError]=useState(false);
  const entries=view.mode==="list"?view.entries:undefined,query=layerQuery(search);
  const matches=useMemo(()=>entries?.filter(row=>!query||[row.name,row.context,row.note].some(text=>text&&layerQuery(text).includes(query)))
    .map(row=>({row,key:elementNoteKey(row.ref)}))??[],[entries,query]);
  const editable=useMemo(()=>matches.filter(({row})=>!row.readOnly),[matches]);
  // Keep the query and result limit when following a result onto the canvas.
  if(view.mode==="edit")return null;
  const checked=editable.filter(({key})=>selected.has(key));
  const all=Boolean(editable.length&&checked.length===editable.length);
  const clearSelection=()=>{setSelected(new Set());setError(false);};
  const toggle=(key:string)=>{
    const next=new Set(selected);
    if(!next.delete(key))next.add(key);
    setSelected(next);setError(false);
  };
  return <>
    <input id="element-note-search" className="element-note-search" type="search" aria-label={tr("搜索备注")} placeholder={tr("搜索元素名称或备注内容")}
      value={search} onChange={event=>{setSearch(event.currentTarget.value);setLimit(pageSize);clearSelection();}}/>
    {matches.length>0&&<div className="element-note-selection">
      <label><input type="checkbox" checked={all} disabled={!editable.length}
        ref={input=>{if(input)input.indeterminate=checked.length>0&&!all;}}
        onChange={()=>{setSelected(new Set(all?[]:editable.map(({key})=>key)));setError(false);}}/>{tr("全选结果")}</label>
      <button className="button" type="button" disabled={!checked.length} onClick={()=>{
        if(view.remove(checked.map(({row})=>row)))clearSelection();else setError(true);
      }}>{checked.length?`${tr("删除所选备注（")}${checked.length}）`:tr("删除所选备注")}</button>
    </div>}
    {error&&<p className="element-note-error" role="alert">{tr("所选备注或图层状态已变更。请重新打开备注列表后重试。")}</p>}
    <div className="element-note-results">
      {matches.length?<ul className="element-note-list" aria-label={tr("备注列表")}>
        {matches.slice(0,limit).map(({row,key})=><li key={key}>
          <label className="element-note-check">
            <input type="checkbox" checked={!row.readOnly&&selected.has(key)} disabled={Boolean(row.readOnly)}
              aria-label={`${tr("选择备注 ")}${row.name} · ${graphemePrefix(row.note??"",40)}`} onChange={()=>toggle(key)}/>
          </label>
          <button type="button" className="element-note-row" onClick={()=>view.open(row.ref)}>
            <strong dir="auto">{row.name}</strong>
            <span className="element-note-context" dir="auto">{row.context}{row.readOnly?" · "+row.readOnly:""}</span>
            <span className="element-note-preview" dir="auto">{graphemePrefix(row.note??"",220)}</span>
          </button>
        </li>)}
      </ul>:<p className="element-note-empty" role="status">{view.entries.length?tr("没有匹配的备注。"):tr("选中脑图主题、流程节点或连线，即可添加备注。")}</p>}
      {matches.length>limit&&<button className="button" type="button" onClick={()=>setLimit(limit+pageSize)}>{tr("再显示 ")}{Math.min(matches.length-limit,pageSize)}{tr(" 条")}</button>}
    </div>
  </>;
}

export function InlineElementNote(){
  const view=useView(useWorkspace().elementNotes);
  return <div id="element-note-editor" className="element-note-inline" role="group" aria-labelledby="element-note-target" hidden={view?.mode!=="edit"}>
    {view?.mode==="edit"&&<NoteEditor view={view} key={elementNoteKey(view.entry.ref)}/>}
  </div>;
}

function NoteEditor({view}:{view:Extract<ElementNoteView,{mode:"edit"}>}){
  const {entry,finish}=view,ui=useWorkspace(),composing=useRef(false);
  const [length,setLength]=useState(entry.note?.length??0);
  const [more,setMore]=useState(false);
  return <div className="element-note-body" onKeyDown={event=>{
    event.stopPropagation();
    if(event.nativeEvent.isComposing||composing.current||event.keyCode===229)return;
    if(event.key==="Escape"||event.key==="Enter"&&(event.ctrlKey||event.metaKey)){
      event.preventDefault();
      finish(event.key==="Escape"?"cancel":"save");
    }
  }}>
    <div className="element-note-entry">
      <HeaderGlyph name="note"/>
      <textarea id="element-note-text" aria-label={tr("备注内容")} aria-describedby="element-note-status"
        placeholder={tr("写下备注，点别处保存…")} dir="auto" rows={1} readOnly={Boolean(entry.readOnly)}
        maxLength={MAX_ELEMENT_NOTE} defaultValue={entry.note}
        onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;}}
        onChange={event=>{setLength(event.currentTarget.value.length);ui.patch("element-note-status",{caption:""});}}/>
    </div>
    <div className="element-note-actions">
      <button type="button" className="element-note-cancel" aria-label={entry.readOnly?tr("关闭备注"):tr("取消")}
        title={entry.readOnly?tr("关闭备注"):tr("取消修改（Esc）")} onClick={()=>finish("cancel")}>
        <HeaderGlyph name="close"/><span>{entry.readOnly?tr("关闭备注"):tr("取消")}</span>
      </button>
      <button type="button" className="element-note-more" aria-label={tr("更多")} title={tr("更多")} aria-expanded={more}
        aria-controls="element-note-options" onClick={()=>setMore(!more)}><HeaderGlyph name="more"/></button>
      {!entry.readOnly&&<button type="button" className="element-note-save" aria-label={tr("保存备注")} title={tr("保存备注（Ctrl / ⌘ + Enter）")}
        onClick={()=>finish("save")}><HeaderGlyph name="check"/></button>}
    </div>
    <Control id="element-note-status" role="status"/>
    <div className="element-note-heading" hidden={!more&&!entry.readOnly&&length<MAX_ELEMENT_NOTE-100}>
      <strong id="element-note-target" dir="auto" title={entry.context}>{entry.name}</strong>
      {entry.readOnly?<span>{entry.readOnly} · {tr("只读")}</span>:length>=MAX_ELEMENT_NOTE-100&&<span>{length}/{MAX_ELEMENT_NOTE}</span>}
    </div>
    <div id="element-note-options" className="element-note-actions" hidden={!more}>
      <button type="button" onClick={()=>finish("list")}><HeaderGlyph name="menu"/>{tr("全部备注")}</button>
      {entry.canLocate&&<button type="button" aria-label={tr("定位元素")} title={tr("定位元素")}
        onClick={()=>finish("locate")}><HeaderGlyph name="locate"/></button>}
      {!entry.readOnly&&entry.note&&<button type="button" className="element-note-delete" aria-label={tr("删除备注")} title={tr("删除备注")}
        onClick={()=>finish("delete")}><HeaderGlyph name="delete"/></button>}
    </div>
  </div>;
}

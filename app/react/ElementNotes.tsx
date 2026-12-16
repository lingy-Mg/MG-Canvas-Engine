import {useMemo,useState} from "react";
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
      <h2 id="element-notes-title">{view?.mode==="edit"?"元素备注":"画板备注"}</h2>
      <form method="dialog"><button className="icon-button overlay-close" type="submit" aria-label="关闭备注"><HeaderGlyph name="close"/></button></form>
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
  if(view.mode==="edit")return <NoteEditor view={view}/>;
  const checked=editable.filter(({key})=>selected.has(key));
  const all=Boolean(editable.length&&checked.length===editable.length);
  const clearSelection=()=>{setSelected(new Set());setError(false);};
  const toggle=(key:string)=>{
    const next=new Set(selected);
    if(!next.delete(key))next.add(key);
    setSelected(next);setError(false);
  };
  return <>
    <input id="element-note-search" className="element-note-search" type="search" aria-label="搜索备注" placeholder="搜索元素名称或备注内容"
      value={search} onChange={event=>{setSearch(event.currentTarget.value);setLimit(pageSize);clearSelection();}}/>
    {matches.length>0&&<div className="element-note-selection">
      <label><input type="checkbox" checked={all} disabled={!editable.length}
        ref={input=>{if(input)input.indeterminate=checked.length>0&&!all;}}
        onChange={()=>{setSelected(new Set(all?[]:editable.map(({key})=>key)));setError(false);}}/>全选结果</label>
      <button className="button" type="button" disabled={!checked.length} onClick={()=>{
        if(view.remove(checked.map(({row})=>row)))clearSelection();else setError(true);
      }}>{checked.length?`删除所选备注（${checked.length}）`:"删除所选备注"}</button>
    </div>}
    {error&&<p className="element-note-error" role="alert">所选备注或图层状态已变更。请重新打开备注列表后重试。</p>}
    <div className="element-note-results">
      {matches.length?<ul className="element-note-list" aria-label="备注列表">
        {matches.slice(0,limit).map(({row,key})=><li key={key}>
          <label className="element-note-check">
            <input type="checkbox" checked={!row.readOnly&&selected.has(key)} disabled={Boolean(row.readOnly)}
              aria-label={`选择备注 ${row.name} · ${graphemePrefix(row.note??"",40)}`} onChange={()=>toggle(key)}/>
          </label>
          <button type="button" className="element-note-row" onClick={()=>view.open(row.ref)}>
            <strong dir="auto">{row.name}</strong>
            <span className="element-note-context" dir="auto">{row.context}{row.readOnly?" · "+row.readOnly:""}</span>
            <span className="element-note-preview" dir="auto">{graphemePrefix(row.note??"",220)}</span>
          </button>
        </li>)}
      </ul>:<p className="element-note-empty" role="status">{view.entries.length?"没有匹配的备注。":"选中脑图主题、流程节点或连线，即可添加备注。"}</p>}
      {matches.length>limit&&<button className="button" type="button" onClick={()=>setLimit(limit+pageSize)}>再显示 {Math.min(matches.length-limit,pageSize)} 条</button>}
    </div>
  </>;
}

function NoteEditor({view}:{view:Extract<ElementNoteView,{mode:"edit"}>}){
  const {entry}=view,initial=entry.note??"";
  const [text,setText]=useState(initial),[error,setError]=useState(false);
  const dirty=text!==initial;
  const save=(text:string)=>{if(!view.save(text))setError(true);};
  return <form onSubmit={event=>{event.preventDefault();save(text);}}>
    <div className="element-note-target">
      <strong dir="auto">{entry.name}</strong>
      <span className="element-note-context" dir="auto">{entry.context}{entry.readOnly?" · "+entry.readOnly:""}</span>
    </div>
    <textarea id="element-note-text" aria-label="备注内容" placeholder="写下需要补充的信息…" dir="auto" rows={6}
      readOnly={Boolean(entry.readOnly)} maxLength={MAX_ELEMENT_NOTE} value={text}
      onChange={event=>{setText(event.currentTarget.value);setError(false);}}/>
    <Control id="element-note-status" role="status"/>
    {error&&<p className="element-note-error" role="alert">目标或备注已变更。请重新打开该元素的备注后再保存。</p>}
    <div className="workspace-dialog-actions element-note-actions">
      <button className="button element-note-back" type="button" disabled={dirty} onClick={view.back}>全部备注</button>
      {entry.canLocate&&<button className="button" type="button" disabled={dirty} onClick={view.locate}>定位元素</button>}
      {!entry.readOnly&&entry.note&&<button className="button" type="button" onClick={()=>save("")}>删除备注</button>}
      {!entry.readOnly&&<button className="button primary" type="submit" disabled={!dirty||(!entry.note&&!text.trim())}>保存备注</button>}
    </div>
  </form>;
}

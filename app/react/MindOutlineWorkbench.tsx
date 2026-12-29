import {tr} from "../i18n.ts";
import {createPortal} from "react-dom";
import {useRef,useLayoutEffect,useMemo,useState} from "react";
import type {MindOutlineEditor,OutlineBody} from "../mind-outline-editor.ts";
import {TopicOutline} from "../topic-outline.ts";
import {Control,useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";
import {MindOutlineRows} from "./MindOutlineRows.tsx";

type Props={commands:MindOutlineEditor;body:OutlineBody};

function Search({commands,body}:Props){
  const search=body.search!,count=search.matches.length,composing=useRef(false);
  const ended=useRef(-Infinity);
  return <div className="mind-outline-search" role="search" aria-label={tr("大纲查找")}>
    <HeaderGlyph name="search"/>
    <input type="search" aria-label={tr("查找主题和备注")} placeholder={tr("查找主题和备注")} autoComplete="off"
      defaultValue={search.text} onCompositionStart={()=>{composing.current=true;}}
      onCompositionEnd={e=>{ended.current=performance.now();composing.current=false;commands.query(e.currentTarget.value);}}
      onChange={e=>{if(!composing.current)commands.query(e.currentTarget.value);}}
      onKeyDown={e=>{
        if(e.nativeEvent.isComposing||e.keyCode===229||composing.current)return;
        if(e.key==="Enter"&&performance.now()-ended.current<45){e.preventDefault();return;}
        if(e.key==="Escape")commands.endSearch();
        else if(e.key==="Enter"&&!e.shiftKey)commands.endSearch(true);
        else if(e.key==="ArrowDown")commands.step(1);
        else if(e.key==="ArrowUp"||e.key==="Enter"&&e.shiftKey)commands.step(-1);
        else return;
        e.preventDefault();e.stopPropagation();
      }}/>
    <span className="mind-outline-matches" aria-live="polite">{count?(search.position+1)+" / "+count:search.text.trim()?tr("无结果"):""}</span>
    <button type="button" disabled={!count} aria-label={tr("上一个结果")} onClick={()=>commands.step(-1)}><HeaderGlyph name="chevron"/></button>
    <button type="button" disabled={!count} aria-label={tr("下一个结果")} onClick={()=>commands.step(1)}><HeaderGlyph name="chevron"/></button>
    <button type="button" disabled={!count} aria-label={tr("定位此结果")} title={tr("定位此结果（Enter）")} onClick={()=>commands.endSearch(true)}><HeaderGlyph name="check"/></button>
    <button type="button" aria-label={tr("关闭查找")} title={tr("关闭查找（Esc）")} onClick={()=>commands.endSearch()}><HeaderGlyph name="close"/></button>
    {body.matchContext&&<span className="mind-outline-match-path" title={body.matchContext}>{body.matchContext}</span>}
  </div>;
}

function Navigation({commands,body}:Props){
  const {path,branch,cursor,locked}=body,topic=body.map.topics[cursor];
  const target=topic.childIds.length?cursor:path.at(-2)?.topic.id;
  const canFocus=target&&target!==body.map.rootId&&target!==branch;
  return <div className="mind-outline-nav">
    {locked&&<span className="mind-outline-readonly"><HeaderGlyph name="lock"/>{tr("只读")}</span>}
    <nav aria-label={tr("当前主题路径")} className="mind-outline-path">
      {path.length>4&&<span>…</span>}
      {path.slice(-4).map(row=>row.topic.id===cursor?<strong key={cursor} title={row.caption}>{row.caption}</strong>:
        <button key={row.topic.id} type="button" title={row.caption} onClick={()=>commands.select(row.topic.id)}>
          <span>{row.caption}</span><HeaderGlyph name="chevron"/>
        </button>)}
    </nav>
    {branch&&<button type="button" onClick={()=>commands.focusBranch()}>{tr("返回全图")}</button>}
    {canFocus&&<button className="mind-outline-focus" type="button" aria-label={tr("聚焦分支")} title={tr("聚焦分支")}
      onClick={()=>commands.focusBranch(target)}><HeaderGlyph name="fit"/><span>{tr("聚焦分支")}</span></button>}
    <label className="mind-outline-levels">
      <HeaderGlyph name="layers"/>
      <select aria-label={tr("显示层级")} value={String(body.levels??"")} onChange={e=>commands.showLevels(Number(e.currentTarget.value)||undefined)}>
        <option value="">{tr("跟随脑图")}</option>
        {[1,2,3,4,5].map(n=><option key={n} value={n}>{tr("至第 {n} 层").replace("{n}",String(n))}</option>)}
        <option value="Infinity">{tr("全部展开")}</option>
      </select>
    </label>
    <button type="button" className="mind-outline-tasks" aria-label={tr("显示任务勾选框")} aria-pressed={body.checks}
      title={body.checks?tr("隐藏任务勾选框"):tr("显示任务勾选框")} onClick={()=>commands.toggleChecks()}><HeaderGlyph name="check"/><span>{tr("任务")}</span></button>
    <button type="button" className="mind-outline-filter" aria-label={tr("只看未完成")} aria-pressed={body.unfinished}
      title={body.unfinished?tr("显示全部任务"):tr("只看未完成")} onClick={()=>commands.toggleUnfinished()}>
      <svg className="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h18l-7 8v5l-4 2v-7Z"/></svg><span>{tr("未完成")}</span>
    </button>
  </div>;
}

function Selection({commands,body}:Props){
  const selected=body.selected!,locked=body.locked,allDone=[...selected].every(id=>body.completed.has(id));
  return <div className="mind-outline-nav mind-outline-selection" role="group" aria-label={tr("批量操作")}>
    <strong aria-live="polite">{tr("已选 ")}{selected.size}{tr(" 行")}</strong>
    <span>{tr("含所选分支的全部后代")}</span>
    <button type="button" disabled={locked} title={tr("应用到所选分支的所有任务，含隐藏项")}
      onClick={()=>commands.complete(body.cursor,true)}>{allDone?tr("全部重开"):tr("全部完成")}</button>
    <button type="button" onClick={()=>void commands.clipboard("copy")}>{tr("复制")}</button>
    <button type="button" disabled={locked||selected.has(body.map.rootId)} onClick={()=>commands.remove()}>{tr("删除")}</button>
    <button type="button" aria-label={tr("结束多选")} title={tr("结束多选（Esc）")} onClick={()=>commands.toggleMulti()}><HeaderGlyph name="close"/></button>
  </div>;
}

// Keep references outside the tree. Collapsed topics remain reachable without creating
// additional task rows, changing a fold in the document or participating in a selection.
function Summaries({commands,body}:Props){
  const {map}=body,[open,setOpen]=useState(false);
  const outline=useMemo(()=>open?new TopicOutline(map):undefined,[open,map.topics]);
  function locate(id:string){
    if(body.unfinished&&body.completed.has(id))commands.toggleUnfinished();
    commands.select(id);
  }
  return <details className="mind-outline-summaries" onToggle={e=>setOpen(e.currentTarget.open)}
    style={{width:"min(100%,var(--outline-width))",margin:"0 auto 8px",padding:"3px 10px",
      border:"1px solid var(--line)",borderRadius:12,background:"var(--surface)",color:"var(--text)"}}>
    <summary style={{lineHeight:"max(32px,var(--outline-hit))",fontSize:13,fontWeight:600}}>
      {tr("脑图概要")} <span style={{color:"var(--muted)"}}>{map.summaries!.length}</span>
    </summary>
    {outline&&map.summaries!.map(({id,text,topicIds})=><div key={id} style={{borderTop:"1px solid var(--line)",padding:"8px 3px 4px"}}>
      <strong style={{display:"block",whiteSpace:"pre-wrap",overflowWrap:"anywhere",fontSize:14}}>{text}</strong>
      {!topicIds.length&&<span style={{fontSize:12,color:"var(--muted)"}}>{tr("暂无来源")}</span>}
      {topicIds.map(source=>{
        const row=outline.byId.get(source);
        if(!row)return null;
        const context=outline.context(row,true);
        return <button key={source} type="button" className="flat" title={tr("定位来源")}
          aria-current={body.cursor===source?"location":undefined} disabled={!!body.editing}
          onClick={()=>locate(source)}
          style={{width:"100%",height:"auto",justifyContent:"flex-start",minHeight:"max(32px,var(--outline-hit))",fontSize:12,
            textAlign:"start",whiteSpace:"normal",padding:"4px 6px",color:body.cursor===source?"var(--accent-ink)":"var(--secondary)"}}>
          <HeaderGlyph name="fit"/>
          <span style={{overflowWrap:"anywhere",minWidth:0}}>{context&&context+" › "}<b>{row.caption}</b></span>
        </button>;
      })}
    </div>)}
  </details>;
}

function DeleteDialog({commands,body}:Props){
  const dialog=useRef<HTMLDialogElement>(null);
  const {roots,all,removedLines}=body.removal!;
  useLayoutEffect(()=>{dialog.current!.showModal();},[]);
  return <dialog ref={dialog} className="workspace-dialog outline-dialog outline-delete" aria-labelledby="outline-delete-title"
    onKeyDown={e=>e.stopPropagation()} onCancel={e=>{e.preventDefault();commands.confirmRemoval(false);}}>
    <h2 id="outline-delete-title">{tr("删除")}{roots.length>1?tr("所选分支"):tr("此分支")}？</h2>
    <p>{roots.length===1?"「"+body.map.topics[roots[0]].text.slice(0,64)+"」":roots.length+tr(" 个分支")}{tr("及其后代，共 ")}{all.size}{tr(" 个主题，含已折叠或隐藏的主题。")}
      {removedLines===1?tr("同时删除 1 条关联连线。"):removedLines>1&&tr("同时删除 {n} 条关联连线。").replace("{n}",String(removedLines))}
      {tr("可撤销。")}</p>
    <div className="workspace-dialog-actions">
      <button className="button" type="button" onClick={()=>commands.confirmRemoval(false)}>{tr("取消")}</button>
      <button className="button" type="button" onClick={()=>commands.confirmRemoval(true)}>{tr("删除 ")}{all.size}{tr(" 个主题")}</button>
    </div>
  </dialog>;
}

function OutlineCommands({commands,body,id,batch}:Props&{id:string;batch:boolean}){
  const shortcuts=useView(useWorkspace().shortcuts);
  const hint=(action:string,label:string)=>shortcuts.label(action)?label+"（"+shortcuts.label(action)+"）":label;
  return <div className="format-strip mind-outline-commands">
    <div className="format-group" role="group" aria-label={tr("主题编辑")}>
      <button type="button" aria-label={tr("子主题")} title={hint("mind-child",tr("新增子主题"))} disabled={body.locked||batch}
        onClick={()=>commands.edit(id,"child")}><HeaderGlyph name="child"/><span>{tr("子主题")}</span></button>
      <button type="button" aria-label={tr("同级主题")} title={hint("mind-sibling",tr("新增同级主题"))}
        disabled={body.locked||batch||id===body.map.rootId} onClick={()=>commands.edit(id,"sibling")}><HeaderGlyph name="sibling"/><span>{tr("同级主题")}</span></button>
    </div>
    <div className="format-group" role="group" aria-label={tr("大纲操作")}>
      <button className="outline-secondary" type="button" aria-label={tr("撤销")} title={hint("undo",tr("撤销"))} disabled={!body.canUndo} onClick={()=>commands.history(false)}><HeaderGlyph name="undo"/></button>
      <button className="outline-secondary" type="button" aria-label={tr("重做")} title={hint("redo",tr("重做"))} disabled={!body.canRedo} onClick={()=>commands.history(true)}><HeaderGlyph name="redo"/></button>
      <button className="outline-secondary" type="button" disabled={batch} aria-haspopup="menu" onClick={e=>commands.menu(e.currentTarget,id,"markdown")}>Markdown<HeaderGlyph name="chevron"/></button>
      <button type="button" aria-label={tr("查找")} title={hint("outline-find",tr("查找主题和备注"))} aria-pressed={!!body.search}
        onClick={()=>body.search?commands.endSearch():commands.find()}><HeaderGlyph name="search"/><span>{tr("查找")}</span></button>
      <button type="button" aria-label={tr("更多")} title={tr("更多")} aria-haspopup="menu"
        onClick={e=>commands.menu(e.currentTarget,id,"more")}><HeaderGlyph name="more"/></button>
    </div>
  </div>;
}

function OutlineDocument({commands,body,batch}:Props&{batch:boolean}){
  const shortcuts=useView(useWorkspace().shortcuts);
  return <>
    {body.search?<Search commands={commands} body={body}/>:batch?<Selection commands={commands} body={body}/>:<Navigation commands={commands} body={body}/>}
    {body.unfinished&&!body.search&&<div className="mind-outline-filter-info" role="status">
      {body.completed.has(body.rows[0].topic.id)?tr("当前范围的任务已全部完成"):tr("仅显示未完成任务 · 整支操作包含隐藏项，排序和拖放已暂停")}
      <button type="button" onClick={()=>commands.toggleUnfinished()}>{tr("显示全部")}</button>
    </div>}
    <div className="mind-outline-scroll">
      <Control as="output" id="mind-workbench-status" role="status" aria-live="polite" hidden/>
      {!!body.map.summaries?.length&&!batch&&!body.search&&<Summaries key={body.map.id} commands={commands} body={body}/>}
      <div className="mind-outline-document" role="tree" aria-label={tr("脑图大纲主题")} aria-readonly={body.locked} aria-multiselectable="true"
        onPaste={e=>{
          if(!(e.target instanceof HTMLElement&&e.target.dataset.outlineTopic))return;
          e.preventDefault();void commands.clipboard("paste",{text:e.clipboardData.getData("text/plain"),html:e.clipboardData.getData("text/html")});
        }}
        aria-description={shortcuts.count?tr("按键可在快捷键设置中查看。"):tr("方向键选择主题，F2 改字，Enter 新增同级，Tab 新增子主题，空格切换完成。")}>
        <MindOutlineRows commands={commands} body={body}/>
      </div>
    </div>
    {body.removal&&<DeleteDialog commands={commands} body={body}/>}
  </>;
}

export function MindOutlineWorkbench({desktop=false}:{desktop?:boolean}){
  const view=useView(useWorkspace().mindOutline),body=view?.body,commands=view?.commands;
  const workbench=useRef<HTMLElement>(null);
  const dock=workbench.current?.parentElement?.querySelector("#mind-panel-toggle-slot");
  const panelLabel=desktop?tr("属性面板"):tr("脑图属性");
  const properties=(!desktop||body)&&<Control as="button" id="toggle-mind-properties" type="button" aria-label={panelLabel} aria-controls="mind-quick-panel"
    className={body?undefined:"mind-dock-opener"} title={panelLabel} hidden>
    {body?<HeaderGlyph name={desktop?"properties":"sliders"}/>:<>{tr("整图属性")}<HeaderGlyph name="chevron"/></>}
  </Control>;
  const id=body?.cursor;
  const batch=!!body&&(body.multi||(body.selected?.size??0)>1)&&!body.search;
  return <section id="mind-workbench" ref={workbench} aria-label={tr("脑图视图")} hidden={!view} data-open={body?"":undefined}
    onKeyDown={e=>commands?.workbenchKey(e.nativeEvent)}
    onPointerMove={e=>commands?.moveDrag(e.nativeEvent)} onPointerUp={e=>commands?.endDrag(e.nativeEvent)}
    onPointerCancel={e=>commands?.cancelDrag(e.pointerId)} onLostPointerCapture={e=>commands?.cancelDrag(e.pointerId)}>
    {commands&&<div className="mind-workbench-bar" role="toolbar" aria-label={body?tr("大纲工具栏"):tr("脑图视图切换")}>
      <div className="format-strip mind-view-switch" role="group" aria-label={tr("脑图与大纲视图")}>
        <button type="button" aria-pressed={!body} onClick={()=>commands.close()}>{tr("脑图")}</button>
        <button type="button" aria-pressed={Boolean(body)} onClick={()=>commands.open()}>{tr("大纲")}</button>
        <Control as="button" id="mind-gantt" type="button" aria-haspopup="dialog" disabled={!!body?.editing}>{tr("甘特图")}</Control>
        {body&&properties}
      </div>
      {!body&&dock&&createPortal(properties,dock)}
      {body&&id&&<OutlineCommands body={body} commands={commands} id={id} batch={batch}/>}
    </div>}
    {commands&&body&&<OutlineDocument commands={commands} body={body} batch={batch}/>}
  </section>;
}

import {topicCompletionLabel} from "../../features/mindmap-completion.ts";
import {createPortal} from "react-dom";
import {useRef} from "react";
import {Control,useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./HeaderCanvasActions.tsx";

export function MindOutlineWorkbench({desktop=false}:{desktop?:boolean}){
  const shortcuts=useView(useWorkspace().shortcuts);
  const view=useView(useWorkspace().mindOutline),body=view?.body,commands=view?.commands;
  const workbench=useRef<HTMLElement>(null);
  const dock=workbench.current?.parentElement?.querySelector("#mind-panel-toggle-slot");
  const properties=!desktop&&<Control as="button" id="toggle-mind-properties" type="button" aria-label="脑图属性" aria-controls="mind-quick-panel"
    className={body?undefined:"mind-dock-opener"} title="脑图属性" hidden>
    {body?<HeaderGlyph name="sliders"/>:<>整图属性<HeaderGlyph name="chevron"/></>}
  </Control>;
  return <section id="mind-workbench" ref={workbench} aria-label="脑图视图" hidden={!view} data-open={body?"":undefined}
    onKeyDown={e=>commands?.workbenchKey(e.nativeEvent)}
    onPointerMove={e=>commands?.moveDrag(e.nativeEvent)} onPointerUp={e=>commands?.endDrag(e.nativeEvent)}
    onPointerCancel={e=>commands?.cancelDrag(e.pointerId)} onLostPointerCapture={e=>commands?.cancelDrag(e.pointerId)}>
    {commands&&<div className="mind-workbench-bar" role="toolbar" aria-label={body?"大纲工具栏":"脑图视图切换"}>
      <div className="format-strip mind-view-switch" role="group" aria-label="脑图、大纲与甘特图视图">
        <button type="button" aria-pressed={!body} onClick={()=>commands.close()}>脑图</button>
        <button type="button" aria-pressed={Boolean(body)} onClick={()=>commands.open()}>大纲</button>
        <Control as="button" id="mind-gantt" type="button" aria-haspopup="dialog" disabled={!!body?.editing}>甘特图</Control>
        {body&&properties}
      </div>
      {!body&&dock&&createPortal(properties,dock)}
      {body&&<div className="format-strip mind-outline-commands"
        onFocus={e=>{if(e.target.matches(":focus-visible"))e.target.scrollIntoView({block:"nearest",inline:"nearest"});}}>
        <div className="format-group" role="group" aria-label="主题编辑">
          <button type="button" disabled={body.locked} onClick={()=>commands.edit(body.cursor,"child")}><HeaderGlyph name="child"/>子主题</button>
          <button type="button" disabled={body.locked||body.cursor===body.map.rootId}
            onClick={()=>commands.edit(body.cursor,"sibling")}><HeaderGlyph name="sibling"/>同级主题</button>
          <button type="button" disabled={body.locked} onClick={()=>commands.edit(body.cursor)} title={shortcuts.label("mind-edit")?"编辑主题（"+shortcuts.label("mind-edit")+"）":"编辑主题"}><HeaderGlyph name="edit"/>{desktop?"编辑文字":"编辑"}</button>
          {desktop&&body.map.topics[body.cursor].childIds.length>0&&<button type="button" disabled={body.locked} onClick={()=>commands.fold(body.cursor)}>
            <HeaderGlyph name="fold"/>{body.map.topics[body.cursor].collapsed?"展开":"折叠"}
          </button>}
          <button type="button" disabled={Boolean(body.editing)||body.locked&&!body.map.topics[body.cursor].note} aria-haspopup="dialog"
            onClick={event=>commands.note(body.cursor,event.currentTarget)}><HeaderGlyph name="note"/>{body.map.topics[body.cursor].note?"查看备注":"添加备注"}</button>
        </div>
        <div className="format-group" role="group" aria-label="大纲操作">
          {!desktop&&<><button type="button" disabled={!body.canUndo} onClick={()=>commands.history(false)}>撤销</button>
          <button type="button" disabled={!body.canRedo} onClick={()=>commands.history(true)}>重做</button></>}
          <button type="button" onClick={()=>commands.close(true)}><HeaderGlyph name="fit"/>定位到脑图</button>
          <button type="button" aria-haspopup="menu" onClick={e=>commands.menu(e.currentTarget,body.cursor)}>Markdown<HeaderGlyph name="chevron"/></button>
        </div>
      </div>}
    </div>}
    {commands&&body&&<div className="mind-outline-scroll">
      <Control as="output" id="mind-workbench-status" role="status" aria-live="polite" hidden/>
      <div className="mind-outline-document" role="tree" aria-label="脑图大纲主题"
        aria-description={shortcuts.count?"按键可在快捷键设置中查看。":"方向键选择主题，F2 改字，Enter 新增同级，Tab 新增子主题，空格切换完成。"}>
        {body.rows.map((row,index)=>{
          const {topic,depth}=row,complete=body.completed.has(topic.id);
          const opened=topic.childIds.length?body.rows[index+1]?.parent===topic.id:undefined;
          const editing=body.editing===topic.id;
          const name=topic.text||"未命名主题";
          const interactive=(target:EventTarget|null)=>target instanceof Element&&Boolean(target.closest("button,input,textarea"));
          return <div key={topic.id} role="treeitem" className="mind-outline-row" data-outline-topic={topic.id}
            data-root={depth===0?"":undefined} data-editing={editing?"":undefined}
            aria-label={row.caption+(topic.note?" · 有备注":"")} aria-level={depth+1} aria-setsize={row.siblings} aria-posinset={row.position}
            aria-selected={editing||(body.selected?.has(topic.id)??body.active===topic.id)} aria-expanded={opened}
            tabIndex={topic.id===body.cursor&&!editing?0:-1} style={{paddingInlineStart:`min(${8+depth*14}px,28%)`}}
            onClick={e=>{if(!interactive(e.target))commands.select(topic.id);}}
            onDoubleClick={e=>{if(!interactive(e.target))commands.edit(topic.id);}}
            onContextMenu={e=>{if(e.target instanceof HTMLTextAreaElement)return;e.preventDefault();commands.menu(e.currentTarget,topic.id,{x:e.clientX,y:e.clientY});}}
            onKeyDown={e=>{if(e.target===e.currentTarget)commands.key(e.nativeEvent,topic.id,e.currentTarget);}}>
            {opened===undefined?<span className="mind-outline-spacer"/>:
              <button type="button" className="mind-outline-caret" tabIndex={-1} disabled={body.locked}
                aria-label={(opened?"折叠":"展开")+" "+row.caption} onClick={()=>commands.fold(topic.id)}><HeaderGlyph name="chevron"/></button>}
            <label className="mind-outline-check">
              <input type="checkbox" tabIndex={-1} checked={complete} disabled={body.locked||editing}
                aria-label={topicCompletionLabel(body.map,topic,!complete)+" · "+row.caption}
                onChange={()=>commands.complete(topic.id)}/>
            </label>
            {editing?<div className="mind-outline-field">
              <textarea aria-label="大纲主题文字" defaultValue={topic.text} rows={1}/>
              <button type="button" aria-label="完成编辑" title="完成编辑" onClick={()=>commands.finish()}><HeaderGlyph name="check"/></button>
            </div>:<span className="mind-outline-caption" dir="auto">{name}</span>}
            {topic.note&&!editing&&<span className="mind-outline-note" title="有备注"><HeaderGlyph name="note"/></span>}
            {depth>0&&!body.locked&&!editing&&<button type="button" tabIndex={-1} className="mind-outline-grip"
              aria-label={"拖动 "+row.caption} title="拖到条目上下沿排序，拖到中间设为子主题"
              onPointerDown={e=>commands.startDrag(e.nativeEvent,topic.id,e.currentTarget)}>⠿</button>}
          </div>;
        })}
      </div>
    </div>}
  </section>;
}

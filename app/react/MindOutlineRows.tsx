import {tr} from "../i18n.ts";
import {memo,useLayoutEffect,useRef,useState} from "react";
import type {CSSProperties} from "react";
import {topicCompletionLabel} from "../../features/mindmap-completion.ts";
import type {TopicProgress} from "../../features/mindmap-completion.ts";
import {graphemePrefix} from "../../features/text-layout.ts";
import {layerQuery} from "../layer-search.ts";
import type {OutlineBody,MindOutlineEditor} from "../mind-outline-editor.ts";
import type {OutlineRow} from "../topic-outline.ts";
import {HeaderGlyph} from "./GlyphLibrary.tsx";

type Props={body:OutlineBody;commands:MindOutlineEditor};
type RowProps={
  commands:MindOutlineEditor;row:OutlineRow;depth:number;open?:boolean;locked:boolean;selected:boolean;
  editing:boolean;current:boolean;complete:boolean;checkLabel?:string;query:string;
  progress?:TopicProgress;filtered:boolean;canDrag:boolean;
};

function Highlight({text,query,excerpt=false}:{text:string;query:string;excerpt?:boolean}){
  if(!query)return text;
  const value=text.normalize("NFC"),i=value.toLowerCase().indexOf(query);
  if(i<0)return text;
  let before=value.slice(0,i),after=value.slice(i+query.length);
  if(excerpt){
    const first=before.length>32?graphemePrefix(before,before.length-32).length:0;
    before=(first?"…":"")+before.slice(first).replace(/\s+/gu," ");
    after=after.replace(/\s+/gu," ");
    if(after.length>48)after=graphemePrefix(after,48)+"…";
  }
  return <>{before}<mark>{value.slice(i,i+query.length)}</mark>{after}</>;
}

const TopicRow=memo(function TopicRow({commands,row,depth,open,locked,selected,current,editing,complete,checkLabel,query,progress,filtered,canDrag}:RowProps){
  const {topic,caption}=row,id=topic.id;
  const mixed=!!progress&&progress.done>0&&!complete;
  const date=topic.date&&(topic.endDate?topic.date+" – "+topic.endDate:topic.date);
  const progressText=checkLabel&&progress?tr("已完成 ")+progress.done+" / "+progress.total+tr(" 项任务，含折叠和隐藏项"):undefined;
  const interactive=(target:EventTarget|null)=>target instanceof Element&&Boolean(target.closest("button,label,input,textarea"));
  function leadingControls(){
    return <>
      {depth>1&&<span className="mind-outline-lines" aria-hidden="true"/>}
      {open===undefined?<span className="mind-outline-spacer"/>:
        <button type="button" className="mind-outline-caret" tabIndex={-1}
          aria-label={(open?tr("折叠"):tr("展开"))+" "+caption} onClick={()=>commands.fold(id)}><HeaderGlyph name="chevron"/></button>}
      {checkLabel&&<label className="mind-outline-check" title={checkLabel+(progress?tr("（含折叠和隐藏的任务）"):"")}>
        <input type="checkbox" tabIndex={-1} checked={complete} disabled={locked||editing}
          ref={el=>{if(el)el.indeterminate=mixed;}} aria-checked={mixed?"mixed":complete}
          aria-label={checkLabel+" · "+caption} onChange={()=>commands.complete(id)}/>
      </label>}
    </>;
  }
  function rowActions(){
    if(editing)return null;
    return <>
      {checkLabel&&progress&&<span className="mind-outline-progress" data-partial={mixed?"":undefined}
        title={progressText}>{progress.done}/{progress.total}</span>}
      {!filtered&&open===false&&<span className="mind-outline-hidden" title={tr("收起的主题数")}>+{row.end-row.start-1}</span>}
      {topic.image&&<button type="button" className="mind-outline-note" aria-label={tr("查看原图")+" · "+caption}
        title={tr("查看原图")} onClick={()=>commands.picture(id)}><HeaderGlyph name="image"/></button>}
      {topic.note&&<button type="button" className="mind-outline-note" tabIndex={-1} aria-label={tr("查看备注 · ")+caption}
        title={tr("查看备注")} onClick={e=>commands.note(id,e.currentTarget)}><HeaderGlyph name="note"/></button>}
      <button type="button" className="mind-outline-more" tabIndex={-1} aria-haspopup="menu"
        aria-label={tr("主题操作 · ")+caption} title={tr("主题操作")} onClick={e=>commands.menu(e.currentTarget,id)}><HeaderGlyph name="more"/></button>
      {depth>0&&canDrag&&!locked&&<button type="button" tabIndex={-1} className="mind-outline-grip"
        aria-label={tr("拖动 ")+caption} title={tr("拖到条目上下沿排序，拖到中间设为子主题")}
        onPointerDown={e=>commands.startDrag(e.nativeEvent,id)}>⠿</button>}
    </>;
  }
  const note=query&&topic.note&&layerQuery(topic.note).includes(query)?topic.note:undefined;
  return <div role="treeitem" className="mind-outline-row" data-outline-topic={id}
    data-root={depth===0?"":undefined} data-main={depth===1?"":undefined} data-editing={editing?"":undefined}
    data-done={checkLabel&&complete?"":undefined}
    aria-label={caption+(topic.note?tr(" · 有备注"):"")} aria-level={depth+1} aria-setsize={depth?row.siblings:1} aria-posinset={depth?row.position:1}
    aria-description={date&&progressText?date+"，"+progressText:date||progressText}
    aria-selected={selected} aria-expanded={open} tabIndex={current&&!editing?0:-1}
    style={{"--outline-indent":Math.min(12,Math.max(0,depth-1))} as CSSProperties}
    onClick={e=>{if(!interactive(e.target))commands.pick(id,e.shiftKey,e.ctrlKey||e.metaKey);}}
    onDoubleClick={e=>{if(!e.ctrlKey&&!e.shiftKey&&!e.metaKey&&!interactive(e.target))commands.edit(id);}}
    onContextMenu={e=>{
      if(e.target instanceof HTMLTextAreaElement)return;
      e.preventDefault();commands.menu(e.currentTarget,id,"row",{x:e.clientX,y:e.clientY});
    }}
    onKeyDown={e=>{if(e.target===e.currentTarget)commands.key(e.nativeEvent,id,e.currentTarget);}}>
    {leadingControls()}
    {editing?<div className="mind-outline-field">
      <textarea aria-label={tr("大纲主题文字")} defaultValue={topic.text} rows={1}/>
      <button type="button" aria-label={tr("完成编辑")} title={tr("完成编辑")} onClick={()=>commands.finish()}><HeaderGlyph name="check"/></button>
    </div>:<div className="mind-outline-text">
      <span className="mind-outline-caption" dir="auto"><Highlight text={topic.text||tr("未命名主题")} query={query}/></span>
      {date&&<span className="mind-outline-date" title={tr("排期 · ")+date}>{date}</span>}
      {note&&<span className="mind-outline-excerpt" dir="auto"><Highlight text={note} query={query} excerpt/></span>}
    </div>}
    {rowActions()}
  </div>;
});

// Keep the cursor block mounted synchronously for keyboard jumps, editing and pointer capture.
// A block keeps its measured height while offscreen, including wrapped and multiline titles.
const blockSize=32;
function Block({body,commands,start,virtual}:{start:number;virtual:boolean}&Props){
  const host=useRef<HTMLDivElement>(null),height=useRef<number>(0);
  const [visible,setVisible]=useState(false);
  const count=Math.min(blockSize,body.rows.length-start);
  const mounted=!virtual||visible||body.position>=start&&body.position<start+count;
  useLayoutEffect(()=>{
    if(!virtual)return;
    const block=host.current!;
    const observer=new IntersectionObserver(entries=>setVisible(entries.at(-1)!.isIntersecting),
      {root:block.closest(".mind-outline-scroll"),rootMargin:"480px 0px"});
    observer.observe(block);return ()=>observer.disconnect();
  },[virtual]);
  useLayoutEffect(()=>{
    if(!virtual||!mounted)return;
    const observer=new ResizeObserver(([entry])=>{if(entry.contentRect.height)height.current=entry.contentRect.height;});
    observer.observe(host.current!);return ()=>observer.disconnect();
  },[mounted,virtual]);
  const query=layerQuery(body.search?.text??"");
  return <div ref={host} data-outline-block={start} role="presentation" style={mounted?undefined:{height:height.current||"calc("+count+" * var(--outline-row-height))"}}>
    {mounted&&body.rows.slice(start,start+count).map((row,offset)=>{
      const {topic}=row,id=topic.id,current=body.cursor===id,editing=body.editing===id,complete=body.completed.has(id);
      const filtered=body.unfinished&&!body.search;
      const open=topic.childIds.length&&!(filtered&&complete)?body.rows[start+offset+1]?.parent===id:undefined;
      return <TopicRow key={id} commands={commands} row={row} depth={row.depth-body.rows[0].depth} open={open}
        locked={body.locked} current={current} editing={editing} complete={complete} query={query}
        progress={body.progress.get(id)} filtered={filtered} canDrag={!body.unfinished&&!body.search}
        selected={editing||(body.selected?.has(id)??current)}
        checkLabel={body.checks?topicCompletionLabel(body.map,topic,!complete):undefined}/>;
    })}
  </div>;
}

export function MindOutlineRows({commands,body}:Props){
  const blocks=[];
  for(let i=0;i<body.rows.length;i+=blockSize)
    blocks.push(<Block key={i} body={body} commands={commands} start={i} virtual={body.rows.length>blockSize*2}/>);
  return blocks;
}

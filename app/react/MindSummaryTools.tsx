import {tr} from "../i18n.ts";
import {useLayoutEffect,useMemo,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {layoutIndex,layoutMap} from "../../features/mindmap-layout.ts";
import type {SourcePickerView,SummaryDirectoryView} from "../mind-summary-editor.ts";
import {autoPopup,hidePopup,openPopover} from "../popovers.ts";
import {TopicOutline} from "../topic-outline.ts";
import {Control,useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";
import {MindSummarySearch} from "./MindSummarySearch.tsx";
import {DirectoryRows} from "./MindSummaryDirectory.tsx";

function SummaryTool({id,label,path,popup,short}:{id:string;label:string;path:string;popup?:string;short?:string}){
  return <Control as="button" id={"mind-summary-"+id} type="button" className="tool" hidden title={label}
    popoverTarget={popup} aria-controls={popup} data-summary-short={short}>
    <svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24">
      <path d={path}/>{id==="frame"&&<path d="M9 4L3 10l6 6M3 10h11a6 6 0 0 1 0 12" className="summary-back"/>}
    </svg><span>{label}</span>
  </Control>;
}

// Mount the searchable index only when requested. Keep the result list bounded on large maps.
function SourceRows({view}:{view:SourcePickerView}){
  const [query,setQuery]=useState(""),[chosen,setChosen]=useState(false);
  const [notice,setNotice]=useState<string>();
  const outline=useMemo(()=>new TopicOutline(view.map),[view.map.topics]);
  const visible=useMemo(()=>layoutIndex(layoutMap(view.map)),[view.map]);
  const selected=useMemo(()=>new Set(view.ids),[view.ids]);
  const matches=useMemo(()=>query.trim()?outline.find(query).filter(row=>row.parent!==undefined):outline.rows.slice(1),[outline,query]);
  const rows=chosen?matches.filter(row=>selected.has(row.topic.id)):matches;
  const toggle=(id:string)=>setNotice(view.toggle(id));
  const warning=notice??view.error??(selected.size<2?tr("还需选择 {n} 项").replace("{n}",String(2-selected.size)):undefined);
  return <>
    <MindSummarySearch panel="mind-source-picker" title={tr("编辑来源")} placeholder={tr("查找主题和备注")}
      query={query} setQuery={text=>{setQuery(text);setNotice(undefined);}} filter={String(chosen)}
      rows={rows} empty={query.trim()?tr("没有匹配的主题"):tr("暂无来源")} choose={row=>toggle(row.topic.id)}
      filters={[false,true].map(only=><button type="button" key={String(only)} aria-pressed={chosen===only}
        onClick={()=>{setChosen(only);setNotice(undefined);}}>
        {only?tr("已选"):tr("全部")} <span>{only?selected.size:outline.rows.length-1}</span>
      </button>)}>
      {(row,focusSearch)=>{
        const id=row.topic.id,checked=selected.has(id),path=outline.context(row,true);
        return <button type="button" key={id} data-summary-topic={id} aria-pressed={checked}
          title={path+" › "+row.topic.text} onClick={e=>{
            if(chosen&&checked){
              const target=e.currentTarget,next=target.nextElementSibling??target.previousElementSibling;
              if(next instanceof HTMLElement)next.focus({preventScroll:true});else focusSearch();
            }
            toggle(id);
          }}>
          <span className="summary-picker-check">{checked&&<HeaderGlyph name="check"/>}</span>
          <span><b>{row.caption}</b><small>{path}</small></span>
          {!visible.has(id)&&<em>{tr("已折叠")}</em>}
        </button>;
      }}
    </MindSummarySearch>
    <div className="summary-picker-footer">
      <span role="status">{warning??tr("已选 {n} 项").replace("{n}",String(selected.size))}</span>
      <button type="button" className="button primary" disabled={selected.size<2||!!view.error} onClick={view.finish}>{tr("完成")}</button>
    </div>
  </>;
}

function SummaryPickers(){
  const ui=useWorkspace(),sources=useView(ui.summarySources),directory=useView(ui.summaryDirectory);
  if(sources)return <PickerPanel key="sources" view={sources}/>;
  if(directory)return <PickerPanel key="directory" view={directory}/>;
  return null;
}

function PickerPanel({view}:{view:SourcePickerView|SummaryDirectoryView}){
  const ui=useWorkspace();
  const panel=useRef<HTMLElement>(null);
  const [open,setOpen]=useState(false);
  const sources="ids" in view;
  const trigger=sources?"mind-summary-count":"mind-summary-list";
  const anchor=document.getElementById(trigger),root=anchor?.closest("#workspace");
  useLayoutEffect(()=>{
    const node=panel.current;
    if(!node)return;
    const toggle=()=>setOpen(node.matches(openPopover));
    node.addEventListener("toggle",toggle);
    return ()=>node.removeEventListener("toggle",toggle);
  },[root]);
  useLayoutEffect(()=>{
    if(!open||!panel.current||!anchor)return;
    const node=panel.current;
    const position=()=>{
      const rect=anchor.getBoundingClientRect(),screen=window.visualViewport;
      const top=screen?.offsetTop??0,bottom=top+(screen?.height??innerHeight);
      const left=screen?.offsetLeft??0,right=left+(screen?.width??innerWidth);
      const below=bottom-rect.bottom,above=rect.top-top;
      const h=Math.min(460,Math.max(180,Math.max(below,above)-24),bottom-top-16);
      node.style.maxHeight=h+"px";
      const actual=node.offsetHeight;
      node.style.top=Math.min(bottom-actual-8,Math.max(top+8,below>=above?rect.bottom+10:rect.top-actual-10))+"px";
      node.style.left=Math.max(left+8,Math.min(rect.left,right-node.offsetWidth-8))+"px";
    };
    position();
    const observer=new ResizeObserver(position);
    observer.observe(anchor);observer.observe(node);
    window.addEventListener("resize",position);
    window.visualViewport?.addEventListener("resize",position);
    window.visualViewport?.addEventListener("scroll",position);
    return ()=>{
      observer.disconnect();
      window.removeEventListener("resize",position);
      window.visualViewport?.removeEventListener("resize",position);
      window.visualViewport?.removeEventListener("scroll",position);
    };
  },[anchor,open]);
  if(!root)return null;
  return createPortal(<section id={sources?"mind-source-picker":"mind-summary-directory"} ref={panel} {...autoPopup}
    className="mind-summary-popup" aria-label={sources?tr("编辑来源"):tr("脑图概要")}
    onKeyDown={e=>{
      if(e.nativeEvent.isComposing||e.keyCode===229)return;
      if(e.key==="Escape"){
        e.preventDefault();hidePopup(panel.current);view.focusCanvas();return;
      }
      if(sources&&!(e.target instanceof HTMLInputElement)){
        const action=ui.shortcuts.read().match(e.nativeEvent);
        if(action==="undo"||action==="redo"){e.preventDefault();view.history(action==="redo");}
      }
    }}>
    {open&&(sources?<SourceRows view={view}/>:<DirectoryRows view={view} dismiss={()=>hidePopup(panel.current)}/>)}
  </section>,root);
}

export function MindSummaryTools(){
  return <>
    <SummaryTool id="add" label={tr("添加概要")} path="M3 3h3c6 0 1 9 8 9-7 0-2 9-8 9H3m11-9h7"/>
    <SummaryTool id="list" label={tr("概要")} short="概要" popup="mind-summary-directory" path="M3 6h2m4 0h12M3 12h2m4 0h12M3 18h2m4 0h12"/>
    <Control as="span" id="mind-summary-hidden" hidden/>
    <SummaryTool id="frame" label={tr("查看范围")} short="范围" path="M3 8V3h5m8 0h5v5m0 8v5h-5m-8 0H3v-5M8 8h8v8H8z"/>
    <SummaryTool id="sources" label={tr("编辑来源")} short="来源" path="M3 5h3c5 0 4 7 9 7-5 0-4 7-9 7H3m12-7h6"/>
    <SummaryTool id="rename" label={tr("修改文字")} short="改字" path="m4 15-1 6 6-1L21 8l-5-5ZM13 6l5 5"/>
    <SummaryTool id="reset" label={tr("自动位置")} short="复位" path="M4 5v14m16-14v14M2 12h5m10 0h5M9 9h6v6H9z"/>
    <SummaryTool id="copy" label={tr("复制文字")} short="复制" path="M9 9h11v12H9zM5 15H3V3h11v2"/>
    <SummaryTool id="delete" label={tr("删除概要")} short="删除" path="M4 6h16m-14 0 1 15h10l1-15M9 6V3h6v3m-5 4v7m4-7v7"/>
    <Control as="button" type="button" id="mind-summary-count" className="dock-control" hidden
      title={tr("查找并勾选来源")} popoverTarget="mind-source-picker" aria-controls="mind-source-picker"/>
    <Control as="span" id="mind-summary-hint" role="status" hidden/>
    <SummaryPickers/>
    <SummaryTool id="apply" label={tr("完成")} path="m4 12 5 5L20 6"/>
    <SummaryTool id="close" label={tr("取消")} short="关闭" path="m6 6 12 12M6 18 18 6"/>
  </>;
}

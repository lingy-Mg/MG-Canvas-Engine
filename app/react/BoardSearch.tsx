import {useLayoutEffect,useMemo,useReducer,useRef,useState} from "react";
import type {KeyboardEvent,RefObject} from "react";
import type {BoardDocument} from "../../core/document.ts";
import {SearchCache,searchBoard,type SearchHit,type SearchKind} from "../../features/board-search.ts";
import {localized,tr} from "../i18n.ts";
import {Control,useShortcut,useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";

export type SearchPosition={progress:string;location:string};
export type BoardSearchView={
  doc:BoardDocument;grouped:boolean;include:(id:string)=>boolean;locked:(id:string)=>boolean;
  selectable:(hit:SearchHit)=>boolean;
  fallback?:(hit:SearchHit)=>"month"|"summary"|"card"|"day"|undefined;
  preview:(hit:SearchHit|undefined,hits:readonly SearchHit[],position?:SearchPosition)=>void;
  confirm:(hit:SearchHit,position:SearchPosition)=>void;cancel:()=>void;
  bounds?:()=>{left:number;right:number;top:number;bottom:number};
};
export type BoardSearchReturn={label:string;selected:boolean;back:()=>void;dismiss:()=>void};

export function BoardFindButton(){
  const open=!!useView(useWorkspace().boardSearch),binding=useShortcut("board-find");
  return <Control as="button" id="board-find" className="workspace-command desktop-icon" type="button"
    aria-label={tr("查找画板")} title={tr("查找画板")} aria-controls="board-search" aria-expanded={open} data-canvas-top>
    <HeaderGlyph name="search"/><span className="find-trigger-label">{tr("查找")}</span>
    {binding&&<kbd aria-hidden="true">{binding.keycap.replaceAll("+"," ")}</kbd>}
  </Control>;
}

export function BoardSearch(){
  const ui=useWorkspace(),view=useView(ui.boardSearch),receipt=useView(ui.boardSearchReturn);
  if(view)return <SearchPanel view={view}/>;
  if(!receipt)return null;
  return <div id="board-search-return">
    <span role="status">{receipt.selected?tr("已选中"):tr("已定位")} · <bdi>{receipt.label}</bdi></span>
    <button type="button" onClick={receipt.back}>{tr("返回原处")}</button>
    <button type="button" aria-label={tr("关闭提示")} title={tr("关闭提示")} onClick={receipt.dismiss}><HeaderGlyph name="close"/></button>
  </div>;
}

const kinds:Record<SearchKind,[string,string]>=localized(()=>({
  text:[tr("独立文字"),"text"],sticky:[tr("便签"),"sticky"],markdown:[tr("文档"),"document"],
  todo:[tr("待办清单"),"todo"],calculator:[tr("计算卡片"),"calculator"],tier:[tr("夯和拉"),"tier"],
  shape:[tr("流程节点"),"shapes"],connector:[tr("连接线"),"connect"],topic:[tr("脑图"),"mind"],
  summary:[tr("概要"),"topic-branch"],note:[tr("备注"),"note"],cell:[tr("表格"),"table"],
  gantt:[tr("甘特图"),"gantt"],calendar:[tr("日历"),"calendar"],section:[tr("区域框"),"section"],
  timer:[tr("计时器"),"timer"],attachment:[tr("附件"),"paperclip"],
}));
const allKinds=Object.keys(kinds) as SearchKind[];
const fields=localized(()=>({
  text:"",title:tr("标题"),description:tr("说明"),owner:tr("负责人"),date:tr("开始日期"),endDate:tr("结束日期"),
  holiday:tr("日期标注"),tier:"",item:"",
}));
const explanations=localized(()=>({
  month:tr("日程不在当前月份，定位到日历"),day:tr("日程未展开，定位到日期格"),
  summary:tr("当前布局隐藏了概要连线"),card:tr("定位到所在卡片"),
}));
function location(hit:SearchHit,full=false){
  const row=hit.kind==="gantt"&&hit.row!==undefined?tr("第 {row} 行").replace("{row}",String(hit.row+1)):"";
  const paragraph=hit.paragraph?tr("第 {paragraph} 段").replace("{paragraph}",String(hit.paragraph)):"";
  const field=hit.kind==="attachment"?"":fields[hit.field];
  const tags=[kinds[hit.kind][0],field,row,hit.day,full||!hit.path?paragraph:""];
  return tags.filter(Boolean).join(" · ");
}
function position(hit:SearchHit,index:number,total:number,done:boolean){
  const address=hit.kind==="cell"?hit.path.split(" › ").at(-1):undefined;
  const detail=[location(hit,true),address,hit.ordinal&&tr("同名 ")+hit.ordinal].filter(Boolean);
  return {progress:(index+1)+" / "+total+(done?"":"+"),location:detail.join(" · ")};
}
function describe(hit:SearchHit,locked:boolean){
  return [hit.text,hit.ordinal&&tr("同名 ")+hit.ordinal,location(hit,true),hit.path,hit.foldedBy&&tr("已折叠"),
    hit.group&&tr("已绑定"),locked&&tr("已锁定"),hit.count>1&&tr("匹配 {n} 次").replace("{n}",String(hit.count))].filter(Boolean).join(" · ");
}

function Excerpt({hit}:{hit:SearchHit}){
  // Leave space for the matched text even when the excerpt begins with a long prefix.
  const first=hit.spans[0]?.start??0;
  const pathEnd=hit.path.lastIndexOf(" › ");
  return <span className="find-copy">
    <strong>
      {first>0&&<span className="find-prefix"><bdi>{hit.text.slice(0,first)}</bdi></span>}
      <bdi className="find-match">{hit.spans.map(({start,end},index)=>
        <span key={index}><mark>{hit.text.slice(start,end)}</mark>{hit.text.slice(end,hit.spans[index+1]?.start)}</span>)}
        {!hit.spans.length&&hit.text}</bdi>
      {hit.ordinal&&<span className="find-ordinal">{tr("同名 ")}{hit.ordinal}</span>}
    </strong>
    <small><span>{location(hit)}{hit.path&&" · "}{pathEnd>0&&hit.path.slice(0,pathEnd)}</span>
      {hit.path&&<bdi>{pathEnd>0?hit.path.slice(pathEnd):hit.path}</bdi>}</small>
  </span>;
}

// Keep each search private to the mounted panel. Append to the per-kind lists as
// the iterator yields, so a filter change never needs a second scan of the board.
function useMatches(view:BoardSearchView,query:string,exact:boolean,includeDates:boolean){
  const ui=useWorkspace();
  const [cache]=useState(()=>new SearchCache());
  const [,refresh]=useReducer(n=>n+1,0);
  const scan=useMemo(()=>({
    done:!query.trim(),all:[] as SearchHit[],byKind:new Map<SearchKind,SearchHit[]>(),
  }),[view,query,exact,includeDates]);
  useLayoutEffect(()=>{
    if(scan.done)return;
    const iterator=searchBoard(view.doc,query,view.include,cache,{exact,includeDates:includeDates||undefined});
    let timer=0;
    function run(){
      if(ui.boardSearch.read()!==view)return;
      const stop=performance.now()+6;
      do{
        const step=iterator.next();
        if(step.done){scan.done=true;break;}
        if(!step.value)continue;
        const hit=step.value;
        scan.all.push(hit);
        const rows=scan.byKind.get(hit.kind);
        if(rows)rows.push(hit);else scan.byKind.set(hit.kind,[hit]);
      }while(performance.now()<stop);
      refresh();
      if(!scan.done)timer=window.setTimeout(run,0);
    }
    run();
    return ()=>{clearTimeout(timer);iterator.return(undefined);};
  },[scan,cache,view,query,ui,exact,includeDates]);
  return scan;
}

// Positioning is independent of the number of results. Browser zoom, a soft
// keyboard or a docked inspector can reduce the usable part of the viewport.
function useSearchPlacement(ref:RefObject<HTMLElement|null>,view:BoardSearchView){
  useLayoutEffect(()=>{
    const panel=ref.current!,port=panel.parentElement!;
    function measure(){
      const b=port.getBoundingClientRect(),vv=window.visualViewport;
      const space=view.bounds?.();
      const top=Math.max(0,(vv?.offsetTop??0)-b.top,space?.top??0);
      const lower=Math.min(b.height,(vv?.offsetTop??0)+(vv?.height??innerHeight)-b.top);
      const bottom=Math.min(lower,space?.bottom??b.height);
      const left=Math.max(0,(vv?.offsetLeft??0)-b.left,space?.left??0);
      const right=Math.min(b.width,(vv?.offsetLeft??0)+(vv?.width??innerWidth)-b.left,space?.right??b.width);
      const narrow=right-left<=760,short=bottom-top<535;
      const gap=narrow?6:16;
      let start=top;
      if(!narrow)for(const toolbar of port.querySelectorAll<HTMLElement>("[data-canvas-top]")){
        const rect=toolbar.getBoundingClientRect();
        if(rect.width&&rect.right-b.left>right-gap-356&&rect.left-b.left<right)start=Math.max(start,rect.bottom-b.top);
      }
      // A landscape phone may only have room for the input and footer.
      // Temporarily use the dock area so at least one result stays readable.
      const inset=start+gap+(narrow?gap:10);
      const shallow=bottom-inset<220;
      const end=shallow?lower:bottom;
      panel.toggleAttribute("data-shallow",shallow);
      panel.toggleAttribute("data-narrow",narrow);
      panel.toggleAttribute("data-short",short);
      const height=Math.max(0,end-inset);
      Object.assign(panel.style,{
        top:narrow?"auto":start+10+"px",right:b.width-right+gap+"px",bottom:narrow?b.height-end+gap+"px":"auto",
        width:(narrow?Math.max(0,right-left-gap*2):356)+"px",maxHeight:height+"px",
      });
      panel.style.setProperty("--find-height",Math.min(450,Math.max(220,height*(short ? .68 : .56)))+"px");
    }
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(port);
    const listeners=new AbortController(),options={signal:listeners.signal};
    port.closest("#workspace")?.addEventListener("desktop-panels-change",measure,options);
    window.visualViewport?.addEventListener("resize",measure,options);
    window.visualViewport?.addEventListener("scroll",measure,options);
    return ()=>{observer.disconnect();listeners.abort();};
  },[ref,view]);
}

const rowHeight=67;
type ResultsProps={
  view:BoardSearchView;hits:readonly SearchHit[];current:number;collapsed:boolean;
  pick:(index:number)=>void;
};

// Bounded DOM, including when the first key is Up on a board with thousands of hits.
function SearchResults({view,hits,current,collapsed,pick}:ResultsProps){
  const list=useRef<HTMLDivElement>(null),saved=useRef(0);
  const [start,setStart]=useState(0);
  function remember(top:number){
    saved.current=top;setStart(Math.max(0,Math.floor(top/rowHeight)-6));
  }
  useLayoutEffect(()=>{
    if(collapsed)return;
    const el=list.current!;
    let top=saved.current;
    if(current>=0)top=Math.max((current+1)*rowHeight-el.clientHeight,Math.min(top,current*rowHeight));
    el.scrollTop=top;remember(el.scrollTop);
  },[current,collapsed]);
  return <div id="board-search-results" ref={list} role="listbox" aria-label={tr("查找结果")}
    onScroll={event=>{if(!collapsed)remember(event.currentTarget.scrollTop);}}>
    <div style={{height:hits.length*rowHeight}}>
      {hits.slice(start,start+22).map((hit,i)=>{
        const index=i+start,locked=view.locked(hit.id),title=describe(hit,locked);
        return <div role="option" aria-selected={current===index} aria-current={current===index||undefined} aria-posinset={index+1} aria-setsize={hits.length}
          key={index} id={"board-search-hit-"+index} data-kind={hit.kind} className="find-result"
          aria-label={title} title={title} onClick={()=>pick(index)} style={{top:index*rowHeight,height:rowHeight}}>
          {hits.length>8&&<span className="find-index" aria-hidden="true">{index+1}</span>}
          <span className="find-kind"><HeaderGlyph name={kinds[hit.kind][1]}/></span>
          <Excerpt hit={hit}/>
          {locked?<span className="find-flag">{tr("已锁定")}</span>:
          hit.foldedBy?<span className="find-flag">{tr("已折叠")}</span>:
          hit.count>1?<span className="find-count">{tr("{n} 次").replace("{n}",String(hit.count))}</span>:
          hit.group&&<span title={tr("已绑定")} className="find-link">
            <svg className="ui-icon" viewBox="0 0 24 24" aria-hidden="true">
              <path d="m10 14 4-4m-6 2-2 2a4 4 0 0 0 6 6l3-3m1-5 2-2a4 4 0 0 0-6-6L9 7"/>
            </svg>
          </span>}
        </div>;
      })}
    </div>
  </div>;
}

function useSearchCursor(scan:ReturnType<typeof useMatches>,filter:SearchKind|""){
  const hits=filter?scan.byKind.get(filter)??[]:scan.all,count=hits.length;
  const [choice,choose]=useState<{scan:typeof scan;cursor:number|"end"}>({scan,cursor:-1});
  const select=(cursor:number|"end")=>choose({scan,cursor});
  // Up on a partial first page must reach the last match in document order.
  const cursor=choice.scan!==scan?-1:choice.cursor==="end"?(scan.done?count-1:-1):choice.cursor;
  const current=cursor>=count?-1:cursor,active=hits[current],first=active??hits[0];
  return {hits,count,current,active,first,select};
}

function SearchPanel({view}:{view:BoardSearchView}){
  const ui=useWorkspace(),panel=useRef<HTMLElement>(null),input=useRef<HTMLInputElement>(null);
  const composing=useRef(false),ended=useRef(-Infinity);
  const [query,setQuery]=useState(""),[filter,setFilter]=useState<SearchKind|"">("");
  const [exact,setExact]=useState(false),[dates,setDates]=useState(false);
  const shortNumber=/(?:^|\s)\d{1,3}(?:\s|$)/u.test(query);
  const scan=useMatches(view,query,exact,shortNumber&&dates);
  const {hits,count,current,active,first,select}=useSearchCursor(scan,filter);
  const [compact,collapse]=useState(false);
  const collapsed=compact&&!!active;
  const selectOnOpen=useRef(true);
  useSearchPlacement(panel,view);
  useLayoutEffect(()=>{
    const refocus=()=>{
      selectOnOpen.current=true;
      collapse(false);
      const field=input.current!;
      if(field.getClientRects().length){field.focus({preventScroll:true});field.select();selectOnOpen.current=false;}
    };
    ui.focusBoardSearch=refocus;
    return ()=>{ui.focusBoardSearch=undefined;};
  },[ui]);
  useLayoutEffect(()=>{
    if(collapsed){panel.current!.focus({preventScroll:true});return;}
    if(selectOnOpen.current||!matchMedia("(pointer:coarse)").matches){
      input.current!.focus({preventScroll:true});
      if(selectOnOpen.current)input.current!.select();
    }else panel.current!.focus({preventScroll:true});
    selectOnOpen.current=false;
  },[collapsed]);
  useLayoutEffect(()=>{
    if(ui.boardSearch.read()===view)view.preview(active,hits,active?position(active,current,count,scan.done):undefined);
  },[view,ui,query,filter,count,active,current,collapsed,scan,scan.done]);
  function confirm(){
    if(first)view.confirm(first,position(first,Math.max(0,current),count,scan.done));
  }
  function option(toggle:()=>void){
    select(-1);collapse(false);toggle();
    if(!matchMedia("(pointer:coarse)").matches)input.current!.focus({preventScroll:true});
  }

  function update(next:string,kind=filter){
    if(!next.trim()){kind="";setExact(false);setDates(false);}
    if(next===query&&kind===filter)return;
    select(-1);collapse(false);setQuery(next);setFilter(kind);
  }
  function step(direction:number,button=false){
    if(button&&count&&panel.current?.hasAttribute("data-narrow"))collapse(true);
    else if(button&&!collapsed)input.current!.focus({preventScroll:true});
    if(current<=0&&direction<0&&!scan.done){select("end");return;}
    if(direction>0&&current+1>=count&&!scan.done){select(current+1);return;}
    if(!count)return;
    select((current<0?(direction<0?count-1:0):current+direction+count)%count);
  }
  function pick(index:number){
    select(index);
    if(panel.current?.hasAttribute("data-narrow")||matchMedia("(pointer:coarse)").matches)collapse(true);
    else input.current!.focus({preventScroll:true});
  }
  function key(event:KeyboardEvent<HTMLElement>){
    if(event.nativeEvent.isComposing||composing.current||event.keyCode===229){event.stopPropagation();return;}
    const field=event.target===input.current;
    const find=(event.ctrlKey||event.metaKey||!field)&&ui.shortcuts.read().match(event.nativeEvent)==="board-find";
    if(find)ui.focusBoardSearch?.();
    else if(event.key==="Escape"){
      if(!event.repeat&&performance.now()-ended.current>45)view.cancel();
    }else if(event.target instanceof HTMLSelectElement||event.ctrlKey||event.metaKey||event.altKey)return;
    else if(event.key==="ArrowDown"||event.key==="ArrowUp")step(event.key==="ArrowDown"?1:-1);
    else if(event.key==="Enter"&&(field||event.target===panel.current)){
      if(!event.repeat&&performance.now()-ended.current>45)confirm();
    }else return;
    event.preventDefault();event.stopPropagation();
  }
  function status(){
    if(active)return (current+1)+" / "+count;
    if(!scan.done)return tr("已找到 {n} 处").replace("{n}",String(count));
    return query.trim()?tr("找到 {n} 处").replace("{n}",String(count)):"";
  }
  function emptyMessage(){
    if(!query.trim())return tr("可查找正文、备注、任务、日期或附件名");
    if(!scan.done)return tr("正在查找…");
    const total=scan.all.length;
    if(total)return <><strong>{tr("此类型中没有找到")}</strong><button type="button" onClick={()=>update(query,"")}>
      {tr("查看全部 {n} 处").replace("{n}",String(total))}</button></>;
    return <><strong>{view.grouped?tr("当前分组中没有找到"):tr("当前画板中没有找到")}</strong>
      {shortNumber&&!dates?tr("短数字默认跳过日期，点「包含日期」可一起查找"):exact?tr("试试关闭精确匹配"):tr("试试更短的关键词")}</>;
  }
  const heading=view.grouped?tr("查找当前分组"):tr("查找画板");
  const fallback=first&&view.fallback?.(first);
  const explanation=fallback&&<small className="find-fallback" role="status">{explanations[fallback]}</small>;
  return <aside id="board-search" ref={panel} role="search" tabIndex={-1} aria-label={heading}
    data-compact={collapsed||undefined} onKeyDown={key}>
    <div className="find-bar">
      <h2>{collapsed?query:heading}</h2>
      {!!first&&!collapsed&&<button type="button" id="board-search-collapse" aria-label={tr("收起列表")} title={tr("收起列表")}
        onClick={()=>{if(current<0)select(0);collapse(true);}}><HeaderGlyph name="chevron"/></button>}
      <button type="button" id="board-search-cancel" aria-label={tr("取消查找")} title={tr("关闭查找（Esc）")}
        onClick={view.cancel}><HeaderGlyph name="close"/></button>
    </div>
    <div className="find-field">
      <HeaderGlyph name="search"/>
      <input ref={input} id="board-search-input" type="text" role="combobox" inputMode="search" enterKeyHint="search"
        aria-label={view.grouped?heading:tr("查找当前画板")} placeholder={tr("输入文字，多个词用空格分开")}
        aria-expanded={!collapsed&&!!count} aria-controls="board-search-results" autoComplete="off" spellCheck={false} maxLength={128}
        aria-activedescendant={active?"board-search-hit-"+current:undefined}
        onCompositionStart={()=>{composing.current=true;}}
        onCompositionEnd={event=>{composing.current=false;ended.current=performance.now();update(event.currentTarget.value);}}
        onChange={event=>{if(!composing.current)update(event.currentTarget.value);}}/>
      {!!query.trim()&&<button id="board-search-exact" type="button" className="find-option" aria-pressed={exact}
        title={tr("匹配独立数字、英文整词或完整中文字段")} onClick={()=>option(()=>setExact(!exact))}>{tr("精确")}</button>}
      {(!!query||filter)&&<button type="button" id="board-search-clear" title={tr("清空关键词")} aria-label={tr("清空关键词")}
        onClick={()=>{input.current!.value="";update("","");input.current!.focus();}}><HeaderGlyph name="close"/></button>}
    </div>
    <div className="find-info">
      <select id="board-search-filter" aria-label={tr("筛选结果类型")} value={filter} disabled={!query.trim()}
        onChange={event=>{
          update(query,event.currentTarget.value as SearchKind|"");
          if(!matchMedia("(pointer:coarse)").matches)input.current!.focus({preventScroll:true});
        }}>
        <option value="">{tr("全部类型")}</option>
        {allKinds.map(kind=><option key={kind} value={kind}>{kinds[kind][0]}
          {query.trim()&&scan.done?" · "+(scan.byKind.get(kind)?.length??0):""}</option>)}
      </select>
      {shortNumber&&!collapsed&&<button id="board-search-dates" type="button" className="find-option"
        aria-pressed={dates} onClick={()=>option(()=>setDates(!dates))}>{tr("包含日期")}</button>}
      <span id="board-search-status" role="status">{status()}
        {active&&<span className="find-sr"> · {describe(active,view.locked(active.id))}</span>}
      </span>
      <button type="button" id="board-search-prev" aria-label={tr("上一个结果")} title={tr("上一个结果")+" (↑)"}
        disabled={count<2} onClick={()=>step(-1,true)}><HeaderGlyph name="chevron"/></button>
      <button type="button" id="board-search-next" aria-label={tr("下一个结果")} title={tr("下一个结果")+" (↓)"}
        disabled={count<2} onClick={()=>step(1,true)}><HeaderGlyph name="chevron"/></button>
    </div>
    {!!count?<SearchResults key={filter+" "+exact+" "+dates+" "+query} view={view} hits={hits} current={current} collapsed={collapsed} pick={pick}/>:
      <div className="find-empty" role="status">{emptyMessage()}</div>}
    {collapsed&&<div className="find-summary"><Excerpt hit={active}/>{explanation}</div>}
    <div className="find-actions">
      {collapsed?<button type="button" id="board-search-expand" onClick={()=>collapse(false)}>{tr("返回列表")}</button>:
        explanation??<small><span>{tr("↑ ↓ 预览　Esc 取消")}</span><span>{tr("点一项预览")}</span></small>}
      <button type="button" id="board-search-go" disabled={!first} onClick={confirm}>
        {first?view.selectable(first)?tr("定位并选中"):tr("仅定位"):tr("定位")}
      </button>
    </div>
  </aside>;
}

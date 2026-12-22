import {tr} from "../i18n.ts";
import {useLayoutEffect,useRef,useState,type KeyboardEvent,type PointerEvent} from "react";
import {
  creationSections,moveDockTool,orderedTools,phoneTools,setDockVisible,type CreationId,type DockLayout,
} from "../dock-preferences.ts";
import {useShortcut,useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";

type Tool={id:string;label:string;icon:string};
function Face({id,label,icon}:Tool){
  const shortcut=useShortcut(id==="undo"||id==="redo"?id:"tool-"+id);
  return <>
    <HeaderGlyph name={icon}/><span>{label}</span>
    {shortcut&&shortcut.keycap.length<=2&&<kbd>{shortcut.keycap}</kbd>}
  </>;
}

function FixedTool(tool:Tool){
  return <span data-tool={tool.id} aria-hidden="true" title={tool.label+tr(" · 固定位置")}><Face {...tool}/></span>;
}

type Drag={id:CreationId;pointer:number;x:number;y:number;moved:boolean};

export function DockPreview({layout,change}:{layout:DockLayout;change:(patch:Partial<DockLayout>)=>void}){
  const {hidden,order}=layout;
  const ui=useWorkspace(),platform=ui.shortcuts.read().platform,android=platform==="android";
  const navigation=useView(ui.control("show-android-navigation"))["aria-checked"];
  const tools=orderedTools(order).filter(tool=>!hidden.includes(tool.id));
  const priority=android?phoneTools(layout):[];
  const [active,select]=useState<CreationId>();
  const index=tools.findIndex(tool=>tool.id===active),current=tools[index];
  const [drop,setDrop]=useState<{from:CreationId;to?:CreationId}>();
  const start=useRef<Drag>(null),rail=useRef<HTMLDivElement>(null);
  const refocus=useRef<CreationId>(null),skipClick=useRef(false);
  useLayoutEffect(()=>{
    if(!current)select(undefined);
    if(refocus.current){
      rail.current?.querySelector<HTMLButtonElement>('[data-tool="'+refocus.current+'"]')?.focus({preventScroll:true});
      refocus.current=null;
    }
    cancelDrag();
  },[hidden,order]);
  function cancelDrag(){
    start.current=null;
    setDrop(undefined);
  }
  useLayoutEffect(()=>{
    const sample=rail.current!;
    // On Android a rapid drag can consume the next tap as a scroll stop.
    function touchMove(e:TouchEvent){
      if(start.current&&e.cancelable)e.preventDefault();
    }
    function escape(e:globalThis.KeyboardEvent){
      if(e.key==="Escape"&&start.current){
        e.preventDefault();
        cancelDrag();
      }
    }
    sample.addEventListener("touchmove",touchMove,{passive:false});
    window.addEventListener("keydown",escape,true);
    window.addEventListener("blur",cancelDrag);
    return ()=>{
      sample.removeEventListener("touchmove",touchMove);
      window.removeEventListener("keydown",escape,true);
      window.removeEventListener("blur",cancelDrag);
    };
  },[]);
  function move(from:CreationId,to:CreationId){
    select(from);
    if(from===to)return;
    refocus.current=from;
    change({order:moveDockTool(layout,from,to)});
  }
  function hide(id:CreationId){
    const at=tools.findIndex(tool=>tool.id===id);
    refocus.current=(tools[at+1]??tools[at-1])?.id??null;
    if(!refocus.current)rail.current?.closest("dialog")?.querySelector<HTMLButtonElement>('[data-option="'+id+'"]')?.focus();
    change({hidden:setDockVisible(hidden,[id],false)});
  }
  function key(e:KeyboardEvent,id:CreationId,at:number){
    if(e.ctrlKey||e.metaKey||e.altKey||e.nativeEvent.isComposing)return;
    const last=tools.length-1;
    const target=({ArrowLeft:at-1,ArrowRight:at+1,Home:0,End:last} as Record<string,number>)[e.key];
    if(typeof target==="number"){
      e.preventDefault();
      move(id,tools[Math.max(0,Math.min(last,target))].id);
    }else if(e.key==="Delete"||e.key==="Backspace"){
      e.preventDefault();
      hide(id);
    }
  }
  function down(e:PointerEvent<HTMLButtonElement>,id:CreationId){
    if(!e.isPrimary||e.button!==0)return;
    skipClick.current=false;
    start.current={pointer:e.pointerId,id,x:e.clientX,y:e.clientY,moved:false};
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function target(e:PointerEvent){
    const hit=document.elementFromPoint(e.clientX,e.clientY)?.closest<HTMLButtonElement>("button[data-tool]");
    return hit&&rail.current?.contains(hit)?tools.find(tool=>tool.id===hit.dataset.tool)?.id:undefined;
  }
  function drag(e:PointerEvent){
    const source=start.current;
    if(!source||e.pointerId!==source.pointer)return;
    if(!source.moved&&Math.hypot(e.clientX-source.x,e.clientY-source.y)<5)return;
    source.moved=skipClick.current=true;
    const to=target(e);
    if(!drop||to!==drop.to)setDrop({from:source.id,to});
  }
  function up(e:PointerEvent){
    const source=start.current;
    if(!source||source.pointer!==e.pointerId)return;
    cancelDrag();
    const to=target(e);
    if(source.moved&&to&&to!==source.id)move(source.id,to);
  }
  const sourceIndex=tools.findIndex(tool=>tool.id===drop?.from);
  const section=(id:CreationId)=>creationSections.findIndex(group=>group.some(tool=>tool.id===id));
  const hint=tools.length<2?(tools.length?tr("点按工具可隐藏"):tr("在下方打开需要的创作工具")):
    android?tr("拖动排序，橙点标记手机优先项"):tr("拖动排序，或点选工具调整位置");
  return <div className="dock-preview" data-icons-only={hidden.includes("labels")||undefined}
    data-no-keys={android||hidden.includes("keys")||undefined}>
    <div className="dock-sample" ref={rail} role="group" aria-label={tr("底栏预览，方向键调整创作工具顺序")}>
      {(!android||navigation)&&<div>
        <FixedTool id="select" label={tr("选择")} icon="pointer"/>
        {(android||!hidden.includes("hand"))&&<FixedTool id="hand" label={tr("平移")} icon="hand"/>}
      </div>}
      {tools.map((tool,i)=><button key={tool.id} data-tool={tool.id} type="button" aria-pressed={index===i}
        aria-label={tool.label+tr("，第 {n} 位").replace("{n}",String(i+1))} title={tool.label+tr(" · 拖动或按左右键排序")}
        data-divider={!order.length&&!!i&&section(tool.id)!==section(tools[i-1].id)||undefined}
        data-source={drop?.from===tool.id||undefined}
        data-priority={priority.some(item=>item.id===tool.id)||undefined}
        data-drop={drop?.to===tool.id&&i!==sourceIndex?(i<sourceIndex?"before":"after"):undefined}
        onPointerDown={e=>down(e,tool.id)} onPointerMove={drag} onPointerUp={up}
        onPointerCancel={cancelDrag} onLostPointerCapture={cancelDrag} onKeyDown={e=>key(e,tool.id,i)}
        onClick={e=>{if(!skipClick.current||!e.detail)select(index===i?undefined:tool.id);}}>
        <Face {...tool}/>{android&&<i aria-hidden="true"/>}
      </button>)}
      {!hidden.includes("element-notes")&&<FixedTool id="element-notes" label={tr("备注")} icon="note"/>}
      {platform!=="desktop"&&!hidden.includes("history")&&<div>
        <FixedTool id="undo" label={tr("撤销")} icon="undo"/><FixedTool id="redo" label={tr("重做")} icon="redo"/>
      </div>}
      {(!android||!tools.length)&&<div><FixedTool id="customize" label={tr("自定义")} icon="sliders"/></div>}
    </div>
    <div className="dock-moves">
      {drop?<span>{drop.to&&drop.to!==drop.from?
        tr("松开将「")+tools[sourceIndex]?.label+tr("」移到第 {n} 位").replace("{n}",String(tools.findIndex(tool=>tool.id===drop.to)+1)):tr("拖到其他创作工具上，移出可取消")}</span>:
        current?<><strong role="status">{current.label} {index+1}/{tools.length}</strong>
          <button type="button" className="flat" data-move="first" disabled={!index} onClick={()=>move(current.id,tools[0].id)}>
            <svg viewBox="0 0 24 24" className="ui-icon" aria-hidden="true"><path d="M5 5v14m10-13-6 6 6 6m-6-6h12"/></svg>{tr("置顶")}</button>
          <button type="button" className="flat" data-move="prev" disabled={!index} onClick={()=>move(current.id,tools[index-1].id)}>
            <HeaderGlyph name="chevron"/>{tr("前移")}</button>
          <button type="button" className="flat" data-move="next" disabled={index===tools.length-1} onClick={()=>move(current.id,tools[index+1].id)}>
            <HeaderGlyph name="chevron"/>{tr("后移")}</button>
          <button type="button" className="flat" data-move="hide" onClick={()=>hide(current.id)}><HeaderGlyph name="minus"/>{tr("隐藏")}</button>
        </>:<span>{hint}</span>}
      {!!order.length&&!drop&&<button type="button" className="flat dock-reset-order" onClick={()=>change({order:[]})}>
        <HeaderGlyph name="history"/>{tr("重置顺序")}</button>}
    </div>
  </div>;
}

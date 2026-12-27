import {useLayoutEffect,useMemo,useRef,useState} from "react";
import type {Rect} from "../../core/geometry.ts";
import type {PngFrame} from "../../features/png-layout.ts";
import {tr} from "../i18n.ts";
import {pngTargets,type PngSource,type PngTarget} from "../png-export.ts";
import {paddedBounds} from "../print-artwork.ts";
import {mountPrintCrop} from "../print-crop.ts";
import {RegionPicker} from "./PrintDialog.tsx";

type Region={id:string;kind:"crop";bounds:Rect;name:string;inView:boolean};
type Scope="all"|"selected"|"view"|"crop"|"batch";
const pageSize=60;

export function usePngScopes(source:PngSource){
  const [scope,setScope]=useState<Scope>(source.initial);
  const fixed=useMemo(()=>pngTargets(source),[source]);
  const [regions,setRegions]=useState<Region[]>([]);
  const targets=useMemo(()=>[...fixed,...regions],[fixed,regions]);
  const [preview,setPreview]=useState<string>();
  const [checked,setChecked]=useState<Set<string>>();
  const [names,setNames]=useState(new Map<string,string>());
  const [page,setPage]=useState(0);
  const dialog=useRef<HTMLDialogElement>(null);
  const open=useRef<ReturnType<typeof mountPrintCrop>|undefined>(undefined);
  const action=useRef<{batch:boolean;edit?:Region}>({batch:false});
  const serial=useRef(0);
  const batch=scope==="batch";
  const active=targets.find(t=>t.id===preview)??fixed.find(t=>t.id===source.initial)!;
  const selected=useMemo(()=>batch?targets.filter(t=>checked?.has(t.id)).map(t=>names.has(t.id)?
    {...t,name:names.get(t.id)!.trim()||t.name}:t):[active],[batch,targets,checked,active,names]);

  useLayoutEffect(()=>{
    const picker=dialog.current!,life=new AbortController();
    const whole=paddedBounds(source.all)??source.view;
    open.current=mountPrintCrop(picker,source,whole,life.signal,()=>true,(bounds,inView)=>{
      const {edit,batch}=action.current;
      const region:Region=edit?{...edit,bounds,inView}:
        {id:"crop:"+(++serial.current),kind:"crop",bounds,inView,name:tr("框选区域")+" "+serial.current};
      setRegions(rows=>edit?rows.map(r=>r===edit?region:r):[...rows,region]);
      setPreview(region.id);
      if(batch||!edit)setChecked(ids=>ids?new Set(ids).add(region.id):undefined);
      if(batch&&!edit)setPage(Math.floor((fixed.length+serial.current-1)/pageSize));
      if(!batch)setScope("crop");
    });
    return ()=>{life.abort();picker.close();};
  },[source,fixed]);

  function crop(edit?:Region){
    action.current={batch,edit};
    open.current?.(scope==="view"?"view":"all",undefined,edit&&{region:edit.bounds,inView:edit.inView});
  }
  function choose(value:Scope){
    if(value==="crop"){
      const region=regions.find(r=>r.id===preview)??regions.at(-1);
      if(!region||scope==="crop"){crop(region);return;}
      setPreview(region.id);
    }else if(value==="batch"){
      // Never include the whole board by default when starting from a selection.
      let ids=checked;
      if(!ids){
        const objectIds=targets.filter(t=>t.kind==="object").map(t=>t.id);
        const sectionIds=targets.filter(t=>t.kind==="section").map(t=>t.id);
        if(scope==="view")ids=new Set(["view"]);
        else if(scope==="selected")ids=new Set(objectIds.length?objectIds:["selected"]);
        else if(regions.length)ids=new Set(regions.map(r=>r.id));
        else ids=new Set(sectionIds.length?sectionIds:objectIds.length?objectIds:["all","view"]);
        setChecked(ids);
      }
      const index=Math.max(0,targets.findIndex(t=>ids.has(t.id)));
      setPreview(targets[index].id);setPage(Math.floor(index/pageSize));
    }else setPreview(value);
    setScope(value);
  }
  function reset(){
    setScope(source.initial);setPreview(undefined);setChecked(undefined);setRegions([]);setNames(new Map());setPage(0);
    serial.current=0;
  }
  return {scope,active,selected,batch,targets,regions,checked,setChecked,preview,setPreview,choose,crop,reset,
    names,setNames,page,setPage,picker:<RegionPicker picker={dialog} title={tr("拖框选取导出区域")}/>};
}
type Scopes=ReturnType<typeof usePngScopes>;

export function PngScopes({state,disabled}:{state:Scopes;disabled:boolean}){
  const {scope,targets,choose}=state;
  return <div className="png-scopes" role="group" aria-label={tr("导出范围")}>
    {([["all",tr("整张画板")],["selected",tr("选中对象")],["view",tr("当前视口")],
      ["crop",tr("框选区域")],["batch",tr("批量导出")]] as const).map(([key,label])=>
      <button type="button" key={key} id={"png-scope-"+key} aria-pressed={scope===key}
        disabled={disabled||key==="selected"&&!targets.some(t=>t.kind==="selected")} onClick={()=>choose(key)}>{label}</button>)}
  </div>;
}

export function PngBatch({state,frame,disabled}:{state:Scopes;frame:(target:PngTarget)=>PngFrame;disabled:boolean}){
  const {targets,selected,checked,setChecked,active,setPreview,crop,regions,names,setNames,page,setPage}=state;
  const pages=Math.ceil(targets.length/pageSize);
  const list=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const row=list.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if(row)list.current!.scrollTop=row.offsetTop;
    else list.current!.scrollTop=0;
  },[page,targets]);
  const group=(kind:"section"|"object",label:string)=>targets.some(t=>t.kind===kind)&&
    <button type="button" onClick={()=>{
      const rows=targets.filter(t=>t.kind===kind);
      setChecked(new Set(rows.map(t=>t.id)));setPreview(rows[0].id);setPage(Math.floor(targets.indexOf(rows[0])/pageSize));
    }}>{label}</button>;
  return <fieldset disabled={disabled} className="png-batch">
    <div className="png-batch-actions">
      <strong>{tr("已选 ")}{selected.length}/{targets.length}</strong>
      {group("section",tr("按区域框"))}{group("object",tr("逐个对象"))}
      <button type="button" onClick={()=>setChecked(new Set(targets.map(t=>t.id)))}>{tr("全选")}</button>
      <button type="button" onClick={()=>setChecked(new Set())}>{tr("清空")}</button>
      <button type="button" id="png-batch-add" onClick={()=>crop()}>＋ {tr("框选区域")}</button>
    </div>
    <div className="png-batch-list" ref={list}>
      {targets.slice(page*pageSize,(page+1)*pageSize).map(t=>{
        const {width,height}=frame(t);
        const label=names.get(t.id)?.trim()||t.name;
        return <div className="png-batch-row" key={t.id} data-id={t.id}>
          <input type="checkbox" aria-label={label} checked={checked!.has(t.id)} onChange={e=>{
            const next=new Set(checked);
            if(e.target.checked){next.add(t.id);setPreview(t.id);}else next.delete(t.id);
            setChecked(next);
          }}/>
          <button type="button" aria-pressed={active.id===t.id} onClick={()=>setPreview(t.id)} title={label}>
            <span>{t.kind==="section"?tr("区域框")+" · ":t.kind==="object"?tr("对象")+" · ":""}{label}</span>
            <span>{width} × {height}</span>
          </button>
          {t.kind==="crop"&&<button type="button" onClick={()=>crop(regions.find(r=>r.id===t.id))}>{tr("重新框选…")}</button>}
        </div>;
      })}
    </div>
    <div className="png-batch-name">
      <label htmlFor="png-entry-name">{tr("文件名")}</label>
      <input id="png-entry-name" maxLength={56} type="text" value={names.get(active.id)??active.name}
        onKeyDown={e=>{if(e.key==="Enter"&&!e.nativeEvent.isComposing){e.preventDefault();e.currentTarget.blur();}}}
        onChange={e=>setNames(new Map(names).set(active.id,e.target.value))}/><span>.png</span>
      {pages>1&&<>
        <button type="button" disabled={!page} aria-label={tr("上一页")} onClick={()=>setPage(page-1)}>‹</button>
        <span>{page+1}/{pages}</span>
        <button type="button" disabled={page+1>=pages} aria-label={tr("下一页")} onClick={()=>setPage(page+1)}>›</button>
      </>}
    </div>
  </fieldset>;
}

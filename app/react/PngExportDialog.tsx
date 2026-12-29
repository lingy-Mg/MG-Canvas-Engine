import {useEffect,useLayoutEffect,useMemo,useRef,useState} from "react";
import {MAX_PNG_EDGE,MAX_PNG_PADDING,PNG_PADDING,boardPngFrame,fitPngSize,tilePng,type PngResolution} from "../../features/png-layout.ts";
import {canvasThemes} from "../../platform/theme.ts";
import {drawingTheme} from "../../renderers/drawing-theme.ts";
import {tr} from "../i18n.ts";
import {paintPngPreview,pngAvailability,pngScene,type PngBackground,type PngOptions,type PngSource,type PngTarget} from "../png-export.ts";
import {pngImages} from "../png-render.ts";
import {backgrounds} from "../settings-catalog.ts";
import {useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";
import {PngBatch,PngScopes,usePngScopes} from "./PngScopes.tsx";
import {PngPresets} from "./PngPresets.tsx";

type Matte="checker"|"white"|"black";

export function PngExportDialog(){
  const source=useView(useWorkspace().pngSource);
  return source?<ExportDialog source={source}/>:null;
}

function Preview({source,area,options,matte,fit}:{source:PngSource;area:PngTarget;options?:PngOptions;matte:Matte;fit?:()=>void}){
  const target=useRef<HTMLCanvasElement>(null);
  const scene=useMemo(()=>pngScene(source,area),[source,area]);
  const [images,setImages]=useState<Awaited<ReturnType<typeof pngImages>>>();
  const [error,setError]=useState(false);
  useEffect(()=>{
    const stop=new AbortController();
    let active:typeof images;
    pngImages(scene,source.asset,stop.signal,4_194_304).then(result=>{
      if(stop.signal.aborted)result.release();
      else{active=result;setImages(result);}
    },()=>{if(!stop.signal.aborted)setError(true);});
    return ()=>{stop.abort();active?.release();};
  },[source,scene]);
  useEffect(()=>{
    if(!options||!images)return;
    const id=requestAnimationFrame(()=>{
      try{paintPngPreview(target.current!,scene,images,options);setError(false);}
      catch{setError(true);}
    });
    return ()=>cancelAnimationFrame(id);
  },[scene,images,options]);
  return <div className="png-stage">
    <canvas id="png-preview" ref={target} hidden={!images||error||!options} aria-label={tr("导出预览")}
      data-matte={options?.background.kind==="transparent"?matte:undefined}/>
    {fit?<button type="button" id="png-export-fit" className="button" onClick={fit}>{tr("缩至上限")}</button>:
      error?tr("无法创建图片预览。"):!options?tr("预览"):!images?tr("正在准备预览…"):null}
  </div>;
}

function ExportDialog({source}:{source:PngSource}){
  const dialog=useRef<HTMLDialogElement>(null),scale=useRef<HTMLSelectElement>(null);
  const width=useRef<HTMLInputElement>(null),job=useRef<AbortController|null>(null);
  const scopes=usePngScopes(source);
  const {active,selected,batch}=scopes,{bounds}=active;
  const paper=drawingTheme(source.theme).palette;
  const pattern=source.pattern==="dots"?paper?.dots??source.pattern:source.pattern;
  const initialKind=source.initial==="selected"?"solid":"current";
  const initialColor=source.initial==="selected"?(paper?.paper??canvasThemes.light.bg):"#ffffff";
  const [kind,setKind]=useState<PngBackground["kind"]>(initialKind);
  const [grid,setGrid]=useState(true),[color,setColor]=useState(initialColor);
  const [texture,setTexture]=useState(true);
  const [matte,setMatte]=useState<Matte>("checker");
  const [size,setSize]=useState<PngResolution>(1),[margin,setPadding]=useState<string>();
  const padding=margin??String(batch||!("scene" in active)?0:PNG_PADDING);
  const [error,setError]=useState(""),[progress,setProgress]=useState<number>(),[saving,setSaving]=useState(false);
  const busy=progress!==undefined;
  const hex=/^#?[0-9a-f]{6}$/i.test(color)?"#"+color.slice(-6).toLowerCase():undefined;
  const validPadding=padding!==""&&Number.isInteger(+padding)&&+padding>=0&&+padding<=MAX_PNG_PADDING;
  const validSize=typeof size==="number"||"long" in size||Number.isSafeInteger(size.pixels)&&size.pixels>0;
  const frameFor=useMemo(()=>(t:PngTarget)=>boardPngFrame(t.bounds,validSize?size:1,
    source.theme,validPadding?+padding:PNG_PADDING,!("scene" in t)),[size,validSize,source,padding,validPadding]);
  const settingsValid=validPadding&&validSize&&(kind!=="solid"||!!hex);
  const optionsFor=useMemo(()=>{
    const surface=texture?source.surface:{color:source.surface?.color};
    const background:PngBackground=kind==="current"?{kind,pattern:grid?source.pattern:"none",theme:source.workspaceTheme,surface}:
      kind==="solid"?{kind,color:hex!}:{kind,theme:source.workspaceTheme};
    return (t:PngTarget):PngOptions=>({frame:frameFor(t),background,clip:"scene" in t?undefined:t.bounds});
  },[frameFor,source,kind,grid,texture,hex]);
  const options=useMemo(()=>optionsFor(active),[optionsFor,active]);
  const {frame}=options;
  const items=useMemo(()=>selected.map(target=>({target,options:optionsFor(target)})),[selected,optionsFor]);
  function validateOptions(){
    const over=settingsValid?items.find(item=>pngAvailability(item.options.frame)):undefined;
    const limit=over?(batch?over.target.name+" · ":"")+pngAvailability(over.options.frame):"";
    const issue=!validPadding?tr("留白请输入 0 至 4096 的整数。"):!validSize?tr("宽高请输入正整数。"):
      !items.length?tr("请至少选择一个导出范围。"):limit||(kind==="solid"&&!hex?tr("请输入六位色值，例如 #FFFFFF。"):"");
    return {limit,issue};
  }
  const {limit,issue}=validateOptions();
  const tiled=tilePng(frame);
  useLayoutEffect(()=>{
    const node=dialog.current!;
    node.showModal();scale.current!.focus({preventScroll:true});
    return ()=>{job.current?.abort();node.close();};
  },[]);
  const reset=()=>{
    scopes.reset();setSize(1);setPadding(undefined);setKind(initialKind);
    setColor(initialColor);setGrid(true);setTexture(true);setMatte("checker");setError("");
  };
  const fit=()=>{
    const limit=(t:PngTarget)=>fitPngSize(t.bounds,+padding,typeof CompressionStream!=="undefined",!("scene" in t));
    setSize(batch?{long:selected.reduce((n,t)=>Math.min(n,limit(t).pixels),MAX_PNG_EDGE)}:limit(active));setError("");
  };
  const cancel=()=>{
    if(saving)return;
    if(job.current)job.current.abort();
    else source.finish();
  };
  const submit=async()=>{
    if(issue||job.current)return;
    const controller=new AbortController();
    job.current=controller;setError("");setProgress(0);
    try{
      await source.save({batch,items},controller.signal,setProgress,()=>setSaving(true));
    }catch(reason){
      if(!controller.signal.aborted)setError(tr("导出 PNG 失败 · ")+(reason instanceof Error?reason.message:String(reason)));
    }finally{
      job.current=null;setProgress(undefined);setSaving(false);
    }
  };
  const dimension=(axis:"width"|"height",label:string)=><label className="png-number">
    <span>{label}</span>
    <input ref={axis==="width"?width:undefined} id={"png-export-"+axis} type="number" min={1} max={MAX_PNG_EDGE}
      inputMode="numeric" aria-label={axis==="width"?tr("宽度"):tr("高度")} value={typeof size!=="number"&&"axis" in size&&size.axis===axis?
        Number.isNaN(size.pixels)?"":size.pixels:validSize?frame[axis]:""}
      onChange={e=>setSize({axis,pixels:e.target.valueAsNumber})}/>
    <span>px</span>
  </label>;
  function proof(){
    return <div className="png-proof">
      <Preview key={active.id+JSON.stringify(bounds)} source={source} area={active}
        options={settingsValid&&!limit?options:undefined} matte={matte} fit={limit?fit:undefined}/>
      <div className="png-caption">
        <HeaderGlyph name="image"/><strong id="png-export-size" role="status">{validSize&&validPadding?
          frame.width+" × "+frame.height+tr(" 像素"):"—"}</strong>
        {tiled&&!issue?<span>{tr("分块生成单张 PNG")}</span>:!bounds?<span>{tr("空白画板")}</span>:null}
        {!batch&&active.kind==="crop"&&<button type="button" disabled={busy} id="png-reframe"
          onClick={()=>scopes.choose("crop")}>{tr("重新框选…")}</button>}
      </div>
      {batch&&<PngBatch state={scopes} frame={frameFor} disabled={busy}/>}
    </div>;
  }
  function backgroundFields(){
    return <section>
      <h3 id="png-background-label">{tr("背景")}</h3>
      <div className="png-modes" role="group" aria-labelledby="png-background-label">
        {([["current",tr("当前背景")],["solid",tr("纯色")],["transparent",tr("透明")]] as const).map(([value,label])=>
          <button key={value} id={"png-background-"+value} type="button" aria-pressed={kind===value}
            onClick={()=>{setKind(value);setError("");}}>
            <i aria-hidden="true" data-matte={value==="transparent"?"checker":undefined}
              data-pattern={value==="current"?pattern:undefined} style={{backgroundColor:value==="current"?
                source.surface?.color??paper?.paper??canvasThemes[source.workspaceTheme].bg:value==="solid"?hex:undefined}}/>{label}
          </button>)}
      </div>
      <div className="png-context">
        {kind==="current"?<>
          {pattern==="none"&&!source.surface?.texture&&tr("当前画布没有背景图案。")}
          {pattern!=="none"&&<label><input type="checkbox" id="png-export-grid" checked={grid} onChange={e=>setGrid(e.target.checked)}/>
            {tr("保留背景图案")} · {backgrounds.find(([key])=>key===pattern)?.[1]}</label>}
          {source.surface?.texture&&<label><input type="checkbox" id="png-export-texture" checked={texture} onChange={e=>setTexture(e.target.checked)}/>
            {tr("保留背景纹理")}</label>}
        </>:
        kind==="solid"?<>
          <label className="png-picker"><input type="color" value={hex??"#ffffff"} aria-label={tr("选择自定义背景色")}
            onChange={e=>setColor(e.target.value)}/></label>
          <input type="text" id="png-export-color" aria-label={tr("背景色")} spellCheck={false} maxLength={7}
            value={color} onChange={e=>setColor(e.target.value)} onBlur={()=>{if(hex)setColor(hex.toUpperCase());}}/>
          {["#ffffff","#fff6e2","#dceeff","#191919"].map(value=><button key={value} className="png-color" type="button"
            aria-label={value} style={{backgroundColor:value}} onClick={()=>{setError("");setColor(value.toUpperCase());}}/>)}
        </>:<>
          <span>{tr("预览底色")}</span>
          {([["checker",tr("棋盘格")],["white",tr("白色")],["black",tr("黑色")]] as const).map(([value,label])=>
            <button className="png-color" type="button" key={value} aria-label={label} title={label} data-matte={value}
              aria-pressed={matte===value} onClick={()=>setMatte(value)}/>)}
          <span>{tr("仅预览")}</span>
        </>}
      </div>
    </section>;
  }
  function resolutionFields(){
    return <>
      <section className="png-resolution">
        <PngPresets scale={scale} valid={settingsValid&&!limit} report={setError}
          settings={{size,padding:+padding,kind,color:hex??"#ffffff",grid,texture}}
          choose={v=>{
            if(v==="custom"){setSize({axis:"width",pixels:frame.width});width.current?.select();}
            else setSize(v);
          }}
          apply={p=>{setKind(p.kind);setGrid(p.grid);setTexture(p.texture??true);setSize(p.size);setColor(p.color);setPadding(String(p.padding));}}/>
        <div className="png-dimensions">
          {dimension("width",tr("宽"))}<span title={tr("锁定比例")}><HeaderGlyph name="lock"/></span>{dimension("height",tr("高"))}
        </div>
      </section>
      <section>
        <div className="png-margin">
          <label htmlFor="png-export-padding">{tr("四周留白")}</label>
          <label className="png-number"><input id="png-export-padding" value={padding} disabled={!batch&&!bounds}
            type="number" inputMode="numeric" min={0} max={MAX_PNG_PADDING} onChange={e=>setPadding(e.target.value)}/><span>px</span></label>
        </div>
        <small>{batch?tr("所有图片共用设置，按各自比例缩放后打包为 ZIP。"):
          !bounds?tr("空白画板可直接设置宽高。"):"scene" in active?tr("按 1× 设置，随导出倍率一起缩放。"):
          tr("按范围裁切，留白加在边界外。")}</small>
      </section>
    </>;
  }
  function footer(){
    return <footer className="workspace-dialog-actions">
      <div id="png-export-status" role="status" data-error={!!(error||issue)}>
        {saving?tr("请选择保存位置。"):busy?<>{tr("正在生成 PNG…")}
          {batch&&" "+Math.min(items.length,Math.floor(progress*items.length)+1)+" / "+items.length}
          {(tiled||batch)&&" · "+Math.floor(progress*100)+"%"}
          <progress value={tiled||batch?progress:undefined} max={1}/></>:issue||error}
      </div>
      <button id="png-export-cancel" className="button" type="button" disabled={saving} onClick={cancel}>{busy?tr("停止"):tr("取消")}</button>
      <button id="png-export-submit" className="button primary" disabled={busy||!!issue} type="submit">
        {batch?tr("导出 ZIP")+" ("+items.length+")…":tr("导出…")}</button>
    </footer>;
  }
  return <dialog ref={dialog} id="png-export-dialog" className="workspace-dialog" aria-labelledby="png-export-title"
    onCancel={event=>{if(event.target===event.currentTarget){event.preventDefault();cancel();}}}>
    <form id="png-export-form" noValidate onSubmit={e=>{e.preventDefault();void submit();}} onChange={()=>setError("")}>
      <header className="workspace-dialog-heading">
        <h2 id="png-export-title">{batch?tr("批量导出 PNG"):active.kind==="selected"?tr("导出选区为 PNG"):tr("导出画板为 PNG")}</h2>
        <button type="button" className="png-reset" disabled={busy} onClick={reset}><HeaderGlyph name="reset"/>{tr("恢复默认")}</button>
      </header>
      <PngScopes state={scopes} disabled={busy}/>
      <div className="png-body">
        {proof()}
        <fieldset className="png-fields" disabled={busy}>
          {backgroundFields()}
          {resolutionFields()}
        </fieldset>
      </div>
      {footer()}
    </form>
    {scopes.picker}
  </dialog>;
}

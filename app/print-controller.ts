import type {Rect} from "../core/geometry.ts";
import {printPlan,printBatchSize} from "../features/print-layout.ts";
import {englishMode,tr} from "./i18n.ts";
import {mountPrintCrop} from "./print-crop.ts";
import {wheelIntent} from "./canvas-navigation.ts";
import {wheelZoomFactor} from "../session/navigation.ts";
import {fitPaperType,paperTypeSizes} from "./print-paper.ts";
import {readablePercent,smallTypePt} from "../features/print-detail.ts";
import {PrintSnapshots} from "./print-images.ts";
import {PrintArtwork,paddedBounds,inRegion,printExtents,type PrintSource} from "./print-artwork.ts";

const sheets=(n:number)=>n+(englishMode&&n===1?" sheet":tr(" 页"));
const sheetLabel=(n:number)=>englishMode?"Sheet "+n:tr("第 ")+n+tr(" 页");

export function mountPrintPreview(root:HTMLDialogElement,source:PrintSource){
  const $=<T extends HTMLElement=HTMLElement>(name:string)=>root.querySelector<T>("#print-"+name)!;
  const select=(id:string)=>$<HTMLSelectElement>(id);
  const number=(id:string)=>parseFloat(select(id).value);
  const submit=$<HTMLButtonElement>("submit"),first=$<HTMLInputElement>("first");
  const pages=$("pages"),stage=$("stage"),map=$("source"),picker=$<HTMLDialogElement>("picker");
  const marks=$<HTMLInputElement>("distinguish"),status=$("status");
  const enhance=$<HTMLInputElement>("enhance");
  const whole=paddedBounds(source.all),selected=paddedBounds(source.selection);
  const lifetime=new AbortController(),{signal}=lifetime;
  const rule=new CSSStyleSheet(),snapshots=new PrintSnapshots();
  let scope=selected?"selected":"all",mode="fit",zoom=1,region:Rect|undefined,mono=false;
  let plan:ReturnType<typeof printPlan>,start=0,end=0,columns=1,rows=1;
  let render:AbortController|undefined,art:PrintArtwork|undefined,ready=false,printing=false,images=false;
  // Only overrides are stored. The DOM is a disposable window on a potentially
  // very large grid, and can be empty while an image is being prepared.
  const choices=new Map<number,boolean>();
  let scroll=[0,0];
  const settings=()=>{
    const [short,long]=select("paper").value.split(",").map(Number);
    const direction=select("orientation").value,index=number("position");
    const [width,height]=direction==="portrait"?[short,long]:[long,short];
    return {width,height,margin:number("margin"),overlap:number("overlap"),autoRotate:direction==="auto",
      single:{fraction:number("fill")/100,position:{x:(index%3)/2,y:Math.floor(index/3)/2}}};
  };
  const area=()=>scope==="crop"?region:scope==="view"?source.view:scope==="selected"?selected:whole;
  const content=()=>scope==="selected"?source.selection:source.all;
  const groups=(clip:Rect)=>scope==="selected"?inRegion(source.selection,clip):source.query(clip);
  const limit=()=>Math.min(printBatchSize,number("limit"));
  const nextContent=(index:number,scene:PrintSource["all"])=>plan.nextContent(index,printExtents(scene,source.theme,plan.mmPerUnit,enhance.checked));
  function hasContent(rect:Rect){
    if(rect.max.x<=rect.min.x||rect.max.y<=rect.min.y)return false;
    const layout=printPlan(rect,{...settings(),scale:"fit"});
    return layout.nextContent(0,printExtents(source.query(rect),source.theme,layout.mmPerUnit,enhance.checked))===0;
  }

  function colors(){
    for(const host of [pages,map]){
      host.classList.toggle("mono",mono);
      host.classList.toggle("with-marks",marks.checked);
    }
    for(const b of root.querySelectorAll<HTMLButtonElement>("#print-style button"))
      b.setAttribute("aria-pressed",String((b.value==="mono")===mono));
    $("style-hint").hidden=mono;$("marks").hidden=!mono;
  }
  let recommended="budget";
  function count(){
    const included=Array.from(pages.querySelectorAll<HTMLElement>(".print-sheet:not(.skip)")),n=included.length;
    const pt=Math.min(...included.map(s=>Number(s.dataset.smallest)));
    const original=Math.min(...included.map(s=>Number(s.dataset.original)));
    const small=pt<smallTypePt-.005;
    const ppi=Math.min(...included.map(s=>Number(s.dataset.ppi)));
    const size=Number.isFinite(pt)?tr("最小字号约 ")+(pt<.1?"<0.1":pt.toFixed(1))+" pt":"";
    const ratio=plan.mmPerUnit*96/25.4*100;
    $("caption").textContent=[tr("打印比例 ")+(ratio<1?"<1":Math.round(ratio))+"%",size,
      Number.isFinite(ppi)?tr("图片最低约 ")+(ppi<1?"<1":Math.round(ppi))+" PPI":""].filter(Boolean).join(" · ");
    $("tip").textContent=[small?size+tr("，建议拼页放大或缩小打印范围。"):"",
      ppi<150?tr("图片分辨率偏低，建议缩小印刷尺寸或换用原图。"):"",
      included.some(s=>s.dataset.file)?tr("附件仅打印文件框，不含预览内容。"):""].join("");
    const larger=$("larger");
    larger.hidden=true;
    // A partial batch or a subset of sheets may omit the smallest label.
    if(small&&original>0&&n===plan.count){
      const next=mode==="fit"?printPlan(area()!,{...settings(),scale:{columns:2,rows:2}}):undefined;
      const estimate=next?original*next.mmPerUnit/plan.mmPerUnit:0;
      if(next&&estimate>=smallTypePt){
        recommended="budget";
        larger.hidden=false;
        larger.textContent=tr("改用 ")+sheets(next.count)+tr("，最小约 ")+estimate.toFixed(1)+" pt";
      }else{
        const percent=readablePercent(original,plan.mmPerUnit);
        try{
          const tiled=printPlan(area()!,{...settings(),scale:percent/100});
          recommended=percent+"%";
          larger.textContent=tr("按 8 pt 拼页 · ")+sheets(tiled.count);
          larger.hidden=false;
        }catch(error){
          // An unrepresentably large grid must not disable a valid fit preview.
          if(!(error instanceof RangeError))throw error;
        }
      }
    }
    $("count").textContent=plan.count>end-start?tr("本批 ")+(start+1)+"–"+end+" / "+sheets(plan.count):
      tr("已选 ")+n+" / "+sheets(plan.count);
    submit.disabled=!ready||!n;
    submit.textContent=n?tr("打印 ")+sheets(n)+"…":tr("请选择页面");
  }

  function fit(){
    if(!plan)return;
    const style=getComputedStyle(stage);
    const w=stage.clientWidth-2*parseFloat(style.paddingLeft)-20*(columns-1);
    const h=stage.clientHeight-parseFloat(style.paddingTop)-parseFloat(style.paddingBottom)-20*(rows-1);
    const pageWidth=Math.max(95,Math.min(w/columns,h/rows*plan.width/plan.height))*zoom;
    pages.style.width=(pageWidth*columns+20*(columns-1))+"px";
    $("zoom").textContent=zoom===1?tr("适合窗口"):Math.round(zoom*100)+tr("% · 重置");
    $<HTMLButtonElement>("less").disabled=zoom<=.5;
    $<HTMLButtonElement>("more").disabled=zoom>=5;
    stage.classList.toggle("pannable",zoom>1||stage.scrollHeight>stage.clientHeight||stage.scrollWidth>stage.clientWidth);
  }
  function magnify(factor:number,event?:WheelEvent){
    if(!ready||printing)return;
    const before=pages.getBoundingClientRect(),box=stage.getBoundingClientRect();
    const x=event?.clientX??box.left+box.width/2,y=event?.clientY??box.top+box.height/2;
    zoom=Math.max(.5,Math.min(5,zoom*factor));fit();
    const after=pages.getBoundingClientRect();
    if(before.width&&before.height)stage.scrollBy(after.left+(x-before.left)*after.width/before.width-x,
      after.top+(y-before.top)*after.height/before.height-y);
  }
  stage.addEventListener("wheel",e=>{
    if(!e.ctrlKey&&!e.metaKey)return;
    e.preventDefault();
    const intent=wheelIntent(e,{x:stage.clientWidth,y:stage.clientHeight},"zoom");
    if(intent)magnify(wheelZoomFactor(intent.delta.y),e);
  },{signal,passive:false});
  let pan:{id:number;x:number;y:number}|undefined;
  stage.onpointerdown=e=>{
    if(pan||!ready||e.pointerType==="touch"||e.button>1||(e.target as Element).closest("label")||
      stage.scrollWidth<=stage.clientWidth&&stage.scrollHeight<=stage.clientHeight)return;
    e.preventDefault();stage.setPointerCapture(e.pointerId);
    pan={id:e.pointerId,x:e.clientX+stage.scrollLeft,y:e.clientY+stage.scrollTop};
    stage.classList.add("dragging");
  };
  stage.onpointermove=e=>{
    if(pan?.id===e.pointerId)stage.scrollTo(pan.x-e.clientX,pan.y-e.clientY);
  };
  stage.onlostpointercapture=stage.onpointercancel=stage.onpointerup=e=>{
    if(pan?.id===e.pointerId){pan=undefined;stage.classList.remove("dragging");}
  };
  function fail(message:string){
    ready=false;submit.disabled=true;status.textContent=message;
    $("caption").textContent="";$("count").textContent="";
  }
  function place(svg:SVGSVGElement,index:number){
    const {width,height}=plan,tile=plan.page(index);
    if(source.print){
      svg.style.setProperty("--tile-x",tile.left+"mm");
      svg.style.setProperty("--tile-y",tile.top+"mm");
      svg.style.setProperty("--tile-width",tile.width+"mm");
      svg.style.setProperty("--tile-height",tile.height+"mm");
    }
    Object.assign(svg.style,{left:tile.left/width*100+"%",top:tile.top/height*100+"%",
      width:tile.width/width*100+"%",height:tile.height/height*100+"%"});
  }
  function refresh(offset=0,change:"layout"|"batch"|"style"="layout",direct=false){
    render?.abort();art?.release();
    const job=render=new AbortController();
    const current=art=new PrintArtwork(source,snapshots);
    if(change==="layout")choices.clear();
    if(change!=="style"){scroll=[0,0];zoom=1;}
    else if(ready)scroll=[stage.scrollLeft,stage.scrollTop];
    pages.replaceChildren();
    ready=false;submit.disabled=true;images=false;
    first.setCustomValidity("");
    submit.textContent=tr("打印…");
    $("caption").textContent="";$("count").textContent="";$("tip").textContent="";$("larger").hidden=true;
    $("options").hidden=mode!=="tiles";
    $("single").hidden=mode!=="fit";
    $("size").textContent="";$("instructions").textContent="";$("info").textContent="";
    $("reframe").hidden=scope!=="crop";
    $("scope-hint").textContent=scope==="all"?tr("包括屏幕外的可见对象。"):scope==="crop"?tr("穿过边界的内容沿框线裁切。"):
      scope==="view"?tr("按打开预览时的画布视野裁切。"):tr("只打印已选中的可见内容。");
    for(const b of root.querySelectorAll<HTMLButtonElement>("#print-scope button,#print-mode button"))
      b.setAttribute("aria-pressed",String(b.value===mode||b.value===scope));
    const bounds=area();
    if(!bounds){fail(tr("画板没有可打印的内容。"));return;}
    status.textContent=tr("正在准备打印预览…");
    const prepare=async()=>{
      const options=settings();
      const scale=mode==="fit"?"fit":select("ratio").value==="budget"?{columns:2,rows:2}:number("ratio")/100;
      plan=printPlan(bounds,{...options,scale});
      const {width,height,count:total}=plan,{margin}=options;
      function updateBatch(){
        start=Math.max(0,Math.min(total-1,Math.floor(offset)||0));end=Math.min(total,start+limit());
        const batch=start>0||total>limit();
        columns=batch?Math.min(4,plan.columns,end-start):plan.columns;
        rows=Math.ceil((end-start)/columns);
        $("batch").hidden=mode==="fit"||total<=1;
        first.value=String(start+1);
        $<HTMLButtonElement>("prev").disabled=!start;
        $<HTMLButtonElement>("next").disabled=end===total;
        $("skip").hidden=end===total;
        return batch;
      }
      const batch=updateBatch();
      const paper=select("paper").selectedOptions[0].dataset.paper!;
      const direction=width>height?"landscape":"portrait";
      const orientation=select("orientation"),label=orientation.querySelector<HTMLOptionElement>('[value="'+direction+'"]')!.text;
      orientation.options[0].text=options.autoRotate?tr("自动")+" · "+label:tr("自动");
      const sheetName=paper+" "+label;
      $("info").textContent=sheetName+" · "+plan.columns+" × "+plan.rows+" · "+sheets(total);
      $("instructions").textContent=tr("系统打印请选择 ")+sheetName+tr("，核对颜色，使用 100% 比例并关闭页眉页脚。");
      if(mode==="fit"){
        const size=plan.page(0);
        $("size").textContent=tr("纸上尺寸 ")+size.width.toFixed(1)+" × "+size.height.toFixed(1)+" mm";
      }
      // Give the print engine the paper name and orientation explicitly.
      rule.replaceSync("@page { size:"+paper+" "+direction+"; margin:0 }");
      pages.style.setProperty("--w",width+"mm");pages.style.setProperty("--h",height+"mm");
      pages.style.setProperty("--mx",margin/width*100+"%");pages.style.setProperty("--my",margin/height*100+"%");
      pages.style.gridTemplateColumns="repeat("+columns+",1fr)";
      fit();
      const {mmPerUnit}=plan;
      for(let index=start;index<end;index++){
        job.signal.throwIfAborted();
        const tile=plan.page(index),candidates=total===1&&(scope==="all"||scope==="selected")?content():groups(tile.clip);
        const active=nextContent(index,candidates)===index;
        if(total===1&&!active)throw Error(tr("此范围没有可打印的内容。"));
        const sheet=document.createElement("div");
        sheet.className="print-sheet";sheet.dataset.index=String(index);
        sheet.style.aspectRatio=width+"/"+height;
        const {svg,ppi,files}=await current.render(active?candidates:[],tile.clip,"print-"+index+"-",mmPerUnit,mono,job.signal,enhance.checked);
        job.signal.throwIfAborted();
        images ||= !!svg.querySelector("image");
        place(svg,index);
        sheet.append(svg);sheet.dataset.ppi=String(ppi);
        if(files)sheet.dataset.file="yes";
        if(total>1){
          const label=document.createElement("label"),checkbox=document.createElement("input");
          checkbox.type="checkbox";checkbox.checked=choices.get(index)??active;
          sheet.classList.toggle("skip",!checkbox.checked);
          checkbox.onchange=()=>{
            if(checkbox.checked===active)choices.delete(index);else choices.set(index,checkbox.checked);
            sheet.classList.toggle("skip",!checkbox.checked);count();
          };
          label.append(checkbox,sheetLabel(index+1)+(active?"":tr("（空白）")));sheet.append(label);
        }
        pages.append(sheet);
        if(!source.current())throw Error(tr("画板已更新，请重新打开打印预览。"));
        if(index+1<end)await new Promise(resolve=>setTimeout(resolve,0));
      }
      await document.fonts.ready;job.signal.throwIfAborted();
      if(!source.current())throw Error(tr("画板已更新，请重新打开打印预览。"));
      fitPaperType(pages,mmPerUnit,enhance.checked);
      for(const sheet of pages.querySelectorAll<HTMLElement>(".print-sheet")){
        const {smallest,original}=paperTypeSizes(sheet.querySelector("svg")!,mmPerUnit);
        sheet.dataset.smallest=String(smallest);sheet.dataset.original=String(original);
      }
      stage.scrollTo(scroll[0],scroll[1]);
      status.textContent=batch?tr("仅打印本批勾选页。可跳转到其他页。"):"";
      ready=true;count();
      // Only the original selection job may request the system dialog.
      // Rebuilding pages, changing settings or cancelling never prints again.
      if(direct&&root.open&&!picker.open&&!job.signal.aborted)submit.click();
    };
    void prepare().catch(error=>{
      if(job.signal.aborted)return;
      pages.replaceChildren();current.release();
      fail(error instanceof RangeError?tr("页数超出范围，请缩小打印区域。"):error.message||tr("无法生成打印预览。"));
    });
  }
  const crop=whole&&mountPrintCrop(picker,source,whole,signal,hasContent,area=>{
    region=area;scope="crop";refresh();
  });
  const showCrop=()=>crop?.(scope,selected);
  $("reframe").onclick=showCrop;
  $("larger").onclick=()=>{
    const ratio=select("ratio");
    ratio.querySelector("[data-suggestion]")?.remove();
    if(!Array.from(ratio.options).some(o=>o.value===recommended)){
      const option=new Option(recommended,recommended);
      option.dataset.suggestion="";ratio.add(option);
    }
    mode="tiles";ratio.value=recommended;refresh();
  };
  $("prev").onclick=()=>refresh(start-limit(),"batch");
  $("next").onclick=()=>refresh(end,"batch");
  $("skip").onclick=()=>{
    const next=nextContent(end,content());
    if(next===undefined)status.textContent=tr("后面没有可打印的内容。");else refresh(next,"batch");
  };
  const jump=()=>{
    const value=first.value.trim(),page=Number(value);
    if(!/^\d+$/.test(value)||page<1||page>plan.count){
      first.setCustomValidity(tr("请输入 1 至 ")+plan.count+tr(" 之间的整数页码。"));
      first.reportValidity();first.select();return;
    }
    refresh(page-1,"batch");
  };
  first.oninput=()=>first.setCustomValidity("");
  first.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing){e.preventDefault();jump();}};
  $("go").onclick=jump;
  select("limit").onchange=()=>refresh(start,"batch");
  root.querySelector<HTMLButtonElement>('[value="selected"]')!.disabled=!selected;
  root.querySelector<HTMLButtonElement>('[value="crop"]')!.disabled=!whole;
  root.querySelector<HTMLButtonElement>('[value="view"]')!.disabled=$<HTMLInputElement>("crop-view").disabled=!hasContent(source.view);
  for(const b of root.querySelectorAll<HTMLButtonElement>(".print-bar button"))b.onclick=()=>{
    if(b.parentElement?.id==="print-style"){
      const next=b.value==="mono";
      if(next===mono)return;
      mono=next;colors();
      if(images||!ready)refresh(start,"style");
      return;
    }
    if(b.value==="crop")return showCrop();
    if(b.value===scope||b.value===mode)return;
    if(b.parentElement?.id==="print-scope")scope=b.value;else mode=b.value;
    refresh();
  };
  marks.onchange=colors;
  enhance.onchange=()=>refresh(start,"style");
  for(const node of root.querySelectorAll<HTMLSelectElement>("aside select"))node.onchange=()=>refresh();
  // Alignment only changes the offsets. Keep decoded images and the SVG tree.
  select("position").onchange=()=>{
    if(!ready||mode!=="fit")return refresh();
    plan=printPlan(area()!,{...settings(),scale:"fit"});
    place(pages.querySelector<SVGSVGElement>(".print-sheet>svg")!,0);
  };
  $("more").onclick=()=>magnify(1.25);
  $("less").onclick=()=>magnify(1/1.25);
  $("zoom").onclick=()=>{zoom=1;fit();stage.scrollTo(0,0);};
  $("close").onclick=()=>root.close();
  root.onclose=()=>{if(!root.open)source.finish();};
  function check(){
    if(source.current())return true;
    fail(tr("画板已更新，请重新打开打印预览。"));return false;
  }
  // Print the prepared nodes outside the fixed-position modal, then restore
  // the same nodes and their image URLs on both completion and cancellation.
  function before(){
    if(printing||picker.open||!ready||submit.disabled||!check())return;
    scroll=[stage.scrollLeft,stage.scrollTop];
    printing=true;
    document.body.append(pages);
    if(source.print)pages.dataset.nativePrint="true";
  }
  function after(){if(printing){stage.append(pages);stage.scrollTo(scroll[0],scroll[1]);printing=false;}}
  if(!source.print){
    window.addEventListener("beforeprint",before,{signal});
    window.addEventListener("afterprint",after,{signal});
  }
  submit.onclick=async()=>{
    if(printing||!root.open||picker.open||!ready||!check())return;
    try{
      if(!source.print){window.print();return;}
      before();
      if(!printing)return;
      await source.print(plan.width,plan.height);
    }catch{
      if(!source.print)after();
      if(!signal.aborted)status.textContent=tr("此设备无法打开打印对话框。");
    }finally{
      if(source.print)after();
    }
  };
  root.addEventListener("keydown",e=>{
    if(!e.isComposing&&(e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==="p"){
      e.preventDefault();if(!picker.open&&!e.repeat)submit.click();
    }
    e.stopPropagation();
  },{signal});
  document.adoptedStyleSheets=[...document.adoptedStyleSheets,rule];
  root.showModal();
  colors();refresh(0,"layout",!!selected);
  const observer=new ResizeObserver(fit);observer.observe(stage);
  return ()=>{
    lifetime.abort();render?.abort();observer.disconnect();after();
    art?.release();
    document.adoptedStyleSheets=document.adoptedStyleSheets.filter(s=>s!==rule);
    root.onclose=null;root.close();
  };
}

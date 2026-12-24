import type {Rect} from "../core/geometry.ts";
import {printPlan,printBatchSize} from "../features/print-layout.ts";
import {tr} from "./i18n.ts";
import {smallestType,smallTypePt} from "./print-paper.ts";
import {PrintArtwork,paddedBounds,inRegion,printExtents,type PrintSource} from "./print-artwork.ts";

export function mountPrintPreview(root:HTMLDialogElement,source:PrintSource){
  const $=<T extends HTMLElement=HTMLElement>(name:string)=>root.querySelector<T>("#print-"+name)!;
  const select=(id:string)=>$<HTMLSelectElement>(id);
  const number=(id:string)=>parseFloat(select(id).value);
  const submit=$<HTMLButtonElement>("submit"),first=$<HTMLInputElement>("first");
  const pages=$("pages"),stage=$("stage"),map=$("source"),picker=$<HTMLDialogElement>("picker");
  const marks=$<HTMLInputElement>("distinguish"),status=$("status");
  const whole=paddedBounds(source.all),selected=paddedBounds(source.selection);
  const lifetime=new AbortController(),{signal}=lifetime;
  const rule=new CSSStyleSheet();
  let scope="all",mode="fit",zoom=1,region:Rect|undefined,mono=false;
  let plan:ReturnType<typeof printPlan>,start=0,end=0,columns=1,rows=1;
  let render:AbortController|undefined,art:PrintArtwork|undefined,ready=false,printing=false,images=false;
  let crop:PrintArtwork|undefined,cropRender:AbortController|undefined;
  // Only overrides are stored. The DOM is a disposable window on a potentially
  // very large grid, and can be empty while an image is being prepared.
  const choices=new Map<number,boolean>();
  let scroll=[0,0];
  const settings=()=>{
    const [short,long]=select("paper").value.split(",").map(Number);
    const [width,height]=select("orientation").selectedIndex?[short,long]:[long,short];
    return {width,height,margin:number("margin"),overlap:number("overlap")};
  };
  const area=()=>scope==="crop"?region:scope==="view"?source.view:scope==="selected"?selected:whole;
  const content=()=>scope==="selected"?source.selection:source.all;
  const groups=(clip:Rect)=>scope==="selected"?inRegion(source.selection,clip):source.query(clip);
  const limit=()=>Math.min(printBatchSize,number("limit"));
  const nextContent=(index:number,scene:PrintSource["all"])=>plan.nextContent(index,printExtents(scene,source.theme,plan.mmPerUnit));
  function hasContent(rect:Rect){
    if(rect.max.x<=rect.min.x||rect.max.y<=rect.min.y)return false;
    const layout=printPlan(rect,{...settings(),scale:"fit"});
    return layout.nextContent(0,printExtents(source.query(rect),source.theme,layout.mmPerUnit))===0;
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
  function count(){
    const included=Array.from(pages.querySelectorAll<HTMLElement>(".print-sheet:not(.skip)")),n=included.length;
    const pt=Math.min(...included.map(s=>Number(s.dataset.smallest)));
    const ppi=Math.min(...included.map(s=>Number(s.dataset.ppi)));
    const size=Number.isFinite(pt)?tr("最小字号约 ")+(pt<.1?"<0.1":pt.toFixed(1))+" pt":"";
    const ratio=plan.mmPerUnit*96/25.4*100;
    $("caption").textContent=[tr("打印比例 ")+(ratio<1?"<1":Math.round(ratio))+"%",size,
      Number.isFinite(ppi)?tr("图片最低约 ")+(ppi<1?"<1":Math.round(ppi))+" PPI":""].filter(Boolean).join(" · ");
    $("tip").textContent=[pt<smallTypePt?size+tr("，建议拼页放大或缩小打印范围。"):"",
      ppi<150?tr("图片分辨率偏低，建议缩小印刷尺寸或换用原图。"):"",
      included.some(s=>s.dataset.file)?tr("附件仅打印文件框，不含预览内容。"):""].join("");
    const larger=$("larger");
    larger.hidden=true;
    if(mode==="fit"&&pt<smallTypePt){
      const next=printPlan(area()!,{...settings(),scale:{columns:2,rows:2}});
      const estimate=pt*next.mmPerUnit/plan.mmPerUnit;
      if(estimate>=smallTypePt){
        larger.hidden=false;
        larger.textContent=tr("改用 ")+next.count+tr(" 页，最小约 ")+estimate.toFixed(1)+" pt";
      }
    }
    $("count").textContent=plan.count>end-start?tr("本批 ")+(start+1)+"–"+end+" / "+plan.count+tr(" 页"):
      tr("已选 ")+n+" / "+plan.count+tr(" 页");
    submit.disabled=!ready||!n;
    submit.textContent=n?tr("打印 ")+n+tr(" 页…"):tr("请选择页面");
  }

  function fit(){
    if(!plan)return;
    const style=getComputedStyle(stage);
    const w=stage.clientWidth-2*parseFloat(style.paddingLeft)-20*(columns-1);
    const h=stage.clientHeight-parseFloat(style.paddingTop)-parseFloat(style.paddingBottom)-20*(rows-1);
    const pageWidth=Math.max(95,Math.min(w/columns,h/rows*plan.width/plan.height))*zoom;
    pages.style.width=(pageWidth*columns+20*(columns-1))+"px";
    $("zoom").textContent=zoom===1?tr("适合窗口"):Math.round(zoom*100)+tr("% · 重置");
  }
  function fail(message:string){
    ready=false;submit.disabled=true;status.textContent=message;
    $("caption").textContent="";$("count").textContent="";
  }
  function refresh(offset=0,change:"layout"|"batch"|"style"="layout"){
    render?.abort();art?.release();
    const job=render=new AbortController();
    const current=art=new PrintArtwork(source);
    if(change==="layout")choices.clear();
    if(change!=="style"){scroll=[0,0];zoom=1;}
    else if(ready)scroll=[stage.scrollLeft,stage.scrollTop];
    pages.replaceChildren();
    ready=false;submit.disabled=true;images=false;
    first.setCustomValidity("");
    submit.textContent=tr("打印…");
    $("caption").textContent="";$("count").textContent="";$("tip").textContent="";$("larger").hidden=true;
    $("options").hidden=mode!=="tiles";
    $("reframe").hidden=scope!=="crop";
    $("scope-hint").textContent=scope==="all"?tr("包括屏幕外的可见对象。"):scope==="crop"?tr("穿过边界的内容沿框线裁切。"):
      scope==="view"?tr("按打开预览时的画布视野裁切。"):tr("只打印已选中的可见内容。");
    for(const b of root.querySelectorAll<HTMLButtonElement>("#print-scope button,#print-mode button"))
      b.setAttribute("aria-pressed",String(b.value===mode||b.value===scope));
    const bounds=area();
    if(!bounds){fail(tr("画板没有可打印的内容。"));return;}
    status.textContent=tr("正在准备打印预览…");
    const prepare=async()=>{
      const {width,height,margin,overlap}=settings();
      const scale=mode==="fit"?"fit":select("ratio").value==="budget"?{columns:2,rows:2}:number("ratio")/100;
      plan=printPlan(bounds,{width,height,margin,overlap,scale});
      const total=plan.count;
      start=Math.max(0,Math.min(total-1,Math.floor(offset)||0));end=Math.min(total,start+limit());
      const batch=start>0||total>limit();
      columns=batch?Math.min(4,plan.columns,end-start):plan.columns;
      rows=Math.ceil((end-start)/columns);
      $("batch").hidden=mode==="fit"||total<=1;
      first.value=String(start+1);
      $<HTMLButtonElement>("prev").disabled=!start;
      $<HTMLButtonElement>("next").disabled=end===total;
      $("skip").hidden=end===total;
      $("info").textContent=select("paper").selectedOptions[0].text.split("　")[0]+" "+select("orientation").value+
        " · "+plan.columns+" × "+plan.rows+" · "+total+tr(" 页");
      rule.replaceSync("@page { size:"+width+"mm "+height+"mm; margin:0 }");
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
        const {svg,ppi,files}=await current.render(active?candidates:[],tile.clip,"print-"+index+"-",mmPerUnit,mono,job.signal);
        job.signal.throwIfAborted();
        images ||= !!svg.querySelector("image");
        Object.assign(svg.style,{left:tile.left/width*100+"%",top:tile.top/height*100+"%",
          width:tile.width/width*100+"%",height:tile.height/height*100+"%"});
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
          label.append(checkbox,tr("第 ")+(index+1)+tr(" 页")+(active?"":tr("（空白）")));sheet.append(label);
        }
        pages.append(sheet);
        if(!source.current())throw Error(tr("画板已更新，请重新打开打印预览。"));
        if(index+1<end)await new Promise(resolve=>setTimeout(resolve,0));
      }
      await document.fonts.ready;job.signal.throwIfAborted();
      if(!source.current())throw Error(tr("画板已更新，请重新打开打印预览。"));
      for(const sheet of pages.querySelectorAll<HTMLElement>(".print-sheet"))
        sheet.dataset.smallest=String(smallestType(sheet.querySelector("svg")!,mmPerUnit));
      stage.scrollTo(scroll[0],scroll[1]);
      status.textContent=batch?tr("仅打印本批勾选页。可跳转到其他页。"):"";
      ready=true;count();
    };
    void prepare().catch(error=>{
      if(job.signal.aborted)return;
      pages.replaceChildren();current.release();
      fail(error instanceof RangeError?tr("页数超出范围，请缩小打印区域。"):error.message||tr("无法生成打印预览。"));
    });
  }
  const cropView=$<HTMLInputElement>("crop-view"),apply=$<HTMLButtonElement>("apply");
  let anchor:Rect["min"]|undefined,draft:Rect,previous:Rect,overview:Rect;
  let regionFromView=false;
  function outline(){
    const {min,max}=overview,w=max.x-min.x,h=max.y-min.y;
    Object.assign($("crop").style,{left:(draft.min.x-min.x)/w*100+"%",top:(draft.min.y-min.y)/h*100+"%",
      width:(draft.max.x-draft.min.x)/w*100+"%",height:(draft.max.y-draft.min.y)/h*100+"%"});
    const small=draft.max.x-draft.min.x<1||draft.max.y-draft.min.y<1;
    apply.disabled=small||!hasContent(draft);
    $("crop-empty").hidden=small||!apply.disabled;
  }
  function releaseMap(){
    cropRender?.abort();crop?.release();crop=undefined;
    map.querySelector("svg,canvas")?.remove();
  }
  function drawMap(){
    releaseMap();
    overview=cropView.checked?source.view:whole!;
    const {min,max}=overview,w=max.x-min.x,h=max.y-min.y;
    const ratio=Math.min(innerWidth*.8/w,innerHeight*.6/h,1000/w);
    // Pad very long boards in the short direction without stretching them.
    const dx=Math.max(0,80/ratio-w)/2,dy=Math.max(0,80/ratio-h)/2;
    overview={min:{x:min.x-dx,y:min.y-dy},max:{x:max.x+dx,y:max.y+dy}};
    map.style.width=(w+2*dx)*ratio+"px";map.style.height=(h+2*dy)*ratio+"px";
    anchor=undefined;outline();
    const scene=cropView.checked?source.query(source.view):source.all;
    // A bounded overview is enough to position a crop on very large boards.
    const fallback=()=>{
      const canvas=document.createElement("canvas");canvas.width=map.clientWidth;canvas.height=map.clientHeight;
      const c=canvas.getContext("2d")!;c.fillStyle="#426395";
      for(const {bounds:b} of scene)c.fillRect((b.min.x-overview.min.x)*ratio,(b.min.y-overview.min.y)*ratio,
        Math.max(2,(b.max.x-b.min.x)*ratio),Math.max(2,(b.max.y-b.min.y)*ratio));
      map.prepend(canvas);
    };
    if(scene.length>2000){fallback();return;}
    const task=cropRender=new AbortController();
    crop=new PrintArtwork(source);
    const layout=printPlan(overview,{...settings(),scale:"fit"});
    void crop.render(scene,overview,"pick-",layout.mmPerUnit,mono,task.signal).then(({svg})=>{
      if(!task.signal.aborted)map.prepend(svg);
    },()=>{if(!task.signal.aborted)fallback();});
  }
  function showCrop(){
    if(!whole)return;
    cropView.checked=scope==="view"||scope==="crop"&&regionFromView;
    draft=scope==="view"?source.view:region??selected??whole;
    picker.showModal();drawMap();
  }
  cropView.onchange=()=>{draft=cropView.checked?source.view:whole!;drawMap();};
  function position(e:PointerEvent){
    const box=map.getBoundingClientRect(),{min,max}=overview;
    const bounds=cropView.checked?source.view:whole!;
    const clamp=(axis:"x"|"y",t:number)=>Math.min(bounds.max[axis],
      Math.max(bounds.min[axis],min[axis]+t*(max[axis]-min[axis])));
    return {x:clamp("x",(e.clientX-box.left)/box.width),y:clamp("y",(e.clientY-box.top)/box.height)};
  }
  function drag(e:PointerEvent){
    if(!anchor||!map.hasPointerCapture(e.pointerId))return;
    const p=position(e);
    draft={min:{x:Math.min(anchor.x,p.x),y:Math.min(anchor.y,p.y)},max:{x:Math.max(anchor.x,p.x),y:Math.max(anchor.y,p.y)}};
    outline();
  }
  map.onpointerdown=e=>{if(!anchor&&e.button===0){map.setPointerCapture(e.pointerId);previous=draft;anchor=position(e);drag(e);}};
  map.onpointermove=drag;
  map.onpointerup=e=>{if(map.hasPointerCapture(e.pointerId)){drag(e);anchor=undefined;}};
  map.onlostpointercapture=()=>{if(anchor){anchor=undefined;draft=previous;outline();}};
  picker.onclose=()=>{if(!picker.open)releaseMap();};
  $("cancel").onclick=()=>picker.close();
  apply.onclick=()=>{region=draft;regionFromView=cropView.checked;picker.close();scope="crop";refresh();};
  $("reframe").onclick=showCrop;
  $("larger").onclick=()=>{mode="tiles";select("ratio").value="budget";refresh();};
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
  root.querySelector<HTMLButtonElement>('[value="view"]')!.disabled=cropView.disabled=!hasContent(source.view);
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
  for(const node of root.querySelectorAll<HTMLSelectElement>("aside select"))node.onchange=()=>refresh();
  $("more").onclick=()=>{zoom=Math.min(5,zoom*1.25);fit();};
  $("less").onclick=()=>{zoom=Math.max(.5,zoom/1.25);fit();};
  $("zoom").onclick=()=>{zoom=1;fit();};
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
  }
  function after(){if(printing){stage.append(pages);stage.scrollTo(scroll[0],scroll[1]);printing=false;}}
  window.addEventListener("beforeprint",before,{signal});
  window.addEventListener("afterprint",after,{signal});
  submit.onclick=()=>{
    if(!ready||!check())return;
    try{window.print();}catch{after();status.textContent=tr("此设备无法打开打印对话框。");}
  };
  root.addEventListener("keydown",e=>{
    if(!e.isComposing&&(e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==="p"){
      e.preventDefault();if(!picker.open&&!e.repeat)submit.click();
    }
    e.stopPropagation();
  },{signal});
  document.adoptedStyleSheets=[...document.adoptedStyleSheets,rule];
  root.showModal();
  colors();refresh();
  const observer=new ResizeObserver(fit);observer.observe(stage);
  return ()=>{
    lifetime.abort();render?.abort();cropRender?.abort();observer.disconnect();after();
    art?.release();crop?.release();
    document.adoptedStyleSheets=document.adoptedStyleSheets.filter(s=>s!==rule);
    root.onclose=null;root.close();
  };
}

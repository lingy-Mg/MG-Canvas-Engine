import type {Rect} from "../../core/geometry.ts";
import {decodeProject} from "../../platform/project.ts";
import {groupBounds,type Scene} from "../../scene/board.ts";
import {SceneProjection} from "../../scene/projector.ts";
import {selectionScene} from "../../scene/selection.ts";
import {renderSceneSvg} from "../../renderers/mindmap-svg.ts";
import {printPlan} from "./layout.ts";
import {preparePaper,smallestType,smallTypePt} from "./paper.ts";

// This prototype only renders the two trusted, image-free repository fixtures.
declare const __SAMPLES__:string[];
const samples=__SAMPLES__.map(data=>decodeProject(data).document);
const $=(id:string)=>document.getElementById(id)!;
const select=(id:string)=>$(id) as HTMLSelectElement;
const number=(id:string)=>parseFloat(select(id).value);
const printButton=$("print") as HTMLButtonElement;
const pages=$("pages"),stage=$("stage"),source=$("source"),dialog=document.querySelector("dialog")!;
const board=select("board");
const hidden=new Set<string>();
let scope="all",mode="fit",zoom=1,region:Rect|undefined;
let projection:SceneProjection,whole:Rect,selected:Scene,plan:ReturnType<typeof printPlan>;

function padded(scene:Scene):Rect{
  const {min,max}=groupBounds(scene)!;
  return {min:{x:min.x-8,y:min.y-8},max:{x:max.x+8,y:max.y+8}};
}

function loadSample(){
  const doc=samples[board.selectedIndex];
  projection=new SceneProjection(doc);
  whole=padded(projection.all());
  const ids=board.selectedIndex===0?["prep"]:["mg-one-heading-input","mg-one-desktop","mg-one-gesture",
    "mg-one-features","mg-one-edge-desktop-gesture","mg-one-edge-gesture-features"];
  selected=selectionScene(doc,ids,hidden,new Map(),projection);
  scope="all";region=undefined;
  refresh();
}

function artwork(groups:Scene,{min,max}:Rect,prefix:string){
  const markup=renderSceneSvg(groups,board.value,min.x,min.y,max.x-min.x,max.y-min.y);
  const xml=new DOMParser().parseFromString(markup,"image/svg+xml");
  if(xml.querySelector("parsererror"))throw Error("无法生成预览");
  const svg=document.importNode(xml.querySelector("svg")!,true);
  // Only clip paths have local IDs in these two paper-theme samples.
  for(const target of svg.querySelectorAll("[id]"))target.id=prefix+target.id;
  for(const node of svg.querySelectorAll("[clip-path]"))
    node.setAttribute("clip-path",node.getAttribute("clip-path")!.replace("url(#","url(#"+prefix));
  preparePaper(svg,plan.mmPerUnit);
  return svg;
}

function setStyle(mono:boolean){
  document.body.classList.toggle("mono",mono);
  for(const button of document.querySelectorAll<HTMLButtonElement>("#style button"))
    button.setAttribute("aria-pressed",String((button.value==="mono")===mono));
  $("styleHint").hidden=mono;
  $("marks").hidden=!mono;
}

const marks=$("distinguish") as HTMLInputElement;
marks.onchange=()=>document.body.classList.toggle("with-marks",marks.checked);
document.body.classList.toggle("with-marks",marks.checked);

function settings(){
  const [short,long]=select("paper").value.split(",").map(Number);
  const [width,height]=select("orientation").selectedIndex?[short,long]:[long,short];
  return {width,height,margin:number("margin"),overlap:number("overlap")};
}
function printArea(){
  return scope==="crop"?region!:scope==="selected"?padded(selected):whole;
}

function updateCount(){
  const included=pages.querySelectorAll<HTMLElement>(".sheet:not(.skip)"),n=included.length;
  const pt=Math.min(...Array.from(included,s=>Number(s.dataset.smallest)));
  const size=Number.isFinite(pt)?"最小字号约 "+pt.toFixed(1)+" pt":"";
  $("caption").textContent=["打印比例 "+Math.round(plan.mmPerUnit*96/25.4*100)+"%",size].filter(Boolean).join("　·　");
  $("tip").textContent=pt<smallTypePt?size+"，建议拼页放大或缩小打印范围。":"";
  const larger=$("larger");
  larger.hidden=true;
  if(mode==="fit"&&pt<smallTypePt){
    const next=printPlan(printArea(),{...settings(),scale:{columns:2,rows:2}});
    const estimate=pt*next.mmPerUnit/plan.mmPerUnit;
    if(estimate>=smallTypePt){
      larger.hidden=false;
      larger.textContent="改用 "+next.count+" 页，最小约 "+estimate.toFixed(1)+" pt";
    }
  }
  $("count").textContent=n===plan.count?"共 "+n+" 页":"已选 "+n+" / "+plan.count+" 页";
  printButton.disabled=!n;
  printButton.textContent=n?"打印 "+n+" 页…":"请选择页面";
}

function fit(){
  const {columns,rows,width,height}=plan;
  const css=getComputedStyle(stage);
  const w=stage.clientWidth-2*parseFloat(css.paddingLeft)-20*(columns-1);
  const h=stage.clientHeight-parseFloat(css.paddingTop)-parseFloat(css.paddingBottom)-20*(rows-1);
  const pageWidth=Math.max(90,Math.min(w/columns,h/rows*width/height))*zoom;
  pages.style.width=(pageWidth*columns+20*(columns-1))+"px";
  $("zoom").textContent=zoom===1?"适合窗口":Math.round(zoom*100)+"% · 重置";
}

function refresh(){
  const {width,height,margin,overlap}=settings();
  const scale=mode==="fit"?"fit":select("ratio").value==="budget"?{columns:2,rows:2}:number("ratio")/100;
  plan=printPlan(printArea(),{width,height,margin,overlap,scale});
  const {columns,rows,count,mmPerUnit}=plan;
  for(const button of document.querySelectorAll<HTMLButtonElement>("#scope button,#mode button"))
    button.setAttribute("aria-pressed",String(button.value===mode||button.value===scope));
  $("scopeHint").textContent=scope==="all"?"包括屏幕外的可见对象。":scope==="crop"?"穿过边界的内容沿框线裁切。":
    board.selectedIndex?"示例选区为「工作台交互」的 6 个对象。":"示例选区为「准备」脑图。";
  $("reframe").hidden=scope!=="crop";
  $("options").hidden=mode!=="tiles";
  $("info").textContent=select("paper").selectedOptions[0].text.split("　")[0];
  $("info").textContent+=" "+select("orientation").value+"　·　"+columns+" 列 × "+rows+" 行";
  (document.styleSheets[0].cssRules[0] as CSSPageRule).style.setProperty("size",width+"mm "+height+"mm");
  pages.style.setProperty("--w",width+"mm");pages.style.setProperty("--h",height+"mm");
  pages.style.setProperty("--mx",margin/width*100+"%");pages.style.setProperty("--my",margin/height*100+"%");
  pages.style.gridTemplateColumns="repeat("+columns+",1fr)";
  pages.replaceChildren();
  // The two built-in examples have a small bounded grid. Preview and print share each sheet.
  for(let index=0;index<count;index++){
    const sheet=document.createElement("div");
    sheet.className="sheet";sheet.style.aspectRatio=width+"/"+height;
    const tile=plan.page(index),groups=scope==="selected"?selected:projection.query(tile.clip);
    const svg=artwork(groups,tile.clip,"sheet-"+index+"-");
    Object.assign(svg.style,{left:tile.left/width*100+"%",top:tile.top/height*100+"%",
      width:tile.width/width*100+"%",height:tile.height/height*100+"%"});
    sheet.append(svg);
    if(count>1){
      const label=document.createElement("label"),checkbox=document.createElement("input");
      checkbox.type="checkbox";checkbox.checked=true;
      checkbox.onchange=()=>{sheet.classList.toggle("skip",!checkbox.checked);updateCount();};
      label.append(checkbox,"第 "+(index+1)+" 页");sheet.append(label);
    }
    pages.append(sheet);
  }
  zoom=1;fit();stage.scrollTo(0,0);
  for(const sheet of pages.querySelectorAll<HTMLElement>(".sheet"))
    sheet.dataset.smallest=String(smallestType(sheet.querySelector("svg")!,mmPerUnit));
  updateCount();
}

let draft:Rect,anchor:Rect["min"]|undefined;
function showCrop(){
  const {min,max}=whole;
  const w=max.x-min.x,h=max.y-min.y;
  source.style.width=Math.min(innerWidth*.8,innerHeight*.6*w/h,1000)+"px";
  source.style.aspectRatio=w+"/"+h;
  source.querySelector("svg")?.remove();
  source.prepend(artwork(projection.all(),whole,"picker-"));
  draft=region??padded(selected);anchor=undefined;outline();
  dialog.showModal();
}
function outline(){
  const {min,max}=whole,w=max.x-min.x,h=max.y-min.y;
  Object.assign($("crop").style,{left:(draft.min.x-min.x)/w*100+"%",top:(draft.min.y-min.y)/h*100+"%",
    width:(draft.max.x-draft.min.x)/w*100+"%",height:(draft.max.y-draft.min.y)/h*100+"%"});
  ($("apply") as HTMLButtonElement).disabled=draft.max.x-draft.min.x<1||draft.max.y-draft.min.y<1||!projection.query(draft).length;
}
function position(event:PointerEvent){
  const box=source.getBoundingClientRect(),{min,max}=whole;
  const clamp=(n:number)=>Math.max(0,Math.min(1,n));
  return {x:min.x+clamp((event.clientX-box.left)/box.width)*(max.x-min.x),
    y:min.y+clamp((event.clientY-box.top)/box.height)*(max.y-min.y)};
}
function drag(event:PointerEvent){
  if(!anchor||!source.hasPointerCapture(event.pointerId))return;
  const p=position(event);
  draft={min:{x:Math.min(anchor.x,p.x),y:Math.min(anchor.y,p.y)},max:{x:Math.max(anchor.x,p.x),y:Math.max(anchor.y,p.y)}};
  outline();
}
source.onpointerdown=event=>{
  if(anchor||event.button!==0)return;
  source.setPointerCapture(event.pointerId);anchor=position(event);drag(event);
};
source.onpointermove=drag;
source.onpointerup=event=>{if(source.hasPointerCapture(event.pointerId)){drag(event);anchor=undefined;}};
source.onlostpointercapture=()=>{if(anchor){anchor=undefined;draft=region??padded(selected);outline();}};
$("cancel").onclick=()=>dialog.close();
$("apply").onclick=()=>{region=draft;dialog.close();scope="crop";refresh();};
$("reframe").onclick=showCrop;
$("larger").onclick=()=>{mode="tiles";select("ratio").value="budget";refresh();};
for(const button of document.querySelectorAll<HTMLButtonElement>(".bar button"))button.onclick=()=>{
  if(button.parentElement?.id==="style")return setStyle(button.value==="mono");
  if(button.value==="crop")return showCrop();
  if(button.parentElement?.id==="scope")scope=button.value;else mode=button.value;
  refresh();
};
for(const node of document.querySelectorAll("aside select"))node.addEventListener("change",refresh);
board.onchange=loadSample;
$("more").onclick=()=>{zoom=Math.min(4,zoom*1.25);fit();};
$("less").onclick=()=>{zoom=Math.max(.5,zoom/1.25);fit();};
$("zoom").onclick=()=>{zoom=1;fit();};
printButton.onclick=()=>window.print();
setStyle(false);
loadSample();
new ResizeObserver(fit).observe(stage);

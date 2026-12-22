import {tr} from "./i18n.ts";
import {btn,el,input} from "./interaction-ui.ts";
import type {FaceContext} from "./component-face.ts";

/** Specializations of the existing number, range, progress and display controls.
 * Every write goes through submit so bindings, validation and undo stay shared. */
export function drawIndicators(ctx:FaceContext,formatted:string):boolean{
  const {kind,settings}=ctx.c,v=settings?.variant;
  if(kind==="number"&&(v==="rating"||v==="hearts"))rating(ctx,v==="hearts");
  else if(kind==="number"&&(v==="pagination"||v==="pager"))pagination(ctx,v==="pager");
  else if(kind==="range"&&(v==="ticks"||v==="vertical"))slider(ctx,v==="vertical");
  else if(kind==="progress"&&(v==="dashboard"||v==="striped"))progress(ctx,v==="dashboard");
  else if(kind==="display"&&v&&["badge","alert","avatar","skeleton","spinner","collapse","statistic"].includes(v))
    display(ctx,v,formatted);
  else return false;
  return true;
}

const icon=(path:string)=>{
  const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
  svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");
  const outline=document.createElementNS(svg.namespaceURI,"path");
  outline.setAttribute("d",path);svg.append(outline);
  return svg;
};
const clamp=(n:number,min:number,max:number)=>Math.min(max,Math.max(min,n));
const round=(n:number)=>Number(n.toPrecision(12));

// Never allocate one DOM node per numeric step. A 0–100 scale maps to five
// levels, while small explicit scales such as 0–3 can use fewer icons.
function rating({box,title,caption,item,c,value,named,submit}:FaceContext,heart:boolean){
  const min=c.min??0,max=c.max??5,step=c.step??1;
  const start=min===0?step:min;
  const steps=Math.floor((max-start)/step+1e-8);
  if(!Number.isFinite(steps)||steps<0){box.append(title,el("span",tr("请检查评分范围")));return;}
  const count=Math.min(steps+1,5);
  const group=el("div","","mc-rating");
  group.setAttribute("role","radiogroup");named(group);
  const shape=heart?"M12 21C9 18 2 14 2 8a5.5 5.5 0 0 1 10-3 5.5 5.5 0 0 1 10 3c0 6-7 10-10 13Z":
    "M12 2l3 6.4 7 .9-5 5 .95 7L12 18l-6 3.3 1-7-5-5 7-.9Z";
  for(let i=1;i<=count;i++){
    const score=round(start+(Math.round((steps+1)*i/count)-1)*step);
    const radio=named(input(String(score),"radio"),score+(c.settings?.unit||tr(" 分")));
    radio.name="mc-rating-"+item.id;
    radio.checked=value!==""&&Number(value)===score;
    const slot=el("label");
    slot.title=caption+" · "+radio.getAttribute("aria-label");
    slot.classList.toggle("mc-earned",value!==""&&Number(value)>=score);
    if(radio.checked&&min===0&&!c.settings?.required)radio.onclick=()=>submit("0");
    else radio.onchange=()=>{if(radio.checked)submit(radio.value);};
    slot.append(radio,icon(shape));group.append(slot);
  }
  box.append(title,group);
}

function pagination({box,title,caption,item,c,value,named,submit,root,blocked}:FaceContext,simple:boolean){
  // Page numbers are positive integers. Preserve the configured step and its origin.
  const step=c.step??1,min=c.min??1,limit=c.max??10;
  const first=min<1?min+Math.ceil((1-min)/step)*step:min;
  const last=first+Math.floor((limit-first)/step)*step;
  if(![step,first,last].every(Number.isSafeInteger)||last<first){
    box.append(title,el("span",tr("页码范围和步长需为正整数")));return;
  }
  const current=clamp(first+Math.round(((Number(value)||first)-first)/step)*step,first,last);
  const nav=named(el("nav","","mc-pagination"),caption);
  function change(page:number,restore=false){
    if(blocked||page===current||page<first||page>last)return;
    submit(String(page));
    // The page window can move under the focused button after a redraw.
    if(restore)requestAnimationFrame(()=>{
      if(root.contains(document.activeElement)||document.activeElement===document.body)
        root.querySelector<HTMLElement>('.mc-pagination [aria-current="page"],.mc-pagination input')?.focus({preventScroll:true});
    });
  }
  function pageButton(page:number,label:string,text:string){
    const button=named(btn(text,()=>change(page,!!text||page===first||page===last)),label);
    button.title=label;
    button.disabled=page<first||page>last;
    if(page===current)button.setAttribute("aria-current","page");
    nav.append(button);return button;
  }
  pageButton(current-step,tr("上一页"),"").append(icon("m15 5-7 7 7 7"));
  const room=item.width-(title.hidden?31:98);
  if(simple||room<158){
    const jump=named(input(String(current),"number"),tr("当前页"));
    jump.min=String(first);jump.max=String(last);jump.step=String(step);
    jump.onchange=()=>{
      if(jump.value&&jump.validity.valid)change(jump.valueAsNumber);
      else jump.value=String(current);
    };
    jump.onkeydown=event=>{
      if(event.isComposing)return;
      if(event.key==="Escape")jump.value=String(current);
      if(event.key==="Enter"||event.key==="Escape"){event.preventDefault();event.stopPropagation();jump.blur();}
    };
    nav.append(jump,el("span","/ "+last));
  }else{
    const span=room>=244?5:3;
    const start=Math.max(first,Math.min(current-Math.floor(span/2)*step,last-(span-1)*step));
    for(let i=0;i<span&&start+i*step<=last;i++){
      const page=start+i*step;
      pageButton(page,tr("第 {n} 页").replace("{n}",String(page)),String(page));
    }
  }
  pageButton(current+step,tr("下一页"),"").append(icon("m9 5 7 7-7 7"));
  nav.onkeydown=event=>{
    if(event.isComposing||event.ctrlKey||event.metaKey||event.altKey||event.target instanceof HTMLInputElement)return;
    const page=({Home:first,End:last,ArrowLeft:current-step,ArrowRight:current+step} as Record<string,number>)[event.key];
    if(page!==undefined){event.preventDefault();event.stopPropagation();change(page,true);}
  };
  box.append(title,nav);
}

function slider({box,title,c,value,named,submit}:FaceContext,vertical:boolean){
  const entry=named(input("","range"));
  const min=c.min??0,max=c.max??100,step=c.step??1;
  entry.min=String(min);entry.max=String(max);entry.step=String(step);entry.value=value;
  const unit=c.settings?.unit??(c.field==="progress"?"%":"");
  const amount=el("output",entry.value+unit);
  entry.oninput=()=>{amount.value=entry.value+unit;entry.setAttribute("aria-valuetext",amount.value);};
  entry.setAttribute("aria-valuetext",amount.value);
  entry.onchange=()=>submit(entry.value);
  const track=el("div","","mc-marked-range");
  track.append(entry);
  if(vertical)entry.setAttribute("aria-orientation","vertical");
  else{
    const scale=el("div","","mc-marks");
    const steps=Math.floor((max-min)/step+1e-8),count=Math.min(4,steps);
    // Align marks with valid step positions even for a nondivisible range.
    if(Number.isFinite(steps)&&count>0)for(let i=0;i<=count;i++){
      const val=round(min+Math.round(i*steps/count)*step);
      const mark=named(btn(String(val),()=>submit(String(val))),tr("设为 ")+val+unit);
      mark.style.left=((val-min)/(max-min)*100)+"%";
      mark.tabIndex=-1;scale.append(mark);
    }
    track.append(scale);
  }
  box.append(title,track,amount);
}

function progress({box,title,value,named}:FaceContext,dashboard:boolean){
  const bar=named(el("progress"));
  bar.max=100;bar.value=Number(value)||0;
  const amount=el("span",Math.round(bar.value)+"%","mc-amount");
  box.append(title,bar);
  if(!dashboard){box.append(amount);return;}
  const gauge=el("div","","mc-gauge"),arc=icon("M21 75 A41 41 0 1 1 79 75");
  arc.setAttribute("viewBox","0 0 100 90");
  const needle=arc.firstElementChild!.cloneNode() as SVGPathElement;
  needle.setAttribute("pathLength","100");
  needle.setAttribute("stroke-dasharray",bar.value+" 100");
  // A live progress value can start at zero and rise without rebuilding the gauge.
  if(!bar.value)needle.style.visibility="hidden";
  arc.append(needle);
  gauge.append(arc,amount);box.append(gauge);
}

const expanded=new WeakSet<HTMLElement>();
function display(ctx:FaceContext,variant:string,text:string){
  const {box,root,c,value,caption,title,named,submit,blocked}=ctx;
  const line=el("div","","mc-indicator"),content=el("span",text,"mc-indicator-text");
  line.title=text;
  if(variant==="badge"){
    box.append(title,named(content));return;
  }
  if(variant==="collapse"){
    const toggle=named(btn("",()=>{
      if(blocked)return;
      if(expanded.has(root))expanded.delete(root);else expanded.add(root);
      reflect();
      if(c.command==="script")submit();
    }));
    function reflect(){
      const open=expanded.has(root);
      toggle.setAttribute("aria-expanded",String(open));content.hidden=!open;
    }
    content.id="mc-detail-"+ctx.item.id;
    toggle.setAttribute("aria-controls",content.id);
    toggle.append(title,icon("m6 9 6 6 6-6"));
    reflect();line.append(toggle,content);
  }else if(variant==="skeleton"){
    const bones=el("span","","mc-bones");
    bones.append(el("i"),el("i"),el("i"));bones.setAttribute("aria-hidden","true");
    line.setAttribute("role","status");named(line,caption+" · "+text);
    line.append(title,bones);
  }else{
    const words=el("div","","mc-indicator-body");
    words.append(title,content);
    if(variant==="spinner"){
      line.setAttribute("role","status");
      line.append(el("span","","mc-spinner"));
    }
    if(variant==="alert"){
      line.setAttribute("role","status");
      line.append(el("span","i","mc-info"));
    }
    if(variant==="avatar"){
      const initials=text.trim().split(/\s+/,2);
      const monogram=initials.length>1?initials.map(word=>Array.from(word)[0]).join(""):Array.from(initials[0]).slice(0,2).join("");
      const avatar=el("span",monogram.toUpperCase(),"mc-avatar");avatar.setAttribute("aria-hidden","true");
      line.append(avatar);
    }
    if(variant==="statistic"&&!c.settings?.format&&value&&/^-?\d{1,15}(\.\d+)?$/.test(value)&&text.startsWith(value)){
      const [whole,fraction]=value.split(".");
      content.textContent=Number(whole).toLocaleString("zh-CN")+(fraction?"."+fraction:"")+text.slice(value.length);
    }
    line.append(words);
  }
  box.append(line);
}

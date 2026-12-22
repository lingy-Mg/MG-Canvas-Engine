import {tr} from "./i18n.ts";
import {fontChoice} from "../platform/text-metrics.ts";
import {standardFill,type Component} from "../features/components.ts";
import {contrastInk,paintWithContrast} from "../platform/theme.ts";
import {calendarDay} from "../core/calendar-date.ts";
import {boardSchedule,scheduleRows} from "../features/task-view.ts";
import {commandKind,controlField,controlLabel,controlSource,enabled,parameterLabel,readField,statusNames} from "../features/interaction-values.ts";
import {choices,lookup} from "../features/interaction-edits.ts";
import {btn,el,input,type Host} from "./interaction-ui.ts";
import type {ComponentActions} from "./component-panel.ts";

import {componentName} from "../features/component-catalog.ts";
import {feedbackLabels} from "../features/component-library.ts";
import {drawInputs} from "./component-inputs.ts";
import {drawChoices} from "./component-choices.ts";
import {drawIndicators} from "./component-indicators.ts";
import {actionIcon,drawSummary,dateShortcuts} from "./component-extras.ts";

export type FaceContext={
  root:HTMLElement;box:HTMLDivElement;title:HTMLSpanElement;item:Component;c:Component["interaction"];
  caption:string;host:Host;value:string;blocked:boolean;
  named:<T extends HTMLElement>(field:T,name?:string)=>T;
  submit:(next?:string,end?:string)=>void;
  bindInput:(entry:HTMLInputElement|HTMLTextAreaElement)=>void;
};

/** Plain live readouts can change on every frame. Keep their DOM, focus and
 * inspector affordances intact. Rich layouts still use their regular renderer. */
export function refreshReadout(root:HTMLElement,item:Component){
  const {id,interaction:c}=item;
  if(c.kind!=="display"||c.target||c.settings?.format||c.command)return false;
  const variant=c.settings?.variant;
  if(variant==="avatar"||variant==="statistic")return false;
  const content=root.querySelector<HTMLElement>(".mc-value,.mc-indicator-text");
  if(!content)return false;
  const label=content.classList.contains("mc-value")&&!c.settings?.hideLabel?item.label:"";
  const text=controlLabel(id,label,c,key=>key===id?item:undefined);
  if(content.textContent!==text)content.textContent=text;
  const line=content.closest<HTMLElement>(".mc-indicator");
  if(line&&line.title!==text)line.title=text;
  return true;
}

export function drawFace(root:HTMLElement,item:Component,host:Host,actions:ComponentActions,edit:()=>void){
  if(item.fontFamily&&item.fontFamily!=="system")root.style.setProperty("--component-font",fontChoice(item.fontFamily).stack);
  else root.style.removeProperty("--component-font");
  const {editor:e}=host,{id}=item,projected=actions.runtime?.projection(id);
  const c=projected?.interaction??item.interaction,{kind,settings:p}=c,read=lookup(e.doc);
  const label=parameterLabel(item.label,c);
  const get=projected?(key:string)=>key===id?projected:read(key):read;
  const source=controlSource(id,c),field=controlField(c),raw=readField(get,source,field),value=raw??"";
  const locked=(key:string)=>e.isLocked(key)||e.isHidden(key)||!get(key);
  const invalid=!!c.target&&(source.lost||locked(source.id)||raw===undefined&&c.command!=="locate"&&c.command!=="script");
  const active=enabled(get,id,c);
  const loading=p?.feedback==="loading";
  const blocked=!!(loading||locked(id)||invalid||p?.readOnly||c.disabled||!active);
  const caption=label.trim()||componentName(c),hideLabel=!!p?.hideLabel||!label.trim();
  const box=el("div","","mc-face"),title=el("span",caption+(p?.required?" *":""),"mc-label");
  title.hidden=hideLabel;
  box.dataset.variant=p?.variant??"default";
  box.dataset.fieldStyle=p?.fieldStyle??box.dataset.variant;
  if(kind==="radio"||kind==="multi")box.dataset.layout=p?.layout??"row";
  root.classList.toggle("mc-gantt",kind==="gantt");
  root.classList.remove("mc-done");
  root.dataset.kind=kind;
  root.dataset.state=invalid?"invalid":c.disabled?"disabled":loading?"loading":blocked?"readonly":"ready";
  root.dataset.size=p?.size??"default";
  root.dataset.feedback=p?.feedback??"";
  box.setAttribute("aria-busy",String(loading));
  root.title=invalid?tr("目标不可用，请检查脚本中的对象"):c.disabled&&!item.interaction.disabled?
    caption+tr(" · 当前条件下不可用"):p?.help||caption;
  root.style.borderRadius=(item.cornerRadius??10)+"px";
  const accent=active&&p?.accent&&/^#[0-9a-f]{6}$/i.test(p.accent)?p.accent:undefined;
  const fill=accent??item.fill;
  const plain=!accent&&standardFill(fill);
  root.classList.toggle("mc-tinted",!plain);
  root.style.setProperty("--mc-fill",plain?"var(--surface)":fill);
  root.style.setProperty("--mc-edge",plain?"var(--line)":accent??item.stroke);
  const stroke=accent??item.stroke;
  const track=kind==="range"||kind==="progress";
  const colored=kind==="gantt"?paintWithContrast(stroke,fill):track?
    "light-dark("+paintWithContrast(stroke,"#ffffff")+","+paintWithContrast(stroke,"#272727")+")":stroke;
  root.style.setProperty("--mc-accent",plain?"var(--brand)":colored);
  if(!plain&&(kind==="button"||kind==="form")){
    root.style.setProperty("--mc-text-accent","light-dark("+paintWithContrast(stroke,"#ffffff")+","+paintWithContrast(stroke,"#272727")+")");
  }else root.style.removeProperty("--mc-text-accent");
  if(!plain&&!track&&box.dataset.fieldStyle!=="line"&&kind!=="button"&&kind!=="form")box.style.colorScheme=contrastInk(fill)==="#000"?"light":"dark";
  root.style.setProperty("--mc-ink",plain?"var(--text)":contrastInk(fill));
  if(field==="progress"&&kind==="range"&&!p?.unit)title.title=tr("百分比");
  const submit=(next?:string,end?:string)=>{
    if(e.doc.objects[id]!==item||blocked||!host.ready())return;
    if(actions.intercept?.(id,next))return;
    const before=e.doc;
    actions.run(id,next,end);
    // A validation failure or a pending confirmation leaves the document unchanged.
    if(next!==undefined&&e.doc===before)drawFace(root,item,host,actions,edit);
  };
  function named<T extends HTMLElement>(field:T,name=caption){
    field.setAttribute("aria-label",name);
    if(p?.required&&field.matches("input,textarea,select,[role=radiogroup]"))field.setAttribute("aria-required","true");
    return field;
  }
  function bindInput(entry:HTMLInputElement|HTMLTextAreaElement){
    const area=entry instanceof HTMLTextAreaElement;
    if(p?.required)entry.required=true;
    const validate=()=>{
      const valid=entry.validity.valid;
      entry.setAttribute("aria-invalid",String(!valid));
      if(!valid)entry.title=entry.validationMessage;
      else entry.removeAttribute("title");
      return valid;
    };
    entry.addEventListener("keydown",ev=>{
      const key=ev as KeyboardEvent;
      if(key.isComposing||key.keyCode===229)return;
      if(key.key==="Escape"){
        entry.value=value;entry.dispatchEvent(new Event("input"));entry.removeAttribute("aria-invalid");
        entry.blur();host.canvas.focus({preventScroll:true});key.stopPropagation();
      }
      if(key.key==="Enter"&&(!area||key.ctrlKey||key.metaKey)){
        key.preventDefault();key.stopPropagation();
        if(!validate()){entry.reportValidity();return;}
        entry.blur();host.canvas.focus({preventScroll:true});
      }
    });
    let pending:number|undefined;
    const cancel=()=>clearTimeout(pending);
    entry.addEventListener("compositionstart",cancel);
    entry.addEventListener("input",ev=>{
      cancel();
      if((ev as InputEvent).isComposing)return;
      if(entry.hasAttribute("aria-invalid"))validate();
      if(p?.liveInput&&!blocked&&!p.confirm)pending=window.setTimeout(()=>{
        if(entry.isConnected&&document.activeElement===entry&&entry.value!==value&&validate())submit(entry.value);
      },320);
    });
    entry.addEventListener("blur",cancel);
    entry.onchange=()=>{cancel();if(validate())submit(entry.value);};
  }
  const context:FaceContext={root,box,title,item,c,caption,host,value,blocked,named,submit,bindInput};
  const formatted=kind==="display"?controlLabel(id,"",c,get):value;
  if(drawInputs(context)||drawIndicators(context,formatted)||drawSummary(context,formatted)){
    // Specialized faces share submission, focus, availability, and the editor below.
  }else if(kind==="button"||kind==="form"||kind==="gantt"){
    const button=btn(label,()=>submit(),"mc-action");
    if(kind==="button"&&commandKind(c)==="toggle"&&c.target)button.setAttribute("aria-pressed",String(value==="true"));
    if(kind==="gantt"){
      button.textContent=tr("打开甘特图");
      const header=el("div","","mc-schedule-head"),rows=el("div","","mc-schedule");
      header.append(title,button);box.append(header,rows);
      const tasks=scheduleRows(get,e.doc.order,c,24,e.hiddenIds);
      const days=tasks.flatMap(t=>t.date?[calendarDay(t.date)!,calendarDay(t.endDate??t.date)!]:[]);
      const first=Math.min(...days),duration=Math.max(...days)-first+1;
      for(const t of tasks){
        const line=el("div","","mc-period"),track=el("div","","mc-track"),part=el("div");
        const pct=Number(readField(get,t.ref,"progress"))||0;
        const name=el("strong",t.name);name.style.paddingLeft=Math.min(24,t.depth*8)+"px";
        const dates=t.date?t.date+(t.endDate?tr(" 至 ")+t.endDate:""):tr("未排期");
        line.append(name,el("span",pct+"%"),track,el("small",dates));
        if(t.date){
          const start=calendarDay(t.date)!,end=calendarDay(t.endDate??t.date)!;
          part.style.marginLeft=(start-first)*100/duration+"%";
          part.style.width=(end-start+1)*100/duration+"%";
          part.style.setProperty("--done",pct+"%");
          track.append(part);
        }
        rows.append(line);
      }
      if(!tasks.length)rows.append(el("span",boardSchedule(c)?tr("暂无任务，打开后可添加"):tr("请检查任务是否可用")));
    }else{
      if(hideLabel){
        named(button);
        button.textContent=kind==="form"?"✎":"▶";
      }
      if(p?.variant==="icon"||p?.variant==="leading"){
        if(p.variant==="icon"||hideLabel){button.textContent="";named(button);}
        button.prepend(actionIcon(p.icon??(kind==="form"?"edit":"add")));
      }
      box.append(button);
    }
  }else if(kind==="checkbox"||kind==="switch"||kind==="task"){
    const toggle=named(input("","checkbox"));
    toggle.checked=value==="true";
    const count=field==="completed"&&readField(get,source,"count");
    toggle.indeterminate=kind==="checkbox"&&!c.target&&value==="mixed"||!!count&&!toggle.checked&&!count.startsWith("0/");
    if(kind==="switch")toggle.setAttribute("role","switch");
    if(kind==="task"&&toggle.checked)root.classList.add("mc-done");
    toggle.onchange=()=>submit(kind==="task"?undefined:String(toggle.checked));
    const hit=el("label","","mc-toggle");
    hit.append(toggle,title);box.append(hit);
  }else if(["select","radio","multi"].includes(kind)){
    const ref=c.aliases?.optionsFrom;
    let options:readonly string[]=[];
    try{
      if(ref&&locked(ref.id))throw new Error(tr("选项来源不可用"));
      options=choices(get,c);
    }catch(err){root.title=(err as Error).message;root.dataset.state="invalid";}
    const optionName=(v:string)=>p?.labels?.[c.options?.indexOf(v)??-1]||(field==="status"?statusNames[v as keyof typeof statusNames]:undefined)||v;
    const clearable=!p?.required&&field!=="status";
    if(!drawChoices(context,options,optionName,clearable)){
      box.append(title);
      if(kind==="select"){
        const list=named(el("select"));
        if(clearable||!options.includes(value)){
          const placeholder=new Option(value&&!options.includes(value)?tr("选项已失效"):value?tr("清空选择"):tr("请选择"),"");
          placeholder.disabled=!clearable;
          list.add(placeholder);
        }
        for(const key of options)list.add(new Option(optionName(key),key));
        list.value=options.includes(value)?value:"";
        list.onchange=()=>submit(list.value);
        box.append(list);
      }else{
        const group=named(el("div","","mc-options"));
        group.setAttribute("role",kind==="radio"?"radiogroup":"group");
        const selected=new Set(value.split("、"));
        for(const key of options){
          const line=el("label"),toggle=input(key,kind==="radio"?"radio":"checkbox");
          if(kind==="radio")toggle.name="mc-radio-"+id;
          toggle.checked=selected.has(key);
          toggle.onchange=()=>submit(kind==="radio"?key:Array.from(group.querySelectorAll<HTMLInputElement>("input:checked"),node=>node.value).join("、"));
          line.append(toggle,el("span",optionName(key)));group.append(line);
        }
        box.append(group);
      }
    }
  }else if(kind==="display"){
    box.append(named(el("span",controlLabel(id,hideLabel?"":label,c,get),"mc-value")));
  }else if(kind==="progress"){
    const meter=named(el("progress"));meter.max=100;meter.value=Number(value)||0;
    const percent=Math.round(meter.value)+"%",amount=el("span","","mc-amount");
    amount.append(el("span",percent));
    box.append(title,meter);
    if(p?.variant==="ring"){
      amount.style.setProperty("--mc-ratio",percent);
    }
    box.append(amount);
  }else if(kind==="dates"){
    const [start,last]=value.split("/");
    const a=named(input(start,"date"),caption+tr("开始")),b=named(input(c.target?readField(get,source,"endDate")??"":last??"","date"),caption+tr("结束"));
    a.max=b.value;b.min=a.value;
    a.onchange=b.onchange=()=>submit(a.value,b.value);
    const fields=el("div","","mc-date-pair");
    fields.append(a,el("span","–"),b);box.append(title,fields);
  }else{
    const area=kind==="textarea",type=kind==="range"||kind==="number"||kind==="date"?kind:"text";
    const entry=named(area?el("textarea"):input(value,type));
    entry.value=value;entry.placeholder=p?.help||tr("请输入");
    box.append(title,entry);
    if(entry instanceof HTMLInputElement&&(type==="number"||type==="range")){
      if(c.min!==undefined)entry.min=String(c.min);
      if(c.max!==undefined)entry.max=String(c.max);
      if(c.step!==undefined)entry.step=String(c.step);
      if(type==="range"){
        const unit=p?.unit??(field==="progress"?"%":"");
        const output=el("output",entry.value+unit);
        entry.oninput=()=>output.textContent=entry.value+unit;
        if(p?.variant!=="compact")box.append(output);
      }else if(p?.variant==="stepper"){
        const step=(direction:number)=>{
          const before=entry.value;
          entry.stepUp(direction);
          if(entry.value!==before)submit(entry.value);
        };
        const less=named(btn("−",()=>step(-1),"mc-step"),tr("减少")+caption);
        const more=named(btn("+",()=>step(1),"mc-step"),tr("增加")+caption);
        // Keep an uncommitted edit alive until the click has stepped it.
        less.onmousedown=more.onmousedown=event=>event.preventDefault();
        entry.before(less);entry.after(more);
      }
    }
    if(type!=="range"&&p?.unit)box.append(el("span",p.unit));
    bindInput(entry);
  }
  if(p?.variant==="today"||p?.variant==="periods")dateShortcuts(context);
  const clickable=(kind==="progress"||kind==="display"&&p?.variant!=="collapse")&&c.command==="script";
  if(clickable){
    box.setAttribute("role","button");
    box.setAttribute("aria-label",kind==="progress"?caption+" "+box.querySelector(".mc-amount")?.textContent:box.textContent||caption);
    box.setAttribute("aria-disabled",String(blocked));
    if(!blocked){
      box.tabIndex=0;
      box.onclick=()=>submit();
      box.setAttribute("aria-keyshortcuts","F2");
    }
  }
  for(const child of box.querySelectorAll<HTMLInputElement>("input,select,textarea,button")){
    if(p?.feedback==="error"&&child.matches("input,select,textarea"))child.setAttribute("aria-invalid","true");
    if(p?.readOnly&&!loading&&!c.disabled&&!invalid&&active&&!locked(id)&&child.matches("input:not([type=checkbox],[type=radio],[type=range],[type=color]),textarea")){
      child.readOnly=true;
    }else child.disabled||=blocked||root.dataset.state==="invalid";
  }
  if(blocked&&!locked(id))box.onclick=event=>{if(!(event.target as Element).closest("[readonly]"))edit();};
  const grip=el("span","","mc-grip");grip.title=tr("拖动移动，单击编辑");
  const gear=btn("",edit,"mc-edit");
  const icon=document.createElementNS("http://www.w3.org/2000/svg","svg");
  icon.setAttribute("viewBox","0 0 24 24");
  const path=document.createElementNS(icon.namespaceURI,"path");
  path.setAttribute("d","M4 16L17 3l4 4L8 20l-5 1z M14 6l4 4");icon.append(path);gear.append(icon);
  gear.title=tr("编辑组件 (F2)");gear.setAttribute("aria-label",tr("编辑")+caption);
  gear.hidden=locked(id)||!e.programmingEnabled;
  gear.tabIndex=box.tabIndex===0||box.querySelector("input:enabled,button:enabled,select:enabled,textarea:enabled")?-1:0;
  if(!gear.hidden)for(const field of box.querySelectorAll("input,select,textarea,button"))field.setAttribute("aria-keyshortcuts","F2");
  box.onkeydown=event=>{
    if(clickable&&!blocked&&!event.isComposing&&(event.key==="Enter"||event.key===" ")){
      event.preventDefault();event.stopPropagation();if(!event.repeat)submit();return;
    }
    if(event.key==="F2"&&!event.isComposing&&!gear.hidden){event.preventDefault();event.stopPropagation();edit();}
  };
  const focusable='button,input,select,textarea,.mc-face[tabindex="0"]';
  const focused=root.contains(document.activeElement)?Array.from(root.querySelectorAll(focusable)).indexOf(document.activeElement!):-1;
  const activeField=document.activeElement;
  const cursor=p?.liveInput&&focused>=0&&(activeField instanceof HTMLInputElement||activeField instanceof HTMLTextAreaElement)?
    [activeField.selectionStart,activeField.selectionEnd,activeField.selectionDirection] as const:undefined;
  root.replaceChildren(grip,box,gear);
  if(p?.feedback){
    const message=el("span",p.feedbackText||feedbackLabels[p.feedback],"mc-feedback");
    message.id="mc-feedback-"+id;
    message.setAttribute("role","status");
    for(const field of box.querySelectorAll("input,textarea,select,button"))field.setAttribute("aria-describedby",message.id);
    root.append(message);
  }
  const replacement=focused>=0?root.querySelectorAll<HTMLElement>(focusable)[focused]:undefined;
  replacement?.focus({preventScroll:true});
  if(cursor&&cursor[0]!==null&&cursor[1]!==null&&(replacement instanceof HTMLInputElement||replacement instanceof HTMLTextAreaElement))
    replacement.setSelectionRange(cursor[0],cursor[1],cursor[2]??undefined);
}

import type {Component} from "../features/components.ts";
import {commandKind,controlField,controlLabel,controlSource,enabled,readField,statusNames} from "../features/interaction-values.ts";
import {choices,lookup} from "../features/interaction-edits.ts";
import {btn,el,input,type Host} from "./interaction-ui.ts";
import type {ComponentActions} from "./component-panel.ts";

export function drawFace(root:HTMLElement,item:Component,host:Host,actions:ComponentActions,edit:()=>void){
  const {editor:e}=host,{id,label,interaction:c}=item,{kind,settings:p}=c,get=lookup(e.doc);
  const source=controlSource(id,c),field=controlField(c),raw=readField(get,source,field),value=raw??"";
  const locked=(key:string)=>e.isLocked(key)||e.isHidden(key)||!get(key);
  const invalid=!!c.target&&(source.lost||locked(source.id)||raw===undefined&&c.command!=="locate"&&c.command!=="script");
  const blocked=!!(locked(id)||invalid||p?.readOnly||c.disabled||!enabled(get,id,c));
  const box=el("div","","mc-face"),title=el("span",label+(p?.required?" *":""),"mc-label");
  root.classList.toggle("mc-gantt",kind==="gantt");
  root.dataset.kind=kind;
  root.dataset.state=invalid?"invalid":c.disabled?"disabled":blocked?"readonly":"ready";
  root.title=invalid?"目标不可用，选择组件重新绑定":p?.help??label;
  root.style.borderRadius=item.cornerRadius+"px";
  const plain=item.fill.toLowerCase()==="#ffffff"||item.fill.toLowerCase()==="#dee9fd"||item.fill.toLowerCase()==="#f6f9fe";
  root.style.setProperty("--mc-fill",plain?"var(--surface)":item.fill);
  root.style.setProperty("--mc-edge",plain?"var(--line)":item.stroke);
  root.style.setProperty("--mc-accent",plain||item.stroke==="#FF6000"?"var(--brand)":item.stroke);
  root.style.setProperty("--mc-ink",plain?"var(--text)":item.fill.toLowerCase()==="#292723"?"#ffffff":"#292723");
  if(field==="progress"&&kind==="range"&&!p?.unit)title.title="百分比";
  const submit=(next?:string,end?:string)=>{
    if(e.doc.objects[id]!==item||blocked||!host.ready())return;
    const before=e.doc;
    actions.run(id,next,end);
    // A validation failure or a pending confirmation leaves the document unchanged.
    if(next!==undefined&&e.doc===before)drawFace(root,item,host,actions,edit);
  };
  function named<T extends HTMLElement>(field:T,name=label){
    field.setAttribute("aria-label",name);return field;
  }
  if(kind==="button"||kind==="form"||kind==="gantt"){
    const button=btn(label,()=>submit(),"mc-action");
    if(kind==="button"&&commandKind(c)==="toggle")button.setAttribute("aria-pressed",String(value==="true"));
    if(kind==="gantt"){
      button.textContent="打开甘特图";
    }
    box.append(button);
  }else if(kind==="checkbox"||kind==="switch"||kind==="task"){
    const toggle=named(input("","checkbox"));
    toggle.checked=value==="true";
    const count=field==="completed"&&readField(get,source,"count");
    toggle.indeterminate=!!count&&!toggle.checked&&!count.startsWith("0/");
    if(kind==="switch")toggle.setAttribute("role","switch");
    toggle.onchange=()=>submit(kind==="task"?undefined:String(toggle.checked));
    const hit=el("label","","mc-toggle");
    hit.append(toggle,title);box.append(hit);
  }else if(["select","radio","multi"].includes(kind)){
    const ref=c.aliases?.optionsFrom;
    let options:readonly string[]=[];
    try{
      if(ref&&locked(ref.id))throw new Error("选项来源不可用");
      options=choices(get,c);
    }catch(err){root.title=(err as Error).message;root.dataset.state="invalid";}
    const caption=(v:string)=>p?.labels?.[c.options?.indexOf(v)??-1]||(field==="status"?statusNames[v as keyof typeof statusNames]:undefined)||v;
    box.append(title);
    if(kind==="select"){
      const list=named(el("select"));
      if(!p?.required||!options.includes(value))list.add(new Option(value&&!options.includes(value)?"选项已失效":"请选择",""));
      for(const key of options)list.add(new Option(caption(key),key));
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
        line.append(toggle,el("span",caption(key)));group.append(line);
      }
      box.append(group);
    }
  }else if(kind==="display"){
    box.append(el("span",controlLabel(id,label,c,get),"mc-value"));
  }else if(kind==="progress"){
    const meter=named(el("progress"));meter.max=100;meter.value=Number(value)||0;
    box.append(title,meter,el("span",Math.round(meter.value)+"%"));
  }else if(kind==="dates"){
    const [start,last]=value.split("/");
    const a=named(input(start,"date"),label+"开始"),b=named(input(c.target?readField(get,source,"endDate")??"":last??"","date"),label+"结束");
    a.onchange=b.onchange=()=>submit(a.value,b.value);
    box.append(title,a,el("span","–"),b);
  }else{
    const area=kind==="textarea",type=kind==="range"||kind==="number"||kind==="date"?kind:"text";
    const entry=named(area?el("textarea"):input(value,type));
    entry.value=value;entry.placeholder=p?.help||"请输入";
    box.append(title,entry);
    if(entry instanceof HTMLInputElement&&(type==="number"||type==="range")){
      if(c.min!==undefined)entry.min=String(c.min);
      if(c.max!==undefined)entry.max=String(c.max);
      if(c.step!==undefined)entry.step=String(c.step);
      if(type==="range"){
        const unit=p?.unit??(field==="progress"?"%":"");
        const output=el("output",entry.value+unit);
        entry.oninput=()=>output.textContent=entry.value+unit;
        box.append(output);
      }
    }
    if(type!=="range"&&p?.unit)box.append(el("span",p.unit));
    entry.addEventListener("keydown",ev=>{
      const event=ev as KeyboardEvent;
      if(event.isComposing||event.keyCode===229)return;
      if(event.key==="Escape"){entry.value=value;entry.blur();event.stopPropagation();}
      if(event.key==="Enter"&&(!area||event.ctrlKey||event.metaKey)){event.preventDefault();entry.blur();}
    });
    entry.onchange=()=>submit(entry.value);
  }
  for(const child of box.querySelectorAll<HTMLInputElement>("input,select,textarea,button")){
    child.disabled=blocked||root.dataset.state==="invalid";
  }
  if(blocked&&!locked(id))box.onclick=edit;
  const grip=el("span","","mc-grip");grip.title="拖动移动，单击编辑";
  const gear=btn("",edit,"mc-edit");
  const icon=document.createElementNS("http://www.w3.org/2000/svg","svg");
  icon.setAttribute("viewBox","0 0 24 24");
  const path=document.createElementNS(icon.namespaceURI,"path");
  path.setAttribute("d","M4 16L17 3l4 4L8 20l-5 1z M14 6l4 4");icon.append(path);gear.append(icon);
  gear.title="编辑组件";gear.setAttribute("aria-label","编辑"+label);
  gear.hidden=locked(id);
  const focused=root.contains(document.activeElement)?Array.from(root.querySelectorAll("button,input,select,textarea")).indexOf(document.activeElement!):-1;
  root.replaceChildren(grip,box,gear);
  if(focused>=0)root.querySelectorAll<HTMLElement>("button,input,select,textarea")[focused]?.focus({preventScroll:true});
}

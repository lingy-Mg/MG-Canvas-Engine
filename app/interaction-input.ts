import {tr} from "./i18n.ts";
import {componentName} from "../features/component-catalog.ts";
import {isComponent} from "../features/components.ts";
import type {Interaction} from "../core/interactions.ts";
import {controlField,enabled,controlSource,readField,statusNames} from "../features/interaction-values.ts";
import {controlWrites,lookup,choices,transactionFor,validateValue} from "../features/interaction-edits.ts";
import type {Write} from "../features/interaction-edits.ts";
import {btn,choose,dialog,el,input,labelled,names,row} from "./interaction-ui.ts";
import type {Host} from "./interaction-ui.ts";

/** Form drafts live only in the dialog. Build every write before applying any of them. */
export function editInputs(host:Host,id:string,c:Interaction,submit:(writes:Write[],done:()=>void)=>void){
  const e=host.editor,doc=e.doc,get=lookup(doc),form=c.kind==="form";
  const title=(key:string)=>readField(get,{id:key},"text")||componentName(doc.objects[key].interaction!);
  const ids=form?doc.order.filter(key=>{
    const a=doc.objects[key].interaction;
    return isComponent(doc.objects[key])&&a&&a.settings?.group===c.settings?.group&&!!a.settings?.group&&!a.disabled&&!a.settings.readOnly&&a.settings.feedback!=="loading"&&
      !["form","display","progress","task","gantt","button","hotspot"].includes(a.kind);
  }).sort((a,b)=>(get(a)?.interaction?.settings?.order??Infinity)-(get(b)?.interaction?.settings?.order??Infinity)):[id];
  if(!ids.length||ids.length>128)throw new Error(tr("请为表单指定同组的 1 至 128 个输入控件"));
  if(ids.some(key=>e.isHidden(key)||e.isLocked(key)))throw new Error(tr("表单含隐藏或锁定的控件"));
  const dynamic=new Map<string,string[]>();
  for(const key of ids){
    const a=get(key)!.interaction!,ref=a.aliases?.optionsFrom;
    if(a.version!==2||!ref||!["radio","select","multi"].includes(a.kind))continue;
    if(e.isHidden(ref.id)||e.isLocked(ref.id))throw new Error(tr("选项来源已隐藏或锁定"));
    dynamic.set(key,choices(get,a));
  }
  const d=dialog(host,title(id),form?"mc-form":"mi-small");
  type InputReader=()=>Write[];
  const readers:InputReader[]=[];
  const values=new Map<string,()=>string>(),refreshers=new Map<string,(()=>void)[]>();
  function refresh(key?:string){
    if(key){for(const fn of refreshers.get(key)??[])fn();return;}
    for(const group of refreshers.values())for(const fn of group)fn();
  }
  function render(reset=false){
    values.clear();refreshers.clear();
    readers.length=0;d.body.replaceChildren();d.message.textContent="";
    for(const key of ids){
      const a=get(key)!.interaction!,field=controlField(a),ref=controlSource(key,a),p=a.settings;
      const value=reset?p?.defaultValue??"":readField(get,ref,field)??"";
      const label=(form?title(key):names[field])+(p?.unit?" · "+p.unit:"")+(p?.required?" *":"");
      const block=el("div","","mi-block");
      block.dataset.kind=a.kind;
      block.dataset.variant=p?.variant??"default";
      if(a.kind==="radio"||a.kind==="multi")block.dataset.layout=p?.layout??"row";
      const gate=()=>form&&a.aliases?.gate&&!a.aliases.gate.lost&&!a.aliases.gate.topicId&&a.aliases.gate.row===undefined?
        values.get(a.aliases.gate.id)?.():undefined;
      const allowed=()=>gate()!==undefined&&p?.when?gate()===p.when:enabled(get,key,a);
      function onGate(fn:()=>void){
        const id=a.aliases?.gate?.id??"";
        let listeners=refreshers.get(id);
        if(!listeners)refreshers.set(id,listeners=[]);
        listeners.push(fn);
      }
      let touched=reset;
      block.addEventListener("input",event=>{
        if(event.target instanceof HTMLInputElement&&event.target.type==="search")return;
        touched=true;refresh(key);
      });
      if(form&&p?.when)onGate(()=>{block.hidden=!allowed();});
      if(p?.help)block.append(el("p",p.help));
      function choiceInput(){
        const list=dynamic.get(key)??a.options??[];
        const entries=list.map((k,i)=>[k,p?.labels?.[i]||(field==="status"?statusNames[k as keyof typeof statusNames]:undefined)||k]);
        const search=input("","search",tr("查找选项"));
        if(list.length>6)block.append(search);
        if(a.kind==="select"){
          const select=choose(Object.fromEntries(entries),value);
          if(!p?.required&&field!=="status")select.add(new Option(tr("清空"),""),0);
          if(!list.includes(value)&&value)select.add(new Option("⚠ "+value,value),0);
          select.value=value;
          const filter=()=>{
            const available=new Set(choices(get,a,gate()));
            for(const option of select.options){
              const invalid=!!option.value&&!available.has(option.value);
              option.disabled=invalid;
              option.hidden=invalid||!option.text.includes(search.value);
            }
          };
          search.oninput=filter;onGate(filter);
          block.append(labelled(label,select));return ()=>select.value;
        }else{
          const heading=row(el("strong",label)),options=row();
          heading.classList.add("mc-choice-head");options.classList.add("mc-choices");
          options.setAttribute("role",a.kind==="radio"?"radiogroup":"group");
          options.setAttribute("aria-label",label);
          block.append(heading,options);
          const checks=entries.map(([v,text])=>{
            const check=input(v,a.kind==="radio"?"radio":"checkbox");check.name="choice-"+key;
            check.checked=a.kind==="radio"?value===v:value.split("、").includes(v);
            const box=el("label");box.append(check,el("span",text));options.append(box);
            return {check,box,text};
          });
          const filter=()=>{
            const available=new Set(choices(get,a,gate()));
            for(const {check,box,text} of checks){
              check.disabled=!available.has(check.value);
              box.hidden=check.disabled||!text.includes(search.value);
            }
          };
          search.oninput=filter;onGate(filter);
          if(a.kind==="multi")heading.append(btn(tr("全选"),()=>{
            for(const {check,box} of checks)if(!box.hidden&&!check.disabled)check.checked=true;
            touched=true;refresh(key);
          }));
          if(!p?.required||a.kind==="multi")heading.append(btn(tr("清空"),()=>{checks.forEach(x=>x.check.checked=false);touched=true;refresh(key);}));
          return ()=>checks.filter(x=>x.check.checked).map(x=>x.check.value).join("、");
        }
      }
      function plainInput(){
        const variant=p?.variant??"";
        const type=a.kind==="text"&&["search","tel","url","email","time","week","month","datetime"].includes(variant)?
          variant==="datetime"?"datetime-local":variant:a.kind==="variable"?"text":a.kind;
        const edit=a.kind==="textarea"?el("textarea"):input("",type);
        if(variant==="otp"){edit.inputMode="numeric";edit.placeholder=tr("仅填写演示数字");}
        if(edit instanceof HTMLInputElement&&(a.kind==="number"||a.kind==="range")){
          edit.min=String(a.min??0);edit.max=String(a.max??100);edit.step=String(a.step??1);
        }
        edit.value=value;
        const line=labelled(label,edit);block.append(line);
        if(a.kind==="range"){
          const out=el("span",edit.value);line.append(out);edit.oninput=()=>out.textContent=edit.value;
        }
        return ()=>edit.value;
      }
      function createInput(){
        let read:()=>string,last:(()=>string)|undefined;
        if(a.kind==="dates"){
          const [first,lastDate]=value.split("/");
          const start=input(first,"date"),end=input(reset?"":a.target?readField(get,ref,"endDate"):lastDate,"date");
          block.append(row(labelled(label+tr(" · 开始日"),start),labelled(tr("结束日"),end)),btn(tr("设为里程碑"),()=>{end.value="";touched=true;refresh(key);}));
          read=()=>start.value;last=()=>end.value;
        }else if(a.kind==="checkbox"||a.kind==="switch"){
          const check=input("","checkbox");check.checked=value==="true";
          if(!reset&&a.kind==="checkbox"&&!a.target&&value==="mixed")check.indeterminate=true;
          if(!reset&&field==="completed"&&!check.checked){const count=readField(get,ref,"count");check.indeterminate=!!count&&!count.startsWith("0/");}
          if(a.kind==="switch")check.setAttribute("role","switch");
          block.append(labelled(label,check));
          read=()=>String(check.checked);
        }else if(["radio","select","multi"].includes(a.kind))read=choiceInput();
        else read=plainInput();
        return {read,last};
      }
      const {read,last}=createInput();
      values.set(key,read);
      d.body.append(block);
      readers.push(()=>{
        if(form&&!allowed())return [];
        try{
          const v=read();
          if(form&&!touched){
            if(a.kind==="dates"){
              if(p?.required&&!v)throw new Error(tr("请选择有效的起止日"));
            }else validateValue(a,v,choices(get,a,gate()),true);
            return [];
          }
          return controlWrites(get,key,v,last?.(),gate());
        }catch(error){
          block.querySelector<HTMLElement>("input,select,textarea")?.focus();
          throw new Error(label+" · "+(error as Error).message);
        }
      });
    }
    refresh();
    d.body.querySelector<HTMLElement>(".mi-block:not([hidden]) :is(input,select,textarea)")?.focus();
  }
  const accept=()=>{
    try{
      if(e.doc!==doc||ids.some(key=>e.isLocked(key)||e.isHidden(key)))throw new Error(tr("画板或权限已更新，请重新输入"));
      const writes=readers.flatMap(read=>read());
      if(form)writes.push(...controlWrites(get,id));
      transactionFor(get,writes);
      submit(writes,d.close);
    }catch(error){d.error(error);}
  };
  d.body.onkeydown=event=>{
    if(event.key==="Enter"&&!event.isComposing&&!event.repeat&&event.target instanceof HTMLInputElement){event.preventDefault();accept();}
  };
  render();
  if(form)d.foot.append(btn(tr("重置草稿"),()=>render(true),"mc-reset"));
  d.foot.append(btn(tr("取消"),d.close),btn(form?tr("提交表单"):tr("确定"),accept,"primary"));
}

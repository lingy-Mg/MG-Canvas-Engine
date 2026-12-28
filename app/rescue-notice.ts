import type {RescueIssue} from "../core/document-rescue.ts";
import {optionLabel,subscribeLanguage,tr} from "./i18n.ts";

const pageSize=24;
let nextId=0;

/** The notice belongs to one open board. Never change canvas focus on mount. */
export function showRescueNotice(parent:HTMLElement,issues:readonly RescueIssue[],locate:(id:string)=>boolean):()=>void{
  if(!issues.length)return ()=>{};
  const doc=parent.ownerDocument;
  const lifetime=new AbortController(),{signal}=lifetime;
  function element<K extends keyof HTMLElementTagNameMap>(container:HTMLElement,tag:K,text?:string){
    const node=doc.createElement(tag);
    if(text!==undefined)node.textContent=text;
    container.append(node);
    return node;
  }
  function button(container:HTMLElement,action:()=>void){
    const control=element(container,"button");
    control.type="button";
    control.onclick=action;
    return control;
  }
  const notice=element(parent,"div");
  notice.className="rescue-notice";
  const toggle=button(notice,()=>{
    if(!panel.hidden){close(true);return;}
    renderPage();
    toggle.setAttribute("aria-expanded","true");
    panel.hidden=false;
    notice.toggleAttribute("data-open",true);
    dismiss.focus({preventScroll:true});
  });
  const label=element(toggle,"span");
  const panel=element(notice,"section");
  panel.id="rescue-details-"+(++nextId);
  panel.hidden=true;
  panel.setAttribute("role","dialog");
  toggle.setAttribute("aria-controls",panel.id);
  toggle.setAttribute("aria-haspopup","dialog");
  toggle.setAttribute("aria-expanded","false");
  const header=element(panel,"header"),heading=element(header,"h2");
  heading.id=panel.id+"-heading";
  panel.setAttribute("aria-labelledby",heading.id);
  const dismiss=button(header,()=>close(true));
  const reminder=element(panel,"p");
  const rows=element(panel,"ol");
  rows.tabIndex=0;
  const pager=element(panel,"footer");
  pager.hidden=issues.length<=pageSize;
  const previous=button(pager,()=>move(-1)),count=element(pager,"output"),next=button(pager,()=>move(1));
  let first=0;
  function close(restoreFocus=false){
    if(panel.hidden)return;
    panel.hidden=true;
    toggle.setAttribute("aria-expanded","false");
    notice.removeAttribute("data-open");
    if(restoreFocus)toggle.focus({preventScroll:true});
  }
  function move(step:number){
    first+=step*pageSize;
    renderPage();
    if(previous.disabled||next.disabled)rows.focus({preventScroll:true});
  }
  function renderPage(){
    // A broken reference can affect thousands of objects. Bound the live DOM.
    const end=Math.min(first+pageSize,issues.length);
    rows.replaceChildren();
    rows.start=first+1;
    for(let index=first;index<end;index++){
      const {path,reason,objectId,placeholder}=issues[index];
      const row=element(rows,"li"),field=element(row,"code",path);
      field.id=panel.id+"-field-"+index;
      const detail=element(row,"div");
      if(placeholder)element(detail,"strong",tr("占位对象"));
      element(detail,"span",optionLabel(reason));
      if(objectId!==undefined){
        const jump=button(detail,()=>{
          if(signal.aborted)return;
          if(locate(objectId))close();
          else failure.textContent=tr("当前无法定位此对象。");
        });
        jump.textContent=tr("定位元素");
        jump.setAttribute("aria-describedby",field.id);
        const failure=element(row,"small");
        failure.setAttribute("role","status");
      }
    }
    rows.scrollTop=panel.scrollTop=0;
    previous.disabled=first===0;
    next.disabled=end===issues.length;
    count.textContent=(first+1)+"–"+end+" / "+issues.length;
  }
  function translate(){
    const global=issues.find(item=>!item.objectId);
    const summary=tr("恢复副本 · {n} 处异常").replace("{n}",String(issues.length));
    label.textContent=global?summary+" · "+optionLabel(global.reason).slice(0,120):summary;
    heading.textContent=tr("恢复详情");
    toggle.title=global?global.path+" · "+optionLabel(global.reason):heading.textContent;
    dismiss.textContent=tr("关闭");
    reminder.textContent=tr("请保留原文件。检查标记的内容后，将恢复副本另存到新位置。");
    previous.textContent=tr("上一页");
    next.textContent=tr("下一页");
    if(!panel.hidden)renderPage();
  }
  translate();
  const unsubscribe=subscribeLanguage(translate);
  notice.addEventListener("keydown",event=>{
    if(panel.hidden||event.key!=="Escape"||event.isComposing)return;
    event.preventDefault();event.stopPropagation();close(true);
  },{signal});
  const outside=(event:Event)=>{
    if(!panel.hidden&&!event.composedPath().includes(notice))close();
  };
  doc.addEventListener("pointerdown",outside,{signal,capture:true});
  doc.addEventListener("focusin",outside,{signal,capture:true});
  doc.defaultView?.addEventListener("blur",()=>close(),{signal});
  return ()=>{lifetime.abort();unsubscribe();notice.remove();};
}

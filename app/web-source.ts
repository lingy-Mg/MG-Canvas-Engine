import type {EditorSession} from "../session/editor.ts";
import {tr} from "./i18n.ts";

export type HtmlSource={
  name:string;
  existing:boolean;
  read:()=>string|Promise<string>;
  apply:(text:string)=>void;
};

export async function openWebSource(host:HTMLElement,editor:EditorSession,signal:AbortSignal,source:HtmlSource){
  const generation=editor.generation;
  const dialog=document.createElement("dialog"),header=document.createElement("header");
  const title=document.createElement("strong"),file=document.createElement("span");
  const cancel=document.createElement("button"),apply=document.createElement("button");
  const status=document.createElement("output"),body=document.createElement("div");
  dialog.className="web-source";
  title.textContent=tr("HTML 源码");dialog.setAttribute("aria-label",title.textContent);
  file.textContent=file.title=source.name;
  cancel.type=apply.type="button";
  cancel.className="button";cancel.textContent=tr("取消");
  apply.className="button primary";apply.textContent=tr("应用到画布");apply.disabled=true;
  apply.title=apply.textContent+" · Ctrl+Enter";
  status.textContent=tr("正在加载源码…");
  header.append(title,file,cancel,apply);dialog.append(header,status,body);
  let field:ReturnType<typeof import("./atomic-markdown.ts").mountPlainText>|undefined;
  const close=()=>dialog.close();
  // The property panel may be rebuilt during editing, e.g. when the keyboard
  // changes the viewport. Only a new board or workspace teardown ends the draft.
  const stop=editor.listen(()=>{if(editor.generation!==generation)close();});
  signal.addEventListener("abort",close,{once:true});
  dialog.onclose=()=>{
    stop();signal.removeEventListener("abort",close);
    field?.destroy();dialog.remove();
  };
  function cancelEdit(){
    if(!field?.changed()||window.confirm(tr("放弃对 HTML 源码的修改？")))close();
    else field.focus();
  }
  dialog.oncancel=event=>{event.preventDefault();cancelEdit();};
  cancel.onclick=cancelEdit;
  apply.onclick=()=>{
    if(!field||!dialog.open)return;
    try{
      // Viewing an existing file must not normalize line endings or reload the page.
      if(!source.existing||field.changed()){
        const text=field.value();
        if(!text.trim())throw new Error(tr("请填写 HTML 代码。"));
        source.apply(text);
      }
      close();
    }catch(error){
      status.textContent=error instanceof Error?error.message:String(error);
      field.focus();
    }
  };
  dialog.onkeydown=event=>{
    event.stopPropagation();
    if(event.isComposing||event.keyCode===229){
      if(event.key==="Escape")event.preventDefault();
      return;
    }
    if((event.ctrlKey||event.metaKey)&&!event.altKey&&!event.shiftKey&&
      (event.key==="Enter"||event.key.toLowerCase()==="s")){
      event.preventDefault();
      if(!event.repeat)apply.click();
    }
  };
  host.append(dialog);dialog.showModal();
  try{
    const {mountPlainText}=await import("./atomic-markdown.ts");
    if(!dialog.open)return;
    const text=await source.read();
    if(!dialog.open)return;
    field=mountPlainText(body,text,title.textContent);
    status.textContent="";apply.disabled=false;field.focus();
  }catch{
    if(dialog.open)status.textContent=tr("无法打开源码，请关闭后重试。");
  }
}

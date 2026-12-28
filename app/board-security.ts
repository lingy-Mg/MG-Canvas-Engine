import {tr} from "./i18n.ts";

type Action="new"|"copy"|"change"|"lock"|"plain";
type Mode="create"|"copy"|"change"|"unlock"|"plain";
export type Credentials={password:string;oldPassword?:string};

export function passwordProblem(value:string,confirmation:string){
  const normalized=value.normalize("NFC");
  if(!normalized.trim()||Array.from(normalized).length<15)return tr("密码至少需要 15 个字符，不能全为空格。");
  if(new TextEncoder().encode(value).length>4096)return tr("密码最多 4096 字节。");
  if(normalized!==confirmation.normalize("NFC"))return tr("密码不一致。");
}

function node<K extends keyof HTMLElementTagNameMap>(name:K,text?:string){
  const el=document.createElement(name);
  if(text!==undefined)el.textContent=text;
  return el;
}
function dialogShell(title:string,subtitle:string,signal:AbortSignal){
  const dialog=node("dialog");
  dialog.className="board-security";
  dialog.setAttribute("aria-label",title);
  dialog.append(node("h2",title),node("p",subtitle));
  // Keep password fields out of editor controls, settings, history and tool queries.
  const close=()=>dialog.close();
  signal.addEventListener("abort",close,{once:true});
  dialog.addEventListener("close",()=>{
    for(const field of dialog.querySelectorAll("input"))field.value="";
    signal.removeEventListener("abort",close);
    dialog.remove();
  },{once:true});
  // Opening or changing a protected file makes the entire workspace inert.
  // Keep this modal outside that subtree, including during recovery and close.
  document.body.append(dialog);
  return dialog;
}
function button(label:string,action:()=>void,primary=false){
  const el=node("button",label);
  el.type="button";el.className=primary?"button primary":"button";
  el.addEventListener("click",action);
  return el;
}

export function securityMenu(encrypted:boolean,signal:AbortSignal){
  return new Promise<Action|undefined>(resolve=>{
    if(signal.aborted)return resolve(undefined);
    const dialog=dialogShell(tr("画板安全"),encrypted?
      tr("加密画板不会显示系统缩略图。锁定会保存并关闭窗口，再次打开需要密码。"):
      tr("可另存一份需要密码才能打开的画板，或在新窗口中创建加密画板。"),signal);
    const action=(id:Action,label:string,primary=false)=>dialog.append(button(label,()=>dialog.close(id),primary));
    if(encrypted){
      action("lock",tr("锁定并关闭"),true);
      action("change",tr("修改密码"));
      action("plain",tr("导出未加密工程"));
    }else action("new",tr("新建加密画板"),true);
    action("copy",tr("另存为加密副本"));
    dialog.append(button(tr("取消"),()=>dialog.close()));
    dialog.addEventListener("close",()=>resolve(dialog.returnValue as Action||undefined),{once:true});
    dialog.showModal();
  });
}

function securityError(reason:unknown){
  const message=reason instanceof Error?reason.message:String(reason);
  switch(message){
    case "无法解锁，请检查密码或文件是否完整。":return tr("无法解锁，请检查密码或文件是否完整。");
    case "请先处理恢复文件，再保存加密画板。":return tr("请先处理恢复文件，再保存加密画板。");
    case "请为加密副本选择新的文件名。":return tr("请为加密副本选择新的文件名。");
    case "请为导出文件选择新的文件名。":return tr("请为导出文件选择新的文件名。");
    case "请先停止共享，再加密画板。":return tr("请先停止共享，再加密画板。");
    case "请先停止共享，再打开加密画板。":return tr("请先停止共享，再打开加密画板。");
    case "工程或恢复文件已在外部修改，请另存为新文件。":return tr("工程或恢复文件已在外部修改，请另存为新文件。");
    case "当前工程已切换，请重试。":return tr("当前工程已切换，请重试。");
    case "无法获取安全随机数，已停止保存。":return tr("无法获取安全随机数，已停止保存。");
    case "密码过长，最多 4096 字节。":return tr("密码过长，最多 4096 字节。");
    case "内存不足，无法安全处理画板密码。":return tr("内存不足，无法安全处理画板密码。");
    default:return message;
  }
}

export function requestPassword<T>(mode:Mode,name:string,signal:AbortSignal,run:(input:Credentials)=>Promise<T>){
  return new Promise<T|undefined>(resolve=>{
    if(signal.aborted)return resolve(undefined);
    const creating=mode==="create"||mode==="copy"||mode==="change";
    const title={create:tr("新建加密画板"),copy:tr("另存为加密副本"),unlock:tr("解锁画板"),change:tr("修改密码"),plain:tr("导出未加密工程")}[mode];
    const dialog=dialogShell(title,name,signal);
    let busy=false,result:T|undefined;
    const message={create:tr("先设密码再开始编辑。画板、附件和恢复草稿将一起加密。"),
      copy:tr("原文件和之前的恢复记录仍可能是明文。请使用新的文件名。"),
      change:tr("旧备份仍需旧密码打开。"),plain:tr("此副本包含全部内容和附件，任何拿到文件的人都能打开。"),unlock:""}[mode];
    if(message)dialog.append(node("p",message));
    const form=node("form"),fields:HTMLInputElement[]=[];
    form.autocomplete="off";
    function field(text:string){
      const label=node("label",text),input=node("input");
      input.type="password";input.autocomplete="off";input.spellcheck=false;
      fields.push(input);label.append(input);form.append(label);
      return input;
    }
    const current=mode==="change"?field(tr("当前密码")):undefined;
    const password=field(creating?tr("新密码"):tr("密码"));
    const confirmation=creating?field(tr("确认密码")):undefined;
    const toggle=node("input"),show=node("label");
    toggle.type="checkbox";
    toggle.onchange=()=>{for(const input of fields)input.type=toggle.checked?"text":"password";};
    show.append(toggle,tr("显示密码"));show.className="security-reveal";form.append(show);
    if(creating)form.append(node("p",tr("忘记密码将无法找回画板。建议使用密码管理器保存长密码。")));
    const error=node("div");error.setAttribute("role","alert");
    const footer=node("footer"),cancel=button(tr("取消"),()=>dialog.close());
    const label=mode==="unlock"?tr("解锁"):mode==="plain"?tr("导出明文"):mode==="change"?tr("修改密码"):tr("保存加密画板");
    const confirm=node("button",label);confirm.type="submit";confirm.className="button primary";
    footer.append(cancel,confirm);form.append(error,footer);dialog.append(form);
    dialog.addEventListener("cancel",event=>{if(busy)event.preventDefault();});
    dialog.addEventListener("close",()=>resolve(result),{once:true});
    dialog.addEventListener("keydown",event=>event.stopPropagation());
    form.onsubmit=async event=>{
      event.preventDefault();
      if(busy||signal.aborted)return;
      const problem=confirmation?passwordProblem(password.value,confirmation.value):undefined;
      if(problem||!password.value||current&&!current.value){error.textContent=problem??tr("请输入密码。");return;}
      busy=true;error.textContent="";
      cancel.disabled=confirm.disabled=toggle.disabled=true;
      confirm.textContent=mode==="unlock"?tr("正在解锁…"):tr("正在处理…");
      try{
        const task=run({password:password.value,oldPassword:current?.value});
        for(const input of fields){input.value="";input.disabled=true;}
        result=await task;
        dialog.close();
      }catch(reason){
        error.textContent=securityError(reason);
        if(mode==="unlock")error.textContent+=" "+tr("若文件受损，可从「文件 → 历史版本」选择本机副本，用保存时的密码打开。");
        for(const input of fields){input.disabled=false;input.value="";}
        cancel.disabled=confirm.disabled=toggle.disabled=busy=false;
        confirm.textContent=label;fields[0].focus();
      }
    };
    dialog.showModal();fields[0].focus();
  });
}

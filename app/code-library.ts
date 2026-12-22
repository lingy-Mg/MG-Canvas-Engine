import {tr} from "./i18n.ts";
import {libraryDependents,libraryIssues,libraryPlan,libraryUsers} from "../features/code-library.ts";
import {moduleName} from "../core/script-library.ts";
import {tokenize} from "../features/interaction-script.ts";
import {btn,dialog,el,input,labelled,row,type Host} from "./interaction-ui.ts";

export const importLine=(name:string)=>"use library("+JSON.stringify(name)+")";
export function moduleSignatures(source:string){
  try{
    const tokens=tokenize(source);
    return tokens.flatMap(({s},i)=>["fn","action"].includes(s)&&tokens[i+2]?.s==="("?tokens[i+1].s:[]);
  }catch{return [];}
}

/** The library is a board resource. Editing here never creates a canvas object. */
export function openLibrary(host:Host,name?:string,line?:number){
  const e=host.editor,d=dialog(host,tr("代码库"),"mc-script-library");
  const sidebar=el("aside"),list=el("div","","mc-module-list"),main=el("section"),users=el("div","","mc-module-users");
  const query=input("","search",tr("搜索模块、函数或动作")),title=input("","text",tr("例如 telemetry"));
  query.setAttribute("aria-label",tr("搜索模块"));title.maxLength=48;
  const source=el("textarea"),status=el("small","","mi-side"),usage=el("code"),example=btn(tr("插入示例"),()=>{
    source.value="fn double(n) = n * 2\n\naction add(n) {\n  set count = count + n\n}";
    source.focus();change();
  });
  source.spellcheck=false;source.placeholder="fn double(n) = n * 2";source.autocomplete="off";
  const drafts=new Map<string,{title:string;source:string;initial?:string}>();
  let current="",initial:string|undefined;
  const available=(id:string)=>!!e.doc.objects[id]&&!e.isHidden(id)&&!e.isLocked(id)&&!host.covered(id);
  function dirty(){return current?source.value!==initial:!!(title.value||source.value);}
  function change(){
    d.error("");status.textContent=dirty()?tr("尚未保存"):"";
    example.hidden=!!source.value;
    const key=title.value.trim();
    usage.textContent=moduleName(key)?importLine(key):'use library("模块名")';
    copyUse.disabled=!current;save.disabled=!dirty();
  }
  async function copy(text:string){
    try{await navigator.clipboard.writeText(text);status.textContent=tr("已复制");}
    catch{
      if(text===source.value){source.focus();source.select();}
      else{
        const r=document.createRange();r.selectNodeContents(usage);
        const s=window.getSelection();s?.removeAllRanges();s?.addRange(r);
      }
      status.textContent=tr("已选中，请按 Ctrl+C 复制");
    }
  }
  const copyUse=btn(tr("复制引用"),()=>void copy(usage.textContent!));
  const save=btn(tr("保存模块"),()=>apply(false),"primary"),remove=btn(tr("删除模块"),()=>apply(true));
  const keys=()=>Object.keys(e.doc.scriptLibrary??{}).sort((a,b)=>a.localeCompare(b,"zh-CN"));
  function render(){
    const q=query.value.trim().toLowerCase(),rows:HTMLElement[]=[];
    for(const key of keys()){
      const text=moduleSignatures(e.doc.scriptLibrary![key]).join(" · ");
      if(q&&!(key+" "+text).toLowerCase().includes(q))continue;
      const entry=btn(key,()=>select(key));
      entry.setAttribute("aria-pressed",String(current===key));
      entry.append(el("small",text||tr("检查源码")));rows.push(entry);
    }
    list.replaceChildren(...(rows.length?rows:[el("p",q?tr("未找到匹配模块"):tr("此画板还没有模块"))]));
  }
  function select(key:string,remember=true){
    if(remember&&dirty())drafts.set(current,{title:title.value,source:source.value,initial});
    else drafts.delete(current);
    const draft=drafts.get(key),doc=e.doc;
    current=key;initial=draft?draft.initial:doc.scriptLibrary?.[key];
    title.readOnly=!!key;title.value=draft?.title??key;source.value=draft?.source??initial??"";
    remove.hidden=!key;users.replaceChildren();change();render();
    if(!key){title.focus();return;}
    const ids=libraryUsers(doc,key),dependents=libraryDependents(doc,key);
    remove.disabled=!!(ids.length+dependents.length);
    remove.title=remove.disabled?tr("请先解除其他模块或应用的引用"):tr("删除后可在画板撤销");
    users.append(el("span",tr("被 ")+ids.length+tr(" 个应用、")+dependents.length+tr(" 个模块引用")));
    for(const other of dependents)users.append(btn(other,()=>select(other)));
    for(const id of ids.filter(available).slice(0,32)){
      const item=doc.objects[id],label=item?.kind==="shape"&&item.label||id;
      const locate=btn(label,()=>{d.close();host.locate({id});});
      locate.title=tr("在画板中定位 ")+id;users.append(locate);
    }
    const issues=libraryIssues(doc,key,available);
    if(issues.length)d.error(issues[0]);
  }
  function apply(deleting:boolean){
    try{
      const key=title.value.trim(),doc=e.doc;
      if(!current&&Object.hasOwn(doc.scriptLibrary??{},key))throw new Error(tr("同名模块已存在，请换个名称"));
      if(current&&doc.scriptLibrary?.[key]!==initial)throw new Error(tr("原模块已更改，请先复制草稿，重新打开后再编辑"));
      const tx=libraryPlan(doc,key,deleting?null:source.value,available);
      if(tx.patches.length&&!e.commitEdit(tx,e.generation))throw new Error(tr("画板正忙，请稍后重试"));
      query.value="";select(deleting?keys()[0]??"":key,false);
      status.textContent=deleting?tr("已删除，可在画板撤销"):tr("已保存 · ")+key;
    }catch(error){d.error(error);}
  }
  query.oninput=render;source.oninput=title.oninput=change;
  source.onkeydown=event=>{
    if(!event.isComposing&&(event.ctrlKey||event.metaKey)&&["Enter","s"].includes(event.key)){
      event.preventDefault();if(!save.disabled)apply(false);
    }
  };
  sidebar.append(query,btn(tr("新建模块"),()=>select("")),list);
  main.append(labelled(tr("模块名称"),title),row(usage,copyUse),
    el("p",tr("在应用的 app() 后插入引用。模块只写 fn 和 action，可先引用其他模块。状态与参数来自调用方。")),
    labelled(tr("模块源码"),source),row(example,btn(tr("复制源码"),()=>void copy(source.value))),users);
  d.body.append(sidebar,main);
  d.foot.append(status,remove,btn(tr("关闭"),d.close),save);
  select(name&&Object.hasOwn(e.doc.scriptLibrary??{},name)?name:keys()[0]??"",false);
  if(name&&line&&name===current){
    const lines=source.value.split("\n"),start=lines.slice(0,line-1).reduce((n,s)=>n+s.length+1,0);
    source.focus();source.setSelectionRange(start,start+(lines[line-1]?.length??0));
    source.scrollTop=Math.max(0,(line-3)*parseFloat(getComputedStyle(source).lineHeight));
  }
}

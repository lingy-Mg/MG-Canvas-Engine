import type {Component} from "../features/components.ts";
import {scriptObjects} from "../features/script-objects.ts";
import {expression} from "../features/component-code.ts";
import {contextFor} from "../features/interaction-programs.ts";
import {lookup} from "../features/interaction-edits.ts";
import {scriptSuggestions} from "./interaction-script-editor.ts";
import {btn,el,input,type Host} from "./interaction-ui.ts";

/** Enhance the existing editor without a second script format, modal or mode. */
export function attachRuntimeAuthoring(code:HTMLTextAreaElement,host:Host,item:Component):HTMLElement{
  const root=el("div"),tools=el("div","","mc-code-tools"),position=el("span");
  const {editor:e}=host,c=item.interaction;
  const assistant=scriptSuggestions(code,()=>{
    try{
      const bindings=contextFor(c,lookup(e.doc));
      // Direct references are converted back to object("...") in this editor.
      for(const name of Object.keys(bindings))if(/^boardRef\d+$/.test(name))delete bindings[name];
      return bindings;
    }catch{return {};}
  });
  const wide=btn("展开编辑",()=>{
    const expanded=root.classList.toggle("mc-code-wide");
    wide.setAttribute("aria-pressed",String(expanded));
    wide.textContent=expanded?"收起编辑":"展开编辑";
    code.focus({preventScroll:true});root.scrollIntoView({block:"center"});
  });
  wide.setAttribute("aria-pressed","false");
  const library=el("div","","mc-code-library"),matches=el("div","","mc-code-matches");
  const query=input("","search","搜索引用名、编号或对象名称");
  query.setAttribute("aria-label","查找脚本对象");
  library.hidden=true;
  const insert=btn("插入引用",()=>{
    library.hidden=!library.hidden;
    insert.setAttribute("aria-expanded",String(!library.hidden));
    if(library.hidden){code.focus();return;}
    render();query.focus();
  });
  insert.setAttribute("aria-expanded","false");
  const change=()=>{
    const s=code.value.slice(0,code.selectionStart);
    position.textContent="第 "+s.split("\n").length+" 行 · 第 "+(s.length-s.lastIndexOf("\n"))+" 列";
  };
  const paste=(value:string)=>{
    code.setRangeText(value,code.selectionStart,code.selectionEnd,"end");
    library.hidden=true;insert.setAttribute("aria-expanded","false");
    code.focus();code.dispatchEvent(new Event("input",{bubbles:true}));
  };
  function render(){
    const doc=e.doc,index=scriptObjects(doc),q=query.value.trim().toLowerCase();
    const rows:HTMLElement[]=[];
    function offer(value:string,name:string,detail:string){
      if(q&&!(value+" "+name+" "+detail).toLowerCase().includes(q))return;
      const option=btn(name,()=>paste(value));
      option.title=value;
      option.append(el("small",detail.slice(0,40)));rows.push(option);
    }
    for(const [alias,ref] of Object.entries(c.aliases??{})){
      if(ref.lost||/^boardRef\d+$/.test(alias))continue;
      const entry=index.identify(ref.row===undefined?ref:{id:ref.id});
      if(entry)offer(alias,alias,entry.name===entry.id||ref.row!==undefined?expression(doc,ref):entry.name+" · "+entry.id);
    }
    if(rows.length<32)for(const entry of index.list){
      if(entry.ref.id===item.id)continue;
      const table=doc.objects[entry.ref.id].kind==="table";
      offer(expression(doc,entry.ref),entry.id,entry.name);
      if(table)offer('cell("'+entry.id+'", 1, 1)',entry.id+" · 单元格","修改行列序号");
      if(rows.length>=32)break;
    }
    matches.replaceChildren(...(rows.length?rows:[el("p","未找到匹配的对象")]));
  }
  query.oninput=render;
  library.append(query,matches);
  for(const type of ["focus","input","keyup","pointerup","select"])code.addEventListener(type,change);
  code.addEventListener("script-error",event=>{assistant.error((event as CustomEvent).detail);change();});
  code.title="Ctrl + 空格补全，F1 查语法，Ctrl + Enter 保存";
  tools.append(position,insert,wide);
  root.append(tools,library,code,assistant.menu);
  return root;
}

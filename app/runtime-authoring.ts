import {tr} from "./i18n.ts";
import type {Component} from "../features/components.ts";
import {scriptObjects} from "../features/script-objects.ts";
import {componentCode,expression} from "../features/component-code.ts";
import {moduleLinks,resolveAppSource} from "../features/interaction-modules.ts";
import {tokenize} from "../features/interaction-script.ts";
import {contextFor} from "../features/interaction-programs.ts";
import {lookup} from "../features/interaction-edits.ts";
import {scriptSuggestions} from "./interaction-script-editor.ts";
import {openLibrary,moduleSignatures,importLine} from "./code-library.ts";
import {btn,el,input,type Host} from "./interaction-ui.ts";
import {parameterLabels} from "./my-components.ts";

/** Enhance the existing editor without a second script format, modal or mode. */
export function attachRuntimeAuthoring(code:HTMLTextAreaElement,host:Host,item:Component):HTMLElement{
  const root=el("div"),tools=el("div","","mc-code-tools"),position=el("span");
  const {editor:e}=host,c=item.interaction;
  const assistant=scriptSuggestions(code,()=>{
    try{
      const bindings=contextFor(c,lookup(e.doc));
      // Direct references are converted back to object("...") in this editor.
      for(const name of Object.keys(bindings))if(/^board(?:Module)?Ref\d+$/.test(name))delete bindings[name];
      return bindings;
    }catch{return {};}
  });
  const wide=btn(tr("展开编辑"),()=>{
    const expanded=root.classList.toggle("mc-code-wide");
    wide.setAttribute("aria-pressed",String(expanded));
    wide.textContent=expanded?tr("收起编辑"):tr("展开编辑");
    code.focus({preventScroll:true});root.scrollIntoView({block:"center"});
  });
  wide.setAttribute("aria-pressed","false");
  const library=el("div","","mc-code-library"),matches=el("div","","mc-code-matches");
  const hint=c.parameters?tr("搜索参数、引用名、编号或对象名称"):tr("搜索引用名、编号或对象名称");
  const query=input("","search",hint);
  query.setAttribute("aria-label",tr("查找脚本对象"));
  library.hidden=true;
  let modules=false;
  const moduleNames=new Map<string,string[]>();
  function toggle(shared:boolean){
    moduleNames.clear();
    library.hidden=!library.hidden&&modules===shared;
    modules=shared;
    query.placeholder=shared?tr("搜索模块、按钮、函数或动作"):hint;
    manage.hidden=!shared;
    query.value="";
    insert.setAttribute("aria-expanded",String(!library.hidden&&!shared));
    reuse.setAttribute("aria-expanded",String(!library.hidden&&shared));
    if(library.hidden){code.focus();return;}
    render();query.focus();
  }
  const insert=btn(tr("插入引用"),()=>toggle(false)),reuse=btn(tr("共享函数"),()=>toggle(true));
  const manage=btn(tr("管理代码库"),()=>{
    openLibrary(host);
    document.querySelector("dialog.mc-script-library")?.addEventListener("close",()=>{moduleNames.clear();render();},{once:true});
  });
  manage.hidden=true;
  reuse.setAttribute("aria-expanded","false");
  reuse.title=tr("查找代码库和其他应用中的函数与动作，插入共享代码引用");
  insert.setAttribute("aria-expanded","false");
  const change=()=>{
    const s=code.value.slice(0,code.selectionStart);
    position.textContent=tr("第 {n} 行").replace("{n}",String(s.split("\n").length))+" · "+tr("第 {n} 列").replace("{n}",String(s.length-s.lastIndexOf("\n")));
  };
  const paste=(value:string)=>{
    code.setRangeText(value,code.selectionStart,code.selectionEnd,"end");
    library.hidden=true;insert.setAttribute("aria-expanded","false");reuse.setAttribute("aria-expanded","false");
    code.focus();code.dispatchEvent(new Event("input",{bubbles:true}));
  };
  function useModule(key:string,ref:string,named=false){
    try{
      const tokens=tokenize(code.value);
      let end=0;
      if(tokens.length){
        if(tokens[0].s!=="app"||tokens[1]?.s!=="(")throw new Error(tr("请先使用 app() 作为入口。"));
        let depth=0;
        for(const token of tokens.slice(1)){
          if(token.s==="(")depth++;
          if(token.s===")"&&--depth===0){end=token.offset+1;break;}
        }
        if(!end)throw new Error(tr("请补全 app 的右括号"));
        if(tokens.find(t=>t.offset>=end)?.s===";")end=tokens.find(t=>t.offset>=end)!.offset+1;
        const config=componentCode(e.doc,item.id,c,code.value),links=moduleLinks(config);
        if(named?links.libraries?.includes(key):links.uses.some(k=>config.aliases?.[k]?.id===key))throw new Error(tr("已引用该模块"));
      }
      code.setSelectionRange(end,end);
      paste((end?"\n":(code.value?"\n":"")+"app()\n")+"use "+ref+"\n");
    }catch(err){matches.replaceChildren(el("p",(err as Error).message));}
  }
  function render(){
    const doc=e.doc,index=scriptObjects(doc),q=query.value.trim().toLowerCase();
    const rows:HTMLElement[]=[];
    function offer(value:string,name:string,detail:string){
      if(q&&!(value+" "+name+" "+detail).toLowerCase().includes(q))return;
      const option=btn(name,()=>paste(value));
      option.title=value;
      option.append(el("small",detail.slice(0,40)));rows.push(option);
    }
    function moduleOptions(){
      const available=(id:string)=>!e.isHidden(id)&&!e.isLocked(id)&&!host.covered(id);
      for(const [name,source] of Object.entries(doc.scriptLibrary??{})){
        const names=moduleSignatures(source);
        if(q&&!(name+" "+names.join(" ")).toLowerCase().includes(q))continue;
        const option=btn(name,()=>useModule(name,importLine(name).slice(4),true));
        option.append(el("small",tr("代码库 · ")+names.join(" · ")));option.title=importLine(name);rows.push(option);
        if(rows.length>=24)break;
      }
      for(const key of doc.order){
        if(rows.length>=24)break;
        const target=doc.objects[key],definition=target.interaction;
        if(key===item.id||definition?.kind!=="button"||!definition.script||definition.disabled||definition.settings?.readOnly||
          !/^(?:\s|\/\/[^\n]*\n)*app\s*\(/.test(definition.script)||!available(key))continue;
        const entry=index.identify({id:key});
        if(!entry)continue;
        try{
          // Ask the same linker used by execution. Do not offer invalid exports or private handlers.
          const probe={...c,version:2 as const,command:"script" as const,script:"app()\nuse library",aliases:{library:{id:key}}};
          let names=moduleNames.get(key);
          if(!names){
            const {source,dependencies}=resolveAppSource(probe,lookup(doc),available);
            if(dependencies.includes(item.id))continue;
            names=[...source.matchAll(/^(?:action|fn)\s+(\w+)/gm)].map(m=>m[1]);
            moduleNames.set(key,names);
          }
          if(!names.length||q&&!(entry.name+" "+entry.id+" "+names.join(" ")).toLowerCase().includes(q))continue;
          const option=btn(entry.name,()=>useModule(key,expression(doc,entry.ref)));
          option.append(el("small",names.join(" · ")));option.title=entry.id;rows.push(option);
          if(rows.length>=24)break;
        }catch{/* A malformed or unavailable provider cannot be offered. */}
      }
      matches.replaceChildren(...(rows.length?rows:[el("p",tr("可在代码库中新建模块，或引用其他应用里的 fn 函数和 action 动作。"))]));
    }
    if(modules)return moduleOptions();
    const labels=parameterLabels(doc,c);
    for(const [key,value] of Object.entries(c.parameters??{})){
      offer("param."+key,labels?.[key]??key,"param."+key+" = "+JSON.stringify(value));
    }
    for(const [alias,ref] of Object.entries(c.aliases??{})){
      if(ref.lost||/^board(?:Module)?Ref\d+$/.test(alias))continue;
      const entry=index.identify(ref.row===undefined?ref:{id:ref.id});
      if(entry)offer(alias,alias,entry.name===entry.id||ref.row!==undefined?expression(doc,ref):entry.name+" · "+entry.id);
    }
    if(rows.length<32)for(const entry of index.list){
      if(entry.ref.id===item.id)continue;
      const table=doc.objects[entry.ref.id].kind==="table";
      offer(expression(doc,entry.ref),entry.id,entry.name);
      if(table)offer('cell("'+entry.id+'", 1, 1)',entry.id+tr(" · 单元格"),tr("修改行列序号"));
      if(rows.length>=32)break;
    }
    matches.replaceChildren(...(rows.length?rows:[el("p",c.parameters?tr("未找到匹配的参数或对象"):tr("未找到匹配的对象"))]));
  }
  query.oninput=render;
  library.append(query,manage,matches);
  for(const type of ["focus","input","keyup","pointerup","select"])code.addEventListener(type,change);
  code.addEventListener("script-error",event=>{assistant.error((event as CustomEvent).detail);change();});
  code.title=tr("Ctrl + 空格补全，F1 查语法，Ctrl + Enter 保存");
  tools.append(position,insert);
  if(c.kind==="button")tools.append(reuse);
  tools.append(wide);
  root.append(tools,library,code,assistant.menu);
  return root;
}

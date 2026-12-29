import {tr} from "./i18n.ts";
import {automationNode} from "../core/automation.ts";
import {automationCommand} from "../features/automation-commands.ts";
import {scriptObjects} from "../features/script-objects.ts";
import {parentScope,scopeMembers} from "../features/automation-scopes.ts";
import {initJSEngine} from "../features/js-engine.ts";
import {dialog,el,btn,input,choose,row,type Host} from "./interaction-ui.ts";
import type {automationSession} from "./automation-session.ts";

type Session=ReturnType<typeof automationSession>;
/** A single board-level workspace for programs, persistent data and modules.
 * Nothing runs when inspecting a source file or opening an imported board. */
export function openProgramStudio(host:Host,runtime:Session,selected?:string){
  const e=host.editor,d=dialog(host,tr("开发工作台"),"mg-js-studio");
  const access=(id:string)=>!e.isHidden(id)&&!e.isLocked(id);
  const index=scriptObjects(e.doc);
  const side=el("aside"),main=el("main"),search=input("","search",tr("搜索对象或编号")),list=el("div","","mg-js-list");
  search.setAttribute("aria-label",tr("搜索编程对象"));
  const code=el("textarea","","mg-js-code"),status=el("pre","","mg-js-status");
  code.spellcheck=false;code.setAttribute("aria-label",tr("程序源码"));code.wrap="off";
  const languages=choose({ts:"TypeScript",js:"JavaScript"},"ts");
  const events=choose({manual:tr("手动运行"),press:tr("点击按钮"),change:tr("值改变")});
  events.setAttribute("aria-label",tr("程序事件"));languages.setAttribute("aria-label",tr("程序语言"));
  const name=input("","text",tr("例如 pricing.ts"));name.setAttribute("aria-label",tr("模块名"));
  const editor=el("section","","mg-js-source"),table=el("div","","mg-js-data"),bar=el("div","","mg-js-bar");
  const target=el("strong"),crumb=el("small"),head=el("div","","mg-js-title");
  const diagnostics=el("div","","mg-js-console");
  const variableFields:{key:HTMLInputElement;value:HTMLInputElement;initial:HTMLInputElement}[]=[];
  let doc=e.doc,id:string|null=selected??null,module:string|undefined,page:"code"|"data"="code",dirty=false;
  const save=btn(tr("保存"),()=>commit(),"primary"),run=btn(tr("运行"),()=>void execute(false),"mc-link"),
    trial=btn(tr("预演"),()=>void execute(true)),restore=btn(tr("恢复"),()=>load());
  const variables=btn(tr("变量"),()=>tab("data")),program=btn(tr("程序"),()=>tab("code"));
  function message(text:string){status.textContent=text;}
  const title=(id:string|null)=>{
    if(id===null)return tr("画板");
    const ref=index.identify({id});
    return ref?ref.name+"  ·  "+ref.id:(doc.automation?.nodes?.[id]?.members?tr("保留作用域"):tr("分组"))+"  ·  "+id;
  };
  function navigate(key:string|null,file?:string){
    if(dirty){d.error(tr("有未保存的修改，请先保存或恢复。"));return;}
    id=key;module=file;page=file!==undefined?"code":page;load();
  }
  function browse(){
    const q=search.value.trim().toLowerCase(),nodes=doc.automation?.nodes??{};
    list.replaceChildren();
    const button=(text:string,key:string|null,file?:string)=>{
      const b=btn(text,()=>navigate(key,file));
      b.classList.toggle("chosen",key===id&&file===module);b.title=text;
      return b;
    };
    list.append(button(tr("画板全局"),null),el("small",tr("共享模块")));
    for(const file of Object.keys(doc.automation?.modules??{}))list.append(button(file,null,file));
    list.append(btn(tr("＋ 新建模块"),()=>navigate(null,"")),el("small",q?tr("搜索结果"):tr("当前作用域")));
    const owner=id?parentScope(doc,id):null;
    const keys=new Set([...(id?[id]:[]),...(owner?[owner]:[]),
      ...(!q?scopeMembers(doc,id).slice(0,32):[]),...Object.keys(nodes),
      ...Object.keys(doc.flowGroups?.members??{}),...doc.order]);
    let count=0;
    for(const k of keys){
      if(!access(k))continue;
      const caption=title(k);
      if(q&&!(caption+" "+k).toLowerCase().includes(q))continue;
      list.append(button((nodes[k]?.program?"ƒ  ":"")+caption,k));
      if(++count===100){list.append(el("small",tr("搜索可定位更多对象")));break;}
    }
  }
  function addField(key="",value="",initial=""){
    const field={key:input(key,"text",tr("名称")),value:input(value,"text",tr("当前值")),initial:input(initial,"text",tr("默认值"))};
    field.key.setAttribute("aria-label",tr("变量名"));field.value.setAttribute("aria-label",tr("当前值"));field.initial.setAttribute("aria-label",tr("默认值"));
    const remove=btn("×",()=>{
      variableFields.splice(variableFields.indexOf(field),1);
      fields.remove();dirty=true;
    });
    remove.setAttribute("aria-label",tr("删除变量"));
    const fields=row(field.key,field.value,...(id?[field.initial]:[]),remove);
    fields.classList.add("mg-js-field");
    table.append(fields);variableFields.push(field);
  }
  function tab(next:"code"|"data"){
    if(page!==next&&dirty){d.error(tr("请先保存或恢复当前页。"));return;}
    page=next;
    editor.hidden=page!=="code";table.hidden=page!=="data";
    program.classList.toggle("chosen",page==="code");variables.classList.toggle("chosen",page==="data");
    trial.hidden=run.hidden=module!==undefined||page==="data";
    variables.hidden=program.hidden=module!==undefined;
    events.hidden=languages.hidden=module!==undefined||page==="data";
    name.hidden=module===undefined;name.readOnly=!!module;
    const p=automationNode(doc,id).program;
    if(page==="data")message(id?tr("当前值随工程保存，默认值用于重置和从组件库放置。"):tr("画板全局变量由所有作用域共享。仅用于跨区域交换数据。"));
    else message(module!==undefined?tr("使用 export 导出函数，在程序中用 import 引用。"):p?.refs?
      tr("已绑定  ")+Object.entries(p.refs).slice(0,8).map(([k,v])=>k+" → "+(v?title(v):tr("引用已失效"))).join("   "):
      tr("局部变量用 let 或 const。self.data 属于本对象，parent.data 属于上一级，globals 在全板共享。"));
  }
  function load(){
    doc=e.doc;
    const n=automationNode(doc,id),p=n.program;
    const owner=id?parentScope(doc,id):undefined;
    target.textContent=module!==undefined?module||tr("新建共享模块"):title(id);
    crumb.textContent=module!==undefined?tr("与当前画板一起保存"):owner?tr("上级  ")+title(owner):id?tr("画板直属对象"):tr("全局作用域");
    name.value=module??"";
    languages.value=p?.language??"ts";
    const item=id?doc.objects[id]:undefined;
    const web=item?.kind==="attachment"&&!!item.web;
    events.replaceChildren(...choose(web?{web:tr("网页事件"),message:tr("网页消息"),click:tr("网页点击"),
      change:tr("值改变"),load:tr("网页加载"),manual:tr("手动运行")}:{manual:tr("手动运行"),press:tr("点击按钮"),change:tr("值改变")}).options);
    if(p?.event&&![...events.options].some(o=>o.value===p.event))events.add(new Option(p.event,p.event));
    events.value=p?.event??(web?"web":item?.interaction&&item.interaction.kind!=="gantt"?item.interaction.kind==="button"?"press":"change":"manual");
    code.value=module!==undefined?doc.automation?.modules?.[module]??"":p?.source??"";
    code.placeholder=module!==undefined?"export const double = (n: number) => n * 2":
      web?'// load · click · change · message\nconsole.log(event.type, event.name, event.data)\nif (event.type === "message") {\n  self.send("reply", event.data)\n}':
      id?"self.data.count = (self.data.count ?? 0) + 1\nconsole.log(self.data.count)":"globals.currency = 'CNY'\nconsole.log(globals.currency)";
    function loadVariables(){
      variableFields.length=0;table.replaceChildren();
      const labels=row(el("small",tr("变量名")),el("small",tr("当前值")),...(id?[el("small",tr("默认值"))]:[]),el("span"));
      labels.classList.add("mg-js-field");
      const insert=btn(tr("＋ 添加变量"),()=>{addField();variableFields.at(-1)!.key.focus();});
      const reset=btn(tr("恢复默认值"),()=>{
        for(const f of variableFields)f.value.value=f.initial.value;
        dirty=true;
      });
      table.append(row(insert,...(id?[reset]:[])),labels);
      for(const k of new Set([...Object.keys(n.data??{}),...Object.keys(n.defaults??{})])){
        const initial=JSON.stringify(n.defaults?.[k])??"";
        addField(k,JSON.stringify(n.data?.[k])??"",initial);
      }
      if(!variableFields.length)addField();
    }
    loadVariables();
    dirty=false;d.error("");browse();tab(page);
  }
  function parse(text:string){
    try{return JSON.parse(text);}catch{return text;}
  }
  function operation():Record<string,unknown>{
    if(module!==undefined)return {op:"setJSModule",name:name.value.trim(),source:code.value};
    if(page==="code")return {op:"setProgram",id,language:languages.value,event:events.value,source:code.value};
    const data:Record<string,unknown>=Object.create(null),defaults:Record<string,unknown>=Object.create(null);
    for(const f of variableFields){
      const k=f.key.value.trim();
      if(!k)continue;
      if(Object.hasOwn(data,k))throw Error(tr("变量名重复 · ")+k);
      if(f.initial.value!=="")defaults[k]=parse(f.initial.value);
      if(f.value.value!=="")data[k]=parse(f.value.value);
      else if(k in defaults)data[k]=defaults[k];
      else data[k]="";
    }
    return {op:"setVariables",id,data,...(id?{defaults}:{}),reset:true};
  }
  function commit(){
    try{
      if(doc!==e.doc)throw Error(tr("画板已更新，请保留草稿后重新打开"));
      const op=operation(),{changes}=automationCommand(doc,op,access);
      if(changes.length&&!e.commitEdit({label:tr("保存程序或变量"),patches:changes},e.generation)&&dirty)throw Error(tr("未能保存，请检查修改内容"));
      if(module!==undefined)module=code.value.trim()?name.value.trim():undefined;
      load();message(tr("已保存到当前画板"));
      return true;
    }catch(error){d.error(error);return false;}
  }
  async function execute(preview:boolean){
    try{
      d.error("");trial.disabled=run.disabled=true;
      await initJSEngine();
      if(!d.panel.open||doc!==e.doc)throw Error(tr("画板已更新，请重新选择"));
      if(preview){
        const {changes}=automationCommand(doc,operation(),access);
        const change=changes[0];
        if(change?.op!=="setAutomation"||!change.value?.program)throw Error(tr("请先编写程序"));
        const automation={...doc.automation};
        if(id===null)automation.program=change.value.program;
        else automation.nodes={...automation.nodes,[id]:change.value};
        const {report}=automationCommand({...doc,automation},{op:"previewAutomation",id},access,{},host.web);
        message(tr("仅预演 · ")+report.writes+tr(" 项更改\n")+(report.webActions?report.webActions+tr(" 项网页操作\n"):"")+((report.logs as string[])??[]).join("\n"));
      }else{
        if(dirty&&!commit())return;
        const result=await runtime.fire(id,events.value);
        load();message(tr("已运行 · ")+(result?.writes??0)+tr(" 项更改\n")+(result?.webActions?result.webActions+tr(" 项网页操作\n"):"")+((result?.logs as string[])??[]).join("\n"));
        if(result?.clock)d.close();
      }
    }catch(error){d.error(error);}
    finally{trial.disabled=run.disabled=false;}
  }
  search.oninput=browse;
  main.addEventListener("input",()=>{dirty=true;d.error("");});
  code.addEventListener("keydown",event=>{
    if(event.key==="Tab"){event.preventDefault();code.setRangeText("  ",code.selectionStart,code.selectionEnd,"end");dirty=true;}
    if(event.key==="Enter"&&(event.ctrlKey||event.metaKey)){event.preventDefault();commit();}
  });
  side.append(search,list);head.append(target,crumb);bar.append(program,variables,name,languages,events);
  editor.append(code);diagnostics.append(status);
  main.append(head,bar,editor,table,diagnostics);d.body.append(side,main);
  d.foot.append(el("small",tr("F4 打开工作台   ·   Ctrl + Enter 保存")),restore,trial,run,save);
  load();
}

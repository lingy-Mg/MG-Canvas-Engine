import {renameScriptObject,scriptObjects} from "../features/script-objects.ts";
import {prepareTimeline,timelineScript} from "../features/interaction-animation.ts";
import type {Reference} from "../core/interactions.ts";
import {componentCode,expression,parseReference,componentEvent,componentSource} from "../features/component-code.ts";
import {lookup} from "../features/interaction-edits.ts";
import type {Component} from "../features/components.ts";
import {btn,dialog,el,input,labelled,row,type Host} from "./interaction-ui.ts";
import {compileExtended} from "./interaction-runner.ts";
import {scriptHelp} from "./interaction-help.ts";
import type {ComponentActions} from "./component-panel.ts";
import {attachRuntimeAuthoring} from "./runtime-authoring.ts";
import {appUpdatePatches,completeAppParameters} from "../features/app-compatibility.ts";

/** Text-only references for older templates. No canvas picking or eager cell list. */
export function codeReference(host:Host,initial:Reference|undefined,label:string){
  const doc=host.editor.doc;
  const select=input("","text",'对象名、编号，或 cell("表格01", 1, 2)');
  const initialText=initial?expression(doc,initial):"";
  select.value=initialText;
  const box=labelled(label,select);
  let current=initial;
  select.onchange=()=>{
    const value=select.value.trim();
    select.setCustomValidity("");
    if(value===initialText){current=initial;return;}
    if(!value){current=undefined;return;}
    try{
      current=parseReference(doc,value);
    }catch(error){current={id:"missing",lost:true};select.setCustomValidity((error as Error).message);select.reportValidity();}
  };
  return {box,select,read:()=>current};
}

/** A searchable directory, not a picker. Large boards render at most 40 rows. */
export function objectDirectory(host:Host){
  const e=host.editor,d=dialog(host,"编程对象","mc-directory"),search=input("","search","按编号或名称查找");
  const rows=el("div","","mc-directory-rows"),count=el("span");
  let page=0;
  const prev=btn("上一页",()=>{page--;render();}),next=btn("下一页",()=>{page++;render();});
  const size=40;
  function render(){
    const doc=e.doc,index=scriptObjects(doc),q=search.value.trim().toLowerCase();
    const matches=q?index.list.filter(entry=>(entry.id+" "+entry.name).toLowerCase().includes(q)):index.list;
    page=Math.max(0,Math.min(page,Math.ceil(matches.length/size)-1));
    prev.disabled=page===0;next.disabled=(page+1)*size>=matches.length;
    count.textContent=matches.length+" 个对象 · 第 "+(page+1)+" 页";
    rows.replaceChildren();
    for(const item of matches.slice(page*size,(page+1)*size)){
      const name=input(item.customName??"","text",item.name);
      name.setAttribute("aria-label",item.id+" 的编程名称");name.maxLength=120;
      name.disabled=e.isLocked(item.ref.id)||e.isHidden(item.ref.id);
      name.onkeydown=ev=>{if(ev.key==="Enter"&&!ev.isComposing)name.blur();};
      name.onchange=()=>{
        try{
          if(doc!==e.doc)throw new Error("画板已更新，请重新查询");
          if(!e.commitEdit(renameScriptObject(doc,item.ref,name.value.trim()),e.generation))throw new Error("名称没有变化");
          d.message.textContent="";render();
        }catch(error){d.error(error);}
      };
      const id=el("code",item.id);id.title=item.id;
      rows.append(row(id,name));
    }
  }
  search.oninput=()=>{page=0;render();};
  d.body.append(el("p","编号按类型递增。输入编程名称不会修改画板文字，清空后跟随标题。同名时请用编号。"),search,rows);
  d.foot.append(count,prev,next,btn("完成",d.close,"primary"));
  render();search.focus();
}

export function codeSection(host:Host,item:Component,actions:ComponentActions){
  const {editor:e}=host,{id,interaction:c}=item;
  const box=el("details","","mc-code"),heading=el("summary","脚本 · "+componentEvent(c.kind));
  const code=el("textarea"),status=el("output");
  status.setAttribute("role","status");code.spellcheck=false;code.rows=6;
  code.setAttribute("aria-label","组件脚本");
  const sample=c.kind==="button"?'task.complete(object("主题01"))':
    ["switch","checkbox"].includes(c.kind)?'bind(object("主题01").completed)':
    c.kind==="progress"||c.kind==="range"?'bind(object("任务01").progress)':
    c.kind==="gantt"?'bind(object("任务01").date)':
    c.kind==="form"||c.kind==="task"?'content.set(object("便签01"), "已更新")':'bind(object("便签01").text)';
  code.placeholder=sample;
  const save=btn("保存脚本",()=>void commit(),"mc-link");
  const hint=el("p",timelineScript(c)?"点击组件触发事件。展开「运行状态」可查看变量、最近事件或复位。":
    c.kind==="button"?"用 app() 组织状态和事件，或用 timeline(秒数) 播放动画。":
    ["progress","display","gantt"].includes(c.kind)?"点击动作会先预演。":"值提交后运行，可用 event.old 和 event.value。");
  const intro=el("p","首行用 bind 共享一个字段。对象可写编号或名称。");
  let original="",ready=false;
  function refresh(){
    save.textContent=!code.value.trim()?"清除脚本与绑定":!["button","progress","display","gantt"].includes(c.kind)&&code.value.split("\n").some(line=>line.trim()&&!line.trim().startsWith("bind("))?"保存并启用":"保存";
    save.disabled=code.value===original;
  }
  function loadSource(){
    if(!box.open||ready)return;
    ready=true;
    try{code.value=original=componentSource(e.doc,c);refresh();}
    catch(error){status.textContent=String(error);save.disabled=true;}
  }
  box.ontoggle=loadSource;
  function goToLine(line:number){
    box.open=true;
    loadSource();
    if(code.value!==original){
      status.textContent="脚本有未保存的修改，事件行号对应上次保存的版本。";
      status.scrollIntoView({block:"nearest"});
      return;
    }
    code.dispatchEvent(new CustomEvent("script-error",{detail:"第 "+line+" 行"}));
    code.scrollIntoView({block:"center"});
  }
  async function commit(){
    const doc=e.doc,text=code.value;
    if(text===original||doc.objects[id]!==item)return;
    save.disabled=true;
    try{
      const available=(key:string)=>!!doc.objects[key]&&!e.isLocked(key)&&!e.isHidden(key)&&!host.covered(key);
      const next=completeAppParameters(doc,componentCode(doc,id,c,text),available,c);
      const plan=next.script?await compileExtended(next,lookup(doc),host.signal,available):undefined;
      if(plan?.timeline)prepareTimeline(doc,next,plan,available).sample(0);
      if(plan&&next.trigger)actions.check({...item,interaction:next} as Component,plan);
      if(doc!==e.doc||!box.isConnected||text!==code.value)throw new Error("内容已更新，请重新保存");
      const patches=appUpdatePatches(doc,id,next,available);
      if(!e.commitEdit({label:"编辑组件脚本",patches},e.generation,[id]))
        throw new Error("未能保存，请检查对象是否锁定");
      if(plan&&next.trigger)actions.activate(id,plan);
      host.notify(patches.length>1?"已保存，并为 "+(patches.length-1)+" 个副本补齐参数":
        next.trigger?"已保存并在本次打开期间启用":"已保存组件脚本");
    }catch(error){
      status.textContent=(error as Error).message;refresh();
      const origin=(error as {scriptOrigin?:{id?:string;library?:string}}).scriptOrigin;
      if(!origin?.id&&!origin?.library)code.dispatchEvent(new CustomEvent('script-error',{detail:error}));
    }
  }
  code.oninput=refresh;
  code.onkeydown=ev=>{
    if(ev.isComposing)return;
    if(ev.key==="F1"){ev.preventDefault();scriptHelp(host);}
    if((ev.ctrlKey||ev.metaKey)&&ev.key==="Enter"){ev.preventDefault();void commit();}
  };
  box.append(heading);
  if(!["task","form","button"].includes(c.kind))box.append(intro);
  box.append(hint,attachRuntimeAuthoring(code,host,item),row(btn("对象编号",actions.objects),btn("语法",()=>scriptHelp(host)),save),status);
  return Object.assign(box,{goToLine,hasDraft:()=>ready&&code.value!==original});
}

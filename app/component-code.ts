import {tr} from "./i18n.ts";
import {renameScriptObject,scriptObjects} from "../features/script-objects.ts";
import {prepareTimeline,timelineScript} from "../features/interaction-animation.ts";
import type {Interaction,Reference} from "../core/interactions.ts";
import {tokenize} from "../features/interaction-source.ts";
import {componentCode,expression,parseReference,componentEvent,componentSource} from "../features/component-code.ts";
import {lookup} from "../features/interaction-edits.ts";
import type {Component} from "../features/components.ts";
import {btn,dialog,el,input,labelled,row,type Host} from "./interaction-ui.ts";
import {compileExtended} from "./interaction-runner.ts";
import {scriptHelp} from "./interaction-help.ts";
import type {ComponentActions} from "./component-panel.ts";
import {attachRuntimeAuthoring} from "./runtime-authoring.ts";
import {appUpdatePatches,completeAppParameters} from "../features/app-compatibility.ts";
import {moduleLinks} from "../features/interaction-modules.ts";
import {appDependents} from "../features/app-dependencies.ts";
import {app,independentInteraction} from "../features/app-members.ts";
import {updateComponent} from "../features/component-definitions.ts";
import {eventOwners,inspectProgram} from "../features/program-inspection.ts";
import {parameterLabels} from "./my-components.ts";

/** Text-only references for older templates. No canvas picking or eager cell list. */
export function codeReference(host:Host,initial:Reference|undefined,label:string){
  const doc=host.editor.doc;
  const select=input("","text",tr("对象名、编号，或 cell(\"表格01\", 1, 2)"));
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
  const e=host.editor,d=dialog(host,tr("编程对象"),"mc-directory"),search=input("","search",tr("按编号或名称查找"));
  const rows=el("div","","mc-directory-rows"),count=el("span");
  let page=0;
  const prev=btn(tr("上一页"),()=>{page--;render();}),next=btn(tr("下一页"),()=>{page++;render();});
  const size=40;
  function render(){
    const doc=e.doc,index=scriptObjects(doc),q=search.value.trim().toLowerCase();
    const matches=q?index.list.filter(entry=>(entry.id+" "+entry.name).toLowerCase().includes(q)):index.list;
    page=Math.max(0,Math.min(page,Math.ceil(matches.length/size)-1));
    prev.disabled=page===0;next.disabled=(page+1)*size>=matches.length;
    count.textContent=matches.length+tr(" 个对象 · ")+tr("第 {n} 页").replace("{n}",String(page+1));
    rows.replaceChildren();
    for(const item of matches.slice(page*size,(page+1)*size)){
      const name=input(item.customName??"","text",item.name);
      name.setAttribute("aria-label",item.id+tr(" 的编程名称"));name.maxLength=120;
      name.disabled=e.isLocked(item.ref.id)||e.isHidden(item.ref.id);
      name.onkeydown=ev=>{if(ev.key==="Enter"&&!ev.isComposing)name.blur();};
      name.onchange=()=>{
        try{
          if(doc!==e.doc)throw new Error(tr("画板已更新，请重新查询"));
          if(!e.commitEdit(renameScriptObject(doc,item.ref,name.value.trim()),e.generation))throw new Error(tr("名称没有变化"));
          d.message.textContent="";render();
        }catch(error){d.error(error);}
      };
      const id=el("code",item.id);id.title=item.id;
      rows.append(row(id,name));
    }
  }
  search.oninput=()=>{page=0;render();};
  d.body.append(el("p",tr("编号按类型递增。输入编程名称不会修改画板文字，清空后跟随标题。同名时请用编号。")),search,rows);
  d.foot.append(count,prev,next,btn(tr("完成"),d.close,"primary"));
  render();search.focus();
}

export type CodeDraft={original:string;text:string};

function referenceList(host:Host,c:Interaction,code:HTMLTextAreaElement){
  const {editor:e}=host,params=Object.entries(c.parameters??{});
  const labels=parameterLabels(e.doc,c);
  const refs=Object.entries(c.aliases??{}).filter(([key])=>!/^board(?:Module)?Ref\d+$/.test(key));
  if(!params.length&&!refs.length)return;
  const list=el("details","","mc-source-refs");
  function locate(key:string){
    try{
      const tokens=tokenize(code.value);
      const uses=tokens.filter((t,i)=>t.s==="param"&&tokens[i+1]?.s==="."&&tokens[i+2]?.s===key);
      const token=uses.find(t=>t.offset>=code.selectionEnd)??uses[0];
      if(!token)return host.notify(tr("当前脚本没有直接使用 param.")+key);
      const target=tokens[tokens.indexOf(token)+2];
      code.dispatchEvent(new CustomEvent("script-error",{detail:tr("第 {n} 行").replace("{n}",String(token.line))}));
      code.setSelectionRange(token.offset,target.offset+key.length);
      code.scrollIntoView({block:"center"});
    }catch(error){host.notify((error as Error).message);}
  }
  const brief=params.slice(0,2).map(([k,v])=>(labels?.[k]??k)+" = "+JSON.stringify(v).slice(0,28));
  if(params.length>2)brief.push(tr("共 ")+params.length+tr(" 个参数"));
  if(refs.length)brief.push(refs.length+tr(" 个对象引用"));
  list.append(el("summary",brief.join(" · ")));
  list.ontoggle=()=>{
    if(!list.open)return;
    const doc=e.doc,index=scriptObjects(doc),body=el("dl");
    for(const [key,value] of params){
      const title=labels?.[key],detail=el("dt");
      const jump=btn(title??"param."+key,()=>locate(key));
      jump.title=tr("在脚本中查找 param.")+key+tr("，再次点击跳转到下一处");
      if(title)jump.append(el("code","param."+key));
      detail.append(jump);
      body.append(detail,el("dd",JSON.stringify(value).slice(0,120)));
    }
    for(const [key,ref] of refs){
      const target=!ref.lost&&doc.objects[ref.id]&&!e.isHidden(ref.id)&&index.identify(ref);
      const text=ref.lost||!doc.objects[ref.id]?tr("已失效"):e.isHidden(ref.id)?tr("已隐藏"):ref.row!==undefined?
        expression(doc,ref):target?target.name.slice(0,60)+" · "+target.id:tr("暂不可用");
      body.append(el("dt",key),el("dd",text));
    }
    list.querySelector("dl")?.remove();list.append(body);
  };
  return list;
}

export function codeSection(host:Host,item:Component,actions:ComponentActions,drafts:Map<string,CodeDraft>,
  mark:()=>void,jump:(line:number,id:string)=>void){
  const {editor:e}=host,{id,interaction:c}=item,generation=e.generation;
  const available=(key:string)=>!!e.doc.objects[key]&&!e.isLocked(key)&&!e.isHidden(key)&&!host.covered(key);
  const box=el("section","","mc-code"),heading=el("strong",componentEvent(c.kind));
  const code=el("textarea"),status=el("output");
  status.setAttribute("role","status");code.spellcheck=false;code.rows=6;
  code.setAttribute("aria-label",tr("组件脚本"));
  const sample=c.kind==="button"?'task.complete(object("主题01"))':
    ["switch","checkbox"].includes(c.kind)?'bind(object("主题01").completed)':
    c.kind==="progress"||c.kind==="range"?'bind(object("任务01").progress)':
    c.kind==="form"||c.kind==="task"?'content.set(object("便签01"), "已更新")':'bind(object("便签01").text)';
  code.placeholder=sample;
  const save=btn(tr("保存脚本"),()=>void commit(),"mc-link");
  const count=c.definition?e.doc.order.filter(key=>e.doc.objects[key].interaction?.definition===c.definition).length:0;
  const publish=btn(tr("同步到 ")+count+tr(" 个组件"),()=>void commit(true),"mc-publish");
  publish.hidden=!c.definition;
  const hint=el("p",timelineScript(c)?"":
    c.kind==="button"?tr("用 app() 组织状态和事件，或用 timeline(秒数) 播放动画。"):
    ["progress","display"].includes(c.kind)?tr("点击动作会先预演。"):tr("值提交后运行，可用 event.old 和 event.value。"));
  const intro=el("p",tr("首行用 bind 共享一个字段。对象可写编号或名称。"));
  const note=el("p","","mc-script-scope");
  const draft=el("small","","mc-draft-badge");
  const reset=btn(tr("还原"),()=>{
    code.value=original;
    conflict=false;status.textContent="";code.readOnly=false;
    refresh();code.focus();
  });
  reset.title=tr("丢弃未保存的草稿，恢复已保存的代码");
  const prior=drafts.get(id);
  let original="",local:Interaction=c,legacy=false,conflict=false,failed=false;
  function editable(){
    if(!/^(?:\s|\/\/[^\n]*\n)*instance\b/.test(c.script??""))return c;
    return independentInteraction(e.doc,id,available);
  }
  const picker=el("select");picker.setAttribute("aria-label",tr("跳到事件"));
  picker.add(new Option(tr("跳到事件…"),""));
  picker.onchange=()=>{
    if(picker.value)goToLine(Number(picker.value));
    picker.value="";
  };
  function refresh(){
    const changed=conflict||code.value!==original;
    save.textContent=!code.value.trim()?tr("清除脚本与绑定"):legacy||c.definition?tr("仅保存为独立脚本"):
      !["button","progress","display"].includes(c.kind)&&code.value.split("\n").some(line=>line.trim()&&!line.trim().startsWith("bind("))?tr("保存并启用"):tr("保存");
    save.disabled=failed||conflict||!changed;
    publish.disabled=save.disabled||!code.value.trim();
    reset.hidden=!changed||failed;
    picker.hidden=changed||picker.length<2;
    draft.textContent=changed?tr("未保存"):"";
    if(!conflict&&!failed){
      if(changed)drafts.set(id,{original,text:code.value});
      else drafts.delete(id);
    }
    mark();
  }
  function loadDraft(){
    try{
      local=editable();
      legacy=local!==c;
      original=componentSource(e.doc,local);
      code.value=prior?.text??original;
      if(prior&&prior.original!==original){
        code.readOnly=conflict=true;
        status.textContent=tr("源脚本已变化。请先复制草稿内容，再点「还原」查看最新脚本。");
      }
      if(c.definition){
        note.textContent=tr("关联「")+c.definition+tr("」。独立保存将解除关联。同步会更新定义和所有关联组件的脚本，各自保留参数和数据。");
      }else if(legacy){
        const source=c.aliases?.[moduleLinks(c).instance!];
        const entry=source&&scriptObjects(e.doc).identify(source);
        note.textContent=tr("沿用「")+(entry?.name||entry?.id||tr("原件"))+tr("」的脚本。编辑后只改这份，并解除与原件的关联。");
        if(source)note.append(btn(tr("查看原件"),()=>jump(1,source.id)));
      }else if(timelineScript(c)){
        const others=appDependents(e.doc,id).length-1;
        if(others)note.textContent=tr("另有 ")+others+tr(" 个按钮引用此脚本，保存后也会使用新版。");
      }
    }catch(error){
      failed=code.readOnly=true;
      code.value=prior?.text??"";
      code.placeholder=tr("无法读取原始脚本");
      status.textContent=(error as Error).message;
    }
  }
  loadDraft();
  function listEvents(){
    if(app(c)&&!failed)try{
      const info=inspectProgram(e.doc,id,{},available);
      if("events" in info&&info.events&&info.legacy===legacy&&!moduleLinks(local).uses.length){
        for(const {event,line,target} of info.events){
          const entry=target&&scriptObjects(e.doc).identify({id:target});
          const name=event==="press"?tr("主按钮"):event==="reset"?tr("复位"):entry&&entry.name||event;
          picker.add(new Option(name+" · "+tr("第 {n} 行").replace("{n}",String(line)),String(line)));
        }
      }
    }catch{/* Keep malformed scripts editable. */}
  }
  listEvents();
  refresh();
  function goToLine(line:number){
    if(failed)return;
    if(code.value!==original){
      status.textContent=tr("脚本有未保存的修改，事件行号对应上次保存的版本。");
      status.scrollIntoView({block:"nearest"});
      return;
    }
    code.dispatchEvent(new CustomEvent("script-error",{detail:tr("第 {n} 行").replace("{n}",String(line))}));
    code.scrollIntoView({block:"center"});
  }
  function reportSaveError(error:unknown){
    if(!box.isConnected||e.generation!==generation)return;
    status.textContent=(error as Error).message;refresh();
    const origin=(error as {scriptOrigin?:{id?:string;library?:string}}).scriptOrigin;
    if(!origin?.id&&!origin?.library)code.dispatchEvent(new CustomEvent('script-error',{detail:error}));
  }
  async function commit(shared=false){
    const doc=e.doc,text=code.value;
    if(save.disabled||shared&&publish.disabled||doc.objects[id]!==item)return;
    save.disabled=publish.disabled=true;
    try{
      if(!available(id)||componentSource(doc,editable())!==original)
        throw new Error(tr("脚本来源已变化，请复制草稿后重新选择组件"));
      const {definition,...standalone}=local;
      const next=completeAppParameters(doc,componentCode(doc,id,standalone,text),available,local);
      const plan=next.script?await compileExtended(next,lookup(doc),host.signal,available):undefined;
      if(plan?.timeline)prepareTimeline(doc,next,plan,available).sample(0);
      if(plan&&next.trigger)actions.check({...item,interaction:next} as Component,plan);
      if(doc!==e.doc||!box.isConnected||text!==code.value||!available(id))throw new Error(tr("内容已更新，请重新保存"));
      if(shared&&(!next.script||!definition||JSON.stringify(next.aliases)!==JSON.stringify(c.aliases)))
        throw new Error(tr("同步只更新脚本。对象引用发生了变化，请保存为独立脚本。"));
      const patches=shared?updateComponent(doc,c.definition!,next.script!,available):appUpdatePatches(doc,id,next,available);
      if(!e.commitEdit({label:shared?tr("同步组件脚本"):tr("编辑组件脚本"),patches},generation,[id]))
        throw new Error(tr("未能保存，请检查对象是否锁定"));
      drafts.delete(id);mark();
      if(plan&&next.trigger)actions.activate(id,plan);
      host.notify(shared?tr("已同步「")+c.definition+tr("」的脚本"):patches.length>1?tr("已保存，并为 ")+(patches.length-1)+tr(" 个副本补齐参数"):
        next.trigger?tr("已保存并在本次打开期间启用"):tr("已保存组件脚本"));
    }catch(error){
      reportSaveError(error);
    }
  }
  code.oninput=refresh;
  code.onkeydown=ev=>{
    if(ev.isComposing)return;
    if(ev.key==="F1"){ev.preventDefault();scriptHelp(host);}
    if((ev.ctrlKey||ev.metaKey)&&ev.key==="Enter"){ev.preventDefault();void commit();}
  };
  for(const owner of eventOwners(e.doc,id,available)){
    const entry=scriptObjects(e.doc).identify({id:owner.id});
    const name=entry?.name||entry?.id||owner.id;
    box.append(btn(tr("由「")+name+tr("」处理 · ")+owner.event+" · "+tr("第 {n} 行").replace("{n}",String(owner.line)),()=>jump(owner.line,owner.id),"mc-handler"));
  }
  box.append(row(heading,picker,draft,reset),note);
  const refs=referenceList(host,local,code);
  if(refs)box.append(refs);
  if(!["task","form","button"].includes(c.kind))box.append(intro);
  const footer=row(btn(tr("对象编号"),actions.objects),btn(tr("语法"),()=>scriptHelp(host)),publish,save);
  footer.classList.add("mc-code-footer");
  if(hint.textContent)box.append(hint);
  box.append(attachRuntimeAuthoring(code,host,{...item,interaction:local} as Component),footer,status);
  return Object.assign(box,{goToLine});
}

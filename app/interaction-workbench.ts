import {fields} from "../core/interactions.ts";
import type {Interaction,Reference} from "../core/interactions.ts";
import {controlField,controlSource,readField,statusNames,commandKind} from "../features/interaction-values.ts";
import {transactionFor,controlWrites,lookup,watchRules} from "../features/interaction-edits.ts";
import type {Activity,Write} from "../features/interaction-edits.ts";
import {configure} from "./interaction-config.ts";
import {openGantt} from "./interaction-gantt.ts";
import {authorizeScripts,evaluateScript} from "./interaction-runner.ts";
import {btn,choose,dialog,el,input,kinds,labelled,names,row} from "./interaction-ui.ts";
import type {Apply,Host,Request} from "./interaction-ui.ts";

declare const __INTERACTION_STYLES__:string;
let installed=false;
const workbenches=new WeakMap<Host["editor"],ReturnType<typeof mount>>();
export function openWorkbench(host:Host,request:Request){
  if(!installed){
    const sheet=new CSSStyleSheet();
    sheet.replaceSync(__INTERACTION_STYLES__);
    document.adoptedStyleSheets=[...document.adoptedStyleSheets,sheet];
    installed=true;
  }
  let workbench=workbenches.get(host.editor);
  if(!workbench)workbenches.set(host.editor,workbench=mount(host));
  workbench.open(request);
}

function promptValue(host:Host,id:string,c:Interaction,submit:(v:string)=>void){
  const e=host.editor,doc=e.doc,item=doc.objects[id],field=controlField(c);
  const d=dialog(host,item.kind==="shape"&&item.label||kinds[c.kind],"mi-small");
  const v=readField(lookup(doc),controlSource(id,c),field)??"";
  let read:()=>string;
  const options=Object.fromEntries((c.options??[]).map(key=>[key,field==="status"?statusNames[key as keyof typeof statusNames]??key:key]));
  if(c.kind==="select"){
    const select=choose(options,v);d.body.append(labelled(names[field],select));read=()=>select.value;
  }else if(c.kind==="radio"||c.kind==="multi"){
    const choices=Object.entries(options).map(([value,text])=>{
      const check=input(value,c.kind==="radio"?"radio":"checkbox");check.name="choice";
      check.checked=c.kind==="radio"?v===value:v.split("、").includes(value);
      const line=el("label");line.append(row(check,el("span",text)));d.body.append(line);return check;
    });
    read=()=>choices.filter(control=>control.checked).map(control=>control.value).join("、");
  }else{
    const edit=c.kind==="textarea"?el("textarea"):input("",c.kind);
    if(edit instanceof HTMLInputElement&&(c.kind==="number"||c.kind==="range")){
      edit.min=String(c.min??0);edit.max=String(c.max??100);edit.step=String(c.step??1);
    }
    edit.value=v;
    const line=labelled(names[field],edit);d.body.append(line);
    if(c.kind==="range"){
      const out=el("span",edit.value);line.append(out);edit.oninput=()=>out.textContent=edit.value;
    }
    edit.focus();read=()=>edit.value;
  }
  const accept=()=>{
    try{
      if(e.doc!==doc)throw new Error("画板已更新，请重新输入");
      submit(read());d.close();
    }catch(error){d.error(error);}
  };
  d.body.onkeydown=event=>{if(event.key==="Enter"&&!event.isComposing&&c.kind!=="textarea"){event.preventDefault();accept();}};
  d.foot.append(btn("取消",d.close),btn("确定",accept,"primary"));
}

function mount(host:Host){
  const {editor:e,canvas,signal}=host;
  const report=(message:string)=>host.notify(message,true);
  const available=(id:string)=>!!e.doc.objects[id]&&!e.isHidden(id)&&!e.isLocked(id);
  let active:AbortController|undefined,request:Request,reason="";
  const traces=new Map<string,Activity>();
  const stop=()=>{
    traces.clear();
    active?.abort();active=undefined;e.prepareInteraction=undefined;
  };
  signal.addEventListener("abort",stop,{once:true});
  const apply:Apply=(writes,label)=>{
    if(writes.some(w=>!available(w.target.id)))throw new Error("目标已删除、锁定或隐藏");
    const tx=transactionFor(lookup(e.doc),writes,label);
    if(!tx.patches.length)return false;
    reason="";
    if(!e.commitEdit(tx,e.generation))throw new Error(reason||"画板未更新，请检查输入、锁定或隐藏状态");
    return true;
  };
  const run=async(id:string)=>{
    const doc=e.doc,c=doc.objects[id]?.interaction;
    try{
      if(!c||!available(id)||c.disabled)throw new Error("控件未启用、已锁定或隐藏");
      if(["progress","display"].includes(c.kind))return;
      const get=lookup(doc);
      if(commandKind(c)==="script"){
        const d=dialog(host,"脚本预演");
        const locks=e.lockRevision,visibility=e.visibilityRevision,revision=e.history.revision;
        const code=el("details");code.append(el("summary","查看脚本"),el("pre",c.script));
        d.body.append(code,el("p","只会在确认后应用本次改动。"));
        d.foot.append(btn("取消",d.close));
        try{
          const writes=await evaluateScript(c,get,available,d.signal);
          if(!d.panel.open)return;
          const tx=transactionFor(get,writes,"脚本联动");
          const planned=e.prepareInteraction?e.prepareInteraction(tx):tx;
          if(!planned)throw new Error(reason||"无法预演联动");
          if(!tx.patches.length){d.error("没有变化");return;}
          if(!e.permitsEdit(planned))throw new Error("目标已锁定或隐藏");
          for(const {target,field,value} of writes){
            if(!fields.includes(field))throw new Error("未知字段");
            const name=readField(get,target,"text")?.slice(0,40)||target.topicId||target.id;
            d.body.append(el("div",name+" · "+names[field]+"　"+(readField(get,target,field)??"").slice(0,120)+" → "+value.slice(0,160),"mi-block"));
          }
          d.body.append(el("p","含已启用的自动联动，共更新 "+planned.patches.length+" 个对象。"));
          d.foot.append(btn("确认应用",()=>{
            try{
              if(doc!==e.doc||!available(id)||locks!==e.lockRevision||visibility!==e.visibilityRevision||revision!==e.history.revision)
                throw new Error("画板或权限已变化，请重新预演");
              apply(writes,"执行控件脚本");d.close();
            }catch(err){d.error(err);}
          },"primary"));
        }catch(err){d.error(err);}
        return;
      }
      const send=(input?:string)=>{
        if(!available(id)||doc!==e.doc)throw new Error("画板已变化，请重试");
        if(!apply(controlWrites(get,id,input),"操作"+kinds[c.kind]))report("当前值没有变化");
      };
      if(["checkbox","switch","task","hotspot","button"].includes(c.kind))send();
      else promptValue(host,id,c,send);
    }catch(error){report((error as Error).message);}
  };
  const gantt=()=>openGantt(host,apply,()=>{
    stop();configure({host,request:{point:request.point},enable,gantt,run,newTask:true});
  },request.id?{id:request.id,topicId:request.topicId}:undefined);
  const list=()=>{
    const d=dialog(host,"画板控件");
    const filter=input("","search","搜索控件"),items=el("div","","mi-block");
    d.body.append(filter,items);
    const refresh=()=>{
      items.replaceChildren();
      for(const id of e.doc.order){
        const item=e.doc.objects[id],c=item.interaction;
        if(!c||e.isHidden(id))continue;
        const title=kinds[c.kind]+" · "+((item.kind==="shape"?item.label:readField(lookup(e.doc),{id},"text"))||id);
        if(!title.includes(filter.value))continue;
        const use=btn(title,()=>{d.close();void run(id);},"mi-side");
        use.disabled=!!c.disabled||e.isLocked(id)||["progress","display"].includes(c.kind);
        items.append(row(use,btn("配置",()=>{d.close();open({point:request.point,id});})));
        if(items.childElementCount===100){items.append(el("p","仅显示前 100 项，可继续筛选。"));break;}
      }
      if(!items.childElementCount)items.append(el("p","没有可用控件"));
    };
    filter.oninput=refresh;refresh();
  };

  function enable(auto:boolean){
    stop();
    const scope=active=new AbortController(),generation=e.generation;
    const opts={capture:true,signal:scope.signal};
    const bar=el("div","","mi-bar");
    const rules=btn("开启自动联动",()=>{
      if(e.prepareInteraction){e.prepareInteraction=undefined;rules.textContent="开启自动联动";}
      else startRules();
    });
    function startRules(){
      const doc=e.doc,items:[string,Interaction][]=[];
      for(const id of doc.order){
        const c=doc.objects[id].interaction;
        if(c?.trigger&&!c.disabled)items.push([id,c]);
      }
      if(!items.length){install(doc);return;}
      const d=dialog(host,"审核自动脚本");
      d.body.append(el("p","共 "+items.length+" 项。仅在本次交互中响应字段变化，退出或暂停后失效。"));
      for(const [id,c] of items){
        const detail=el("details");
        detail.append(el("summary",(readField(lookup(doc),{id},"text")||id)+" · "+names[controlField(c)]),
          el("pre",c.script),el("pre",JSON.stringify({target:c.target,...c.aliases,param:c.parameters},null,2)));
        d.body.append(detail);
      }
      const accept=btn("授权本次自动脚本",async()=>{
        try{
          accept.disabled=true;
          const programs=await authorizeScripts(items,lookup(doc),d.signal);
          if(scope.signal.aborted||!d.panel.open)return;
          if(doc!==e.doc)throw new Error("画板已更新，请重新审核");
          d.close();install(doc,programs);
        }catch(err){d.error(err);accept.disabled=false;}
      },"primary");
      d.foot.append(btn("取消",d.close),btn("仅启用普通动作",()=>{d.close();install(doc);}),accept);
    }
    function install(doc:typeof e.doc,programs?:Awaited<ReturnType<typeof authorizeScripts>>){
      if(doc!==e.doc||scope.signal.aborted)return;
      try{
        const plan=watchRules(doc,programs);
        if(!plan){report("当前画板没有启用的自动动作");return;}
        e.prepareInteraction=tx=>{
          try{
            const events:Activity[]=[];
            const prepared=plan(e.doc,tx,available,info=>events.push(info));
            for(const entry of events)traces.set(entry.id,entry);
            return prepared;
          }
          catch(error){reason=(error as Error).message;report(reason+"，可暂停自动联动后重试");}
        };
        rules.textContent="暂停自动联动";
      }catch(err){report((err as Error).message);}
    }
    if(auto)startRules();
    bar.append(el("strong","交互中"),btn("控件列表",list),btn("甘特图",gantt),rules,btn("退出交互",stop,"primary"));
    document.body.append(bar);
    const unsub=e.listen(()=>{if(e.generation!==generation||e.doc.schemaVersion!==9)stop();});
    const previous=canvas.style.cursor;canvas.style.cursor="pointer";
    let press:{ref:Reference;pointer:number;time:number;x:number;y:number;doc:typeof e.doc;cancelled:boolean}|undefined;
    function cancel(){
      if(press&&canvas.hasPointerCapture(press.pointer))canvas.releasePointerCapture(press.pointer);
      press=undefined;
    }
    scope.signal.addEventListener("abort",()=>{unsub();cancel();bar.remove();canvas.style.cursor=previous;},{once:true});
    window.addEventListener("keydown",event=>{
      if(event.key==="Escape"&&!event.isComposing&&!document.querySelector("dialog[open]")){
        event.stopImmediatePropagation();event.preventDefault();stop();
      }
    },opts);
    window.addEventListener("blur",cancel,opts);
    window.addEventListener("pointerdown",event=>{
      if(press&&press.pointer!==event.pointerId)press.cancelled=true;
    },opts);
    canvas.addEventListener("pointerdown",event=>{
      if(press){press.cancelled=true;event.stopImmediatePropagation();return;}
      if(event.button!==0||!event.isPrimary||e.busy||event.altKey||event.ctrlKey||event.metaKey)return;
      const ref=host.hit(event),c=ref&&e.doc.objects[ref.id]?.interaction;
      if(!ref||!c||c.sourceTopic&&ref.topicId!==c.sourceTopic)return;
      event.stopImmediatePropagation();event.preventDefault();
      canvas.focus({preventScroll:true});
      press={ref,time:event.timeStamp,pointer:event.pointerId,x:event.clientX,y:event.clientY,doc:e.doc,cancelled:false};
      canvas.setPointerCapture(event.pointerId);
    },opts);
    canvas.addEventListener("pointermove",event=>{
      if(!press||press.pointer!==event.pointerId)return;
      event.stopImmediatePropagation();
      if(Math.hypot(event.clientX-press.x,event.clientY-press.y)>7)press.cancelled=true;
    },opts);
    canvas.addEventListener("pointerup",event=>{
      if(!press||event.pointerId!==press.pointer)return;
      event.stopImmediatePropagation();event.preventDefault();
      const start=press;cancel();
      if(start.cancelled||event.timeStamp-start.time>550||start.doc!==e.doc||Math.hypot(event.clientX-start.x,event.clientY-start.y)>7)return;
      const end=host.hit(event);
      if(end?.id===start.ref.id&&end.topicId===start.ref.topicId)void run(end.id);
    },opts);
    for(const type of ["pointercancel","lostpointercapture"] as const)canvas.addEventListener(type,event=>{
      if(event.pointerId===press?.pointer)cancel();
    },opts);
    canvas.addEventListener("dblclick",event=>{
      const ref=host.hit(event as PointerEvent);
      if(ref&&e.doc.objects[ref.id]?.interaction){
        event.preventDefault();event.stopImmediatePropagation();
      }
    },opts);
  }
  function open(next:Request){
    request=next;
    if(request.gantt)gantt();
    else {stop();configure({host,request,enable,gantt,run});}
  }
  return {open};
}

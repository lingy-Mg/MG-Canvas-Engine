import {workbenchHost,type WorkbenchSource} from "./interaction-host.ts";
import {entries,entryKey,entry,getEntry,topicOf,ownerId} from "../features/interaction-entries.ts";
import {compileExtended} from "./interaction-runner.ts";
import {planCommands} from "../features/interaction-planner.ts";
import {cellLocation} from "../features/interaction-values.ts";
import {address} from "../core/binding-keys.ts";
import {rememberGenerated} from "../features/interaction-cleanup.ts";
import {TaskLinks} from "../features/interaction-links.ts";
import {Dependencies} from "../features/interaction-dependencies.ts";
import type {Transaction} from "../core/history.ts";
import type {Interaction,Reference} from "../core/interactions.ts";
import {controlField,enabled,readField,commandKind} from "../features/interaction-values.ts";
import {editInputs} from "./interaction-input.ts";
import {impacts,transactionFor,controlWrites,lookup,watchRules} from "../features/interaction-edits.ts";
import type {Activity,Write} from "../features/interaction-edits.ts";
import {manage} from "./interaction-manager.ts";
import {tableLinks} from "./interaction-table-links.ts";
import {configure} from "./interaction-config.ts";
import {openGantt} from "./interaction-gantt.ts";
import {authorizeScripts,evaluateScript} from "./interaction-runner.ts";
import {btn,dialog,el,input,kinds,labelled,names,row} from "./interaction-ui.ts";
import type {Apply,Host,Request} from "./interaction-ui.ts";

export {interactionOperation,scriptDirectory,scriptHelp} from "../features/interaction-commands.ts";
declare const __INTERACTION_STYLES__:string;
let installed=false;
const workbenches=new WeakMap<Host["editor"],ReturnType<typeof mount>>();
export function openWorkbench(source:WorkbenchSource,request:Request){
  if(!installed){
    const sheet=new CSSStyleSheet();
    sheet.replaceSync(__INTERACTION_STYLES__);
    document.adoptedStyleSheets=[...document.adoptedStyleSheets,sheet];
    installed=true;
  }
  let workbench=workbenches.get(source.editor);
  if(!workbench)workbenches.set(source.editor,workbench=mount(workbenchHost(source)));
  workbench.open(request);
}

function mount(host:Host){
  const {editor:e,canvas,signal}=host;
  const report=(message:string)=>host.notify(message,true);
  const available=(id:string)=>!!e.doc.objects[id]&&!e.isHidden(id)&&!e.isLocked(id);
  let active:AbortController|undefined,request:Request,reason="";
  const traces=new Map<string,Activity>();
  let liveLinks:TaskLinks|undefined;
  const stop=()=>{
    liveLinks=undefined;
    traces.clear();host.mask();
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
  let capture:Write[]|undefined;
  const collect=(entry:Activity,writes:readonly Write[])=>{
    if(capture){if(entry.count)capture.push(...writes.slice(-entry.count));}
    else traces.set(entry.id,entry);
  };
  function predict(tx:Transaction,preview:boolean){
    const other:Write[]=[];
    capture=other;
    try{
      const plan=e.prepareInteraction?e.prepareInteraction(tx):preview?watchRules(e.doc)?.(e.doc,tx,available,collect)??tx:tx;
      if(!plan||plan.patches.length&&!e.permitsEdit(plan))throw new Error(reason||"包含锁定或隐藏目标");
      return {plan,other};
    }finally{capture=undefined;}
  }
  function show(body:HTMLElement,plan:Transaction,direct:Write[],other:Write[]){
    const doc=e.doc,get=lookup(doc);
    for(const entries of [direct,other])for(const {target,field,from,to,leaves} of impacts(get,plan,entries)){
      const name=cellLocation(get,target)||readField(get,target,"text")?.slice(0,40)||target.topicId||target.id;
      const line=el("div",(entries===other?"自动联动 · ":"")+name+" · "+names[field]+"　"+
        (from||"（空）")+" → "+(to||"（空）")+(leaves?" · 影响 "+leaves+" 个末级任务":""),"mi-block");
      const item=doc.objects[target.id],cell=item?.kind==="table"&&target.row!==undefined?address(item,target):undefined;
      if(available(target.id)&&(target.row===undefined||cell))line.append(btn("定位",()=>{
        if(e.doc!==doc||!available(target.id))return report("画板已变化，请重新预演");
        body.closest("dialog")?.close();
        host.locate(target,cell?{anchor:cell,focus:cell}:undefined);
      }));
      body.append(line);
    }
  }
  const run=async(key:string,preview=false,clicked?:Reference)=>{
    const doc=e.doc,id=ownerId(key),c=getEntry(doc,key);
    try{
      if(!c||!available(id)||c.disabled)throw new Error("控件未启用、已锁定或隐藏");
      if(c.links&&!c.command){stop();tableLinks(host,enable,c.links[0]?.cell);return;}
      if(["progress","display"].includes(c.kind))return;
      const get=lookup(doc);
      if(!enabled(get,id,c)||c.settings?.readOnly)throw new Error("控件只读或条件不满足");
      const cmd=commandKind(c),activation=e.prepareInteraction;
      if(cmd==="outline"||cmd==="focus"||cmd==="filter"){
        if(!c.target||c.target.lost||!available(c.target.id))throw new Error("目标已失效、锁定或隐藏");
        if(preview){report("仅预演 · "+({outline:"打开主题大纲",focus:"打开输入控件",filter:"筛选甘特图"})[cmd]);return;}
        if(cmd==="outline")host.outline(c.target);
        else if(cmd==="filter")gantt(c);
        else{
          const destination=get(c.target.id)?.interaction;
          if(!destination||destination.command&&destination.command!=="set"||!["form","select","radio","multi","text","textarea","number","range","date","dates","variable"].includes(destination.kind))
            throw new Error("请选择有效的输入控件");
          host.locate(c.target);await run(c.target.id);
        }
        return;
      }
      if(cmd==="locate"||cmd==="gantt"||c.kind==="gantt"||cmd==="child"){
        if(preview){report("仅预演 · "+(cmd==="locate"?"定位":"child"===cmd?"新增子任务":"打开甘特图"));return;}
        if(c.target?.lost)throw new Error("目标已失效");
        if(cmd==="locate"&&c.target)host.locate(c.target);
        else if(cmd==="child"){
          if(!c.target?.topicId||c.target.columnId)throw new Error("请选择父主题");
          const ref=c.target,d=dialog(host,"新增子任务","mi-small"),name=input(""),date=input("","date"),end=input("","date");
          d.body.append(el("p","父项 · "+readField(get,ref,"text")),labelled("任务名",name),row(labelled("开始日",date),labelled("结束日",end)));
          d.foot.append(btn("取消",d.close),btn("确认创建",()=>{
            if(!name.value.trim()||doc!==e.doc||!available(ref.id)||!host.child(ref,name.value,date.value,end.value))return d.error("请检查名称、日期、父项及画板状态");
            d.close();
          },"primary"));name.focus();
        }else gantt(c);
        return;
      }
      if(cmd==="script"){
        const d=dialog(host,"脚本预演");
        const locks=e.lockRevision,visibility=e.visibilityRevision,revision=e.history.revision;
        const code=el("details");code.append(el("summary","查看脚本"),el("pre",c.script));
        d.body.append(code,el("p","只会在确认后应用本次改动。"));
        d.foot.append(btn("取消",d.close));
        try{
          if(c.version===2){
            const program=await compileExtended(c,get,d.signal);
            if(!d.panel.open)return;
            if(doc!==e.doc||activation!==e.prepareInteraction||locks!==e.lockRevision||visibility!==e.visibilityRevision)
              throw new Error("画板或权限已变化，请重新预演");
            const staged=planCommands(doc,key,c,program,available,host.native,{linkReader:liveLinks,selection:host.selection,clicked});
            // Yield between native planning and history validation on large boards.
            if(doc.order.length>=10000&&staged.tx.patches.length){
              await new Promise(resolve=>setTimeout(resolve,0));
              if(!d.panel.open||d.signal.aborted)return;
              if(doc!==e.doc||activation!==e.prepareInteraction||locks!==e.lockRevision||visibility!==e.visibilityRevision||revision!==e.history.revision)
                throw new Error("画板或权限已变化，请重新预演");
            }
            const {plan,other}=predict(staged.tx,preview),confirmed=e.prepareConfirmation(plan);
            const {change,after,losses}=confirmed;
            const guard=staged.request&&host.guard(staged.request.action);
            if(guard)d.body.append(el("p",guard.summary));
            d.body.append(el("p","新增 "+change.added.length+" · 修改 "+change.updated.length+" · 移除 "+change.removed.length));
            for(const line of staged.details)d.body.append(el("div",line,"mi-block"));
            for(const [desc,ids] of [["新增",change.added],["移除",change.removed],["失效引用",losses??[]]] as const)
              for(const key of ids)d.body.append(el("div",desc+" · "+(readField(lookup(desc==="移除"?doc:after),{id:key},"text")||key)));
            show(d.body,plan,[...staged.writes,...staged.rangeWrites],other);
            if(!preview)d.foot.append(btn(staged.request?"确认"+staged.request.caption:"确认应用",()=>{
              try{
                guard?.check();
                if(liveLinks)for(const id of [...change.added,...change.updated,...change.removed]){
                  const next=after.objects[id]?.interaction;
                  if(next?.links!==doc.objects[id]?.interaction?.links)liveLinks.approve(id,next);
                }
                confirmed.commit();
                if(staged.generated.length)rememberGenerated(doc,after,staged.generated);
                d.close();
                if(staged.request){
                  const {action,attachment}=staged.request;
                  // Native text entry stays in the current session so the edit and its bindings undo together.
                  if(action!=="edit")stop();
                  if(!host.request(action,attachment))report("工作台操作在当前平台不可用，或请先结束正在进行的编辑");
                  return;
                }
                for(const {name,ref,range,ids,query} of staged.views){
                  if(ids)e.selectObjects(ids);
                  else if(name==="view.select")e.select(ref.id);
                  else if(name==="view.hide")e.setLayerVisibility([ref.id],false);
                  else if(name==="view.focus")void run(ref.id);
                  else if(name==="view.outline")host.outline(ref,query);
                  else if(name==="view.gantt")gantt({...c,kind:"gantt",target:ref,aliases:{}});
                  else host.locate(ref,range);
                }
              }catch(error){d.error(error);}
            },"primary"));
            return;
          }
          const writes=await evaluateScript(c,get,available,d.signal);
          if(!d.panel.open)return;
          const tx=transactionFor(get,writes,"脚本联动");
          if(e.doc!==doc||activation!==e.prepareInteraction)throw new Error("画板或授权已变化，请重新预演");
          const {plan:planned,other}=predict(tx,preview);
          if(!tx.patches.length){d.error("没有变化");return;}
          show(d.body,planned,writes,other);
          d.body.append(el("p","含已启用的自动联动，共更新 "+planned.patches.length+" 个对象。"));
          if(!preview)d.foot.append(btn("确认应用",()=>{
            try{
              if(doc!==e.doc||activation!==e.prepareInteraction||!available(id)||locks!==e.lockRevision||visibility!==e.visibilityRevision||revision!==e.history.revision)
                throw new Error("画板或权限已变化，请重新预演");
              apply(writes,"执行控件脚本");d.close();
            }catch(err){d.error(err);}
          },"primary"));
        }catch(err){d.error(err);}
        return;
      }
      const send=(writes:Write[],done?:()=>void)=>{
        if(!available(id)||doc!==e.doc)throw new Error("画板已变化，请重试");
        const commit=()=>{
          if(!available(id)||doc!==e.doc)throw new Error("画板已变化，请重试");
          if(!apply(writes,"操作"+kinds[c.kind]))report("当前值没有变化");
        };
        if(!preview&&!c.settings?.confirm&&c.kind!=="form"){commit();done?.();return;}
        const locks=e.lockRevision,visibility=e.visibilityRevision,revision=e.history.revision;
        const {plan,other}=predict(transactionFor(get,writes),preview);
        const d=dialog(host,preview?"联动预演":"确认修改");
        d.body.append(el("p",c.settings?.confirm||"预计修改 "+plan.patches.length+" 个对象"));
        show(d.body,plan,writes,other);
        if(preview)d.body.append(el("p","试算包含普通动作和本次已授权的自动脚本。"));
        d.foot.append(btn("取消",d.close));
        if(!preview)d.foot.append(btn("确认应用",()=>{
          try{
            if(activation!==e.prepareInteraction||locks!==e.lockRevision||visibility!==e.visibilityRevision||revision!==e.history.revision)
              throw new Error("画板或权限已更新，请返回检查输入");
            commit();d.close();done?.();
          }catch(error){d.error(error);}
        },"primary"));
      };
      if(["checkbox","switch","task","hotspot","button"].includes(c.kind))send(controlWrites(get,id,undefined,undefined,undefined,c));
      else editInputs(host,id,c,send);
    }catch(error){report((error as Error).message);}
  };
  const gantt=(control?:Interaction)=>openGantt(host,apply,()=>{
    stop();configure({host,request:{point:request.point},enable,gantt,run,list,newTask:true});
  },control?.target??(request.id?{id:request.id,topicId:request.topicId}:undefined),control);
  const list=()=>manage(host,traces,(id,seed)=>{
    stop();configure({host,request:{point:request.point,...(id?{id:ownerId(id),topicId:topicOf(id),hotspot:!!topicOf(id)}:{})},enable,gantt,run,newTask:false,seed,list});
  },id=>void run(id));

  function enable(auto:boolean){
    stop();
    const scope=active=new AbortController(),generation=e.generation;
    const opts={capture:true,signal:scope.signal};
    const bar=el("div","","mi-bar");
    const rules=btn("开启自动联动",()=>{
      if(e.prepareInteraction){e.prepareInteraction=undefined;liveLinks=undefined;rules.textContent="开启自动联动";}
      else startRules();
    });
    function startRules(){
      const doc=e.doc,items:[string,Interaction][]=[];
      for(const [key,c] of entries(doc))if(c.trigger&&!c.disabled)items.push([key,c]);
      if(!items.length){install(doc);return;}
      const d=dialog(host,"审核自动脚本");
      const pageSize=24,chosen=new Set(items.length<=128?items.map(([id])=>id):[]),rows=el("div","","mi-block"),total=el("span");
      let page=0;
      const back=btn("上一页",()=>{page--;show();}),next=btn("下一页",()=>{page++;show();});
      const count=()=>total.textContent="已选 "+chosen.size+" / "+items.length+" · 第 "+(page+1)+" 页";
      function show(){
        rows.replaceChildren();back.disabled=!page;next.disabled=(page+1)*pageSize>=items.length;count();
        for(const [id,c] of items.slice(page*pageSize,(page+1)*pageSize)){
          const detail=el("details"),check=input("","checkbox");
          check.checked=chosen.has(id);check.setAttribute("aria-label","授权 "+id);
          check.onchange=()=>{if(check.checked)chosen.add(id);else chosen.delete(id);count();};
          detail.append(el("summary",(readField(lookup(doc),{id:ownerId(id),topicId:topicOf(id)},"text")||id).slice(0,48)+" · "+names[controlField(c)]),
            el("pre",c.script),el("pre",JSON.stringify({target:c.target,...c.aliases,param:c.parameters,retain:c.retain,outputs:c.outputs},null,2)));
          rows.append(row(check,detail));
        }
      }
      show();
      d.body.append(el("p","仅授权勾选项。每次最多 128 项，在本次交互中响应字段变化，退出或暂停后失效。"),
        row(total,back,next,btn("清空选择",()=>{chosen.clear();show();})),rows);
      const accept=btn("授权本次自动脚本",async()=>{
        try{
          if(!chosen.size||chosen.size>128)throw new Error("一次请选择 1 至 128 个脚本");
          const selected=items.filter(([id])=>chosen.has(id));
          if(selected.some(([id])=>!available(ownerId(id))))throw new Error("勾选了已锁定或隐藏的脚本");
          accept.disabled=true;
          const programs=await authorizeScripts(selected,lookup(doc),d.signal);
          if(selected.length!==chosen.size||selected.some(([id])=>!chosen.has(id)))throw new Error("勾选已变化，请重新授权");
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
        const nextLinks=new TaskLinks(),plan=watchRules(doc,programs,nextLinks);
        if(!plan){report("当前画板没有启用的自动动作");return;}
        liveLinks=nextLinks;
        e.prepareInteraction=tx=>{
          try{
            return plan(e.doc,tx,available,collect);
          }
          catch(error){reason=(error as Error).message;report(reason+"，可暂停自动联动后重试");}
        };
        rules.textContent="暂停自动联动";
      }catch(err){report((err as Error).message);}
    }
    if(auto)startRules();
    bar.append(el("strong","交互中"),btn("控件列表",list),btn("甘特图",gantt),rules,btn("退出交互",stop,"primary"));
    document.body.append(bar);
    const gates=new Dependencies<string>(),masked=new Set<string>();
    let doc=e.doc,visibility=e.visibilityRevision,locks=e.lockRevision,keys:string[]|undefined;
    function register(id:string,c:Interaction,remove=false){
      if(c.hotspots)for(const extra of c.hotspots)register(id,extra,remove);
      if(!c.settings?.when)return;
      const gate=c.aliases?.gate;
      gates.track(id,gate??c.target??{id},gate?"gate":controlField(c),remove);
    }
    function refresh(ids:Iterable<string>,force=false){
      let dirty=force;
      const get=lookup(doc);
      for(const id of ids){
        const c=get(id)?.interaction,hide=!c?.sourceTopic&&!!c?.settings?.hide&&!enabled(get,id,c);
        if(hide===masked.has(id))continue;
        if(hide)masked.add(id);else masked.delete(id);
        dirty=true;
      }
      if(dirty)host.mask(masked.size?new Set([...e.hiddenIds,...masked]):undefined);
    }
    for(const id of doc.order){
      const c=doc.objects[id].interaction;
      if(c)register(id,c);
    }
    if(gates.size)refresh(doc.order);
    const unsub=e.listen(change=>{
      if(e.generation!==generation||e.doc.schemaVersion<9)return stop();
      const visible=visibility!==e.visibilityRevision;
      if(visible||locks!==e.lockRevision){keys=undefined;visibility=e.visibilityRevision;locks=e.lockRevision;}
      if(doc===e.doc){if(visible&&masked.size)refresh([],true);return;}
      const prev=doc,base=lookup(prev),get=lookup(doc=e.doc),affected=new Set<string>();
      if(!change||change.orderChanged)keys=undefined;
      const changed=change?[...change.added,...change.updated,...change.removed]:new Set([...prev.order,...doc.order]);
      for(const id of changed){
        gates.changes(id,base,get,key=>affected.add(key));
        const before=base(id)?.interaction,after=get(id)?.interaction;
        if(before===after)continue;
        if(liveLinks&&(before?.links!==after?.links||before?.disabled!==after?.disabled))liveLinks.refresh(id,after);
        if(before)register(id,before,true);
        if(after)register(id,after);
        affected.add(id);
      }
      if(affected.size)keys=undefined;
      refresh(affected,visible&&!!masked.size);
    });
    const previous=canvas.style.cursor;canvas.style.cursor="pointer";
    let press:{ref:Reference;pointer:number;time:number;x:number;y:number;doc:typeof e.doc;cancelled:boolean}|undefined;
    function cancel(){
      if(press&&canvas.hasPointerCapture(press.pointer))canvas.releasePointerCapture(press.pointer);
      press=undefined;
    }
    scope.signal.addEventListener("abort",()=>{unsub();cancel();bar.remove();canvas.style.cursor=previous;},{once:true});
    let focused="";
    window.addEventListener("keydown",event=>{
      if(event.isComposing||event.keyCode===229||document.querySelector("dialog[open]")||event.target instanceof HTMLInputElement||event.target instanceof HTMLTextAreaElement)return;
      if(event.key==="Tab"&&(event.target===canvas||event.target===document.body)){
        keys??=Array.from(entries(e.doc)).filter(([key,c])=>!c.disabled&&!c.settings?.readOnly&&
          available(ownerId(key))&&enabled(lookup(e.doc),ownerId(key),c))
          .sort(([,a],[,b])=>(a.settings?.order??Infinity)-(b.settings?.order??Infinity)).map(([key])=>key);
        if(!keys.length)return;
        const index=keys.indexOf(focused);
        if(index>=0&&(event.shiftKey?index===0:index===keys.length-1)){focused="";rules.focus();event.preventDefault();return;}
        focused=keys[index<0?(event.shiftKey?keys.length-1:0):index+(event.shiftKey?-1:1)];
        event.stopImmediatePropagation();event.preventDefault();
        const ref={id:ownerId(focused),topicId:topicOf(focused)};
        host.locate(ref);canvas.focus({preventScroll:true});
        report(readField(lookup(e.doc),ref,"text")||focused);return;
      }
      if(focused&&event.target===canvas&&(event.key==="Enter"||event.key===" ")){
        event.stopImmediatePropagation();event.preventDefault();
        if(!event.repeat){
          const id=ownerId(focused),cell=host.selection(id)?.focus;
          const ref={id,...cell};
          if(e.doc.objects[id]?.kind==="table"&&!clicked(ref))report("请先选中操作列的数据格");
          else void run(focused,false,cell?ref:undefined);
        }
        return;
      }
      if(event.key==="Escape"&&!event.isComposing&&!document.querySelector("dialog[open]")){
        event.stopImmediatePropagation();event.preventDefault();stop();
      }
    },opts);
    window.addEventListener("blur",cancel,opts);
    window.addEventListener("pointerdown",event=>{
      focused="";
      if(press&&press.pointer!==event.pointerId)press.cancelled=true;
    },opts);
    function clicked(ref:Reference){
      const c=e.doc.objects[ref.id]?.interaction;
      const found=entry(c,ref.topicId)??entry(c);
      const origin=found?.version===2&&found.command==="script"&&found.aliases?.actionColumn;
      if(origin){
        const table=e.doc.objects[ref.id];
        const pos=table?.kind==="table"&&origin.id===table.id&&address(table,origin);
        if(!pos||ref.col!==pos.col||ref.row===undefined||ref.row<pos.row)return;
      }
      // A binding by itself must leave native table and topic editing available.
      return found?.links&&!found.command?undefined:found;
    }
    canvas.addEventListener("pointerdown",event=>{
      if(press){press.cancelled=true;event.stopImmediatePropagation();return;}
      if(event.button!==0||!event.isPrimary||e.busy||event.altKey||event.ctrlKey||event.metaKey)return;
      const ref=host.hit(event);
      if(!ref||!clicked(ref))return;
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
      if(end?.id===start.ref.id&&end.topicId===start.ref.topicId&&end.row===start.ref.row&&end.col===start.ref.col)
        void run(entryKey(end.id,clicked(end)?.sourceTopic),false,end);
    },opts);
    for(const type of ["pointercancel","lostpointercapture"] as const)canvas.addEventListener(type,event=>{
      if(event.pointerId===press?.pointer)cancel();
    },opts);
    canvas.addEventListener("dblclick",event=>{
      const ref=host.hit(event as PointerEvent);
      if(ref&&clicked(ref)){
        event.preventDefault();event.stopImmediatePropagation();
      }
    },opts);
  }
  function open(next:Request){
    request=next;
    if(request.gantt)gantt();
    else {stop();configure({host,request,enable,gantt,run,list});}
  }
  return {open};
}

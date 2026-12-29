import {tr} from "./i18n.ts";
import {workbenchHost,type WorkbenchSource} from "./interaction-host.ts";
import {objectDirectory} from "./component-code.ts";
import {activateProgram} from "../features/interaction-programs.ts";
import {componentSource} from "../features/component-code.ts";
import {automationSession} from "./automation-session.ts";
import {openProgramStudio} from "./program-studio.ts";
import {openComponents} from "./component-drawer.ts";
import {componentSurface} from "./component-surface.ts";
import {printFace} from "./print-component.ts";
import {timelineScript} from "../features/interaction-animation.ts";
import {isComponent,isComponentOrGantt} from "../features/components.ts";
import {isGantt} from "../core/document.ts";
import {entries,getEntry,ownerId,topicOf} from "../features/interaction-entries.ts";
import {compileExtended} from "./interaction-runner.ts";
import {planCommands} from "../features/interaction-planner.ts";
import {cellLocation,controlField,enabled,readField,commandKind} from "../features/interaction-values.ts";
import {address} from "../core/binding-keys.ts";
import {rememberGenerated} from "../features/interaction-cleanup.ts";
import {TaskLinks} from "../features/interaction-links.ts";
import {Dependencies} from "../features/interaction-dependencies.ts";
import type {Transaction} from "../core/history.ts";
import type {Interaction} from "../core/interactions.ts";
import {editInputs} from "./interaction-input.ts";
import {impacts,transactionFor,controlWrites,lookup} from "../features/interaction-edits.ts";
import type {Write} from "../features/interaction-edits.ts";
import {signature,watchRules,type Activity} from "../features/interaction-rules.ts";
import {manage} from "./interaction-manager.ts";
import {tableLinks} from "./interaction-table-links.ts";
import {configure} from "./interaction-config.ts";
import {ganttSettings} from "./interaction-gantt-settings.ts";
import {authorizeScripts,evaluateScript} from "./interaction-runner.ts";
import {componentName} from "../features/component-catalog.ts";
import {btn,dialog,el,input,labelled,names,row} from "./interaction-ui.ts";
import type {Apply,Host,Request} from "./interaction-ui.ts";

// The web bundler resolves the lazy commands import to this same entry.
// Keep every command available in the browser as well as the disk CLI.
export * from "../features/interaction-commands.ts";
import {todoSurface} from "./todo-surface.ts";
import {tierEditor} from "./tier-editor.ts";

export function openTierList(...args:Parameters<typeof tierEditor>){
  installStyles();
  tierEditor(...args);
}

export function mountTodos(host:Parameters<typeof todoSurface>[0]){
  installStyles();
  return todoSurface(host);
}

export {applyLanguage} from "./i18n.ts";
export {sampleAppSheet} from "../features/interaction-snapshot.ts";
declare const __INTERACTION_STYLES__:string;
let installed=false;
const workbenches=new WeakMap<Host["editor"],ReturnType<typeof mount>>();
function applyFields({editor:e}:Host,commit?:(tx:Transaction)=>void):Apply{
  return (writes,label)=>{
    if(writes.some(({target:{id}})=>!e.doc.objects[id]||e.isHidden(id)||e.isLocked(id)))throw new Error(tr("目标已删除、锁定或隐藏"));
    const tx=transactionFor(lookup(e.doc),writes,label);
    if(!tx.patches.length)return false;
    if(commit)commit(tx);
    else if(!e.commitEdit(tx,e.generation))throw new Error(tr("画板未更新，请检查输入、锁定或隐藏状态"));
    return true;
  };
}
function installStyles(){
  if(!installed){
    const sheet=new CSSStyleSheet();
    sheet.replaceSync(__INTERACTION_STYLES__);
    document.adoptedStyleSheets=[...document.adoptedStyleSheets,sheet];
    installed=true;
  }
}

// The print path may run before the first component frame. It can load
// the face styles without creating a program session or starting automation.
export function printControls(editor:Host["editor"],canvas:HTMLCanvasElement){
  installStyles();
  const surface=workbenches.get(editor)?.surface;
  return (id:string)=>{
    const item=editor.doc.objects[id];
    if(isComponent(item))return printFace(item,editor,canvas,surface?.face(id),surface?.playback);
  };
}

export function openWorkbench(source:WorkbenchSource,request:Request){
  installStyles();
  let workbench=workbenches.get(source.editor);
  // Only legacy windows with an explicit open script need the preview runtime.
  const item=request.id?source.editor.doc.objects[request.id]:undefined;
  const scripted=source.editor.programmingEnabled&&isGantt(item)&&item.interaction.command==="script"&&item.interaction.script;
  if(request.kind==="gantt-settings"||request.kind==="gantt"&&!scripted){
    if(request.kind==="gantt-settings"){
      if(isGantt(item)&&!source.editor.isLocked(item.id)&&!source.editor.isHidden(item.id))ganttSettings(workbenchHost(source),item);
    }else source.showGantt(request.point,item?.interaction,request.id,request.task);
    return workbench?.read;
  }
  // The material library works independently, including when programming
  // is switched off. Do not mount control surfaces or a program session.
  if(!source.editor.programmingEnabled&&(request.palette||request.kind)){
    if(request.kind!=="automation")openComponents(workbenchHost(source),request.kind==="components",request.kind==="restore");
    return workbench?.read;
  }
  if(!workbench){
    workbenches.set(source.editor,workbench=mount(workbenchHost(source)));
    source.signal.addEventListener("abort",()=>workbenches.delete(source.editor),{once:true});
  }
  workbench.open(request);
  return workbench.read;
}

function mount(host:Host){
  const {editor:e,signal}=host;
  const report=(message:string)=>host.notify(message,true);
  const automation=automationSession(host);
  const available=(id:string)=>!!e.doc.objects[id]&&!e.isHidden(id)&&!e.isLocked(id);
  let request:Request,reason="";
  const traces=new Map<string,Activity>();
  let liveLinks:TaskLinks|undefined;
  let authorization:Awaited<ReturnType<typeof authorizeScripts>>|undefined;
  function reset(){
    liveLinks=undefined;authorization=undefined;
    traces.clear();host.mask();e.prepareInteraction=undefined;
  }
  signal.addEventListener("abort",reset,{once:true});
  const apply=applyFields(host,tx=>{
    reason="";
    if(!e.commitEdit(tx,e.generation))throw new Error(reason||tr("画板未更新，请检查输入、锁定或隐藏状态"));
  });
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
      if(!plan||plan.patches.length&&!e.permitsEdit(plan))throw new Error(reason||tr("包含锁定或隐藏目标"));
      return {plan,other};
    }finally{capture=undefined;}
  }
  function show(body:HTMLElement,plan:Transaction,direct:Write[],other:Write[]){
    const doc=e.doc,get=lookup(doc);
    for(const entries of [direct,other])for(const {target,field,from,to,leaves} of impacts(get,plan,entries)){
      const name=cellLocation(get,target)||readField(get,target,"text")?.slice(0,40)||target.topicId||target.id;
      const line=el("div",(entries===other?tr("自动联动 · "):"")+name+" · "+names[field]+"　"+
        (from||tr("（空）"))+" → "+(to||tr("（空）"))+(leaves?tr(" · 影响 ")+leaves+tr(" 个末级任务"):""),"mi-block");
      const item=doc.objects[target.id],cell=item?.kind==="table"&&target.row!==undefined?address(item,target):undefined;
      if(available(target.id)&&(target.row===undefined||cell))line.append(btn(tr("定位"),()=>{
        if(e.doc!==doc||!available(target.id))return report(tr("画板已变化，请重新预演"));
        body.closest("dialog")?.close();
        host.locate(target,cell?{anchor:cell,focus:cell}:undefined);
      }));
      body.append(line);
    }
  }
  const run=async(key:string,preview=false,inline?:{value:string;end?:string})=>{
    const doc=e.doc,id=ownerId(key),c=getEntry(doc,key);
    if(signal.aborted)return;
    if(!e.programmingEnabled)return;
    try{
      if(!c||key!==id||!isComponentOrGantt(doc.objects[id])||!available(id)||c.disabled)throw new Error(tr("控件未启用、已锁定或隐藏"));
      if(["progress","display"].includes(c.kind)&&c.command!=="script")return;
      const get=lookup(doc);
      if(!enabled(get,id,c)||c.settings?.readOnly||c.settings?.feedback==="loading")throw new Error(tr("控件只读或条件不满足"));
      if(!preview&&automation.handle(id,inline?.value))return;
      const cmd=commandKind(c),activation=e.prepareInteraction;
      const openTarget=async(command:"outline"|"focus"|"filter")=>{
        if(!c.target||c.target.lost||!available(c.target.id))throw new Error(tr("目标已失效、锁定或隐藏"));
        if(preview){report(tr("仅预演 · ")+({outline:tr("打开主题大纲"),focus:tr("打开输入控件"),filter:tr("筛选甘特图")})[command]);return;}
        if(command==="outline")host.outline(c.target);
        else if(command==="filter")gantt(c);
        else{
          const destination=get(c.target.id)?.interaction;
          if(!destination||destination.command&&destination.command!=="set"||!["form","select","radio","multi","text","textarea","number","range","date","dates","variable"].includes(destination.kind))
            throw new Error(tr("请选择有效的输入控件"));
          host.locate(c.target);await run(c.target.id);
        }
      };
      const showTask=()=>{
        if(preview){report(tr("仅预演 · ")+(cmd==="locate"?tr("定位"):"child"===cmd?tr("新增子任务"):tr("打开甘特图")));return;}
        if(c.target?.lost)throw new Error(tr("目标已失效"));
        if(cmd==="locate"&&c.target)host.locate(c.target);
        else if(cmd==="child"){
          if(!c.target?.topicId)throw new Error(tr("请选择父主题"));
          const ref=c.target,d=dialog(host,tr("新增子任务"),"mi-small"),name=input(""),date=input("","date"),end=input("","date");
          d.body.append(el("p",tr("父项 · ")+readField(get,ref,"text")),labelled(tr("任务名"),name),row(labelled(tr("开始日"),date),labelled(tr("结束日"),end)));
          d.foot.append(btn(tr("取消"),d.close),btn(tr("确认创建"),()=>{
            if(!name.value.trim()||doc!==e.doc||!available(ref.id)||!host.child(ref,name.value,date.value,end.value))return d.error(tr("请检查名称、日期、父项及画板状态"));
            d.close();
          },"primary"));name.focus();
        }else gantt(c);
      };
      if(cmd==="outline"||cmd==="focus"||cmd==="filter"){await openTarget(cmd);return;}
      if(cmd==="locate"||cmd==="gantt"||c.kind==="gantt"&&cmd!=="script"||cmd==="child")return showTask();
      const runScript=async()=>{
        if(timelineScript(c)){
          await surface.playback.play(id,c,preview);
          return;
        }
        const d=dialog(host,tr("脚本预演"));
        const locks=e.lockRevision,visibility=e.visibilityRevision,revision=e.history.revision;
        const code=el("details");code.append(el("summary",tr("查看脚本")),el("pre",componentSource(doc,c)));
        d.body.append(code,el("p",tr("只会在确认后应用本次改动。")));
        d.foot.append(btn(tr("取消"),d.close));
        try{
          const previewExtended=async()=>{
            const program=await compileExtended(c,get,d.signal);
            if(!d.panel.open)return;
            if(doc!==e.doc||activation!==e.prepareInteraction||locks!==e.lockRevision||visibility!==e.visibilityRevision)
              throw new Error(tr("画板或权限已变化，请重新预演"));
            const staged=planCommands(doc,key,c,program,available,host.native,{linkReader:liveLinks,selection:host.selection});
            // Yield between native planning and history validation on large boards.
            if(doc.order.length>=10000&&staged.tx.patches.length){
              await new Promise(resolve=>setTimeout(resolve,0));
              if(!d.panel.open||d.signal.aborted)return;
              if(doc!==e.doc||activation!==e.prepareInteraction||locks!==e.lockRevision||visibility!==e.visibilityRevision||revision!==e.history.revision)
                throw new Error(tr("画板或权限已变化，请重新预演"));
            }
            const {plan,other}=predict(staged.tx,preview),confirmed=e.prepareConfirmation(plan);
            const {change,after,losses}=confirmed;
            const guard=staged.request&&host.guard(staged.request.action);
            if(guard)d.body.append(el("p",guard.summary));
            d.body.append(el("p",tr("新增 ")+change.added.length+tr(" · 修改 ")+change.updated.length+tr(" · 移除 ")+change.removed.length));
            for(const line of staged.details)d.body.append(el("div",line,"mi-block"));
            for(const [desc,ids] of [[tr("新增"),change.added],[tr("移除"),change.removed],[tr("失效引用"),losses??[]]] as const)
              for(const key of ids)d.body.append(el("div",desc+" · "+(readField(lookup(desc===tr("移除")?doc:after),{id:key},"text")||key)));
            show(d.body,plan,[...staged.writes,...staged.rangeWrites],other);
            if(!preview)d.foot.append(btn(staged.request?tr("确认")+staged.request.caption:tr("确认应用"),()=>{
              try{
                guard?.check();
                if(liveLinks)for(const id of [...change.added,...change.updated,...change.removed]){
                  const next=after.objects[id]?.interaction;
                  if(next?.links!==doc.objects[id]?.interaction?.links)liveLinks.approve(id,next);
                }
                confirmed.commit();
                if(staged.generated.length)rememberGenerated(doc,after,staged.generated);
                d.close();
                if(c.kind==="gantt")host.showGantt(request.point,c,id);
                if(staged.request){
                  const {action,attachment}=staged.request;
                  if(!host.request(action,attachment))report(tr("工作台操作在当前平台不可用，或请先结束正在进行的编辑"));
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
          };
          if(c.version===2){await previewExtended();return;}
          const writes=await evaluateScript(c,get,available,d.signal);
          if(!d.panel.open)return;
          const tx=transactionFor(get,writes,tr("脚本联动"));
          if(e.doc!==doc||activation!==e.prepareInteraction)throw new Error(tr("画板或授权已变化，请重新预演"));
          const {plan:planned,other}=predict(tx,preview);
          if(!tx.patches.length){d.error(tr("没有变化"));return;}
          show(d.body,planned,writes,other);
          d.body.append(el("p",tr("含已启用的自动联动，共更新 ")+planned.patches.length+tr(" 个对象。")));
          if(!preview)d.foot.append(btn(tr("确认应用"),()=>{
            try{
              if(doc!==e.doc||activation!==e.prepareInteraction||!available(id)||locks!==e.lockRevision||visibility!==e.visibilityRevision||revision!==e.history.revision)
                throw new Error(tr("画板或权限已变化，请重新预演"));
              apply(writes,tr("执行控件脚本"));d.close();
              if(c.kind==="gantt")host.showGantt(request.point,c,id);
            }catch(err){d.error(err);}
          },"primary"));
        }catch(err){d.error(err);}
      };
      if(cmd==="script"){await runScript();return;}
      const send=(writes:Write[],done?:()=>void)=>{
        if(!available(id)||doc!==e.doc)throw new Error(tr("画板已变化，请重试"));
        const commit=()=>{
          if(!available(id)||doc!==e.doc)throw new Error(tr("画板已变化，请重试"));
          if(!apply(writes,tr("操作")+componentName(c)))report(tr("当前值没有变化"));
        };
        if(!preview&&!c.settings?.confirm){commit();done?.();return;}
        const locks=e.lockRevision,visibility=e.visibilityRevision,revision=e.history.revision;
        const {plan,other}=predict(transactionFor(get,writes),preview);
        const d=dialog(host,preview?tr("联动预演"):tr("确认修改"));
        d.body.append(el("p",c.settings?.confirm||tr("预计修改 ")+plan.patches.length+tr(" 个对象")));
        show(d.body,plan,writes,other);
        if(preview)d.body.append(el("p",tr("试算包含普通动作和本次已授权的自动脚本。")));
        d.foot.append(btn(tr("取消"),d.close));
        if(!preview)d.foot.append(btn(tr("确认应用"),()=>{
          try{
            if(activation!==e.prepareInteraction||locks!==e.lockRevision||visibility!==e.visibilityRevision||revision!==e.history.revision)
              throw new Error(tr("画板或权限已更新，请返回检查输入"));
            commit();d.close();done?.();
          }catch(error){d.error(error);}
        },"primary"));
      };
      if(inline)send(controlWrites(get,id,inline.value,inline.end,undefined,c));
      else if(["checkbox","switch","task","button"].includes(c.kind))send(controlWrites(get,id,undefined,undefined,undefined,c));
      else editInputs(host,id,c,(writes,done)=>{
        if(c.kind==="form"&&c.trigger)writes.push({target:{id},field:"value",value:String((Number(c.value)||0)+1)});
        send(writes,done);
      });
    }catch(error){report((error as Error).message);}
  };
  const gantt=(control?:Interaction)=>host.showGantt(request.point,control);
  const advanced=(id?:string,seed?:Interaction)=>{
    if(id&&!isComponent(e.doc.objects[id]))return report(tr("请先选择独立组件"));
    configure({host,request:{point:request.point,id},run,seed});
  };
  const list=()=>manage(host,traces,advanced,id=>void run(id));
  function enable(){install(e.doc);}
    function startRules(){
      const doc=e.doc,items:[string,Interaction][]=[];
      for(const [key,c] of entries(doc))if(c.trigger&&!c.disabled&&isComponent(doc.objects[key]))items.push([key,c]);
      if(!items.length){report(tr("没有需要授权的自动脚本"));return;}
      const d=dialog(host,tr("审核自动脚本"));
      const pageSize=24,chosen=new Set(items.length<=128?items.map(([id])=>id):[]),rows=el("div","","mi-block"),total=el("span");
      let page=0;
      const back=btn(tr("上一页"),()=>{page--;show();}),next=btn(tr("下一页"),()=>{page++;show();});
      const count=()=>total.textContent=tr("已选 ")+chosen.size+" / "+items.length+" · "+tr("第 {n} 页").replace("{n}",String(page+1));
      function show(){
        rows.replaceChildren();back.disabled=!page;next.disabled=(page+1)*pageSize>=items.length;count();
        for(const [id,c] of items.slice(page*pageSize,(page+1)*pageSize)){
          const detail=el("details"),check=input("","checkbox");
          check.checked=chosen.has(id);check.setAttribute("aria-label",tr("授权 ")+id);
          check.onchange=()=>{if(check.checked)chosen.add(id);else chosen.delete(id);count();};
          detail.append(el("summary",(readField(lookup(doc),{id:ownerId(id),topicId:topicOf(id)},"text")||id).slice(0,48)+" · "+names[controlField(c)]),
            el("pre",componentSource(doc,c)),el("pre",JSON.stringify({param:c.parameters,retain:c.retain,outputs:c.outputs},null,2)));
          rows.append(row(check,detail));
        }
      }
      show();
      d.body.append(el("p",tr("仅授权勾选项。每次最多 128 项，在当前画板响应字段变化，关闭画板或撤销授权后失效。")),
        row(total,back,next,btn(tr("清空选择"),()=>{chosen.clear();show();})),rows);
      const accept=btn(tr("授权本次自动脚本"),async()=>{
        try{
          if(!chosen.size||chosen.size>128)throw new Error(tr("一次请选择 1 至 128 个脚本"));
          const selected=items.filter(([id])=>chosen.has(id));
          if(selected.some(([id])=>!available(ownerId(id))))throw new Error(tr("勾选了已锁定或隐藏的脚本"));
          accept.disabled=true;
          const programs=await authorizeScripts(selected,lookup(doc),d.signal);
          if(selected.length!==chosen.size||selected.some(([id])=>!chosen.has(id)))throw new Error(tr("勾选已变化，请重新授权"));
          if(signal.aborted||!d.panel.open)return;
          if(doc!==e.doc)throw new Error(tr("画板已更新，请重新审核"));
          d.close();install(doc,programs);
        }catch(err){d.error(err);accept.disabled=false;}
      },"primary");
      d.foot.append(btn(tr("取消"),d.close),btn(tr("仅启用普通动作"),()=>{d.close();install(doc);}),accept);
    }
    function install(doc:typeof e.doc,programs?:Awaited<ReturnType<typeof authorizeScripts>>){
      if(doc!==e.doc||signal.aborted||!e.programmingEnabled)return;
      authorization=programs;
      e.prepareInteraction=undefined;liveLinks=undefined;
      try{
        const nextLinks=new TaskLinks(),plan=watchRules(doc,programs,nextLinks);
        if(!plan)return;
        liveLinks=nextLinks;
        e.prepareInteraction=tx=>{
          try{
            return plan(e.doc,tx,available,collect);
          }
          catch(error){reason=(error as Error).message;report(reason);}
        };
      }catch(err){report((err as Error).message);}
    }
    install(e.doc);
    const gates=new Dependencies<string>(),masked=new Set<string>();
    let doc=e.doc,visibility=e.visibilityRevision,generation=e.generation;
    function register(id:string,c:Interaction,remove=false){
      if(!e.programmingEnabled||c.kind==="hotspot")return;
      if(!c.settings?.when)return;
      const gate=c.aliases?.gate;
      gates.track(id,gate??c.target??{id},gate?"gate":controlField(c),remove);
    }
    function refresh(ids:Iterable<string>,force=false){
      let dirty=force;
      const get=lookup(doc);
      for(const id of ids){
        const c=get(id)?.interaction,hide=isComponent(get(id))&&!!c?.settings?.hide&&!enabled(get,id,c);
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
      const switched=e.generation!==generation;
      if(switched){generation=e.generation;reset();masked.clear();}
      const visible=visibility!==e.visibilityRevision;
      visibility=e.visibilityRevision;
      if(doc===e.doc){if(visible&&masked.size)refresh([],true);return;}
      const prev=doc,base=lookup(prev),get=lookup(doc=e.doc),affected=new Set<string>();
      let rebuild=switched;

      const changed=!switched&&change?[...change.added,...change.updated,...change.removed]:new Set([...prev.order,...doc.order]);
      for(const id of changed){
        gates.changes(id,base,get,key=>affected.add(key));
        const before=base(id)?.interaction,after=get(id)?.interaction;
        if(before===after)continue;
        if(before?.links!==after?.links||before?.effects!==after?.effects||before?.trigger!==after?.trigger||
          before?.disabled!==after?.disabled||before?.target!==after?.target||before?.field!==after?.field||
          (before?.effects||after?.effects||before?.trigger||after?.trigger)&&before?.settings!==after?.settings)rebuild=true;
        const active=authorization?.get(id);
        if(active&&authorization&&active.config!==after){
          if(!after||signature(active.config)!==signature(after)){
            authorization.delete(id);rebuild=true;
          }else authorization.set(id,{...active,config:after});
        }
        if(before)register(id,before,true);
        if(after)register(id,after);
        affected.add(id);
      }
      if(rebuild)install(doc,authorization);
      refresh(affected,visible&&!!masked.size);
    });
    signal.addEventListener("abort",unsub,{once:true});
    const surface=componentSurface(host,{
      objects:()=>objectDirectory(host),
      check:(item,plan)=>{
        const programs=new Map(authorization);
        programs.set(item.id,activateProgram(item.interaction,plan));
        if(programs.size>128)throw new Error(tr("本次最多启用 128 个自动脚本"));
        watchRules({...e.doc,objects:{...e.doc.objects,[item.id]:item}},programs);
      },
      activate:(id,plan)=>{
        const programs=new Map(authorization);
        programs.set(id,activateProgram(e.doc.objects[id].interaction!,plan));
        install(e.doc,programs);
      },
      run:(id,value,end)=>void run(id,false,value===undefined?undefined:{value,end}),
      advanced,list,table:()=>tableLinks(host,enable),
      authorize:startRules,revoke:()=>install(e.doc),authorized:id=>id?!!authorization?.has(id):!!authorization?.size
    });
  host.canvas.addEventListener("mg-open-components",()=>openComponents(host,true),{signal});
  if(e.programmingEnabled)host.canvas.addEventListener("mg-open-program",evt=>openProgramStudio(host,automation,(evt as CustomEvent).detail),{signal});
  function open(next:Request){
    request=next;
    if(!e.programmingEnabled)return;
    if(request.kind==="gantt"&&next.id)void run(next.id);
    else if(request.kind==="automation")openProgramStudio(host,automation,next.id);
    else if(request.kind==="components")openComponents(host,true);
    else if(request.kind==="restore")openComponents(host,false,true);
    else if(request.palette)surface.toggle();
  }
  return {open,surface,read:(ids?:readonly string[])=>[...surface.playback.read(ids),...automation.read(ids)]};
}

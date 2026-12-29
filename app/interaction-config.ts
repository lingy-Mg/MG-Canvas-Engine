import {localized,tr} from "./i18n.ts";
import {scriptEditor} from "./interaction-script-editor.ts";
import {scriptHelp} from "./interaction-help.ts";
import {usesOperations} from "../features/interaction-catalog.ts";
import {compileExtended,evaluateScript} from "./interaction-runner.ts";
import {planCommands} from "../features/interaction-planner.ts";
import {contextFor,scriptInputs,activateProgram} from "../features/interaction-programs.ts";
import {cellLocation,readField,controlField,commandKind} from "../features/interaction-values.ts";
import {columnOptions,lookup,transactionFor} from "../features/interaction-edits.ts";
import {families,componentName} from "../features/component-catalog.ts";
import {isComponent} from "../features/components.ts";
import {replaceEntry} from "../features/interaction-entries.ts";
import {codeReference} from "./component-code.ts";
import {allocateId} from "../core/id.ts";
import {fields,validInteraction} from "../core/interactions.ts";
import type {Interaction,Reference,ControlKind,Effect,Field} from "../core/interactions.ts";
import type {BoardObject} from "../core/document.ts";
import {btn,choose,dialog,el,input,labelled,names,row} from "./interaction-ui.ts";
import type {Host,Request} from "./interaction-ui.ts";
import {detachTask} from "../features/task-merge.ts";
import {conditionEditor} from "./interaction-conditions.ts";
import {preferences} from "./interaction-preferences.ts";
import {templates} from "./interaction-library.ts";

const commands=localized(()=>({complete:tr("完成任务"),reopen:tr("重开任务"),toggle:tr("切换完成 / 开关"),set:tr("设置"),append:tr("追加文字"),
  replace:tr("替换文字"),cycle:tr("下一选项"),reset:tr("恢复默认值"),milestone:tr("设为里程碑"),locate:tr("定位目标"),outline:tr("切换至主题大纲"),focus:tr("聚焦输入控件"),filter:tr("打开并筛选甘特图"),gantt:tr("打开甘特图"),child:tr("新增子任务"),add:tr("数值增加"),shift:tr("平移天数"),clear:tr("清空"),script:tr("运行脚本…")}));
const toggle=(node:HTMLElement,visible:boolean)=>{node.hidden=!visible;};
type Options={host:Host;request:Request;run:(id:string,preview?:boolean)=>void;seed?:Interaction};
export function configure(optionsIn:Options){
  const {host,request,run,seed}=optionsIn;
  const e=host.editor,doc=e.doc,generation=e.generation;
  const item=request.id?doc.objects[request.id]:undefined;
  if(request.id&&!isComponent(item)||seed?.kind==="hotspot"||seed?.kind==="gantt")return host.notify(tr("只能编辑独立组件"),true);
  const savedConfig=item?.interaction,key=item?.id??"",existing=seed??savedConfig;
  if(existing?.kind==="variable"&&savedConfig?.kind!=="variable")return host.notify(tr("此旧版模板仅可用于原组件"),true);
  function commandFields(){
    const d=dialog(host,tr("组件高级设置"),"mc-advanced-panel");
    const preset=existing?.kind??"button";
    if(existing?.template)d.body.append(el("small",existing.template.name+" · v"+existing.template.version));
    const types=Object.fromEntries(families.filter(f=>f.entry.variant==="default").map(f=>[f.entry.kind,f.label]));
    const control=choose(item&&existing?{[preset]:componentName(existing)}:types,preset);
    control.disabled=!!item;
    const label=input(item?.kind==="shape"?item.label:tr("确认完成"));
    const labelRow=labelled(tr("显示名称"),label);
    const command=choose(commands,existing?commandKind(existing):"complete");
    const target=codeReference(host,existing?.target,tr("目标表达式"));
    const field=choose(names,existing?controlField(existing):"completed");
    return {d,types,control,label,labelRow,command,target,field};
  }
  const {d,types,control,label,labelRow,command,target,field}=commandFields();
  function valueFields(){
    const value=el("textarea");value.rows=2;value.value=existing?.value??"";
    const prefs=preferences(existing?.settings);
    const options=el("textarea");options.rows=3;options.value=existing?.options?.map((id,i)=>{
      const p=existing!.settings,match=p?.match?.[i],text=p?.labels?.[i];
      return id+(match||text?"|"+(text??""):"")+(match?"|"+match:"");
    }).join("\n")??"todo\nactive\nblocked\ndone";
    const min=input(String(existing?.min??0),"number"),max=input(String(existing?.max??100),"number"),step=input(String(existing?.step??1),"number");
    const range=row(labelled(tr("最小值"),min),labelled(tr("最大值"),max),labelled(tr("步长"),step));
    return {value,prefs,options,min,max,step,range};
  }
  const {value,prefs,options,min,max,step,range}=valueFields();
  const cmdLabel=labelled(tr("点击时"),command),fieldRow=labelled(tr("字段"),field);
  const valueRow=labelled(tr("写入内容 / 初始值"),value),optionsRow=labelled(tr("每行一个选项 · 编号|显示名|上级值，状态编号为 todo / active / blocked / done"),options);
  const disabled=input("","checkbox");disabled.checked=!!existing?.disabled;
  const settings=row(disabled,el("span",tr("停用此控件")));
  const example=el("p",tr("组件在画布上直接使用。拖动左边缘移动组件。"));
  const effects=el("details"),effectSummary=el("summary",tr("旧版动作")),effectRows=el("div","","mi-block");
  const aliases=new Map(Object.entries(existing?.aliases??{}));
  const sourceOptions=codeReference(host,existing?.version===2?aliases.get("optionsFrom"):undefined,tr("动态选项起始格"));
  if(existing?.version===2&&["select","multi","radio"].includes(existing.kind))aliases.delete("optionsFrom");
  function references(){
    const values=Object.fromEntries(aliases),main=target.read();
    if(main)values.target=main;
    return values;
  }
  function compatible(select:HTMLSelectElement,ref?:Reference,writable=true,only?:string[]){
    for(const opt of select.options){
      const key=opt.value as Field;
      opt.disabled=opt.hidden=!!ref&&!ref.lost&&(writable&&key==="count"||!!only&&!only.includes(key)||readField(lookup(doc),ref,key)===undefined);
    }
    if(select.selectedOptions[0]?.disabled)select.value=Array.from(select.options).find(o=>!o.disabled)?.value??"";
  }
  const rows=new Map<Element,()=>Effect>();
  const addEffect=(action?:Effect)=>{
    const slot=action?.slot??allocateId("action");
    const pick=codeReference(host,action?.target,tr("修改对象"));
    const key=choose(Object.fromEntries(Object.entries(names).filter(([k])=>k!=="count")),action?.field??"text");
    const refresh=()=>compatible(key,pick.read());
    pick.select.addEventListener("change",refresh);refresh();
    const tests=conditionEditor(action,lookup(doc),references),clear=input("","checkbox");
    clear.checked=action?.otherwise==="";
    const trigger=choose({change:tr("字段改变"),click:tr("本控件提交")},action?.click||control.value==="form"?"click":"change");
    const op=choose({eq:tr("等于"),ne:tr("不等于"),contains:tr("包含"),empty:tr("为空"),gt:tr("大于"),ge:tr("大于等于"),lt:tr("小于"),le:tr("小于等于"),entered:tr("进入"),left:tr("离开")},action?.op);
    const from=choose({constant:tr("固定值"),next:tr("新值"),old:tr("原值")},action?.from);
    const equals=input(action?action.equals??"":"true","text",tr("空白表示每次变化"));
    const yes=input(action?.value??tr("已完成")),no=input(action?.otherwise??"","text",tr("空白则不改"));
    const group=el("div","","mi-block");
    const read=():Effect=>{
      const dest=pick.read();
      if(!dest||readField(lookup(doc),dest,key.value as Field)===undefined)throw new Error(tr("请检查联动目标和字段"));
      return {slot,...tests.read(),target:dest,field:key.value as Field,value:yes.value,...(trigger.value==="click"?{click:true as const}:{}),
        ...(op.value==="eq"?{}:{op:op.value as Effect["op"]}),...(from.value==="constant"?{}:{from:from.value as Effect["from"]}),...(equals.value?{equals:equals.value}:{}),...(clear.checked||no.value?{otherwise:clear.checked?"":no.value}:{})};
    };
    rows.set(group,read);
    function reorder(up:boolean){
      const other=up?group.previousElementSibling:group.nextElementSibling;
      if(other)effectRows.insertBefore(up?group:other,up?other:group);
    }
    group.append(row(trigger,op,equals,btn(tr("上移"),()=>reorder(true)),btn(tr("下移"),()=>reorder(false))),
      row(labelled(tr("修改字段"),key),labelled(tr("取值"),from)),pick.box,
      tests.box,row(labelled(tr("写入"),yes),labelled(tr("否则写入"),no),labelled(tr("否则清空"),clear)),btn(tr("移除此动作"),()=>{rows.delete(group);group.remove();}));
    effectRows.append(group);
  };
  for(const effect of existing?.effects??[])addEffect(effect);
  effects.append(effectSummary,el("p",tr("勾选值为 true 或 false。保存后普通动作自动生效。")),effectRows,btn(tr("＋ 添加动作"),()=>addEffect()));

  const automatic=input("","checkbox");automatic.checked=existing?.trigger==="change";
  const autoLine=row(automatic,el("span",tr("字段变化时运行脚本")));
  const params=el("textarea");params.rows=2;params.value=JSON.stringify(existing?.parameters??{});
  const script=el("textarea");script.rows=6;script.spellcheck=false;
  script.value=existing?.script??'require(target.status != "blocked", "请先解除阻塞")\ntask.complete(target)';
  const scripting=el("div","","mi-block"),aliasRows=el("div","","mi-block");
  const alias=input("","text",tr("例如 note")),aliasPicker=codeReference(host,undefined,tr("对象表达式"));
  const renderAliases=()=>{
    aliasRows.replaceChildren();
    for(const [name,ref] of aliases){
      aliasRows.append(row(el("span",name+" → "+(ref.topicId??ref.id)+" "+(readField(lookup(doc),ref,"text")??"").slice(0,25),"mi-side"),
        btn(tr("移除"),()=>{aliases.delete(name);renderAliases();})));
    }
    aliasRows.hidden=!aliases.size;
  };
  renderAliases();
  scripting.append(el("p",tr("上方绑定目标名为 target。可添加其他引用，例如 note，再用 content.set(note, \"交付\") 更新内容。点击执行前会展示预演。")),
    labelled(tr("轻量脚本"),script),aliasRows,aliasPicker.box,row(alias,btn(tr("添加引用"),()=>{
      const name=alias.value.trim(),ref=aliasPicker.read();
      if(!ref||!/^[a-zA-Z][a-zA-Z0-9_]{0,47}$/.test(name)||["target","param","event"].includes(name)||aliases.has(name))return d.error(tr("请填写唯一的英文别名并选择目标"));
      aliases.set(name,ref);alias.value="";renderAliases();d.message.textContent="";
    })));

  const refs=el("details");
  refs.append(el("summary",tr("旧模板中的对象别名")),aliasRows,aliasPicker.box,alias.parentElement!);
  const trial=el("pre"),suggest=el("select");
  const retain=choose({"":tr("每次新建"),reuse:tr("复用命名结果"),stop:tr("已有结果时停止")},existing?.retain??"");
  const extended=input("","checkbox");extended.checked=existing?.version===2;
  const forget=input("","checkbox");
  const assistant=scriptEditor(host,key,script,params,()=>{
    const inputs:ReturnType<typeof scriptInputs>=Object.create(null),refs=Object.fromEntries(aliases),main=target.read();
    if(main)refs.target=main;
    for(const [name,ref] of Object.entries(refs)){
      try{inputs[name]=scriptInputs(lookup(doc),{ref},true).ref;}catch{/* Preserve other valid suggestions. */}
    }
    if(automatic.checked)inputs.event={field:field.value,value:null,old:null};
    try{
      const values=JSON.parse(params.value);
      if(values&&typeof values==="object"&&!Array.isArray(values))inputs.param=values;
    }catch{/* An incomplete parameter draft is allowed while typing. */}
    return inputs;
  },extended,text=>{d.message.textContent=text;});
  script.parentElement!.after(assistant.menu);
  scripting.append(assistant.tools,el("small",tr("输入命令前缀或引用名加点，按 ↑ ↓ 选择、Tab 插入、Esc 关闭。Ctrl + 空格补全，F1 打开手册。")));
  const help=()=>scriptHelp(host,(text,v2)=>{
    script.setRangeText(text,script.selectionStart,script.selectionEnd,"end");
    if(v2)extended.checked=true;
    script.focus();
  });
  scripting.append(row(btn(tr("脚本说明"),help),btn(tr("展开编辑"),()=>{script.rows=script.rows===6?20:6;d.panel.classList.toggle("mi-expanded",script.rows===20);script.focus();}),
    labelled(tr("扩展脚本（v10）"),extended),labelled(tr("创建结果"),retain)),
    el("small",tr("使用扩展命令或持久输出后保存为 v10，旧版本无法打开。变量名用于识别创建结果。")));
  if(existing?.outputs){
    const results=el("details");
    results.append(el("summary",tr("已登记的创建结果 · ")+Object.keys(existing.outputs).length));
    for(const [name,ref] of Object.entries(existing.outputs)){
      const title=ref.lost?tr("已失效"):cellLocation(lookup(doc),ref)??readField(lookup(doc),ref,"text")?.slice(0,48)??ref.id;
      results.append(el("div",name+" → "+title));
    }
    results.append(labelled(tr("保存时清除登记，保留已创建的对象"),forget));
    scripting.append(results);
  }
  script.addEventListener("keydown",event=>{if(!event.isComposing&&event.key==="F1"){event.preventDefault();help();}});
  script.addEventListener("input",()=>{trial.textContent="";if(usesOperations(script.value))extended.checked=true;});
  const refreshFields=()=>{
    const refs=Object.fromEntries(aliases),main=target.read();
    if(main)refs.target=main;
    suggest.replaceChildren(new Option(tr("插入字段…"),""));
    for(const [name,ref] of Object.entries(refs))for(const f of fields)
      if(readField(lookup(doc),ref,f)!==undefined)suggest.add(new Option(name+" · "+names[f],name+"."+f));
    if(extended.checked)for(const [name,ref] of Object.entries(refs)){
      if(ref.lost||!doc.objects[ref.id])continue;
      try{
        for(const key of Object.keys(scriptInputs(lookup(doc),{ref},true).ref))
          if(!fields.some(f=>f===key))suggest.add(new Option(name+" · "+key,name+"."+key));
      }catch{/* An unbound draft still offers the other references. */}
    }
    if(automatic.checked)for(const key of ["value","old","field"])suggest.add(new Option("event."+key,"event."+key));
    try{for(const [k,v] of Object.entries(JSON.parse(params.value)))suggest.add(new Option("param."+k+" · "+({number:tr("数值"),string:tr("文字"),boolean:tr("布尔")}[typeof v as "number"]??tr("无效")),"param."+k));}catch{}
  };
  suggest.onfocus=refreshFields;
  suggest.onchange=()=>{script.setRangeText(suggest.value,script.selectionStart,script.selectionEnd,"end");script.focus();};
  scripting.append(labelled(tr("参数 JSON · 用 param.名称 取值"),params),row(suggest,btn(tr("试算草稿"),()=>void save(true))),
    el("small",tr("自动脚本可读 event.old 和 event.value。试算时使用当前值，布尔值模拟切换。")),trial);
  const presetAction=el("select"),presets=labelled(tr("常用动作"),presetAction);
  const common:[string,string,Field,string][]=[
    [tr("切换开关"),"toggle","value",""],[tr("确认完成"),"complete","completed",""],[tr("重新打开"),"reopen","completed",""],[tr("开始工作"),"set","status","active"],
    [tr("标记阻塞"),"set","status","blocked"],[tr("进度增加 10%"),"add","progress","10"],[tr("延期一天"),"shift","date","1"],
    [tr("签收并写入文字"),"set","text","已签收"],[tr("追加完成标记"),"append","text"," ✓"],[tr("填充绿色"),"set","fill","#D9FBE6"],
    [tr("切换选项"),"cycle","value",""],[tr("打开任务大纲"),"outline","text",""]];
  presetAction.onchange=()=>{
    if(!presetAction.value)return;
    const [title,cmd,key,v]=common[Number(presetAction.value)];
    command.value=cmd;field.value=key;value.value=v;
    if(!item)label.value=title;
    render();
  };
  const config=el("div","","mc-tab"),automation=el("div","","mc-tab"),extras=el("div","","mc-tab");
  config.append(row(labelled(tr("组件类型"),control),labelRow),target.box,presets,row(cmdLabel,fieldRow),valueRow,optionsRow,sourceOptions.box,range);
  automation.append(autoLine,scripting,refs,effects);
  extras.append(prefs.box,settings,example);
  const tabs=row(),pages=[config,automation,extras];
  function page(index:number){
    pages.forEach((node,i)=>{node.hidden=i!==index;tabs.children[i].setAttribute("aria-pressed",String(i===index));});
  }
  for(const [i,title] of [tr("数据与动作"),tr("脚本与规则"),tr("其他设置")].entries())tabs.append(btn(title,()=>page(i)));
  tabs.classList.add("mc-tabs");d.body.append(tabs,...pages);
  page(existing?.script?1:0);

  function render(reset=false){
    const k=control.value as ControlKind,button=k==="button",check=k==="checkbox"||k==="switch"||k==="task";
    function defaults(){
      if(!item)label.value=k==="task"?"新任务":check?tr("完成任务"):button?tr("确认完成"):k==="select"?tr("工作状态"):types[k];
      if(button)command.value="complete";
      field.value=check||button?"completed":k==="select"||k==="radio"?"status":k==="date"?"date":
        ["number","range","progress"].includes(k)?"progress":"text";
    }
    if(reset)defaults();
    const dest=target.read();
    function actions(){
      presets.hidden=!button||!dest;
      if(!presets.hidden&&dest){
        presetAction.replaceChildren(new Option(tr("按目标选择…"),""));
        for(const [i,[title,cmd,key]] of common.entries())if(readField(lookup(doc),dest,key)!==undefined&&
          (cmd!=="outline"||dest.topicId)&&(cmd!=="toggle"||["checkbox","switch"].includes(doc.objects[dest.id].interaction?.kind??""))&&(cmd!=="cycle"||!!doc.objects[dest.id].interaction?.options))
          presetAction.add(new Option(title,String(i)));
      }
      if(button&&["complete","reopen","toggle"].includes(command.value))field.value=command.value==="toggle"&&dest&&
        readField(lookup(doc),dest,"completed")===undefined?"value":"completed";
      if(k==="dates"||button&&["shift","milestone"].includes(command.value))field.value="date";
      if(button&&["cycle","reset"].includes(command.value))field.value="value";
      if(button&&["locate","child","gantt","outline","focus","filter"].includes(command.value))field.value="text";
      if(!button||["set","append","replace","add","clear"].includes(command.value))
        compatible(field,target.read(),k!=="display",check?["completed","value"]:undefined);
    }
    actions();
    const isScript=button&&command.value==="script";
    toggle(target.box,!["form","task"].includes(k));
    toggle(cmdLabel,button);toggle(fieldRow,!["task","dates","form"].includes(k)&&(!button||!["complete","reopen","toggle","shift","script","focus","outline","filter","child","gantt","locate","reset","cycle","milestone"].includes(command.value)));
    toggle(range,k==="range"||k==="number");toggle(optionsRow,["select","radio","multi"].includes(k));toggle(sourceOptions.box,!optionsRow.hidden);
    toggle(valueRow,button?["set","append","add","shift","replace","filter"].includes(command.value):!target.read()&&!check&&!["display","progress","dates","form"].includes(k));
    toggle(autoLine,!isScript&&!["task","form"].includes(k));toggle(scripting,isScript||!autoLine.hidden&&automatic.checked);toggle(effects,!isScript&&!!existing?.effects?.length);
    refs.open=aliases.size>0;
    d.message.textContent="";
  }
  automatic.onchange=()=>{
    if(automatic.checked&&!existing?.script&&!script.value.includes("event."))
      script.value='if event.value == true { content.set(note, "已完成") } else { content.set(note, "等待") }';
    render();
  };
  control.onchange=()=>render(true);command.onchange=()=>{render();if(command.value==="script")page(1);};
  target.select.addEventListener("change",()=>render());
  render();
  function appendSavedActions(){
    const library=btn(tr("模板库"),()=>templates(host,savedConfig?[key]:[],value=>{
      if(value.kind==="hotspot")return d.error(tr("请在兼容的元素上套用此模板"));
      d.close();configure({...optionsIn,seed:value});
    },d.close));
    automation.append(btn(tr("脚本手册"),()=>scriptHelp(host)));
    extras.append(library);
    const saved=savedConfig?btn(tr("试用已保存控件"),()=>{d.close();run(key);}):undefined;
    if(saved)extras.append(row(saved,btn(tr("预演已保存控件"),()=>{d.close();run(key,true);}),btn(tr("解除联动"),()=>{
      if(doc!==e.doc||!item)return d.error(tr("画板已更新"));
      if(item.interaction?.task&&!window.confirm(tr("解除后将移除独立任务数据，保留图形。")))return;
      const next=replaceEntry(item,undefined);
      if(e.commitEdit({label:tr("解除联动"),patches:[{op:"putObject",value:next}]},generation))d.close();
      else d.error(tr("未能解除，请检查锁定状态"));
    })));
    if(item?.interaction?.kind==="checkbox"&&item.interaction.target?.topicId)extras.append(btn(tr("复制为独立任务"),()=>{
      try{
        if(e.doc!==doc)throw new Error(tr("画板已更新"));
        if(!window.confirm(tr("将此复选框换成主题任务副本，现有指向原主题的控件保持不变。")))return;
        if(!e.commitEdit(detachTask(doc,item.id),generation))throw new Error(tr("请检查锁定状态"));
        d.close();
      }catch(error){d.error(error);}
    }));
  }
  appendSavedActions();
  let busy=false;
  const save=async(preview=false)=>{
    if(busy)return;
    busy=true;
    try{
      function readCommand(){
        const kind=control.value as ControlKind,ref=target.box.hidden?undefined:target.read();
        const settings=prefs.read();
        if(kind==="form"&&!settings.group)throw new Error(tr("请为表单和成员填写相同的表单组名"));
        const button=kind==="button",check=kind==="checkbox"||kind==="switch"||kind==="task";
        const f=(kind==="task"?"completed":ref?field.value:"value") as Field;
        const cmd=(button?command.value:check?"toggle":"set") as Interaction["command"];
        const isScript=cmd==="script",onChange=!autoLine.hidden&&automatic.checked;
        if(onChange&&!ref)throw new Error(tr("请选择要监听的目标和字段"));
        const parameters=isScript||onChange?JSON.parse(params.value.trim()||"{}"):{};
        if(!parameters||typeof parameters!=="object"||Array.isArray(parameters))throw new Error(tr("参数应为 JSON 对象"));
        return {kind,ref,settings,button,check,f,cmd,isScript,onChange,parameters};
      }
      const {kind,ref,settings,button,check,f,cmd,isScript,onChange,parameters}=readCommand();
      function validateTarget(){
        if(ref?.lost)throw new Error(tr("请重新指定失效的绑定目标"));
        if(!ref&&button&&!isScript&&cmd!=="toggle")throw new Error(tr("请先选择操作目标"));
        if((cmd==="gantt"||cmd==="filter")&&[...(ref?[ref]:[]),...aliases.values()].some(t=>readField(lookup(doc),t,"date")===undefined))
          throw new Error(tr("甘特图只能引用脑图任务或独立任务"));
        if(cmd==="focus"&&(!ref||!doc.objects[ref.id].interaction))throw new Error(tr("请选择输入控件"));
        if((cmd==="child"||cmd==="outline")&&!ref?.topicId)throw new Error(tr("请选择父主题"));
        if(!isScript&&cmd!=="locate"&&cmd!=="focus"&&ref&&readField(lookup(doc),ref,f)===undefined)throw new Error(tr("该目标不支持所选字段，请检查绑定"));
        if(check&&ref&&f!=="completed"&&f!=="value")throw new Error(tr("复选框和开关需要绑定完成状态或开关值"));
        if(f==="count"&&kind!=="display")throw new Error(tr("完成数只能用于动态文本"));
      }
      validateTarget();
      if(item?.interaction?.task&&kind!=="task"&&!window.confirm(tr("切换类型会移除这项独立任务的排期与进度，继续吗？")))return;

      function readEffectsAndOptions(){
        const actions=isScript?[]:Array.from(effectRows.children,node=>rows.get(node)!());
        const liveOptions=optionsRow.hidden?undefined:sourceOptions.read();
        if(liveOptions&&(onChange||isScript||e.isLocked(liveOptions.id)||e.isHidden(liveOptions.id)))throw new Error(tr("动态选项需要可用的表格和无脚本选择控件"));
        const entries=liveOptions?columnOptions(lookup(doc),liveOptions,kind==="multi").map(v=>[v]):optionsRow.hidden?[]:options.value.split("\n").map(s=>s.trim()).filter(Boolean).map(s=>s.split("|").map(x=>x.trim()));
        if(entries.some(([k])=>!k||kind==="multi"&&k.includes("、")))throw new Error(tr("请检查选项编号，多选编号不能包含顿号"));
        const branches=existing?.settings?.branches?.filter(name=>aliases.has(name));
        const prefsValue={...settings,...(branches?.length?{branches}:{}),...(entries.some(r=>r[1])?{labels:entries.map(r=>r[1]??"")} :{}),
          ...(entries.some(r=>r[2])?{match:entries.map(r=>r[2]??"")}:{})};
        if(kind==="form"&&actions.some(a=>!a.click))throw new Error(tr("表单动作请选择「本控件提交」"));
        return {actions,liveOptions,entries,prefsValue};
      }
      const {actions,liveOptions,entries,prefsValue}=readEffectsAndOptions();
      const useV2=!!liveOptions||!!existing?.links||(isScript||onChange)&&(extended.checked||!!retain.value||usesOperations(script.value));
      function savedBinding(){
        return {
            ...(existing?.links?{links:existing.links}:{}),
            ...(useV2&&retain.value&&(isScript||onChange)?{retain:retain.value as "reuse"|"stop",
              ...(!forget.checked&&existing?.outputs&&existing.script===script.value&&JSON.stringify(existing.target)===JSON.stringify(ref)&&
                JSON.stringify(existing.aliases??{})===JSON.stringify(Object.fromEntries(aliases))?{outputs:existing.outputs}:{})}:{}),...(ref?{target:ref}:{}),
            ...(kind==="task"?{task:existing?.task??{}}:{}),
        };
      }
      function fieldValues():Partial<Interaction>{
        return {
            ...(disabled.checked?{disabled:true}:{}),
            ...(!valueRow.hidden?{value:value.value}:!ref&&check&&kind!=="task"?{value:existing?.value??"false"}:
              !ref&&existing?.value!==undefined&&["progress","display","dates","button"].includes(kind)?{value:existing.value}:{}),
            ...(!optionsRow.hidden?{options:entries.map(r=>r[0])}:{}),
            ...(Object.keys(prefsValue).length?{settings:prefsValue}:{}),...(aliases.size||liveOptions?{aliases:{...Object.fromEntries(aliases),...(liveOptions?{optionsFrom:liveOptions}:{})}}:{}),
            ...(!range.hidden?{min:Number(min.value),max:Number(max.value),step:Number(step.value)}:{}),
            ...(existing?.template?{template:existing.template}:{}),
        };
      }
      const config:Interaction={kind,version:useV2?2:1,field:f,command:cmd,
        ...savedBinding(),...fieldValues(),
        ...(isScript||onChange?{script:script.value,aliases:Object.fromEntries(aliases),
          ...(onChange?{trigger:"change" as const}:{}),...(Object.keys(parameters).length?{parameters}:{})}:{}),...(actions.length?{effects:actions}:{})};
      function validateConfig(){
        if(config.options&&config.value&&!ref&&config.value.split("、").some(v=>!config.options!.includes(v)))throw new Error(tr("当前值已不在选项中，请映射或清空"));
        if(config.options&&!config.options.length)throw new Error(tr("请填写可选项"));
        if(!validInteraction(config))throw new Error(tr("检查选项是否重复、数值范围、脚本长度和引用名称"));
      }
      validateConfig();
      if(isScript||onChange){
        trial.textContent="";d.message.textContent="";
        if(config.version===2){
          const program=await compileExtended(config,lookup(doc),d.signal);
          if(config.trigger)activateProgram(config,program);
          if(preview){
            const previewProgram=()=>{
              const inputs=contextFor(config,lookup(doc));
              if(config.trigger){
                const current=inputs.target[f];
                inputs.event={old:current,value:typeof current==="boolean"?!current:current,field:f};
              }
              const staged=planCommands(doc,key,config,program,id=>!e.isHidden(id)&&!e.isLocked(id),host.native,{inputs,automatic:!!config.trigger,selection:host.selection});
              const result=e.prepareConfirmation(staged.tx);
              trial.textContent=[...staged.details,...[...staged.writes,...staged.rangeWrites].map(w=>(cellLocation(lookup(result.after),w.target)??w.target.topicId??w.target.id)+" · "+names[w.field]+" → "+w.value.slice(0,160)),
                tr("新增 ")+result.change.added.length+tr(" · 修改 ")+result.change.updated.length+tr(" · 移除 ")+result.change.removed.length].join("\n");
            };
            previewProgram();
            return;
          }
        }else{
        const writes=await evaluateScript(config,lookup(doc),id=>!e.isHidden(id)&&!e.isLocked(id),d.signal,!preview);
        if(preview){
          transactionFor(lookup(doc),writes);
          trial.textContent=writes.map(w=>(cellLocation(lookup(doc),w.target)??w.target.topicId??w.target.id)+" · "+names[w.field]+"　"+
            (readField(lookup(doc),w.target,w.field)??"").slice(0,80)+" → "+w.value.slice(0,160)).join("\n")||tr("没有写入");
          return;
        }
        }
      }
      function commit(){
        if(doc!==e.doc||d.signal.aborted)throw new Error(tr("画板已更新，请重新打开联动面板"));
        const id=item?.id??allocateId("control");
        const next:BoardObject=item?replaceEntry({...item,...(item.kind==="shape"?{label:label.value}:{})},undefined,config):
          {kind:"shape",shape:"rect",id,label:label.value,width:178,height:46,rotation:0,cornerRadius:9,
            fill:button?"#FFE9DA":"#F6F9FE",stroke:button?"#E37E42":"#88A6D1",interaction:config,
            at:{x:Math.round(request.point.x-89),y:Math.round(request.point.y-23)}};
        const committed=e.commitEdit({label:tr("配置控件与联动"),patches:[{op:"putObject",value:next}]},generation,[id]);
        if(!committed&&JSON.stringify(next)!==JSON.stringify(item))throw new Error(tr("未能保存，请检查锁定、隐藏或字段限制"));
        d.close();
      }
      commit();
    }catch(error){d.error(error);if(!scripting.hidden)assistant.error(error);}
    finally{busy=false;}
  };
  d.foot.append(btn(tr("取消"),d.close),btn(tr("保存"),()=>void save(false),"primary"));
}

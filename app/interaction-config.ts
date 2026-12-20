import {scriptEditor} from "./interaction-script-editor.ts";
import {scriptHelp} from "./interaction-help.ts";
import {usesOperations} from "../features/interaction-catalog.ts";
import {compileExtended} from "./interaction-runner.ts";
import {planCommands} from "../features/interaction-planner.ts";
import {contextFor,scriptInputs,activateProgram} from "../features/interaction-programs.ts";
import {cellLocation} from "../features/interaction-values.ts";
import {columnOptions} from "../features/interaction-edits.ts";
import {entry,entryKey,entries,replaceEntry} from "../features/interaction-entries.ts";
import {targets,picker} from "./interaction-targets.ts";
import {allocateId} from "../core/id.ts";
import {fields,validInteraction} from "../core/interactions.ts";
import type {Interaction,Reference,ControlKind,Effect,Field} from "../core/interactions.ts";
import type {BoardObject} from "../core/document.ts";
import {readField,controlField,commandKind,statusNames} from "../features/interaction-values.ts";
import {lookup,transactionFor} from "../features/interaction-edits.ts";
import {btn,choose,dialog,el,input,kinds,labelled,names,row} from "./interaction-ui.ts";
import type {Host,Request} from "./interaction-ui.ts";
import {detachTask} from "../features/task-merge.ts";
import {conditionEditor} from "./interaction-conditions.ts";
import {preferences} from "./interaction-preferences.ts";
import {templates} from "./interaction-library.ts";
import {evaluateScript} from "./interaction-runner.ts";

const commands={complete:"完成任务",reopen:"重开任务",toggle:"切换完成 / 开关",set:"设置",append:"追加文字",
  replace:"替换文字",cycle:"下一选项",reset:"恢复默认值",milestone:"设为里程碑",locate:"定位目标",outline:"切换至主题大纲",focus:"聚焦输入控件",filter:"打开并筛选甘特图",gantt:"打开甘特图",child:"新增子任务",add:"数值增加",shift:"平移天数",clear:"清空",script:"运行脚本…"};
const toggle=(node:HTMLElement,visible:boolean)=>{node.hidden=!visible;};
type Options={host:Host;request:Request;enable:(auto:boolean)=>void;gantt:()=>void;run:(id:string,preview?:boolean)=>void;newTask?:boolean;seed?:Interaction;list:()=>void};
import {tableLinks} from "./interaction-table-links.ts";
export function configure(optionsIn:Options){
  const {host,request,enable,gantt,run,newTask,seed,list:manage}=optionsIn;
  const e=host.editor,doc=e.doc,generation=e.generation;
  const item=request.id&&(!request.topicId||request.hotspot)&&!newTask?doc.objects[request.id]:undefined;
  const source=request.hotspot?request.topicId:undefined,savedConfig=entry(item?.interaction,source),key=item?entryKey(item.id,source):"";
  const existing=seed??savedConfig,topic=request.id&&request.topicId?{id:request.id,topicId:request.topicId}:undefined;
  const d=dialog(host,item?"编辑控件与联动":"控件与联动"),list=targets(doc,e.hiddenIds);
  const create=!item,onlyHotspot=item&&(item.kind!=="shape"||!!item.content);
  const preset=existing?.kind??(newTask?"task":request.hotspot?"hotspot":topic?"checkbox":item?"hotspot":"button");
  const control=choose(onlyHotspot?{hotspot:kinds.hotspot}:Object.fromEntries(Object.entries(kinds).filter(([k])=>!create||k!=="hotspot")),preset);
  const label=input(item?.kind==="shape"?item.label:topic?"完成任务":newTask?"新任务":"确认完成");
  const labelRow=labelled("显示名称",label);
  const command=choose(commands,existing?commandKind(existing):"complete");
  const target=picker(list,existing?.target??topic,"绑定目标","不绑定，使用控件自身的值",host);
  const field=choose(names,existing?controlField(existing):"completed");
  const value=el("textarea");value.rows=2;value.value=existing?.value??"";
  const prefs=preferences(existing?.settings);
  const options=el("textarea");options.rows=3;options.value=existing?.options?.map((id,i)=>{
    const p=existing!.settings,match=p?.match?.[i],text=p?.labels?.[i];
    return id+(match||text?"|"+(text??""):"")+(match?"|"+match:"");
  }).join("\n")??"todo\nactive\nblocked\ndone";
  const min=input(String(existing?.min??0),"number"),max=input(String(existing?.max??100),"number"),step=input(String(existing?.step??1),"number");
  const range=row(labelled("最小值",min),labelled("最大值",max),labelled("步长",step));
  const cmdLabel=labelled("点击时",command),fieldRow=labelled("字段",field);
  const valueRow=labelled("写入内容 / 初始值",value),optionsRow=labelled("每行一个选项 · 编号|显示名|上级值，状态编号为 todo / active / blocked / done",options);
  const disabled=input("","checkbox");disabled.checked=!!existing?.disabled;
  const settings=row(disabled,el("span","停用此控件"));
  const example=el("p","绑定后，控件直接显示目标的当前值。交互模式中点击可修改，退出后可移动和编辑控件。");
  const effects=el("details"),effectSummary=el("summary","值改变时联动其他元素"),effectRows=el("div","","mi-block");
  const aliases=new Map(Object.entries(existing?.aliases??{}));
  const sourceOptions=picker(list.filter(t=>t.ref.row!==undefined),existing?.version===2?aliases.get("optionsFrom"):undefined,
    "选项来源 · 起始格至列末","使用上面的固定选项",host);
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
    const pick=picker(list,action?.target,"修改目标","请选择元素",host);
    const key=choose(Object.fromEntries(Object.entries(names).filter(([k])=>k!=="count")),action?.field??"text");
    const refresh=()=>compatible(key,pick.read());
    pick.select.addEventListener("change",refresh);refresh();
    const tests=conditionEditor(action,lookup(doc),references),clear=input("","checkbox");
    clear.checked=action?.otherwise==="";
    const trigger=choose({change:"字段改变",click:"本控件提交"},action?.click||control.value==="form"?"click":"change");
    const op=choose({eq:"等于",ne:"不等于",contains:"包含",empty:"为空",gt:"大于",ge:"大于等于",lt:"小于",le:"小于等于",entered:"进入",left:"离开"},action?.op);
    const from=choose({constant:"固定值",next:"新值",old:"原值"},action?.from);
    const equals=input(action?action.equals??"":"true","text","空白表示每次变化");
    const yes=input(action?.value??"已完成"),no=input(action?.otherwise??"","text","空白则不改");
    const group=el("div","","mi-block");
    const read=():Effect=>{
      const dest=pick.read();
      if(!dest||readField(lookup(doc),dest,key.value as Field)===undefined)throw new Error("请检查联动目标和字段");
      return {slot,...tests.read(),target:dest,field:key.value as Field,value:yes.value,...(trigger.value==="click"?{click:true as const}:{}),
        ...(op.value==="eq"?{}:{op:op.value as Effect["op"]}),...(from.value==="constant"?{}:{from:from.value as Effect["from"]}),...(equals.value?{equals:equals.value}:{}),...(clear.checked||no.value?{otherwise:clear.checked?"":no.value}:{})};
    };
    rows.set(group,read);
    function reorder(up:boolean){
      const other=up?group.previousElementSibling:group.nextElementSibling;
      if(other)effectRows.insertBefore(up?group:other,up?other:group);
    }
    group.append(row(trigger,op,equals,btn("上移",()=>reorder(true)),btn("下移",()=>reorder(false))),
      row(labelled("修改字段",key),labelled("取值",from)),pick.box,
      tests.box,row(labelled("写入",yes),labelled("否则写入",no),labelled("否则清空",clear)),btn("移除此动作",()=>{rows.delete(group);group.remove();}));
    effectRows.append(group);
  };
  for(const effect of existing?.effects??[])addEffect(effect);
  effects.append(effectSummary,el("p","勾选值为 true 或 false。需要在交互模式中开启自动联动。"),effectRows,btn("＋ 添加动作",()=>addEffect()));

  const automatic=input("","checkbox");automatic.checked=existing?.trigger==="change";
  const autoLine=row(automatic,el("span","字段变化时运行脚本"));
  const params=el("textarea");params.rows=2;params.value=JSON.stringify(existing?.parameters??{});
  const script=el("textarea");script.rows=6;script.spellcheck=false;
  script.value=existing?.script??'require(target.status != "blocked", "请先解除阻塞")\ntask.complete(target)';
  const scripting=el("div","","mi-block"),aliasRows=el("div","","mi-block");
  const alias=input("","text","例如 note"),aliasPicker=picker(list,undefined,"脚本引用","选择引用元素",host);
  const branches=new Set(existing?.settings?.branches);
  const renderAliases=()=>{
    aliasRows.replaceChildren();
    for(const [name,ref] of aliases){
      const dynamic=input("","checkbox");dynamic.checked=branches.has(name);
      dynamic.onchange=()=>{if(dynamic.checked)branches.add(name);else branches.delete(name);};
      aliasRows.append(row(el("span",name+" → "+(ref.topicId??ref.id)+" "+(readField(lookup(doc),ref,"text")??"").slice(0,25),"mi-side"),
      labelled("甘特图包含后代",dynamic),btn("移除",()=>{aliases.delete(name);branches.delete(name);renderAliases();})));
    }
    aliasRows.hidden=!aliases.size;
  };
  renderAliases();
  scripting.append(el("p","上方绑定目标名为 target。可添加其他引用，例如 note，再用 content.set(note, \"交付\") 更新内容。点击执行前会展示预演。"),
    labelled("轻量脚本",script),aliasRows,aliasPicker.box,row(alias,btn("添加引用",()=>{
      const name=alias.value.trim(),ref=aliasPicker.read();
      if(!ref||!/^[a-zA-Z][a-zA-Z0-9_]{0,47}$/.test(name)||["target","param","event"].includes(name)||aliases.has(name))return d.error("请填写唯一的英文别名并选择目标");
      aliases.set(name,ref);alias.value="";renderAliases();d.message.textContent="";
    })));
  if(item?.kind==="table")scripting.append(el("small","把操作列的第一个数据格命名为 actionColumn，只有该列从此处开始响应点击。其他格仍可编辑。"));
  const refs=el("details");
  refs.append(el("summary","命名引用 · 脚本、动态文本、条件和甘特范围"),aliasRows,aliasPicker.box,alias.parentElement!);
  const trial=el("pre"),suggest=el("select");
  const retain=choose({"":"每次新建",reuse:"复用命名结果",stop:"已有结果时停止"},existing?.retain??"");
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
  scripting.append(assistant.tools,el("small","输入命令前缀或引用名加点，按 ↑ ↓ 选择、Tab 插入、Esc 关闭。Ctrl + 空格补全，F1 打开手册。"));
  const help=()=>scriptHelp(host,(text,v2)=>{
    script.setRangeText(text,script.selectionStart,script.selectionEnd,"end");
    if(v2)extended.checked=true;
    script.focus();
  });
  scripting.append(row(btn("脚本说明",help),btn("展开编辑",()=>{script.rows=script.rows===6?20:6;d.panel.classList.toggle("mi-expanded",script.rows===20);script.focus();}),
    labelled("扩展脚本（v10）",extended),labelled("创建结果",retain)),
    el("small","使用扩展命令或持久输出后保存为 v10，旧版本无法打开。变量名用于识别创建结果。"));
  if(existing?.outputs){
    const results=el("details");
    results.append(el("summary","已登记的创建结果 · "+Object.keys(existing.outputs).length));
    for(const [name,ref] of Object.entries(existing.outputs)){
      const title=ref.lost?"已失效":cellLocation(lookup(doc),ref)??readField(lookup(doc),ref,"text")?.slice(0,48)??ref.id;
      results.append(el("div",name+" → "+title));
    }
    results.append(labelled("保存时清除登记，保留已创建的对象",forget));
    scripting.append(results);
  }
  script.addEventListener("keydown",event=>{if(!event.isComposing&&event.key==="F1"){event.preventDefault();help();}});
  script.addEventListener("input",()=>{trial.textContent="";if(usesOperations(script.value))extended.checked=true;});
  const refreshFields=()=>{
    const refs=Object.fromEntries(aliases),main=target.read();
    if(main)refs.target=main;
    suggest.replaceChildren(new Option("插入字段…",""));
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
    try{for(const [k,v] of Object.entries(JSON.parse(params.value)))suggest.add(new Option("param."+k+" · "+({number:"数值",string:"文字",boolean:"布尔"}[typeof v as "number"]??"无效"),"param."+k));}catch{}
  };
  suggest.onfocus=refreshFields;
  suggest.onchange=()=>{script.setRangeText(suggest.value,script.selectionStart,script.selectionEnd,"end");script.focus();};
  scripting.append(labelled("参数 JSON · 用 param.名称 取值",params),row(suggest,btn("试算草稿",()=>void save(false,true))),
    el("small","自动脚本可读 event.old 和 event.value。试算时使用当前值，布尔值模拟切换。"),trial);
  const presetAction=el("select"),presets=labelled("常用动作",presetAction);
  const common:[string,string,Field,string][]=[
    ["切换开关","toggle","value",""],["确认完成","complete","completed",""],["重新打开","reopen","completed",""],["开始工作","set","status","active"],
    ["标记阻塞","set","status","blocked"],["进度增加 10%","add","progress","10"],["延期一天","shift","date","1"],
    ["签收并写入文字","set","text","已签收"],["追加完成标记","append","text"," ✓"],["填充绿色","set","fill","#D9FBE6"],
    ["切换选项","cycle","value",""],["打开任务大纲","outline","text",""]];
  presetAction.onchange=()=>{
    if(!presetAction.value)return;
    const [title,cmd,key,v]=common[Number(presetAction.value)];
    command.value=cmd;field.value=key;value.value=v;
    if(!item)label.value=title;
    render();
  };
  d.body.append(row(labelled("控件类型",control),labelRow),target.box,presets,row(cmdLabel,fieldRow),valueRow,optionsRow,sourceOptions.box,range,prefs.box,autoLine,scripting,refs,effects,settings,example);

  function render(reset=false){
    const k=control.value as ControlKind,button=k==="button"||k==="hotspot",check=k==="checkbox"||k==="switch"||k==="task";
    if(reset){
      if(!item)label.value=k==="task"?"新任务":check?"完成任务":button?"确认完成":k==="select"?"工作状态":kinds[k];
      if(button)command.value="complete";
      field.value=check||button?"completed":k==="select"||k==="radio"?"status":k==="date"?"date":
        ["number","range","progress"].includes(k)?"progress":"text";
    }
    const dest=target.read();
    presets.hidden=!button||!dest;
    if(!presets.hidden&&dest){
      presetAction.replaceChildren(new Option("按目标选择…",""));
      for(const [i,[title,cmd,key]] of common.entries())if(readField(lookup(doc),dest,key)!==undefined&&
        (cmd!=="outline"||dest.topicId&&!dest.columnId)&&(cmd!=="toggle"||["checkbox","switch"].includes(doc.objects[dest.id].interaction?.kind??""))&&(cmd!=="cycle"||!!doc.objects[dest.id].interaction?.options))
        presetAction.add(new Option(title,String(i)));
    }
    if(button&&["complete","reopen","toggle"].includes(command.value))field.value=command.value==="toggle"&&dest&&
      readField(lookup(doc),dest,"completed")===undefined?"value":"completed";
    if(k==="dates"||k==="gantt"||button&&["shift","milestone"].includes(command.value))field.value="date";
    if(button&&["cycle","reset"].includes(command.value))field.value="value";
    if(button&&["locate","child","gantt","outline","focus","filter"].includes(command.value))field.value="text";
    const isScript=button&&command.value==="script";
    if(!button||["set","append","replace","add","clear"].includes(command.value))
      compatible(field,target.read(),k!=="display",check?["completed","value"]:undefined);
    toggle(target.box,!["form","task","variable"].includes(k));toggle(labelRow,k!=="hotspot");
    toggle(cmdLabel,button);toggle(fieldRow,!["task","dates","variable","form","gantt"].includes(k)&&(!button||!["complete","reopen","toggle","shift","script","focus","outline","filter","child","gantt","locate","reset","cycle","milestone"].includes(command.value)));
    toggle(range,k==="range"||k==="number");toggle(optionsRow,["select","radio","multi"].includes(k));toggle(sourceOptions.box,!optionsRow.hidden);
    toggle(valueRow,button?["set","append","add","shift","replace","filter"].includes(command.value):(!target.read()||k==="variable")&&!check&&!["display","progress","dates","form","gantt"].includes(k));
    toggle(autoLine,!isScript&&!["task","form","variable","gantt"].includes(k));toggle(scripting,isScript||!autoLine.hidden&&automatic.checked);toggle(effects,!isScript&&k!=="gantt");
    refs.open=isScript||automatic.checked||k==="display"||k==="gantt"||aliases.size>0;
    d.message.textContent="";
  }
  automatic.onchange=()=>{
    if(automatic.checked&&!existing?.script&&!script.value.includes("event."))
      script.value='if event.value == true { content.set(note, "已完成") } else { content.set(note, "等待") }';
    render();
  };
  control.onchange=()=>render(true);command.onchange=()=>render();
  target.select.addEventListener("change",()=>render());
  render();
  const auto=input("","checkbox");auto.checked=false;
  const consent=row(auto,el("span","本次启用画板自动联动"));
  const total=Array.from(entries(doc)).filter(([,c])=>c.effects?.length||c.trigger||c.links).length;
  consent.title="响应画板上已保存的字段变化规则，关闭交互模式即暂停";
  d.body.append(consent);
  if(total)consent.append(el("small","已有 "+total+" 个控件包含自动动作"));
  const library=btn("模板库",()=>templates(host,savedConfig?[key]:[],value=>{
    if((onlyHotspot&&value.kind!=="hotspot")||!item&&value.kind==="hotspot")return d.error("请在兼容的元素上套用此模板");
    d.close();configure({...optionsIn,seed:value});
  },d.close));
  d.body.append(row(btn("脚本手册",()=>scriptHelp(host)),btn("管理联动",()=>{d.close();manage();}),btn("表格绑定",()=>{
    const origin=list.find(t=>t.ref.id===request.id&&(t.ref.row!==undefined||t.tree&&t.ref.topicId===request.topicId))?.ref;
    d.close();tableLinks(host,enable,origin);
  }),library,
    el("small",existing?.template?existing.template.name+" · v"+existing.template.version:"")));
  const saved=savedConfig?btn("试用已保存控件",()=>{d.close();run(key);}):undefined;
  if(saved)d.body.append(row(saved,btn("预演已保存控件",()=>{d.close();run(key,true);}),btn("解除联动",()=>{
    if(doc!==e.doc||!item)return d.error("画板已更新");
    if(item.interaction?.task&&!window.confirm("解除后将移除独立任务数据，保留图形。"))return;
    const next=replaceEntry(item,source);
    if(e.commitEdit({label:"解除联动",patches:[{op:"putObject",value:next}]},generation))d.close();
    else d.error("未能解除，请检查锁定状态");
  })));
  if(item?.interaction?.kind==="checkbox"&&item.interaction.target?.topicId)d.body.append(btn("复制为独立任务",()=>{
    try{
      if(e.doc!==doc)throw new Error("画板已更新");
      if(!window.confirm("将此复选框换成主题任务副本，现有指向原主题的控件保持不变。"))return;
      if(!e.commitEdit(detachTask(doc,item.id),generation))throw new Error("请检查锁定状态");
      d.close();
    }catch(error){d.error(error);}
  }));
  let busy=false;
  const save=async(play:boolean,preview=false)=>{
    if(busy)return;
    busy=true;
    try{
      const kind=control.value as ControlKind,ref=target.box.hidden?undefined:target.read();
      const settings=prefs.read();
      if(kind==="form"&&!settings.group)throw new Error("请为表单和成员填写相同的表单组名");
      if(kind==="gantt"&&!ref&&!aliases.size)throw new Error("请指定一个任务分支或添加任务引用");
      if(kind==="dates"&&!ref)throw new Error("请选择日期范围对应的任务");
      const button=kind==="button"||kind==="hotspot",check=kind==="checkbox"||kind==="switch"||kind==="task";
      const f=(kind==="task"?"completed":ref?field.value:"value") as Field;
      const cmd=(button?command.value:check?"toggle":"set") as Interaction["command"];
      const isScript=cmd==="script",onChange=!autoLine.hidden&&automatic.checked;
      if(onChange&&!ref)throw new Error("请选择要监听的目标和字段");
      const parameters=isScript||onChange?JSON.parse(params.value.trim()||"{}"):{};
      if(!parameters||typeof parameters!=="object"||Array.isArray(parameters))throw new Error("参数应为 JSON 对象");
      if(ref?.lost)throw new Error("请重新指定失效的绑定目标");
      if(!ref&&button&&!isScript)throw new Error("请先选择操作目标");
      if((kind==="gantt"||cmd==="gantt"||cmd==="filter")&&[...(ref?[ref]:[]),...aliases.values()].some(t=>readField(lookup(doc),t,"date")===undefined))
        throw new Error("甘特图只能引用脑图任务或独立任务");
      if(cmd==="focus"&&(!ref||!doc.objects[ref.id].interaction))throw new Error("请选择输入控件");
      if((cmd==="child"||cmd==="outline")&&(!ref?.topicId||ref.columnId))throw new Error("请选择父主题");
      if(!isScript&&cmd!=="locate"&&cmd!=="focus"&&ref&&readField(lookup(doc),ref,f)===undefined)throw new Error("该目标不支持所选字段，请检查绑定");
      if(check&&ref&&f!=="completed"&&f!=="value")throw new Error("复选框和开关需要绑定完成状态或开关值");
      if(f==="count"&&kind!=="display")throw new Error("完成数只能用于动态文本");
      if(kind==="task"&&!label.value.trim())throw new Error("请填写任务名");
      if(item?.interaction?.task&&kind!=="task"&&!window.confirm("切换类型会移除这项独立任务的排期与进度，继续吗？"))return;

      const actions=isScript?[]:Array.from(effectRows.children,node=>rows.get(node)!());
      const liveOptions=optionsRow.hidden?undefined:sourceOptions.read();
      if(liveOptions&&(onChange||isScript||e.isLocked(liveOptions.id)||e.isHidden(liveOptions.id)))throw new Error("动态选项需要可用的表格和无脚本选择控件");
      const entries=liveOptions?columnOptions(lookup(doc),liveOptions,kind==="multi").map(v=>[v]):optionsRow.hidden?[]:options.value.split("\n").map(s=>s.trim()).filter(Boolean).map(s=>s.split("|").map(x=>x.trim()));
      if(entries.some(([k])=>!k||kind==="multi"&&k.includes("、")))throw new Error("请检查选项编号，多选编号不能包含顿号");
      const prefsValue={...settings,...(branches.size?{branches:[...branches]}:{}),...(entries.some(r=>r[1])?{labels:entries.map(r=>r[1]??"")} :{}),
        ...(entries.some(r=>r[2])?{match:entries.map(r=>r[2]??"")}:{})};
      if(kind==="form"&&actions.some(a=>!a.click))throw new Error("表单动作请选择「本控件提交」");
      const useV2=!!liveOptions||!!existing?.links||(isScript||onChange)&&(extended.checked||!!retain.value||usesOperations(script.value));
      const config:Interaction={kind,version:useV2?2:1,field:f,command:cmd,
        ...(existing?.links?{links:existing.links}:{}),
        ...(useV2&&retain.value&&(isScript||onChange)?{retain:retain.value as "reuse"|"stop",
          ...(!forget.checked&&existing?.outputs&&existing.script===script.value&&JSON.stringify(existing.target)===JSON.stringify(ref)&&
            JSON.stringify(existing.aliases??{})===JSON.stringify(Object.fromEntries(aliases))?{outputs:existing.outputs}:{})}:{}),...(ref?{target:ref}:{}),
        ...(kind==="task"?{task:existing?.task??{}}:{}),
        ...(kind==="hotspot"&&(request.hotspot||existing?.sourceTopic)?{sourceTopic:request.hotspot?request.topicId:existing?.sourceTopic}:{}),
        ...(disabled.checked?{disabled:true}:{}),
        ...(!valueRow.hidden?{value:value.value}:!ref&&check&&kind!=="task"?{value:existing?.value??"false"}:{}),
        ...(!optionsRow.hidden?{options:entries.map(r=>r[0])}:{}),
        ...(Object.keys(prefsValue).length?{settings:prefsValue}:{}),...(aliases.size||liveOptions?{aliases:{...Object.fromEntries(aliases),...(liveOptions?{optionsFrom:liveOptions}:{})}}:{}),
        ...(!range.hidden?{min:Number(min.value),max:Number(max.value),step:Number(step.value)}:{}),
        ...(existing?.template?{template:existing.template}:{}),
        ...(isScript||onChange?{script:script.value,aliases:Object.fromEntries(aliases),
          ...(onChange?{trigger:"change" as const}:{}),...(Object.keys(parameters).length?{parameters}:{})}:{}),...(actions.length?{effects:actions}:{})};
      if(config.options&&config.value&&!ref&&config.value.split("、").some(v=>!config.options!.includes(v)))throw new Error("当前值已不在选项中，请映射或清空");
      if(config.options&&!config.options.length)throw new Error("请填写可选项");
      const actionColumn=config.aliases?.actionColumn;
      if(item?.kind==="table"&&isScript&&actionColumn&&(actionColumn.id!==item.id||actionColumn.row===undefined||actionColumn.lost))
        throw new Error("actionColumn 请使用本表操作列的起始格");
      if(!validInteraction(config))throw new Error("检查选项是否重复、数值范围、脚本长度和引用名称");
      if(isScript||onChange){
        trial.textContent="";d.message.textContent="";
        if(config.version===2){
          const program=await compileExtended(config,lookup(doc),d.signal);
          if(config.trigger)activateProgram(config,program);
          if(preview){
            const inputs=contextFor(config,lookup(doc));
            if(config.trigger){
              const current=inputs.target[f];
              inputs.event={old:current,value:typeof current==="boolean"?!current:current,field:f};
            }
            const staged=planCommands(doc,key,config,program,id=>!e.isHidden(id)&&!e.isLocked(id),host.native,{inputs,automatic:!!config.trigger,selection:host.selection});
            const result=e.prepareConfirmation(staged.tx);
            trial.textContent=[...staged.details,...[...staged.writes,...staged.rangeWrites].map(w=>(cellLocation(lookup(result.after),w.target)??w.target.topicId??w.target.id)+" · "+names[w.field]+" → "+w.value.slice(0,160)),
              "新增 "+result.change.added.length+" · 修改 "+result.change.updated.length+" · 移除 "+result.change.removed.length].join("\n");
            return;
          }
        }else{
        const writes=await evaluateScript(config,lookup(doc),id=>!e.isHidden(id)&&!e.isLocked(id),d.signal,!preview);
        if(preview){
          transactionFor(lookup(doc),writes);
          trial.textContent=writes.map(w=>(cellLocation(lookup(doc),w.target)??w.target.topicId??w.target.id)+" · "+names[w.field]+"　"+
            (readField(lookup(doc),w.target,w.field)??"").slice(0,80)+" → "+w.value.slice(0,160)).join("\n")||"没有写入";
          return;
        }
        }
      }
      if(doc!==e.doc||d.signal.aborted)throw new Error("画板已更新，请重新打开联动面板");
      const id=item?.id??allocateId("control");
      const next:BoardObject=item?replaceEntry({...item,...(item.kind==="shape"&&kind!=="hotspot"?{label:label.value}:{})},source,config):
        {kind:"shape",shape:"rect",id,label:label.value,width:kind==="gantt"?394:178,height:kind==="gantt"?192:46,rotation:0,cornerRadius:9,
          fill:button?"#FFE9DA":"#F6F9FE",stroke:button?"#E37E42":"#88A6D1",interaction:config,
          at:{x:Math.round(request.point.x+(topic?48:-89)),y:Math.round(request.point.y+(topic?48:-23))}};
      const committed=e.commitEdit({label:"配置控件与联动",patches:[{op:"putObject",value:next}]},generation,[id]);
      if(!committed&&JSON.stringify(next)!==JSON.stringify(item))throw new Error("未能保存，请检查锁定、隐藏或字段限制");
      d.close();if(play)enable(auto.checked);
    }catch(error){d.error(error);if(!scripting.hidden)assistant.error(error);}
    finally{busy=false;}
  };
  const enter=btn("进入交互",()=>{d.close();enable(auto.checked);});
  enter.disabled=doc.schemaVersion<9;
  d.foot.append(btn("甘特图",()=>{d.close();gantt();},"mi-side"),enter,btn("保存",()=>void save(false)),btn("保存并交互",()=>void save(true),"primary"));
}

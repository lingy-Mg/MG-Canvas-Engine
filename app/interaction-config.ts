import {bindCell,address} from "../core/binding-keys.ts";
import {allocateId} from "../core/id.ts";
import {fields,validInteraction} from "../core/interactions.ts";
import type {Interaction,Reference,ControlKind,Effect,Field} from "../core/interactions.ts";
import type {BoardDocument,BoardObject} from "../core/document.ts";
import {readField,controlField,commandKind,statusNames} from "../features/interaction-values.ts";
import {lookup,transactionFor} from "../features/interaction-edits.ts";
import {btn,choose,dialog,el,input,kinds,labelled,names,row} from "./interaction-ui.ts";
import type {Host,Request} from "./interaction-ui.ts";
import {evaluateScript} from "./interaction-runner.ts";

const commands={complete:"完成任务",reopen:"重开任务",toggle:"切换完成 / 开关",set:"设置",append:"追加文字",
  add:"数值增加",shift:"平移天数",clear:"清空",script:"运行脚本…"};
type Target={ref:Reference;name:string;table?:import("../core/table.ts").TableObject};
function targets(doc:BoardDocument,hidden:ReadonlySet<string>){
  const list:Target[]=[];
  for(const id of doc.order){
    if(hidden.has(id))continue;
    const item=doc.objects[id];
    if(item.kind==="mindmap"){
      const mapName=item.topics[item.rootId].text.slice(0,25);
      for(const t of Object.values(item.topics))
        list.push({ref:{id,topicId:t.id},name:"任务 · "+mapName+" / "+t.text.slice(0,48)});
    }else if(item.kind==="table"){
      list.push({table:item,ref:bindCell(item,0,0),name:"表格 · "+(item.cells[0][0].text||id)});
    }else if(["text","shape","connector","section","path"].includes(item.kind)){
      const title=item.kind==="text"?item.text:item.kind==="section"?item.title:"label" in item?item.label:"路径";
      const type=item.interaction?kinds[item.interaction.kind]:item.kind==="text"?"文字":item.kind==="section"?"区域":"元素";
      list.push({ref:{id},name:type+" · "+(title||id).slice(0,65)});
    }
  }
  return list;
}
function picker(list:Target[],initial:Reference|undefined,label:string,empty:string){
  const search=input("","search","输入名称或 ID 查找目标"),select=el("select"),cell=row();
  const r=input(String((initial?.row??0)+1),"number"),c=input(String((initial?.col??0)+1),"number");
  r.min=c.min="1";r.max=c.max="256";cell.append(labelled("行",r),labelled("列",c));
  let current=initial;
  if(initial?.row!==undefined){
    const table=list.find(t=>t.ref.id===initial.id)?.table,pos=table&&address(table,initial);
    if(pos){r.value=String(pos.row+1);c.value=String(pos.col+1);}
    else current={...initial,lost:true};
  }
  const field=labelled(label,select);
  const box=el("div","","mi-block");box.append(search,field,cell);
  function render(){
    const q=search.value.trim().toLowerCase();
    const options=[new Option(empty,"")];
    let selected="";
    if(current){
      const index=list.findIndex(t=>!current?.lost&&t.ref.id===current?.id&&t.ref.topicId===current?.topicId&&(t.ref.row===undefined)===(current?.row===undefined));
      selected=String(index);
      options.push(new Option(index<0?"⚠ 已失效 · "+current.id:list[index].name+" · "+(current.topicId??current.id),selected));
    }
    for(let i=0;options.length<102&&i<list.length;i++){
      const t=list[i];
      if(String(i)===selected||q&&!(t.name+" "+t.ref.id+" "+(t.ref.topicId??"")).toLowerCase().includes(q))continue;
      options.push(new Option(t.name+" · "+(t.ref.topicId??t.ref.id),String(i)));
    }
    select.replaceChildren(...options);select.value=selected;cell.hidden=current?.row===undefined;
  }
  search.oninput=render;
  select.onchange=()=>{
    current=select.value===""?undefined:list[Number(select.value)]?.ref;
    r.value=c.value="1";cell.hidden=current?.row===undefined;
  };
  render();
  return {box,select,read:():Reference|undefined=>{
    if(current?.row===undefined||current.lost)return current;
    const table=list.find(t=>t.ref.id===current!.id)?.table;
    if(table)return bindCell(table,Number(r.value)-1,Number(c.value)-1);
  }};
}
const toggle=(node:HTMLElement,visible:boolean)=>{node.hidden=!visible;};
type Options={host:Host;request:Request;enable:(auto:boolean)=>void;gantt:()=>void;run:(id:string)=>void;newTask?:boolean};
export function configure({host,request,enable,gantt,run,newTask}:Options){
  const e=host.editor,doc=e.doc,generation=e.generation;
  const item=request.id&&!request.topicId&&!newTask?doc.objects[request.id]:undefined;
  const existing=item?.interaction,topic=request.id&&request.topicId?{id:request.id,topicId:request.topicId}:undefined;
  const d=dialog(host,item?"编辑控件与联动":"控件与联动"),list=targets(doc,e.hiddenIds);
  const create=!item,onlyHotspot=item&&(item.kind!=="shape"||!!item.content);
  const preset=existing?.kind??(newTask?"task":topic?"checkbox":item?"hotspot":"button");
  const control=choose(onlyHotspot?{hotspot:kinds.hotspot}:Object.fromEntries(Object.entries(kinds).filter(([k])=>!create||k!=="hotspot")),preset);
  const label=input(item?.kind==="shape"?item.label:topic?"完成任务":newTask?"新任务":"确认完成");
  const labelRow=labelled("显示名称",label);
  const command=choose(commands,existing?commandKind(existing):"complete");
  const target=picker(list,existing?.target??topic,"绑定目标","不绑定，使用控件自身的值");
  const field=choose(names,existing?controlField(existing):"completed");
  const value=el("textarea");value.rows=2;value.value=existing?.value??"";
  const options=el("textarea");options.rows=2;options.value=existing?.options?.join("\n")??"todo\nactive\nblocked\ndone";
  const min=input(String(existing?.min??0),"number"),max=input(String(existing?.max??100),"number"),step=input(String(existing?.step??1),"number");
  const range=row(labelled("最小值",min),labelled("最大值",max),labelled("步长",step));
  const cmdLabel=labelled("点击时",command),fieldRow=labelled("字段",field);
  const valueRow=labelled("写入内容 / 初始值",value),optionsRow=labelled("选项 · 每行一个，任务状态使用 todo / active / blocked / done",options);
  const disabled=input("","checkbox");disabled.checked=!!existing?.disabled;
  const settings=row(disabled,el("span","停用此控件"));
  const example=el("p","绑定后，控件直接显示目标的当前值。交互模式中点击可修改，退出后可移动和编辑控件。");
  const effects=el("details"),effectSummary=el("summary","值改变时联动其他元素"),effectRows=el("div","","mi-block");
  const rows=new Set<()=>Effect>();
  const addEffect=(action?:Effect)=>{
    const pick=picker(list,action?.target,"修改目标","请选择元素");
    const key=choose(Object.fromEntries(Object.entries(names).filter(([k])=>k!=="count")),action?.field??"text");
    const equals=input(action?.equals??"true","text","空白表示每次变化");
    const yes=input(action?.value??"已完成"),no=input(action?.otherwise??"","text","空白则不改");
    const group=el("div","","mi-block");
    const read=():Effect=>{
      const dest=pick.read();
      if(!dest||readField(lookup(doc),dest,key.value as Field)===undefined)throw new Error("请检查联动目标和字段");
      return {target:dest,field:key.value as Field,value:yes.value,...(equals.value?{equals:equals.value}:{}),...(no.value?{otherwise:no.value}:{})};
    };
    rows.add(read);
    group.append(row(labelled("当上方字段等于",equals),labelled("修改字段",key)),pick.box,
      row(labelled("写入",yes),labelled("否则写入",no)),btn("移除此动作",()=>{rows.delete(read);group.remove();}));
    effectRows.append(group);
  };
  for(const effect of existing?.effects??[])addEffect(effect);
  effects.append(effectSummary,el("p","勾选值为 true 或 false。需要在交互模式中开启自动联动。"),effectRows,btn("＋ 添加动作",()=>addEffect()));
  const aliases=new Map(Object.entries(existing?.aliases??{}));
  const automatic=input("","checkbox");automatic.checked=existing?.trigger==="change";
  const autoLine=row(automatic,el("span","字段变化时运行脚本"));
  const params=el("textarea");params.rows=2;params.value=JSON.stringify(existing?.parameters??{});
  const script=el("textarea");script.rows=6;script.spellcheck=false;
  script.value=existing?.script??'require(target.status != "blocked", "请先解除阻塞")\ntask.complete(target)';
  const scripting=el("div","","mi-block"),aliasRows=el("div","","mi-block");
  const alias=input("","text","例如 note"),aliasPicker=picker(list,undefined,"脚本引用","选择引用元素");
  const renderAliases=()=>{
    aliasRows.replaceChildren();
    for(const [name,ref] of aliases)aliasRows.append(row(el("span",name+" → "+(ref.topicId??ref.id)+" "+(readField(lookup(doc),ref,"text")??"").slice(0,25),"mi-side"),
      btn("移除",()=>{aliases.delete(name);renderAliases();})));
    aliasRows.hidden=!aliases.size;
  };
  renderAliases();
  scripting.append(el("p","上方绑定目标名为 target。可添加其他引用，例如 note，再用 content.set(note, \"交付\") 更新内容。点击执行前会展示预演。"),
    labelled("轻量脚本",script),aliasRows,aliasPicker.box,row(alias,btn("添加引用",()=>{
      const name=alias.value.trim(),ref=aliasPicker.read();
      if(!ref||!/^[a-zA-Z][a-zA-Z0-9_]{0,47}$/.test(name)||["target","param","event"].includes(name)||aliases.has(name))return d.error("请填写唯一的英文别名并选择目标");
      aliases.set(name,ref);alias.value="";renderAliases();d.message.textContent="";
    })));
  const trial=el("pre"),suggest=el("select");
  const refreshFields=()=>{
    const refs=Object.fromEntries(aliases),main=target.read();
    if(main)refs.target=main;
    suggest.replaceChildren(new Option("插入字段…",""));
    for(const [name,ref] of Object.entries(refs))for(const f of fields)
      if(readField(lookup(doc),ref,f)!==undefined)suggest.add(new Option(name+" · "+names[f],name+"."+f));
    if(automatic.checked)for(const key of ["value","old","field"])suggest.add(new Option("event."+key,"event."+key));
    try{for(const k of Object.keys(JSON.parse(params.value)))suggest.add(new Option("param."+k,"param."+k));}catch{}
  };
  suggest.onfocus=refreshFields;
  suggest.onchange=()=>{script.setRangeText(suggest.value,script.selectionStart,script.selectionEnd,"end");script.focus();};
  scripting.append(labelled("参数 JSON · 用 param.名称 取值",params),row(suggest,btn("试算草稿",()=>void save(false,true))),
    el("small","自动脚本可读 event.old 和 event.value。试算时使用当前值，布尔值模拟切换。"),trial);
  d.body.append(row(labelled("控件类型",control),labelRow),target.box,row(cmdLabel,fieldRow),valueRow,optionsRow,range,autoLine,scripting,effects,settings,example);

  function render(reset=false){
    const k=control.value as ControlKind,button=k==="button"||k==="hotspot",check=k==="checkbox"||k==="switch"||k==="task";
    if(reset){
      if(!item)label.value=k==="task"?"新任务":check?"完成任务":button?"确认完成":k==="select"?"工作状态":kinds[k];
      if(button)command.value="complete";
      field.value=check||button?"completed":k==="select"||k==="radio"?"status":k==="date"?"date":
        ["number","range","progress"].includes(k)?"progress":"text";
    }
    if(button&&["complete","reopen","toggle"].includes(command.value))field.value="completed";
    if(button&&command.value==="shift")field.value="date";
    const isScript=button&&command.value==="script";
    toggle(target.box,k!=="task");toggle(labelRow,k!=="hotspot");
    toggle(cmdLabel,button);toggle(fieldRow,k!=="task"&&(!button||!["complete","reopen","toggle","shift","script"].includes(command.value)));
    toggle(range,k==="range"||k==="number");toggle(optionsRow,["select","radio","multi"].includes(k));
    toggle(valueRow,button?["set","append","add","shift"].includes(command.value):!target.read()&&!check&&k!=="display"&&k!=="progress");
    toggle(autoLine,!isScript&&k!=="task");toggle(scripting,isScript||!autoLine.hidden&&automatic.checked);toggle(effects,!isScript);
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
  const total=doc.order.filter(id=>doc.objects[id].interaction?.effects?.length||doc.objects[id].interaction?.trigger).length;
  consent.title="响应画板上已保存的字段变化规则，关闭交互模式即暂停";
  d.body.append(consent);
  if(total)consent.append(el("small","已有 "+total+" 个控件包含自动动作"));
  const saved=existing?btn("试用已保存控件",()=>{d.close();run(item!.id);}):undefined;
  if(saved)d.body.append(row(saved,btn("解除联动",()=>{
    if(doc!==e.doc||!item)return d.error("画板已更新");
    if(existing?.task&&!window.confirm("解除后将移除独立任务数据，保留图形。"))return;
    const {interaction:_,...next}=item;
    if(e.commitEdit({label:"解除联动",patches:[{op:"putObject",value:next}]},generation))d.close();
    else d.error("未能解除，请检查锁定状态");
  })));
  let busy=false;
  const save=async(play:boolean,preview=false)=>{
    if(busy)return;
    busy=true;
    try{
      const kind=control.value as ControlKind,ref=kind==="task"?undefined:target.read();
      const button=kind==="button"||kind==="hotspot",check=kind==="checkbox"||kind==="switch"||kind==="task";
      const f=(kind==="task"?"completed":ref?field.value:"value") as Field;
      const cmd=(button?command.value:check?"toggle":"set") as Interaction["command"];
      const isScript=cmd==="script",onChange=!autoLine.hidden&&automatic.checked;
      if(onChange&&!ref)throw new Error("请选择要监听的目标和字段");
      const parameters=isScript||onChange?JSON.parse(params.value.trim()||"{}"):{};
      if(!parameters||typeof parameters!=="object"||Array.isArray(parameters))throw new Error("参数应为 JSON 对象");
      if(!ref&&button&&!isScript)throw new Error("请先选择操作目标");
      if(!isScript&&ref&&readField(lookup(doc),ref,f)===undefined)throw new Error("该目标不支持所选字段，请检查绑定");
      if(check&&ref&&f!=="completed"&&f!=="value")throw new Error("复选框和开关需要绑定完成状态或开关值");
      if(f==="count"&&kind!=="display")throw new Error("完成数只能用于动态文本");
      if(kind==="task"&&!label.value.trim())throw new Error("请填写任务名");
      if(existing?.task&&kind!=="task"&&!window.confirm("切换类型会移除这项独立任务的排期与进度，继续吗？"))return;
      const actions=isScript?[]:Array.from(rows,read=>read());
      const config:Interaction={kind,version:1,field:f,command:cmd,...(ref?{target:ref}:{}),
        ...(kind==="task"?{task:existing?.task??{}}:{}),
        ...(kind==="hotspot"&&existing?.sourceTopic?{sourceTopic:existing.sourceTopic}:{}),
        ...(disabled.checked?{disabled:true}:{}),
        ...(!valueRow.hidden?{value:value.value}:!ref&&check&&kind!=="task"?{value:existing?.value??"false"}:{}),
        ...(!optionsRow.hidden?{options:options.value.split("\n").map(s=>s.trim()).filter(Boolean)}:{}),
        ...(!range.hidden?{min:Number(min.value),max:Number(max.value),step:Number(step.value)}:{}),
        ...(existing?.template?{template:existing.template}:{}),
        ...(isScript||onChange?{script:script.value,aliases:Object.fromEntries(aliases),
          ...(onChange?{trigger:"change" as const}:{}),...(Object.keys(parameters).length?{parameters}:{})}:{}),...(actions.length?{effects:actions}:{})};
      if(config.options&&!config.options.length)throw new Error("请填写可选项");
      if(!validInteraction(config))throw new Error("检查选项是否重复、数值范围、脚本长度和引用名称");
      if(isScript||onChange){
        trial.textContent="";d.message.textContent="";
        const writes=await evaluateScript(config,lookup(doc),id=>!e.isHidden(id)&&!e.isLocked(id),d.signal,!preview);
        if(preview){
          transactionFor(lookup(doc),writes);
          trial.textContent=writes.map(w=>(w.target.topicId??w.target.id)+" · "+names[w.field]+"　"+
            (readField(lookup(doc),w.target,w.field)??"").slice(0,80)+" → "+w.value.slice(0,160)).join("\n")||"没有写入";
          return;
        }
      }
      if(doc!==e.doc||d.signal.aborted)throw new Error("画板已更新，请重新打开联动面板");
      const id=item?.id??allocateId("control");
      const next:BoardObject=item?{...item,...(item.kind==="shape"&&kind!=="hotspot"?{label:label.value}:{}),interaction:config}:
        {kind:"shape",shape:"rect",id,label:label.value,width:178,height:46,rotation:0,cornerRadius:9,
          fill:button?"#FFE9DA":"#F6F9FE",stroke:button?"#E37E42":"#88A6D1",interaction:config,
          at:{x:Math.round(request.point.x+(topic?48:-89)),y:Math.round(request.point.y+(topic?48:-23))}};
      const committed=e.commitEdit({label:"配置控件与联动",patches:[{op:"putObject",value:next}]},generation,[id]);
      if(!committed&&JSON.stringify(next)!==JSON.stringify(item))throw new Error("未能保存，请检查锁定、隐藏或字段限制");
      d.close();if(play)enable(auto.checked);
    }catch(error){d.error(error);}
    finally{busy=false;}
  };
  const enter=btn("进入交互",()=>{d.close();enable(auto.checked);});
  enter.disabled=doc.schemaVersion!==9;
  d.foot.append(btn("甘特图",()=>{d.close();gantt();},"mi-side"),enter,btn("保存",()=>void save(false)),btn("保存并交互",()=>void save(true),"primary"));
}

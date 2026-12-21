import {validInteraction,type Field,type Interaction,type Reference} from "../core/interactions.ts";
import {bindCell} from "../core/binding-keys.ts";
import {isComponent,skins,targetFields,type Component} from "../features/components.ts";
import {controlField,readField,cellLocation,statusNames} from "../features/interaction-values.ts";
import {lookup,validateValue} from "../features/interaction-edits.ts";
import {btn,choose,el,input,kinds,labelled,names,row,type Host} from "./interaction-ui.ts";

export type ComponentActions={
  advanced:(id:string,seed?:Interaction)=>void;run:(id:string,value?:string,end?:string)=>void;
  table:()=>void;list:()=>void;gantt:()=>void;authorize:()=>void;revoke:()=>void;authorized:()=>boolean;
};

const labels={toggle:"切换开关",complete:"完成任务",reopen:"重新打开任务",add:"增加进度",set:"写入文字",locate:"定位到对象",gantt:"打开甘特图"};
function compact<T extends object>(fields:T):T{
  return Object.fromEntries(Object.entries(fields).filter(([,v])=>v!==undefined)) as T;
}
export function componentPanel(host:Host,actions:ComponentActions,pick:(done:(ref:Reference)=>void)=>void){
  const e=host.editor,root=el("aside","","mc-panel"),view=host.canvas.parentElement!;
  root.setAttribute("aria-label","组件属性");root.hidden=true;
  view.append(root);
  let current:Component|undefined,closed:string|undefined;
  const hide=()=>{closed=current?.id;root.hidden=true;current=undefined;};
  function show(item:Component,force=false){
    if(!force&&(current===item||item.id===closed))return;
    closed=undefined;
    const {id,label,interaction:c}=item,{kind,settings:p}=c,generation=e.generation;
    current=item;
    const oldScroll=root.scrollTop;
    root.hidden=false;
    const error=el("output"),body=el("div","","mc-fields"),close=btn("×",hide,"mc-close");
    close.setAttribute("aria-label","关闭组件属性");
    error.setAttribute("role","status");
    const head=el("header");
    head.append(el("strong",kinds[kind]),el("small","组件属性"),close);
    root.replaceChildren(head,body,error);
    function put(next:Component){
      if(e.generation!==generation||e.doc.objects[id]!==item||e.isLocked(id)||e.isHidden(id))return warn("组件已变化，请重新选择");
      if(!validInteraction(next.interaction))return warn("请检查内容、选项和数值范围");
      if(JSON.stringify(item)===JSON.stringify(next))return;
      if(!e.commitEdit({label:"修改"+kinds[kind],patches:[{op:"putObject",value:next}]},generation,[id]))warn("无法编辑，请检查图层锁定状态");
    }
    function warn(text:string){error.textContent=text;}
    function update(patch:Partial<Interaction>){
      const interaction=compact({...c,...patch});
      if(interaction.kind!=="hotspot")put({...item,interaction} as Component);
    }
    function setSettings(patch:Partial<Interaction["settings"]>){update({settings:compact({...p,...patch})});}
    function field(title:string,value:string,change:(v:string)=>void,type="text"){
      const box=input(value,type);
      box.onchange=()=>change(box.value);
      box.onkeydown=event=>{if(event.key==="Enter"&&!event.isComposing)box.blur();};
      body.append(labelled(title,box));return box;
    }
    function section(title:string){body.append(el("h3",title));}
    field("名称",label,v=>v.trim()?put({...item,label:v.trim()}):warn("请填写名称"));
    if(["select","multi","radio"].includes(kind)){
      section("选项");
      if(c.aliases?.optionsFrom)body.append(el("p","来自表格列，内容随表格更新。"));
      else if(p?.match||c.field==="status"||c.target&&p?.labels){
        body.append(el("p",(p?.labels??c.options??[]).join(" · ")+"　可在高级设置修改映射。"));
      }else{
        const values=c.options??[];
        function replace(i:number,text?:string){
          const items=[...values];
          if(text===undefined)items.splice(i,1);else items[i]=text.trim();
          if(!items.length||items.some(v=>!v||v.includes("、"))||new Set(items).size!==items.length)
            return warn("请保留至少一个选项，名称不能重复、留空或包含顿号");
          const selected=c.value?.split("、").map(v=>v===values[i]?text?.trim():v).filter(Boolean).join("、");
          update({options:items,value:selected,settings:compact({...p,labels:undefined})});
        }
        for(const [i,v] of values.entries()){
          const edit=input(v),remove=btn("−",()=>replace(i));
          edit.setAttribute("aria-label","选项 "+(i+1));remove.setAttribute("aria-label","移除选项 "+(i+1));
          edit.onchange=()=>replace(i,edit.value);
          edit.onkeydown=ev=>{if(ev.key==="Enter"&&!ev.isComposing)edit.blur();};
          body.append(row(edit,remove));
        }
        body.append(btn("＋ 添加选项",()=>{let n=values.length+1;while(values.includes("选项 "+n))n++;replace(values.length,"选项 "+n);},"mc-link"));
      }
    }
    if(kind==="range"||kind==="number"){
      const limits=row();
      for(const [k,title] of [["min","最小值"],["max","最大值"],["step","步长"]] as const){
        const editor=input(String(c[k]??(k==="step"?1:k==="max"?100:0)),"number");
        editor.onchange=()=>{
          const patch={[k]:editor.valueAsNumber};
          try{if(!c.target)validateValue({...c,...patch},c.value??"",[]);update(patch);}
          catch(err){warn((err as Error).message);}
        };
        limits.append(labelled(title,editor));
      }
      body.append(limits);
    }
    if(!c.target&&(kind==="progress"||kind==="display"))
      field(kind==="progress"?"进度（0–100）":"显示内容",c.value??"",v=>{
        if(kind==="progress"&&(!v||!Number.isFinite(+v)||+v<0||+v>100))return warn("请填写 0 到 100 之间的进度");
        update({value:v});
      },kind==="progress"?"number":"text");
    if(!["task","button","display","gantt","progress"].includes(kind)){
      const members=kind!=="form"?[]:e.doc.order.filter(key=>{
        const x=e.doc.objects[key];
        return isComponent(x)&&x.interaction.settings?.group===p?.group&&x.interaction.kind!=="form";
      });
      const group=field("表单名称",p?.group??"",v=>setSettings({group:v.trim()||undefined}));
      if(kind==="form")body.append(el("p",members.length?"包含 "+members.length+" 个输入项。名称相同的输入项会一起提交。":"给输入组件填写相同的表单名称，即可一起填写。"));
      else{
        const details=el("details");details.append(el("summary","加入表单"),group.parentElement!);body.append(details);
      }
    }
    if(!["task","form","variable"].includes(kind)){
      section(kind==="button"?"点击后":"数据来源");
      const get=lookup(e.doc),t=c.target;
      const title=t&&!t.lost&&(cellLocation(get,t)||readField(get,t,"text")||get(t.id)?.kind);
      const simple=!(c.trigger||c.script||c.outputs||c.effects?.length);
      const targetName=title?title.slice(0,64):"目标已失效";
      const bind=(hit:Reference,command?:Interaction["command"])=>{
        const target=get(hit.id);
        if(!target||hit.id===id||e.isLocked(hit.id)||e.isHidden(hit.id))return warn("请选择其他可用对象");
        const ref=target.kind==="table"&&hit.row!==undefined&&hit.col!==undefined?bindCell(target,hit.row,hit.col):hit;
        let value=c.value,f:Field|undefined;
        if(kind==="button"){
          f=command==="add"?"progress":command==="set"?"text":command==="toggle"?"value":command==="locate"?"text":command==="gantt"?"date":"completed";
          if(command!=="locate"&&readField(get,ref,f)===undefined)return warn("所选对象不支持此操作，请重新选择");
          value=command==="set"?"已完成":command==="add"?"10":undefined;
        }else f=targetFields(get,kind,ref)[0];
        if(!f)return warn("无法读取这个对象，请换一个目标");
        update({target:ref,field:f,command,value,...(f==="status"&&kind!=="display"?{
          options:Object.keys(statusNames),settings:{...p,labels:Object.values(statusNames)}}:{})});
      };
      const link=btn(t?"重新选择":"从画布选择",()=>pick(ref=>bind(ref,c.command??"toggle")));
      if(kind==="button"&&simple){
        const menu=choose({...labels,local:"切换自身状态"},t?c.command??"toggle":"local");
        if(t&&c.command&&!Object.hasOwn(labels,c.command))menu.add(new Option("自定义动作",c.command,true,true));
        menu.setAttribute("aria-label","点击后");
        menu.onchange=()=>{
          if(menu.value==="local")return update({target:undefined,field:undefined,command:undefined,value:"false"});
          const cmd=menu.value as Interaction["command"];
          link.hidden=false;link.textContent=cmd==="complete"||cmd==="reopen"||cmd==="add"?"选择哪项任务":"选择作用对象";
          link.onclick=()=>pick(ref=>bind(ref,cmd));
          link.click();
        };
        link.hidden=!t;body.append(menu);
        if(t&&["set","add"].includes(c.command??""))field(c.command==="set"?"写入的文字":"增加量",c.value??"",v=>update({value:v}));
      }
      if(t){
        body.append(el("p",targetName+" · "+names[controlField(c)],"mc-target"));
        if(simple&&kind!=="button"){
          const fields=targetFields(get,kind,t);
          if(fields.length>1){
            const choice=choose(Object.fromEntries(fields.map(k=>[k,names[k]])),controlField(c));
            choice.onchange=()=>update({field:choice.value as Field});
            body.append(labelled("读取内容",choice));
          }
        }
      }
      if(simple){
        const remove=btn("解除",()=>update({target:undefined,command:undefined,field:undefined,value:kind==="button"?"false":readField(get,t!,controlField(c))??""}));
        remove.hidden=!t;body.append(row(link,remove));
      }else body.append(el("p",c.script?"已配置脚本，可在高级设置中编辑。":"已配置联动规则。"));
    }
    section("外观");
    const swatches=el("div","","mc-swatches");
    for(const {name,fill,stroke} of skins){
      const b=btn("",()=>put({...item,fill,stroke}));
      b.style.backgroundColor=fill;b.style.borderColor=stroke;b.title=name;
      b.setAttribute("aria-label",name);b.setAttribute("aria-pressed",String(item.fill===fill));
      swatches.append(b);
    }
    body.append(swatches);
    const state=choose({normal:"可用",readOnly:"只读",disabled:"停用"},c.disabled?"disabled":p?.readOnly?"readOnly":"normal");
    state.onchange=()=>update({disabled:state.value==="disabled"?true:undefined,settings:compact({...p,readOnly:state.value==="readOnly"?true:undefined})});
    const corners=choose({"0":"直角","10":"圆角","24":"胶囊"},String(item.cornerRadius));
    corners.onchange=()=>put({...item,cornerRadius:+corners.value});
    body.append(row(labelled("状态",state),labelled("形状",corners)));
    const advanced=btn("高级设置",()=>actions.advanced(id),"mc-advanced");
    body.append(advanced);
    if(c.trigger)body.append(btn(actions.authorized()?"撤销自动脚本授权":"审核自动脚本",()=>actions.authorized()?actions.revoke():actions.authorize()));
    root.scrollTop=force?0:oldScroll;
  }
  root.addEventListener("keydown",event=>{
    if(event.isComposing)return;
    if(event.key==="Escape"){event.preventDefault();hide();host.canvas.focus();}
    event.stopPropagation();
  });
  function sync(){
    const item=e.selectedIds.length===1?e.doc.objects[e.selectedIds[0]]:undefined;
    if(isComponent(item)&&!e.isHidden(item.id)&&!e.isLocked(item.id)){show(item);return;}
    hide();closed=undefined;
  }
  return {root,hide,show,sync};
}

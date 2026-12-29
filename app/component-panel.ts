import {optionLabel,tr} from "./i18n.ts";
import {validInteraction,type Interaction} from "../core/interactions.ts";
import {worldToScreen} from "../core/geometry.ts";
import {buildScene,groupBounds} from "../scene/board.ts";
import {isComponent,presets,skins,standardFill,type Component} from "../features/components.ts";
import {componentIcons,feedbackLabels} from "../features/component-library.ts";
import {appearance,componentName,ownerOf,switchAppearance} from "../features/component-catalog.ts";
import {controlField,controlSource,readField,parameterLabel} from "../features/interaction-values.ts";
import {layoutsFor,variantHeight,footprint} from "../features/component-variants.ts";
import {formatTodos,isTodo,parseTodos,todosFit} from "../features/todo.ts";
import {lookup,validateValue} from "../features/interaction-edits.ts";
import {scriptObjects} from "../features/script-objects.ts";
import type {Program} from "../features/interaction-script.ts";
import {controlGlyph,panelGlyph} from "./component-glyphs.ts";
import {componentStudio} from "./component-studio.ts";
import type {CodeDraft} from "./component-code.ts";
import {componentSelection,type ComponentInspector} from "./component-selection.ts";
import {appLayoutTools} from "./app-layout-tools.ts";
import type {ComponentPlayback} from "./component-playback.ts";
import {btn,choose,el,input,labelled,row,type Host} from "./interaction-ui.ts";

export type ComponentActions={
  runtime?:ComponentPlayback;
  intercept?:(id:string,value?:string)=>boolean;
  objects:()=>void;check:(item:Component,plan:Program)=>void;activate:(id:string,plan:Program)=>void;
  advanced:(id:string,seed?:Interaction)=>void;run:(id:string,value?:string,end?:string)=>void;
  table:()=>void;list:()=>void;authorize:()=>void;revoke:()=>void;authorized:(id?:string)=>boolean;
};

function localizedOptions(labels:Record<string,string>){
  return Object.fromEntries(Object.entries(labels).map(([id,label])=>[id,optionLabel(label)]));
}
function compact<T extends object>(fields:T):T{
  return Object.fromEntries(Object.entries(fields).filter(([,v])=>v!==undefined)) as T;
}
export function componentPanel(host:Host,actions:ComponentActions){
  const e=host.editor,root=el("aside","","mc-panel"),view=host.canvas.parentElement!;
  root.id="component-properties";root.setAttribute("aria-label",tr("组件属性"));root.hidden=true;
  view.append(root);
  let current:Component|undefined,closed:string|undefined;
  let layout:ReturnType<typeof appLayoutTools>|undefined,multiple:string|undefined,closedMultiple:string|undefined;
  let studio:ReturnType<typeof componentStudio>|undefined;
  // Session-only drafts never leak across projects, even for identical object IDs.
  const drafts=new Map<string,CodeDraft>();
  let generation=e.generation;
  let gap="24";
  root.addEventListener("input",event=>{
    const input=event.target;
    if(input instanceof HTMLInputElement&&input.name==="arrangeGap"&&input.validity.valid)gap=input.value;
  });
  let geometry:ReturnType<NonNullable<Host["componentGeometry"]>>;
  host.signal.addEventListener("abort",()=>{geometry?.dispose();layout?.dispose();},{once:true});
  let moved:{before:typeof e.camera;after:typeof e.camera}|undefined;
  const inspector:ComponentInspector={
    root,
    visible:()=>!root.hidden,
    open(focusTitle){
      host.componentDock.desktop?.select("properties");
      closed=closedMultiple=undefined;
      sync();
      if(root.hidden)return;
      studio?.close();
      const title=focusTitle&&current?root.querySelector<HTMLInputElement>(".mc-fields input[data-title]"):null;
      (title??root.querySelector<HTMLElement>(".font-picker summary, .mc-fields input, .mc-fields button"))?.focus({preventScroll:true});
      title?.select();
    },
    close:()=>hide(true),
    reset(){hide();closed=closedMultiple=undefined;}
  };
  function visible(show:boolean){
    if(root.hidden!==show)return;
    root.hidden=!show;
    host.componentInspector?.(inspector);
  }
  const hide=(restore=false)=>{
    studio?.dispose();studio=undefined;
    if(multiple)closedMultiple=multiple;
    multiple=undefined;layout?.dispose();layout=undefined;
    geometry?.dispose();geometry=undefined;
    closed=current?.id;current=undefined;visible(false);
    if(restore)host.componentDock.desktop?.close("properties");
    if(restore&&moved&&e.camera===moved.after&&!e.busy)e.setCamera(moved.before);
    moved=undefined;
  };
  function refreshGeometry(id?:string,opening=false){
    const close=root.querySelector<HTMLElement>(":scope > header .mc-close")!;
    if(!opening&&geometry?.current()){
      if(!root.contains(geometry.trigger))close.before(geometry.trigger);
      return;
    }
    const expanded=new Set(opening?[]:Array.from(geometry?.form.querySelectorAll<HTMLDetailsElement>("details[open]")??[],d=>d.dataset.custom));
    const showPosition=!opening&&geometry?.position.hidden===false;
    geometry?.dispose();geometry?.form.remove();geometry?.trigger.remove();
    geometry=host.componentGeometry?.(host.ready,id?()=>host.locate({id}):undefined);
    if(geometry){
      close.before(geometry.trigger);
      geometry.setExpanded(showPosition);
      for(const group of geometry.form.querySelectorAll<HTMLDetailsElement>("details"))group.open=expanded.has(group.dataset.custom);
      const field=geometry.form.querySelector<HTMLInputElement>('[name="arrangeGap"]');
      if(field)field.value=gap;
      root.firstElementChild!.after(geometry.form);
      if(id&&layout)mountLayout();
    }
  }
  function mountLayout(){
    if(layout&&geometry)geometry.position.append(layout.root);
  }
  function show(item:Component,force=false,revealTab=force){
    // F2 and the edit affordance may select the entire group.
    if(e.selectedIds.length!==1||e.selection!==item.id||e.selectionLocked||e.isHidden(item.id)){
      if(force)inspector.open();
      return;
    }
    if(revealTab)host.componentDock.desktop?.select("properties");
    if(!force&&item.id===closed)return;
    if(!force&&current===item){refreshGeometry(item.id);return;}
    studio?.dispose();studio=undefined;
    layout?.dispose();layout=undefined;multiple=closedMultiple=undefined;
    closed=undefined;
    const {id,label,interaction:c}=item,{kind,settings:p}=c,generation=e.generation;
    const opening=current?.id!==id,owner=ownerOf(c),title=optionLabel(componentName(c)),todo=isTodo(c);
    current=item;
    const oldScroll=root.scrollTop;
    visible(true);
    const error=el("output"),body=el("div","","mc-fields"),close=btn("×",()=>hide(true),"mc-close");
    close.setAttribute("aria-label",tr("关闭组件属性"));
    error.setAttribute("role","status");
    const head=el("header");
    close.replaceChildren(panelGlyph("close"));
    head.append(controlGlyph(kind,p?.variant),el("strong",title),el("small",scriptObjects(e.doc).identify({id})?.id??tr("组件属性")),close);
    // The live position form retains focus while a number is being typed.
    if(!opening){
      root.querySelector("header")!.replaceWith(head);
      root.querySelector(".mc-fields")!.replaceWith(body);
      root.lastElementChild!.replaceWith(error);
    }else root.replaceChildren(head,body,error);
    refreshGeometry(id,opening);
    function put(next:Component){
      if(e.generation!==generation||e.doc.objects[id]!==item||e.isLocked(id)||e.isHidden(id))return warn(tr("组件已变化，请重新选择"));
      if(!validInteraction(next.interaction))return warn(tr("请检查内容、选项和数值范围"));
      if(JSON.stringify(item)===JSON.stringify(next))return;
      if(!e.commitEdit({label:"修改"+title,patches:[{op:"putObject",value:next}]},generation,[id]))warn(tr("无法编辑，请检查图层锁定状态"));
    }
    function warn(text:string){error.textContent=text;}
    function update(patch:Partial<Interaction>){
      const interaction=compact({...c,...patch});
      if(interaction.kind!=="hotspot"){
        const styleChanged=p?.variant!==interaction.settings?.variant||p?.fieldStyle!==interaction.settings?.fieldStyle;
        const fit=patch.options||styleChanged||p?.layout!==interaction.settings?.layout||p?.hideLabel!==interaction.settings?.hideLabel||
          p?.size!==interaction.settings?.size||p?.feedback!==interaction.settings?.feedback;
        // Use the recommended size for untouched defaults. Never reset a manually
        // enlarged frame, and keep the width when only a field border changes.
        const base=kind==="variable"?undefined:presets[kind];
        const before=footprint(p?.variant),after=footprint(interaction.settings?.variant);
        const oldWidth=before?.[0]??base?.[1],newWidth=after?.[0]??base?.[1];
        const width=p?.variant!==interaction.settings?.variant&&item.width===oldWidth&&newWidth?newWidth:item.width;
        const baseline=Math.max(variantHeight(c,item.width),before?.[1]??base?.[2]??0);
        const height=Math.max(variantHeight(interaction,width),after?.[1]??base?.[2]??0);
        const nextHeight=item.height===baseline?height:Math.max(item.height,height);
        put({...item,interaction,...(fit?{width,height:nextHeight}:{})} as Component);
      }
    }
    function setSettings(patch:Partial<Interaction["settings"]>){update({settings:compact({...p,...patch})});}
    function field(title:string,value:string,change:(v:string)=>void,type="text"){
      const box=input(value,type);
      box.onchange=()=>change(box.value);
      box.onkeydown=event=>{if(event.key==="Enter"&&!event.isComposing)box.blur();};
      body.append(labelled(title,box));return box;
    }
    function section(title:string){const heading=el("h3",title);body.append(heading);return heading;}
    const caption=parameterLabel(label,c),dynamic=caption!==label;
    const name=field(tr("标题"),caption,v=>put({...item,label:v.trim()}));
    name.dataset.title="";
    studio=componentStudio(host,item,actions,root,drafts,(target,line)=>{
      host.locate({id:target.id});show(target,true);
      if(current?.id===target.id)studio?.open("script",line);
    },reveal);
    if(dynamic){
      name.readOnly=true;
      const edit=btn(tr("编辑标题模板"),()=>{
        name.readOnly=false;name.value=label;name.focus();name.select();
        edit.hidden=true;
      });
      name.addEventListener("blur",()=>{
        if(name.value===label){name.readOnly=true;name.value=caption;edit.hidden=false;}
      });
      const line=row(el("span",tr("由参数生成")),edit);
      if(studio.canReuse)line.append(btn(tr("修改参数"),()=>studio?.open("reuse")));
      line.classList.add("mc-dynamic-title");body.append(line);
    }
    layout=appLayoutTools(host,[id],studio.hasDraft);
    if(geometry){
      geometry.form.querySelector(".mc-layout-options")?.remove();
      mountLayout();
    }else body.append(layout.root);
    name.placeholder=tr("可留空");
    function appearanceFields(){
      const flags=el("div","","mc-flags");
      if(!["button","form"].includes(kind)){
        const title=input("","checkbox");
        title.checked=!p?.hideLabel;title.onchange=()=>setSettings({hideLabel:title.checked?undefined:true});
        flags.append(labelled(tr("显示标题"),title));
      }
      const {styles,value:styleKey}=appearance(c);
      const layouts=layoutsFor(kind,p?.variant);
      const preview=row();preview.classList.add("mc-appearance");
      if(owner&&owner.family.modes.length>1){
        const modes=Object.fromEntries(owner.family.modes.map(m=>[m.entries[0].variant,m.name]));
        const currentMode=owner.mode.entries[0].variant;
        const mode=choose(localizedOptions(modes),currentMode);
        mode.onchange=()=>{
          const settings=switchAppearance(c,mode.value,true);
          if(kind==="text"&&(mode.value==="email"||mode.value==="url")){
            const value=readField(lookup(e.doc),controlSource(id,c),controlField(c));
            try{if(value)validateValue({...c,settings},value,[]);}
            catch(err){mode.value=currentMode;return warn(tr("已保留原内容。")+(err as Error).message);}
          }
          update({settings});
        };
        preview.append(labelled(kind==="select"||kind==="multi"?tr("选择方式"):tr("输入类型"),mode));
      }
      if(Object.keys(styles).length>1){
        const style=choose(localizedOptions(styles),styleKey);
        style.onchange=()=>update({settings:switchAppearance(c,style.value)});
        preview.append(labelled(tr("样式"),style));
      }
      if(preview.childElementCount)body.append(preview);
      if(Object.keys(layouts).length){
        const layout=choose(localizedOptions(layouts),p?.layout??"row");
        layout.onchange=()=>setSettings({layout:layout.value==="row"?undefined:layout.value as "grid"|"column"});
        body.append(labelled(tr("排列"),layout));
      }
      if(p?.variant==="leading"||p?.variant==="icon"){
        const icon=choose(localizedOptions(componentIcons),p.icon??(kind==="form"?"edit":"add"));
        icon.onchange=()=>setSettings({icon:icon.value as keyof typeof componentIcons});
        body.append(labelled(tr("图标"),icon));
      }
      if(!todo&&["text","textarea","variable","number","select","radio","multi","dates","date","checkbox","switch"].includes(kind)){
        const required=input("","checkbox");required.checked=!!p?.required;
        required.onchange=()=>setSettings({required:required.checked||undefined});
        flags.append(labelled(kind==="switch"||kind==="checkbox"?tr("必须勾选"):tr("必填"),required));
      }
      if(flags.childElementCount)body.append(flags);
    }
    appearanceFields();
    function variantHints(){
      if(kind==="checkbox"&&!c.target){
        const checked=choose({false:tr("未选中"),true:tr("选中"),mixed:tr("部分选中")},c.value??"false");
        checked.onchange=()=>update({value:checked.value});
        body.append(labelled(tr("勾选状态"),checked));
      }
      if(p?.variant==="tree"||p?.variant==="cascader")body.append(el("p",tr("用 / 分级，例如 华东/杭州/西湖。")));
      if(p?.variant==="otp")body.append(el("p",tr("演示码会随画板保存，请勿填写真实验证码。")));
    }
    variantHints();
    if(force&&view.querySelector(".mc-widget:focus-within :focus-visible"))name.focus({preventScroll:true});
    function choiceFields(){
      if(["select","multi","radio"].includes(kind)){
        const options=section(tr("选项"));
        if(c.aliases?.optionsFrom)body.append(el("p",tr("来自表格列，内容随表格更新。")));
        else if(p?.match||c.field==="status"||c.target&&p?.labels){
          body.append(el("p",(p?.labels??c.options??[]).join(" · ")));
        }else{
          const values=c.options??[];
          function replace(i:number,text?:string){
            const items=[...values];
            if(text===undefined)items.splice(i,1);else items[i]=text.trim();
            if(!items.length||items.some(v=>!v||v.includes("、"))||new Set(items).size!==items.length)
              return warn(tr("请保留至少一个选项，名称不能重复、留空或包含顿号"));
            const selected=c.value?.split("、").map(v=>v===values[i]?text?.trim():v).filter(Boolean).join("、");
            update({options:items,value:selected,settings:compact({...p,labels:undefined})});
          }
          for(const [i,v] of values.entries()){
            const edit=input(v),remove=btn("−",()=>replace(i));
            edit.setAttribute("aria-label","选项 "+(i+1));remove.setAttribute("aria-label",tr("移除选项 ")+(i+1));
            edit.onchange=()=>replace(i,edit.value);
            edit.onkeydown=ev=>{if(ev.key==="Enter"&&!ev.isComposing)edit.blur();};
            body.append(row(edit,remove));
          }
          const add=btn(tr("添加选项"),()=>{let n=values.length+1;while(values.includes("选项 "+n))n++;replace(values.length,"选项 "+n);},"mc-add-option");
          add.prepend(panelGlyph("add"));options.append(add);
        }
      }
    }
    choiceFields();
    function valueFields(){
      if(kind==="range"||kind==="number"){
        const limits=row();
        for(const [k,title] of [["min",tr("最小值")],["max",tr("最大值")],["step",tr("步长")]] as const){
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
      if(!c.target&&(todo||kind==="display"&&p?.variant==="timeline")){
        const lines=el("textarea");
        lines.rows=4;lines.value=c.value??"";
        lines.onchange=()=>{
          // Leave room for every checkbox when plain lines become Markdown.
          if(todo&&(lines.value.length>12000||!todosFit(formatTodos(parseTodos(lines.value)),p?.limit)))
            return warn(tr("清单过长，请缩短内容后再试"));
          warn("");update({value:lines.value});
        };
        body.append(labelled(todo?tr("待办内容（每行一项）"):tr("时间线内容（每行一项）"),lines));
        if(todo)body.append(el("p",tr("在行首写 [x] 表示已完成。")));
      }else if(!c.target&&(kind==="progress"||kind==="display"&&p?.variant!=="skeleton"&&!(p?.variant==="divider"&&!p.hideLabel&&label.trim())))
        field(kind==="progress"?tr("进度（0–100）"):tr("显示内容"),c.value??"",v=>{
          if(kind==="progress"&&(!v||!Number.isFinite(+v)||+v<0||+v>100))return warn(tr("请填写 0 到 100 之间的进度"));
          update({value:v});
        },kind==="progress"?"number":"text");
    }
    valueFields();
    function formFields(){
      if(!todo&&!["task","button","display","progress"].includes(kind)){
        const members=kind!=="form"?[]:e.doc.order.filter(key=>{
          const x=e.doc.objects[key];
          return isComponent(x)&&x.interaction.settings?.group===p?.group&&x.interaction.kind!=="form";
        });
        const group=field(tr("表单名称"),p?.group??"",v=>setSettings({group:v.trim()||undefined}));
        if(kind==="form")body.append(el("p",members.length?tr("包含 ")+members.length+tr(" 个输入项。名称相同的输入项会一起提交。"):tr("给输入组件填写相同的表单名称，即可一起填写。")));
        else{
          const details=el("details");details.append(el("summary",tr("加入表单")),group.parentElement!);body.append(details);
        }
      }
      if(["text","textarea","variable","number"].includes(kind))
        field(tr("占位提示"),p?.help??"",v=>setSettings({help:v||undefined}));
      if(!todo&&["text","textarea","variable"].includes(kind)){
        const digits=p?.variant==="otp";
        const limit=field(digits?tr("位数（4–8）"):tr("最多字数"),String(p?.limit??(digits?6:"")),v=>{
          if(!v&&!digits)return setSettings({limit:undefined});
          if(!Number.isInteger(+v)||+v<(digits?4:1)||+v>(digits?8:12000))return warn(digits?tr("位数应为 4 至 8"):tr("请输入 1 至 12000 的整数"));
          setSettings({limit:+v});
        },"number");
        limit.min=digits?"4":"1";limit.max=digits?"8":"12000";limit.placeholder=tr("不限");
      }
      if(["text","textarea","variable"].includes(kind)&&!["otp","tags","todo"].includes(p?.variant??"")){
        const timing=choose({commit:tr("回车或移开焦点"),live:tr("输入停顿时同步")},p?.liveInput?"live":"commit");
        timing.onchange=()=>setSettings({liveInput:timing.value==="live"?true:undefined});
        body.append(labelled(tr("更新时机"),timing));
      }
    }
    formFields();
    function styleFields(){
      section(tr("外观"));
      const swatches=el("div","","mc-swatches");
      for(const {name,fill,stroke} of skins){
        const b=btn("",()=>put({...item,fill,stroke}));
        b.style.backgroundColor=fill;b.style.borderColor=stroke;b.title=name;
        b.setAttribute("aria-label",name);b.setAttribute("aria-pressed",String(standardFill(item.fill)?fill===skins[0].fill:item.fill.toUpperCase()===fill));
        swatches.append(b);
      }
      body.append(swatches);
      const state=choose({normal:tr("可用"),readOnly:tr("只读"),disabled:tr("停用")},c.disabled?"disabled":p?.readOnly?"readOnly":"normal");
      state.onchange=()=>update({disabled:state.value==="disabled"?true:undefined,settings:compact({...p,readOnly:state.value==="readOnly"?true as const:undefined})});
      const states=row(labelled(tr("状态"),state));
      if(!["radio","multi","checkbox","switch","range","task","progress","display"].includes(kind)){
        const radius=item.cornerRadius??10;
        const corners=choose({"0":tr("直角"),"10":tr("圆角"),"24":tr("胶囊")},String(radius));
        if(![0,10,24].includes(radius))corners.add(new Option(tr("圆角 ")+radius,String(radius),true,true));
        corners.onchange=()=>put({...item,cornerRadius:+corners.value});
        states.append(labelled(tr("形状"),corners));
      }
      body.append(states);
      const size=choose({small:tr("小号"),default:tr("标准"),large:tr("大号")},p?.size??"default");
      size.onchange=()=>setSettings({size:size.value==="default"?undefined:size.value as "small"|"large"});
      const feedback=choose({none:tr("无"),...localizedOptions(feedbackLabels)},p?.feedback??"none");
      feedback.onchange=()=>setSettings({feedback:feedback.value==="none"?undefined:feedback.value as keyof typeof feedbackLabels});
      body.append(row(labelled(tr("字号"),size),labelled(tr("反馈"),feedback)));
      if(p?.feedback){
        const hint=field(tr("反馈文字"),p.feedbackText??"",v=>setSettings({feedbackText:v.trim()||undefined}));
        hint.placeholder=feedbackLabels[p.feedback];hint.maxLength=160;
        if(p.feedback==="loading")body.append(el("p",tr("加载中暂停操作。完成后将反馈改回“无”。")));
      }
    }
    styleFields();
    studio.entry.prepend(panelGlyph("code"));
    body.append(studio.entry,studio.space);
    if(c.trigger)body.append(btn(actions.authorized(id)?tr("撤销本次自动脚本授权"):tr("审核自动脚本"),()=>actions.authorized(id)?actions.revoke():actions.authorize()));
    root.scrollTop=force||opening?0:oldScroll;
    if(opening)reveal();
  }
  function reveal(){
    if(!current||root.hidden)return;
    const {id}=current,generation=e.generation;
    // Keep the selection in sight. Moving the camera here never writes the board.
    requestAnimationFrame(()=>{
      if(root.hidden||root.hasAttribute("data-panel-covered")||current?.id!==id||e.generation!==generation||e.busy||host.signal.aborted)return;
      const face=view.querySelector<HTMLElement>('.mc-widget[data-id="'+CSS.escape(id)+'"]');
      if(!face)return;
      const area=host.canvas.getBoundingClientRect(),obstacle=root.getBoundingClientRect();
      let rect=face.getBoundingClientRect();
      if(!obstacle.width)return;
      const desktop=host.componentDock.desktop,bottomSheet=!desktop&&obstacle.width>area.width*.7;
      const occupied=desktop?.insets(area.width);
      const leftEdge=area.left+(occupied?.left??0),rightEdge=occupied?area.right-occupied.right:obstacle.left;
      if(desktop&&rightEdge-leftEdge===area.width)return;
      // A price or readout often sits to the right of its button. Include the
      // app's visible outputs only if the whole span fits at the user's zoom.
      if(!bottomSheet&&studio?.canReuse&&current.interaction.aliases){
        const keys=Object.values(current.interaction.aliases)
          .filter(r=>!r.lost&&e.doc.objects[r.id]&&!e.isHidden(r.id)).map(r=>r.id);
        const box=groupBounds(buildScene(e.doc,undefined,[...new Set([id,...keys])]));
        if(box){
          const a=worldToScreen(box.min,e.camera),b=worldToScreen(box.max,e.camera);
          const x=Math.min(rect.left,area.left+a.x),right=Math.max(rect.right,area.left+b.x);
          const y=Math.min(rect.top,area.top+a.y),bottom=Math.max(rect.bottom,area.top+b.y);
          if(right-x<=rightEdge-leftEdge-32)rect=new DOMRect(x,y,right-x,bottom-y);
        }
      }
      if(rect.right<obstacle.left-16||rect.left>obstacle.right+16||rect.bottom<obstacle.top-16||rect.top>obstacle.bottom+16)return;
      const before=moved&&e.camera===moved.after?moved.before:e.camera;
      if(bottomSheet){
        e.pan({x:0,y:Math.min(0,Math.max(area.top+16-rect.top,obstacle.top-16-rect.bottom))});
      }else if(desktop&&root.dataset.panelSide==="left"){
        e.pan({x:Math.max(0,Math.min(leftEdge+16-rect.left,rightEdge-16-rect.right)),y:0});
      }else e.pan({x:Math.min(0,Math.max(leftEdge+16-rect.left,rightEdge-16-rect.right)),y:0});
      moved={before,after:e.camera};
    });
  }
  root.addEventListener("keydown",event=>{
    if(event.isComposing)return;
    if(event.key==="Escape"){
      event.preventDefault();
      if(!studio?.close()){hide(true);host.canvas.focus();}
    }
    event.stopPropagation();
  });
  function sync(){
    if(generation!==e.generation){drafts.clear();generation=e.generation;}
    const ids=componentSelection(e);
    if(!ids){inspector.reset();return;}
    const item=e.selectedIds.length===1?e.doc.objects[ids[0]]:undefined;
    if(isComponent(item)){show(item);return;}
    const selection=JSON.stringify([e.selectedIds,ids]);
    if(selection===closedMultiple)return;
    const selectionChanged=selection!==multiple;
    if(selectionChanged){
      inspector.reset();multiple=selection;
      const head=el("header"),close=btn("×",()=>hide(true),"mc-close");
      close.setAttribute("aria-label",tr("关闭组件排列"));
      close.replaceChildren(panelGlyph("close"));
      head.append(panelGlyph("controls"),el("strong",tr("组件排列")),el("small",ids.length+tr(" 个组件")),close);
      const body=el("div","","mc-fields");
      layout=appLayoutTools(host,[...ids]);
      body.append(el("strong",tr("自动排列")),layout.root);
      root.replaceChildren(head,body);visible(true);root.scrollTop=0;
    }
    refreshGeometry(undefined,selectionChanged);
  }
  host.componentInspector?.(inspector);
  function refreshLabels(){
    root.setAttribute("aria-label",tr("组件属性"));
    if(!root.hidden){
      if(current)show(current,true,false);
      else{multiple=undefined;sync();}
    }
  }
  return {root,hide,show,sync,reveal,refreshLabels,inspect:()=>studio?.inspect()};
}

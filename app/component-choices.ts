import {hidePopup,openPopover,popupAttribute,showPopup} from "./popovers.ts";
import {tr} from "./i18n.ts";
import {btn,el,input} from "./interaction-ui.ts";
import type {FaceContext} from "./component-face.ts";

type Choices=FaceContext&{
  options:readonly string[];label:(key:string)=>string;selected:Set<string>;
  change:(key:string)=>void;clearable:boolean;
};

export function drawChoices(ctx:FaceContext,options:readonly string[],optionLabel:(key:string)=>string,clearable:boolean):boolean{
  const {box,c,value,title,submit}=ctx,variant=c.settings?.variant;
  if(!variant||!["combobox","dropdown","listbox","tabs","steps","breadcrumb","transfer","segmented","tree","cascader"].includes(variant))return false;
  const selected=new Set(c.kind==="multi"?value.split("、").filter(Boolean):[value]);
  const change=(key:string)=>{
    if(c.kind!=="multi")return submit(key);
    // Preserve the same canonical option order as ordinary checkbox groups.
    const next=options.filter(v=>v===key?!selected.has(v):selected.has(v));
    // The native checkbox has already toggled. Submit even an empty selection
    // so shared validation restores the prior face when the field is required.
    submit(next.join("、"));
  };
  const state={...ctx,options,label:optionLabel,selected,change,clearable};
  box.append(title);
  if(variant==="combobox"||variant==="dropdown")searchChoices(state);
  else if(variant==="listbox")listbox(state);
  else if(variant==="transfer")transfer(state);
  else if(variant==="segmented")segmented(state);
  else if(variant==="tree"||variant==="cascader")hierarchy(state,variant==="tree");
  else navigation(state,variant);
  return true;
}

function listbox({box,named,value,options,label,clearable,change}:Choices){
  const list=named(el("select","","mc-listbox"));
  list.size=Math.min(8,Math.max(2,options.length));
  if(clearable)list.add(new Option(tr("清空选择"),""));
  for(const key of options)list.add(new Option(label(key),key));
  list.value=value;
  list.onchange=()=>change(list.value);
  box.append(list);
}

function segmented({box,named,item,c,options,label,selected,change}:Choices){
  const single=c.kind==="radio",group=named(el("div","","mc-segment"));
  group.setAttribute("role",single?"radiogroup":"group");
  for(const key of options){
    const part=el("label"),field=input(key,single?"radio":"checkbox");
    if(single)field.name="mc-segment-"+item.id;
    field.checked=selected.has(key);
    field.onchange=()=>change(key);
    part.append(field,el("span",label(key)));group.append(part);
  }
  box.append(group);
}

function navigation({box,named,options,selected,value,label,change}:Choices,variant:string){
  const tabs=variant==="tabs",steps=variant==="steps";
  const group=named(el(tabs?"div":"nav","","mc-navigation"));
  if(tabs)group.setAttribute("role","tablist");
  const index=options.indexOf(value);
  const items=options.map((key,i)=>{
    const current=selected.has(key),button=named(btn("",()=>change(key)),label(key));
    button.tabIndex=i===Math.max(0,index)?0:-1;
    if(tabs){
      button.setAttribute("role","tab");
      button.setAttribute("aria-selected",String(current));
    }else if(current)button.setAttribute("aria-current",steps?"step":"page");
    if(steps){
      const marker=el("span",i<index?"✓":String(i+1),"mc-step-marker");
      if(i<index)button.classList.add("mc-finished");
      marker.setAttribute("aria-hidden","true");button.append(marker);
    }
    button.append(el("span",label(key)));
    button.onkeydown=event=>{
      if(event.isComposing||event.altKey||event.ctrlKey||event.metaKey)return;
      const count=options.length;
      const next=event.key==="Home"?0:event.key==="End"?count-1:
        event.key==="ArrowRight"?(i+1)%count:event.key==="ArrowLeft"?(i+count-1)%count:-1;
      if(next<0)return;
      event.preventDefault();event.stopPropagation();
      button.tabIndex=-1;items[next].tabIndex=0;items[next].focus();
      if(tabs&&options[next]!==value)change(options[next]);
    };
    group.append(button);
    return button;
  });
  if(!items.length)group.append(el("span",tr("暂无选项"),"mc-choice-empty"));
  box.append(group);
}

function transfer({box,named,options,c,selected,label,change}:Choices){
  const group=named(el("div","","mc-transfer"));
  group.setAttribute("role","group");
  for(const toSource of [false,true]){
    const keys=options.filter(key=>selected.has(key)===toSource);
    const name=toSource?tr("已选"):tr("待选"),side=named(el("section"),name),items=el("div");
    const action=toSource?tr("移出"):tr("移入");
    side.append(el("strong",name+" · "+keys.length),items);
    for(const key of keys){
      const button=named(btn("",()=>change(key)),action+label(key));
      const arrow=el("span",toSource?"←":"→");
      arrow.setAttribute("aria-hidden","true");
      button.append(el("span",label(key)),arrow);
      button.disabled=!!(toSource&&keys.length===1&&c.settings?.required);
      items.append(button);
    }
    if(!keys.length)items.append(el("span",tr("暂无选项"),"mc-choice-empty"));
    group.append(side);
  }
  box.append(group);
}

type Branch={name:string;children:Branch[];key?:string;parent?:Branch;depth:number};
function hierarchy(state:Choices,tree:boolean){
  const {options,value,label,box,named}=state;
  const root:Branch={name:"",children:[],depth:0};
  let current:Branch|undefined;
  for(const key of options){
    if(!key)continue;
    const text=label(key);
    const names=(text.includes("/")?text:key).split("/").map(s=>s.trim()).filter(Boolean);
    if(names.length>6)names.splice(5,Infinity,names.slice(5).join("/"));
    if(!names.length)names.push(text||key);
    if(!text.includes("/")&&text!==key)names[names.length-1]=text||key;
    let parent=root;
    for(const name of names.slice(0,-1)){
      let node=parent.children.find(n=>n.name===name&&n.key===undefined);
      if(!node){
        node={name,children:[],parent,depth:parent.depth+1};parent.children.push(node);
      }
      parent=node;
    }
    const leaf={name:names.at(-1)!,key,children:[],parent,depth:parent.depth+1};
    parent.children.push(leaf);
    if(key===value)current=leaf;
  }
  if(!root.children.length){
    box.append(named(el("span",tr("暂无选项"),"mc-choice-empty")));return;
  }
  const path:Branch[]=[];
  for(let node=current;node?.parent;node=node.parent)path.unshift(node);
  if(tree)treeChoices(state,root,path);
  else cascader(state,root,path);
}

function cascader({caption,box,named,clearable,change}:Choices,root:Branch,path:Branch[]){
  const group=named(el("div","","mc-cascader"));
  group.setAttribute("role","group");box.append(group);
  function level(parent:Branch){
    const depth=parent.depth,canClear=!depth&&clearable&&path.length>0;
    const select=named(el("select"),caption+tr(" 第{n}级").replace("{n}",String(depth+1)));
    const empty=new Option(canClear?tr("清空选择"):tr("请选择"),"");
    empty.disabled=!canClear;select.add(empty);
    parent.children.forEach((node,i)=>select.add(new Option(node.name,String(i))));
    const pos=parent.children.indexOf(path[depth]);
    select.selectedIndex=pos+1;
    select.onchange=()=>{
      while(select.nextElementSibling)select.nextElementSibling.remove();
      path.length=depth;
      const chosen=parent.children[select.selectedIndex-1];
      if(!chosen){if(canClear)change("");return;}
      path.push(chosen);
      if(chosen.key!==undefined)change(chosen.key);
      else{
        level(chosen);
        group.scrollLeft=group.scrollWidth;
      }
    };
    group.append(select);
    if(pos>=0&&path[depth].children.length)level(path[depth]);
  }
  level(root);
}

function treeChoices({box,named,change,clearable,value}:Choices,root:Branch,path:Branch[]){
  const tree=named(el("div","","mc-tree"));
  tree.setAttribute("role","tree");box.append(tree);
  const expanded=new Set(path.slice(0,-1));
  if(clearable&&value)root.children.unshift({name:tr("清空选择"),key:"",children:[],parent:root,depth:1});
  function render(focus?:Branch){
    const visible:Branch[]=[];
    const visit=(node:Branch)=>{
      for(const child of node.children){
        visible.push(child);
        if(expanded.has(child))visit(child);
      }
    };
    visit(root);tree.replaceChildren();
    const active=focus??path.at(-1)??visible[0];
    const rows=visible.map((node,i)=>{
      const branch=node.key===undefined,isOpen=expanded.has(node);
      const item=named(btn(node.name,()=>{
        if(node.key!==undefined){change(node.key);return;}
        if(isOpen)expanded.delete(node);else expanded.add(node);
        render(node);
      }),node.name);
      item.style.paddingLeft=(node.depth*16-8)+"px";
      item.setAttribute("role","treeitem");item.setAttribute("aria-level",String(node.depth));
      item.tabIndex=active===node?0:-1;
      if(branch)item.setAttribute("aria-expanded",String(isOpen));
      else item.setAttribute("aria-selected",String(node.key===value));
      item.onkeydown=event=>{
        const key=event.key;
        if(event.isComposing||event.altKey||event.metaKey||event.ctrlKey||
          !["ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Home","End"].includes(key))return;
        event.stopPropagation();event.preventDefault();
        if(branch&&(key==="ArrowRight"&&!isOpen||key==="ArrowLeft"&&isOpen)){item.click();return;}
        const next=key==="Home"?0:key==="End"?visible.length-1:key==="ArrowLeft"?visible.indexOf(node.parent!):
          key==="ArrowRight"&&!branch?i:key==="ArrowUp"?i-1:i+1;
        if(!rows[next])return;
        item.tabIndex=-1;rows[next].tabIndex=0;rows[next].focus();
      };
      tree.append(item);return item;
    });
    if(focus)rows[visible.indexOf(focus)]?.focus();
    else if(path.length)queueMicrotask(()=>{
      const selected=tree.querySelector<HTMLElement>("[aria-selected=true]");
      if(selected?.isConnected)tree.scrollTop=Math.max(0,selected.offsetTop+selected.offsetHeight-tree.clientHeight);
    });
  }
  render();
}

let serial=0;
function searchChoices({box,named,root,value,options,c,selected,label,change,blocked,clearable}:Choices){
  const multiple=c.kind==="multi",menuId="mc-picker-"+(++serial);
  const initial=multiple||!value?"":options.includes(value)?label(value):tr("选项已失效");
  const frame=el("div","","mc-picker"),field=named(input(initial,"search"));
  field.placeholder=c.settings?.help||(multiple&&value?tr("搜索"):tr("搜索选项"));
  field.setAttribute("role","combobox");field.setAttribute("aria-autocomplete","list");
  field.setAttribute("aria-controls",menuId);field.setAttribute("aria-expanded","false");
  const menu=named(el("div","","mc-pick-list"));
  menu.id=menuId;menu.setAttribute(popupAttribute,"manual");menu.setAttribute("role","listbox");
  if(multiple)menu.setAttribute("aria-multiselectable","true");
  const rows=new Map<string,HTMLElement>(),tokens=new Map<string,string>();
  let visible:readonly string[]=[],active=-1,frameId=0,open=false,placement="";
  function close(){
    if(!open)return;
    open=false;cancelAnimationFrame(frameId);
    window.removeEventListener("pointerdown",outside,true);
    window.removeEventListener("blur",close);
    hidePopup(menu);
    menu.replaceChildren();rows.clear();tokens.clear();
    field.value=initial;field.removeAttribute("aria-activedescendant");
    field.setAttribute("aria-expanded","false");
  }
  function outside(event:PointerEvent){
    if(!frame.contains(event.target as Node)&&!menu.contains(event.target as Node))close();
  }
  // The top layer avoids clipping and uses viewport pixels, even on a rotated canvas.
  function position(){
    if(!frame.isConnected||frame.closest("[inert]")||!menu.matches(openPopover))return close();
    const rect=frame.getBoundingClientRect(),margin=8,v=window.visualViewport;
    const x=v?.offsetLeft??0,y=v?.offsetTop??0,width=v?.width??innerWidth,height=v?.height??innerHeight;
    const key=[rect.left,rect.top,rect.right,rect.bottom,x,y,width,height].join("/");
    if(placement!==key){
      placement=key;
      const w=Math.min(Math.max(rect.width,180),width-2*margin);
      const below=y+height-rect.bottom-margin-4,above=rect.top-y-margin-4;
      const up=below<Math.min(menu.scrollHeight+2,260)&&above>below;
      Object.assign(menu.style,{width:w+"px",maxHeight:Math.min(260,Math.max(30,up?above:below))+"px",
        left:Math.max(x+margin,Math.min(rect.left,x+width-w-margin))+"px",
        top:up?"auto":rect.bottom+4+"px",bottom:up?innerHeight-rect.top+4+"px":"auto"});
    }
    frameId=requestAnimationFrame(position);
  }
  function highlight(index:number){
    menu.children[active]?.removeAttribute("data-current");active=index;
    const row=menu.children[active];
    if(!row){field.removeAttribute("aria-activedescendant");return;}
    row.setAttribute("data-current","");field.setAttribute("aria-activedescendant",row.id);
    row.scrollIntoView({block:"nearest",inline:"nearest"});
  }
  function pick(key:string){
    close();field.focus({preventScroll:true});change(key);
    // A committed edit replaces the DOM face. Reopen only when focus is still
    // inside this picker, never over a validation or confirmation dialog.
    if(multiple)requestAnimationFrame(()=>{
      const next=root.querySelector<HTMLInputElement>(".mc-picker input");
      if(next&&root.contains(document.activeElement)&&!next.disabled&&!next.readOnly)next.click();
    });
  }
  function show(query=""){
    if(blocked||field.disabled||field.readOnly)return;
    const needle=query.trim().toLowerCase(),content=document.createDocumentFragment();
    // Cache the localized options only for this open menu. Filtering reuses
    // the existing nodes and never writes the search query to the document.
    if(!tokens.size)for(const key of options)tokens.set(key,(label(key)+"\n"+key).toLowerCase());
    visible=options.filter(key=>tokens.get(key)!.includes(needle));
    menu.children[active]?.removeAttribute("data-current");active=-1;
    for(const [i,key] of visible.entries()){
      let row=rows.get(key);
      if(!row){
        row=el("div",label(key));
        row.setAttribute("role","option");row.setAttribute("aria-selected",String(selected.has(key)));
        row.onclick=()=>pick(key);rows.set(key,row);
      }
      row.id=menuId+"-"+i;content.append(row);
    }
    if(!visible.length){
      const empty=el("span",tr("没有匹配的选项"),"mc-choice-empty");
      empty.setAttribute("role","status");content.append(empty);
    }
    menu.replaceChildren(content);placement="";
    if(!open){
      open=true;showPopup(menu);
      window.addEventListener("pointerdown",outside,true);
      window.addEventListener("blur",close);
      field.setAttribute("aria-expanded","true");position();
    }
    highlight(visible.length?Math.max(0,visible.indexOf(value)):-1);
  }
  field.onclick=()=>{if(!open){field.focus({preventScroll:true});field.select();show();}};
  field.oninput=()=>show(field.value);
  field.onblur=close;
  field.onkeydown=event=>{
    if(blocked||field.readOnly||event.isComposing||event.keyCode===229)return;
    const key=event.key;
    if(key==="Backspace"&&multiple&&!field.value&&value){
      event.preventDefault();event.stopPropagation();pick(value.split("、").at(-1)!);return;
    }
    if(!["ArrowDown","ArrowUp","Enter"].includes(key)&&!(open&&["Escape","Home","End"].includes(key)))return;
    event.preventDefault();event.stopPropagation();
    if(key==="Escape"){close();return;}
    if(!open){show();return;}
    const n=visible.length;if(!n)return;
    if(key==="Enter"){if(active>=0)pick(visible[active]);return;}
    highlight(key==="Home"?0:key==="End"?n-1:(active+(key==="ArrowDown"?1:n-1))%n);
  };
  menu.onpointerdown=event=>event.stopPropagation();
  menu.onmousedown=event=>event.preventDefault();
  frame.append(field);
  if(multiple&&value){
    const tags=el("div","","mc-picker-tags");
    for(const key of selected){
      const remove=named(btn("",()=>{close();field.focus({preventScroll:true});change(key);}),tr("移除")+label(key));
      remove.append(el("span",label(key)),el("span","×"));
      remove.disabled=!!(c.settings?.required&&selected.size===1);tags.append(remove);
    }
    frame.append(tags);
  }else if(!multiple&&value&&clearable){
    const clear=named(btn("×",()=>pick(""),"mc-picker-clear"),tr("清空选择"));
    clear.onmousedown=event=>event.preventDefault();frame.append(clear);
  }
  const expand=named(btn("",()=>{
    if(open)close();else field.click();
  },"mc-expand"),tr("展开选项"));
  expand.tabIndex=-1;expand.onmousedown=event=>event.preventDefault();
  frame.append(expand);box.append(frame,menu);
}

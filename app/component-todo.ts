import {formatTodos,moveTodo,parseTodos,todosFit} from "../features/todo.ts";
import type {FaceContext} from "./component-face.ts";
import {panelGlyph} from "./component-glyphs.ts";
import {tr} from "./i18n.ts";
import {btn,el,input} from "./interaction-ui.ts";
import {bindTodoDrag} from "./todo-drag.ts";

// Keep the view when panning off screen. Reopening a board always shows all rows.
const filters=new WeakMap<FaceContext["host"]["editor"],{generation:symbol;ids:Set<string>}>();
const moves=new WeakMap<HTMLElement,{value:string;index:number}>();

export function drawTodo(ctx:FaceContext){
  const {root,box,title,caption,blocked,named,value,c,submit,host,item}=ctx;
  const {editor}=host;
  if(filters.get(editor)?.generation!==editor.generation)
    filters.set(editor,{generation:editor.generation,ids:new Set()});
  const filtered=filters.get(editor)!.ids;
  const previous=root.querySelector<HTMLElement>(".mc-todo-list");
  let openOnly=!blocked&&!title.hidden&&filtered.has(item.id);
  const items=parseTodos(value),completed=items.filter(item=>item.done).length;
  const header=el("div","","mc-todo-head"),count=el("span",completed+" / "+items.length,"mc-todo-count");
  count.setAttribute("role","status");
  count.setAttribute("aria-label",tr("已完成 ")+count.textContent);
  count.classList.toggle("complete",!!items.length&&completed===items.length);
  header.hidden=title.hidden;
  const filter=btn("",()=>{
    openOnly=!openOnly;
    if(openOnly)filtered.add(item.id);else filtered.delete(item.id);
    refreshFilter();
    list.scrollTop=0;
  },"mc-todo-filter");
  filter.append(count,panelGlyph("filter"));
  filter.disabled=blocked||(!completed&&!openOnly);
  header.append(title,filter);
  const list=named(el("div","","mc-todo-list"),caption);
  list.setAttribute("role","list");
  const empty=el("div",tr("待办已全部完成"),"mc-todo-empty");
  empty.setAttribute("role","status");
  box.onwheel=event=>{
    if(event.ctrlKey||event.metaKey)return;
    const target=event.target;
    if(list.contains(target as Node)&&list.scrollHeight>list.clientHeight||
      target instanceof HTMLTextAreaElement&&target.scrollHeight>target.clientHeight)event.stopPropagation();
  };
  // Put the composer before the rows. Its focus index stays constant as
  // rows are inserted, including after an undo or a multi-line paste.
  const composer=el("div","","mc-todo-add");
  const draft=named(el("textarea"),tr("添加待办"));
  draft.placeholder=c.settings?.help||tr("添加待办");
  draft.rows=1;draft.enterKeyHint="done";
  const add=named(btn("",()=>{draft.focus({preventScroll:true});save();}),tr("添加待办"));
  add.append(panelGlyph("add"));
  composer.append(add,draft);
  composer.hidden=blocked;
  box.append(header,composer,list,empty);

  const rows:{line:HTMLElement;field:HTMLTextAreaElement;check:HTMLInputElement}[]=[];
  function refreshFilter(){
    filter.title=filter.disabled?"":openOnly?tr("显示已完成"):tr("隐藏已完成");
    named(filter,[count.getAttribute("aria-label"),filter.title].filter(Boolean).join(" · "));
    filter.setAttribute("aria-pressed",String(openOnly));
    empty.hidden=!openOnly||!completed||completed!==items.length;
    list.classList.toggle("mc-todo-sortable",!blocked&&items.length-(openOnly?completed:0)>1);
    rows.forEach(({line},i)=>{line.hidden=openOnly&&items[i].done;});
  }
  let submitting=false;
  function save(remove?:number,move?:{from:number;to:number}){
    if(blocked||submitting||!box.isConnected)return;
    const appended=parseTodos(draft.value);
    const next=rows.flatMap(({field,check},i)=>{
      if(i===remove)return [];
      const text=field.value.replace(/[\r\n]+/g," ").trim()||items[i].text;
      return [{text,done:check.checked}];
    });
    const ordered=move?moveTodo(next,move.from,move.to,openOnly):next;
    const serialized=formatTodos([...ordered,...appended]);
    if(serialized===formatTodos(items))return;
    if(!todosFit(serialized,c.settings?.limit)){
      const entry=rows.find(({field},i)=>field.value!==items[i].text)?.field??draft;
      entry.setCustomValidity(tr("清单过长，请缩短内容后再试"));
      entry.reportValidity();
      rows.forEach(({check},i)=>{check.checked=items[i].done;});
      return;
    }
    if(move){
      const active=rows.findIndex(row=>row.line.contains(document.activeElement));
      if(active>=0)moves.set(list,{value:serialized,index:ordered.indexOf(next[active])});
    }
    if(appended.length)list.dataset.appended="";
    // Confirmation dialogs and validation can synchronously blur the field.
    submitting=true;
    try{submit(serialized);}finally{submitting=false;}
  }
  function move(from:number,to:number){save(undefined,{from,to});}
  function bind(field:HTMLTextAreaElement,before:string,index?:number){
    field.oninput=()=>field.setCustomValidity("");
    field.onkeydown=event=>{
      if(blocked||event.isComposing||event.keyCode===229)return;
      if(index!==undefined&&event.altKey&&!event.ctrlKey&&!event.metaKey&&(event.key==="ArrowUp"||event.key==="ArrowDown")){
        const step=event.key==="ArrowUp"?-1:1;
        let to=index+step;
        while(rows[to]?.line.hidden)to+=step;
        if(rows[to])move(index,to);
      }else if(index!==undefined&&event.key==="Enter"&&(event.ctrlKey||event.metaKey)){
        if(!event.repeat){
          const {check}=rows[index];
          check.checked=!check.checked;save();
        }
      }else if(event.key==="Escape"){
        field.value=before;field.setCustomValidity("");host.canvas.focus({preventScroll:true});
      }else if(event.key==="Enter"){
        if(field===draft)save();
        else field.blur();
      }else return;
      event.preventDefault();event.stopPropagation();
    };
    field.onblur=()=>{
      if(!field.value.trim())field.value=before;
      if(field.value!==before)save();
    };
  }
  bind(draft,"");
  draft.onpaste=event=>{
    const text=event.clipboardData?.getData("text");
    if(blocked||!text||!/[\r\n]/.test(text))return;
    event.preventDefault();draft.setRangeText(text);save();
  };
  // Clicking a row action while typing commits the draft and the action in
  // one write. A blur first would rebuild the face before click can fire.
  box.onmousedown=event=>{
    if(event.button===0&&(event.target as Element).closest("button,label,input[type=checkbox]")&&
      box.querySelector("textarea:focus"))event.preventDefault();
  };
  for(const [i,item] of items.entries()){
    const line=el("div","","mc-todo-row"),hit=el("label");
    line.setAttribute("role","listitem");
    const check=named(input("","checkbox"),item.text);
    check.checked=item.done;
    check.onchange=()=>save();
    hit.append(check);
    const field=named(el("textarea"),tr("编辑待办 ")+(i+1));
    field.rows=1;field.value=item.text;field.enterKeyHint="done";
    bind(field,item.text,i);
    field.setAttribute("aria-keyshortcuts","Alt+ArrowUp Alt+ArrowDown Control+Enter Meta+Enter");
    const grip=el("span","","mc-todo-grip");
    grip.title=tr("拖动排序，或编辑时按 Alt + ↑ / ↓");
    grip.setAttribute("aria-hidden","true");
    const remove=named(btn("",()=>save(i)),tr("删除待办 ")+item.text);
    remove.title=tr("删除待办");remove.hidden=blocked;
    remove.append(panelGlyph("close"));
    rows.push({line,field,check});
    line.append(hit,field,grip,remove);list.append(line);
  }
  refreshFilter();
  if(!blocked)bindTodoDrag(list,item.rotation,move);
  if(previous){
    const offset=previous.hasAttribute("data-appended")?undefined:previous.scrollTop;
    const request=moves.get(previous);
    const active=document.activeElement;
    const oldRow=active?.closest(".mc-todo-row");
    if(oldRow&&previous.contains(oldRow)){
      const moved=request?.value===value;
      const index=moved?request.index:Array.from(previous.children).indexOf(oldRow);
      const row=rows[index];
      if(moved||!row||row.line.hidden){
        const target=row&&!row.line.hidden?row:rows.find((r,i)=>i>=index&&!r.line.hidden);
        ctx.focusTarget=!target?draft:active instanceof HTMLInputElement?target.check:target.field;
      }
    }
    // The new list has no layout until drawFace attaches it.
    queueMicrotask(()=>{
      if(!list.isConnected)return;
      const last=offset===undefined?rows.findLast(row=>!row.line.hidden):undefined;
      list.scrollTop=offset??last?.line.offsetTop??0;
      const target=ctx.focusTarget?.closest<HTMLElement>(".mc-todo-row");
      if(target){
        const y=target.offsetTop,bottom=y+target.offsetHeight;
        if(y<list.scrollTop||target.offsetHeight>list.clientHeight)list.scrollTop=y;
        else if(bottom>list.scrollTop+list.clientHeight)list.scrollTop=bottom-list.clientHeight;
      }
    });
  }
}

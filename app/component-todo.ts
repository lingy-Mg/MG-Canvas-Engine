import {formatTodos,moveTodo,parseTodos,todosFit} from "../features/todo.ts";
import type {FaceContext} from "./component-face.ts";
import {panelGlyph} from "./component-glyphs.ts";
import {tr} from "./i18n.ts";
import {btn,el,input} from "./interaction-ui.ts";
import {bindTodoDrag} from "./todo-drag.ts";

// Keep the view when panning off screen. Reopening a board always shows all rows.
const filters=new WeakMap<FaceContext["host"]["editor"],{generation:symbol;ids:Set<string>}>();
type Focus={index:number;part:"add"|"text"|"check";caret?:"start"|"end"};
const requests=new WeakMap<HTMLElement,{value:string;focus:Focus}>();

// Scroll just this list, even when the whole board is rotated or zoomed.
function reveal(list:HTMLElement,field:HTMLElement,atEnd:boolean){
  const row=field.closest<HTMLElement>(".mc-todo-row,.mc-todo-add");
  if(!row||row.parentElement!==list)return;
  const y=row.offsetTop,bottom=y+row.offsetHeight;
  if(row.offsetHeight>list.clientHeight)list.scrollTop=atEnd?bottom-list.clientHeight:y;
  else if(y<list.scrollTop)list.scrollTop=y;
  else if(bottom>list.scrollTop+list.clientHeight)list.scrollTop=bottom-list.clientHeight;
}

export type TodoContext=Omit<FaceContext,"item"|"c"|"bindInput">&{
  item:Pick<FaceContext["item"],"id"|"rotation">;
  c:Pick<FaceContext["c"],"settings">;
};
export function drawTodo(ctx:TodoContext){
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
  // A single composer can also sit between two rows. An empty line is
  // transient: it never changes the project, count or undo stack.
  const composer=el("div","","mc-todo-add");
  let insertion=items.length;
  const draft=named(el("textarea"),tr("添加待办"));
  draft.placeholder=c.settings?.help||tr("添加待办");
  draft.rows=1;draft.enterKeyHint="next";
  const add=named(btn("",()=>{draft.focus({preventScroll:true});save({continueAdding:true});}),tr("添加待办"));
  add.append(panelGlyph("add"));
  composer.append(add,draft);
  composer.hidden=blocked;
  const space=el("label","","mc-todo-space");
  draft.id="mc-todo-add-"+item.id;
  space.htmlFor=draft.id;space.hidden=blocked;
  box.append(header,composer,list,empty,space);

  const rows:{line:HTMLElement;field:HTMLTextAreaElement;check:HTMLInputElement}[]=[];
  function placeComposer(index:number){
    insertion=Math.min(index,items.length);
    const before=rows[insertion]?.line??list;
    if(composer.nextElementSibling!==before)before.before(composer);
  }
  function adjacent(index:number,step:number){
    let next=index+step;
    while(rows[next]?.line.hidden)next+=step;
    return next;
  }
  function target({index,part}:Focus){
    if(part==="add"){placeComposer(index);return draft;}
    const row=rows[index];
    return !row||row.line.hidden?draft:part==="check"?row.check:row.field;
  }
  function finishFocus(field:HTMLElement,caret?:Focus["caret"]){
    if(caret&&field instanceof HTMLTextAreaElement){
      const pos=caret==="end"?field.value.length:0;
      field.setSelectionRange(pos,pos);
    }
    reveal(list,field,caret==="end");
  }
  function refreshFilter(){
    filter.title=filter.disabled?"":openOnly?tr("显示已完成"):tr("隐藏已完成");
    named(filter,[count.getAttribute("aria-label"),filter.title].filter(Boolean).join(" · "));
    filter.setAttribute("aria-pressed",String(openOnly));
    empty.hidden=!openOnly||!completed||completed!==items.length;
    list.classList.toggle("mc-todo-sortable",!blocked&&items.length-(openOnly?completed:0)>1);
    rows.forEach(({line},i)=>{line.hidden=openOnly&&items[i].done;});
  }
  let submitting=false;
  function save({remove,move,focus,continueAdding}:{
    remove?:number;move?:{from:number;to:number};focus?:Focus;continueAdding?:boolean
  }={}){
    if(blocked||submitting||!box.isConnected)return;
    const appended=parseTodos(draft.value);
    const next=rows.flatMap(({field,check},i)=>{
      if(i===remove)return [];
      const text=field.value.replace(/[\r\n]+/g," ").trim()||items[i].text;
      return [{text,done:check.checked}];
    });
    const ordered=move?moveTodo(next,move.from,move.to,openOnly):next;
    const at=remove!==undefined&&remove<insertion?insertion-1:insertion;
    const updated=appended.length?ordered.slice(0,at).concat(appended,ordered.slice(at)):ordered;
    const serialized=formatTodos(updated);
    if(serialized===formatTodos(items)){
      if(focus){
        const field=target(focus);
        field.focus({preventScroll:true});
        finishFocus(field,focus.caret);
      }
      return;
    }
    if(!todosFit(serialized,c.settings?.limit)){
      const entry=rows.find(({field},i)=>field.value!==items[i].text)?.field??draft;
      entry.setCustomValidity(tr("清单过长，请缩短内容后再试"));
      entry.reportValidity();
      rows.forEach(({check},i)=>{check.checked=items[i].done;});
      return;
    }
    if(continueAdding&&appended.length){
      focus={part:"add",index:at+appended.length};
    }else if(appended.length&&focus&&focus.index>=at){
      // A click or down arrow may already target a row below the draft.
      focus={...focus,index:focus.index+appended.length};
    }else if(move||remove!==undefined){
      const active=rows.findIndex(row=>row.line.contains(document.activeElement));
      if(active>=0&&active!==remove){
        const source=remove!==undefined&&active>remove?active-1:active;
        focus={part:document.activeElement instanceof HTMLInputElement?"check":"text",index:updated.indexOf(next[source])};
      }
    }
    if(focus)requests.set(list,{value:serialized,focus});
    if(appended.length&&insertion===items.length)list.dataset.appended="";
    // Confirmation dialogs and validation can synchronously blur the field.
    submitting=true;
    try{submit(serialized);}finally{submitting=false;}
  }
  function move(from:number,to:number){save({move:{from,to}});}
  function removeEmptyRow(index:number){
    const before=adjacent(index,-1),after=adjacent(index,1);
    save({remove:index,focus:before>=0?{part:"text",index:before,caret:"end"}:
      after<items.length?{part:"text",index:after-1,caret:"start"}:{part:"add",index:0}});
  }
  function bind(field:HTMLTextAreaElement,before:string,index?:number){
    function enter(){
      if(index===undefined)save({continueAdding:true});
      else save({focus:{part:"add",index:index+1}});
    }
    field.oninput=()=>field.setCustomValidity("");
    // Some soft keyboards send a line break without a usable Enter keydown.
    field.onbeforeinput=event=>{
      if(!blocked&&!event.isComposing&&event.cancelable&&event.inputType==="insertLineBreak"){
        event.preventDefault();enter();
      }
    };
    function arrow(event:KeyboardEvent,step:1|-1,plain:boolean){
      if(index!==undefined&&event.altKey&&!event.ctrlKey&&!event.metaKey){
        const to=adjacent(index,step);
        if(rows[to])move(index,to);
      }else if(plain&&field.selectionStart===field.selectionEnd&&
        (field.clientHeight<=34||field.selectionStart===(step<0?0:field.value.length))){
        const to=adjacent(index??(step<0?insertion:insertion-1),step);
        if(rows[to])save({focus:{part:"text",index:to,caret:step<0?"end":"start"}});
        else if(index!==undefined&&step>0)save({focus:{part:"add",index:items.length}});
        else return false;
      }else return false;
      return true;
    }
    field.onkeydown=event=>{
      if(blocked||event.isComposing||event.keyCode===229)return;
      const plain=!event.shiftKey&&!event.ctrlKey&&!event.metaKey&&!event.altKey;
      const step=event.key==="ArrowUp"?-1:event.key==="ArrowDown"?1:0;
      if(step){
        if(!arrow(event,step,plain))return;
      }else if(plain&&event.key==="Backspace"&&!field.value){
        if(!event.repeat){
          if(index!==undefined)removeEmptyRow(index);
          else{
            const to=adjacent(insertion,-1);
            if(rows[to])save({focus:{part:"text",index:to,caret:"end"}});
          }
        }
      }else if(index!==undefined&&event.key==="Enter"&&(event.ctrlKey||event.metaKey)){
        if(!event.repeat){
          const {check}=rows[index];
          check.checked=!check.checked;save();
        }
      }else if(event.key==="Escape"){
        field.value=before;field.setCustomValidity("");
        const to=adjacent(insertion,-1);
        if(field===draft&&insertion<items.length&&rows[to])save({focus:{part:"text",index:to,caret:"end"}});
        else host.canvas.focus({preventScroll:true});
      }else if(event.key==="Enter")enter();
      else return;
      event.preventDefault();event.stopPropagation();
    };
    field.onblur=event=>{
      if(submitting||!box.isConnected)return;
      if(!field.value.trim())field.value=before;
      if(field.value!==before){
        const next=event.relatedTarget;
        const at=field===draft?rows.findIndex(r=>r.field===next||r.check===next):-1;
        save({focus:at<0?undefined:{index:at,part:next instanceof HTMLInputElement?"check":"text"}});
      }else if(field===draft&&insertion<items.length)placeComposer(items.length);
    };
  }
  bind(draft,"");
  draft.onpaste=event=>{
    const text=event.clipboardData?.getData("text");
    if(blocked||!text||!/[\r\n]/.test(text))return;
    event.preventDefault();draft.setRangeText(text);save({continueAdding:true});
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
    field.rows=1;field.value=item.text;field.enterKeyHint="next";
    bind(field,item.text,i);
    field.setAttribute("aria-keyshortcuts","Alt+ArrowUp Alt+ArrowDown Control+Enter Meta+Enter");
    const grip=el("span","","mc-todo-grip");
    grip.title=tr("拖动排序，或编辑时按 Alt + ↑ / ↓");
    grip.setAttribute("aria-hidden","true");
    const remove=named(btn("",()=>save({remove:i})),tr("删除待办 ")+item.text);
    remove.title=tr("删除待办");remove.hidden=blocked;
    remove.append(panelGlyph("close"));
    rows.push({line,field,check});
    line.append(hit,field,grip,remove);list.append(line);
  }
  refreshFilter();
  if(!blocked)bindTodoDrag(list,item.rotation,move);
  if(previous){
    const offset=previous.hasAttribute("data-appended")?undefined:previous.scrollTop;
    const request=requests.get(previous);
    const focus=request?.value===value?request.focus:undefined;
    const active=document.activeElement;
    const oldRow=active?.closest(".mc-todo-row");
    if(focus&&root.contains(active))ctx.focusTarget=target(focus);
    else if(oldRow&&previous.contains(oldRow)){
      const index=Array.from(previous.querySelectorAll(".mc-todo-row")).indexOf(oldRow);
      const row=rows.find((r,i)=>i>=index&&!r.line.hidden);
      if(active instanceof HTMLButtonElement)ctx.focusTarget=row?.check??add;
      else if(row!==rows[index]||!row||previous.querySelector(".mc-todo-add"))
        ctx.focusTarget=!row?draft:active instanceof HTMLInputElement?row.check:row.field;
    }else if(active?.closest(".mc-todo-add")&&previous.contains(active)){
      ctx.focusTarget=draft;
    }
    // The new list has no layout until drawFace attaches it.
    queueMicrotask(()=>{
      if(!list.isConnected)return;
      const last=offset===undefined?rows.findLast(row=>!row.line.hidden):undefined;
      list.scrollTop=offset??last?.line.offsetTop??0;
      if(ctx.focusTarget)finishFocus(ctx.focusTarget,focus?.caret);
    });
  }
}

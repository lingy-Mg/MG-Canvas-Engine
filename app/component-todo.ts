import {formatTodos,parseTodos} from "../features/todo.ts";
import type {FaceContext} from "./component-face.ts";
import {panelGlyph} from "./component-glyphs.ts";
import {tr} from "./i18n.ts";
import {btn,el,input} from "./interaction-ui.ts";

export function drawTodo({root,box,title,caption,blocked,named,value,c,submit,host}:FaceContext){
  const items=parseTodos(value),completed=items.filter(item=>item.done).length;
  const header=el("div","","mc-todo-head"),count=el("span",completed+" / "+items.length,"mc-todo-count");
  count.setAttribute("role","status");
  count.setAttribute("aria-label",tr("已完成 ")+count.textContent);
  count.classList.toggle("complete",!!items.length&&completed===items.length);
  header.hidden=title.hidden;
  header.append(title,count);
  const list=named(el("div","","mc-todo-list"),caption);
  list.setAttribute("role","list");
  box.onwheel=event=>{
    if(event.ctrlKey||event.metaKey)return;
    const target=event.target;
    if(list.contains(target as Node)&&list.scrollHeight>list.clientHeight||
      target instanceof HTMLTextAreaElement&&target.scrollHeight>target.clientHeight)event.stopPropagation();
  };
  // Put the composer first in tab order. Its focus index stays constant as
  // rows are inserted, including after an undo or a multi-line paste.
  const composer=el("div","","mc-todo-add");
  const draft=named(el("textarea"),tr("添加待办"));
  draft.placeholder=c.settings?.help||tr("添加待办");
  draft.rows=1;draft.enterKeyHint="done";
  const add=named(btn("",()=>{draft.focus({preventScroll:true});save();}),tr("添加待办"));
  add.append(panelGlyph("add"));
  composer.append(add,draft);
  composer.hidden=blocked;
  box.append(header,composer,list);

  const rows:{field:HTMLTextAreaElement;check:HTMLInputElement}[]=[];
  let submitting=false;
  function save(remove?:number){
    if(blocked||submitting||!box.isConnected)return;
    const appended=parseTodos(draft.value);
    const next=rows.flatMap(({field,check},i)=>{
      if(i===remove)return [];
      const text=field.value.replace(/[\r\n]+/g," ").trim()||items[i].text;
      return [{text,done:check.checked}];
    });
    const serialized=formatTodos([...next,...appended]);
    if(serialized===formatTodos(items))return;
    const limit=c.settings?.limit;
    if(serialized.length>12000||limit&&Array.from(serialized).length>limit){
      const entry=rows.find(({field},i)=>field.value!==items[i].text)?.field??draft;
      entry.setCustomValidity(tr("清单过长，请缩短内容后再试"));
      entry.reportValidity();
      rows.forEach(({check},i)=>{check.checked=items[i].done;});
      return;
    }
    if(appended.length)list.dataset.appended="";
    // Confirmation dialogs and validation can synchronously blur the field.
    submitting=true;
    try{submit(serialized);}finally{submitting=false;}
  }
  function bind(field:HTMLTextAreaElement,before:string){
    field.oninput=()=>field.setCustomValidity("");
    field.onkeydown=event=>{
      if(blocked||event.isComposing||event.keyCode===229)return;
      if(event.key==="Escape"){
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
    bind(field,item.text);
    const remove=named(btn("",()=>save(i)),tr("删除待办 ")+item.text);
    remove.title=tr("删除待办");remove.hidden=blocked;
    remove.append(panelGlyph("close"));
    rows.push({field,check});
    line.append(hit,field,remove);list.append(line);
  }
  const previous=root.querySelector<HTMLElement>(".mc-todo-list");
  if(previous){
    const offset=previous.hasAttribute("data-appended")?undefined:previous.scrollTop;
    // The new list has no layout until drawFace attaches it.
    queueMicrotask(()=>{list.scrollTop=offset??list.scrollHeight;});
  }
}

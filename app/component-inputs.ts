import {localized,tr} from "./i18n.ts";
import type {FaceContext} from "./component-face.ts";
import {btn,el,input} from "./interaction-ui.ts";
import {isTodo} from "../features/todo.ts";
import {drawTodo} from "./component-todo.ts";

const nativeFields:Record<string,string>=localized(()=>({
  search:tr("搜索"),email:"name@example.com",url:"https://example.com",tel:tr("电话号码"),
  time:tr("时间"),datetime:tr("日期和时间"),month:tr("月份"),week:tr("周")
}));

/** Keep the real browser editor and its keyboard, validity and picker behavior. */
export function drawInputs(ctx:FaceContext):boolean{
  const {box,title,c,named,value,bindInput}=ctx,variant=c.settings?.variant;
  if(!variant)return false;
  if(isTodo(c)){drawTodo(ctx);return true;}
  if(c.kind==="textarea"&&(variant==="count"||variant==="code")){
    const area=named(el("textarea"));
    area.value=value;area.placeholder=c.settings?.help||(variant==="code"?tr("输入代码"):tr("请输入"));
    if(variant==="code"){
      // Let the code style use its monospace fallback unless the author chose a font.
      if(!ctx.item.fontFamily||ctx.item.fontFamily==="system")area.style.setProperty("--component-font","initial");
      area.wrap="off";area.spellcheck=false;area.autocapitalize="off";
      area.setAttribute("autocorrect","off");
      box.append(title,area);
    }else{
      const wrap=el("div","","mc-counted"),counter=el("small"),limit=c.settings?.limit;
      const refresh=()=>{
        // Match validateValue's code point count, including supplementary characters.
        const n=Array.from(area.value).length;
        counter.textContent=limit?n+" / "+limit:n+tr(" 字");
        area.setCustomValidity(limit&&n>limit?tr("最多输入 ")+limit+tr(" 字"):"");
      };
      area.addEventListener("input",refresh);refresh();
      wrap.append(area,counter);box.append(title,wrap);
    }
    bindInput(area);
  }else if(c.kind!=="text")return false;
  else if(variant==="color")colorInput(ctx);
  else if(variant==="otp")digitInput(ctx);
  else if(variant==="tags")tagInput(ctx);
  else if(Object.hasOwn(nativeFields,variant)){
    const field=named(input(value,variant==="datetime"?"datetime-local":variant,c.settings?.help||nativeFields[variant]));
    field.spellcheck=false;field.autocapitalize="off";
    if(variant==="search"){
      const frame=el("div","","mc-search"),clear=btn("×",()=>{
        field.value="";field.focus({preventScroll:true});
        refresh();
        if(value)ctx.submit("");
      },"mc-clear");
      const refresh=()=>{clear.hidden=ctx.blocked||!field.value;};
      named(clear,tr("清空")+ctx.caption);
      clear.onmousedown=event=>event.preventDefault();
      field.enterKeyHint="search";
      field.addEventListener("input",refresh);
      refresh();frame.append(field,clear);box.append(title,frame);
    }else box.append(title,field);
    bindInput(field);
  }else return false;
  if(c.settings?.unit)box.append(el("span",c.settings.unit));
  return true;
}

function colorInput({box,title,c,caption,named,value,bindInput,submit}:FaceContext){
  const normalize=(s:string)=>{
    const code=s.trim().replace(/^#/,"");
    if(!/^(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(code))return "";
    return "#"+(code.length===3?code.replace(/./g,"$&$&"):code).toUpperCase();
  };
  const swatch=named(input(normalize(value)||"#ff6000","color"),tr("选择")+caption);
  const hex=named(input(value,"text",c.settings?.help||"#RRGGBB"));
  hex.spellcheck=false;hex.pattern="#[0-9A-Fa-f]{6}";
  hex.title=tr("输入十六进制颜色，例如 #FF6000");
  swatch.oninput=()=>{hex.value=swatch.value.toUpperCase();};
  swatch.onchange=()=>submit(swatch.value.toUpperCase());
  hex.addEventListener("input",()=>{
    const candidate=normalize(hex.value);
    if(candidate)swatch.value=candidate;
  });
  // Accept pasted shorthand before the shared change/Enter validity check.
  const expand=()=>{
    const next=normalize(hex.value);
    if(next)hex.value=next;
  };
  hex.addEventListener("change",expand);
  hex.addEventListener("keydown",event=>{
    if(event.isComposing||event.keyCode===229)return;
    if(event.key==="Enter")expand();
    if(event.key==="Escape")swatch.value=normalize(value)||"#ff6000";
  });
  bindInput(hex);box.append(title,swatch,hex);
}

/** A visible demonstration code only. Do not request automatic code retrieval. */
function digitInput({box,title,c,caption,named,value,blocked,submit,host}:FaceContext){
  const limit=c.settings?.limit??6,count=limit>=4&&limit<=8?limit:6;
  const group=el("div","","mc-digits");
  group.setAttribute("role","group");group.setAttribute("aria-label",caption);
  group.title=tr("仅供演示，请勿输入真实验证码");
  const digits=(s:string)=>s.normalize("NFKC").replace(/\D/g,"").slice(0,count);
  const saved=digits(value);
  const fields=Array.from({length:count},(_,i)=>{
    const field=named(input(saved[i]??""),caption+tr(" 第 {n} 位").replace("{n}",String(i+1)));
    field.inputMode="numeric";field.size=1;field.tabIndex=i? -1:0;
    field.setAttribute("aria-description",group.title);
    return field;
  });
  const move=(index:number)=>{
    const field=fields[Math.max(0,Math.min(count-1,index))];
    field.focus({preventScroll:true});field.select();
  };
  function update(){
    const next=fields.map(entry=>entry.value).join("");
    if(next.length===count||!next){
      group.removeAttribute("aria-invalid");
      if(next!==value)submit(next);
    }
  }
  function insert(index:number,s:string){
    const text=digits(s);
    if(!text){fields[index].value="";update();return;}
    const start=text.length===count?0:index;
    for(let j=0;j<text.length&&start+j<count;j++)fields[start+j].value=text[j];
    move(start+text.length);update();
  }
  fields.forEach((field,i)=>{
    field.onfocus=()=>{
      for(const peer of fields)peer.tabIndex=peer===field?0:-1;
      field.select();
    };
    if(blocked)return;
    field.addEventListener("beforeinput",event=>{
      // A click can collapse the selection in a filled slot. Replace only
      // that slot even when the caret is now after its digit.
      if(event.inputType!=="insertText"||event.isComposing||!event.data||!event.cancelable)return;
      event.preventDefault();
      if(digits(event.data))insert(i,event.data);
    });
    field.oninput=event=>{if(!(event as InputEvent).isComposing)insert(i,field.value);};
    field.onpaste=event=>{
      const text=event.clipboardData?.getData("text");
      if(text){event.preventDefault();insert(i,text);}
    };
    field.onkeydown=event=>{
      if(event.isComposing||event.keyCode===229||event.ctrlKey||event.metaKey||event.altKey)return;
      switch(event.key){
        case "ArrowLeft":move(i-1);break;
        case "ArrowRight":move(i+1);break;
        case "Home":move(0);break;
        case "End":move(count-1);break;
        case "Backspace":case "Delete":{
          const target=event.key==="Backspace"&&!field.value&&i?i-1:i;
          fields[target].value="";move(target);update();break;
        }
        case "Escape":
          fields.forEach((f,j)=>{f.value=saved[j]??"";});
          host.canvas.focus({preventScroll:true});break;
        case "Enter":host.canvas.focus({preventScroll:true});break;
        default:return;
      }
      event.preventDefault();event.stopPropagation();
    };
  });
  group.addEventListener("focusout",event=>{
    if(group.contains(event.relatedTarget as Node|null))return;
    const filled=fields.filter(field=>field.value).length;
    if(filled&&filled!==count)group.setAttribute("aria-invalid","true");
    else group.removeAttribute("aria-invalid");
  });
  group.append(...fields);box.append(title,group);
}

function tagInput({box,title,c,caption,named,value,blocked,submit,bindInput,host}:FaceContext){
  const split=(s:string)=>s.split(/[,，、\r\n]+/).map(text=>text.trim()).filter(Boolean);
  const tags=split(value);
  // Bound DOM cost for bulk data. Keep the entire list editable as plain text.
  if(tags.length>128||blocked){
    const field=named(input(value,"text",c.settings?.help||tr("用顿号分隔标签")));
    bindInput(field);box.append(title,field);return;
  }
  const frame=el("div","","mc-tags"),draft=named(input("","text",c.settings?.help||tr("添加标签")));
  draft.enterKeyHint="done";
  draft.title=tr("输入后按回车添加，空白时按退格删除末项");
  function save(list:string[]){
    const next=[...new Set(list)].join("、");
    draft.value="";
    if(next!==value)submit(next);
  }
  function add(){
    if(draft.value)save([...tags,...split(draft.value)]);
  }
  // Keep the draft at a stable focus index when chips are inserted or removed.
  frame.append(draft);
  const removers:HTMLButtonElement[]=[];
  tags.forEach((tag,i)=>{
    const chip=el("span","","mc-chip"),text=el("span",tag);
    const remove=named(btn("×",()=>{
      draft.focus({preventScroll:true});
      save([...tags.filter((_,j)=>i!==j),...split(draft.value)]);
    }),tr("移除")+caption+tr("中的 ")+tag);
    // One tab stop for the whole field. Traverse chips with the arrow keys.
    removers.push(remove);remove.tabIndex=-1;
    remove.onmousedown=event=>event.preventDefault();
    remove.onkeydown=event=>{
      if(event.isComposing||event.keyCode===229)return;
      if(event.key==="ArrowLeft")removers[i-1]?.focus();
      else if(event.key==="ArrowRight")(removers[i+1]??draft).focus();
      else if(event.key==="Escape")draft.focus();
      else if(event.key==="Delete"||event.key==="Backspace")remove.click();
      else return;
      event.preventDefault();event.stopPropagation();
    };
    text.title=tag;chip.append(text,remove);frame.append(chip);
  });
  draft.onkeydown=event=>{
    if(event.isComposing||event.keyCode===229)return;
    if(event.key==="Enter"||[",","，","、"].includes(event.key))add();
    else if(event.key==="ArrowLeft"&&!draft.value&&tags.length)removers.at(-1)?.focus();
    else if(event.key==="Backspace"&&!draft.value&&tags.length)save(tags.slice(0,-1));
    else if(event.key==="Escape"){draft.value="";host.canvas.focus({preventScroll:true});}
    else return;
    event.preventDefault();event.stopPropagation();
  };
  draft.oninput=event=>{if(!(event as InputEvent).isComposing&&/[,，、]$/.test(draft.value))add();};
  draft.onpaste=event=>{
    const text=event.clipboardData?.getData("text");
    if(!text||!/[，,、\r\n]/.test(text))return;
    event.preventDefault();
    draft.setRangeText(text.replace(/[\r\n]+/g,"、"));add();
  };
  frame.addEventListener("focusout",event=>{if(frame.isConnected&&!frame.contains(event.relatedTarget as Node|null))add();});
  box.append(title,frame);
}

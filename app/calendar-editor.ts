import type {BoardDocument} from "../core/document.ts";
import {MAX_DAY_TEXT,MAX_HOLIDAY_NAME,type CalendarObject,validMonth,validHolidayName} from "../core/calendar.ts";
import {calendarDate,calendarDay,offsetCalendarDate,MIN_CALENDAR_DATE,MAX_CALENDAR_DATE} from "../core/calendar-date.ts";
import {calendarMonth,editDay,localDay} from "../features/calendar.ts";
import type {EditorSession} from "../session/editor.ts";
import {liveColor} from "./property-color.ts";
import {propertySection} from "./property-choices.ts";
import {liveProperties} from "./property-draft.ts";
import {propertyWidget} from "./property-view.ts";
import {calendarHoliday,editHolidays} from "../features/calendar-holidays.ts";
import {calendarNote,markNote,noteColors,noteLines,searchCalendar,transferNote} from "../features/calendar-notes.ts";
import type {TextDraft} from "../platform/workspace-store.ts";

export function calendarProperties(editor:EditorSession,item:CalendarObject,enabled:()=>boolean){
  const form=document.createElement("form");form.className="transform";
  const live=liveProperties(editor,form,enabled),read=(d:BoardDocument)=>d.objects[item.id] as CalendarObject;
  const grid=propertySection(form,"日历设置");
  grid.classList.add("appearance-fields");
  const month=propertyWidget(grid,{kind:"input",type:"month",name:"calendar-month",caption:"显示年月",
    label:"显示年月",min:"0001-01",max:"9999-12"},form).querySelector("input")!;
  month.addEventListener("change",()=>{
    if(validMonth(month.value))live.write(month,"切换月份",d=>calendarMonth(read(d),month.value),false);
    else month.value=read(editor.doc).month;
  });
  const start=propertyWidget(grid,{kind:"select",caption:"每周开始于",name:"calendar-week-start",
    values:[["1","周一"],["0","周日"]]},form).querySelector("select")!;
  start.addEventListener("change",()=>live.write(start,"修改每周起始日",d=>({...read(d),weekStart:start.value==="0"?0:1}),false));
  const weekends=propertyWidget(grid,{kind:"switch",caption:"周末底色",name:"calendar-weekends"},form).querySelector("input")!;
  weekends.addEventListener("change",()=>live.write(weekends,"设置周末底色",d=>({...read(d),weekends:weekends.checked}),false));
  live.watch(()=>{
    const current=read(editor.doc);
    month.value=current.month;start.value=String(current.weekStart);weekends.checked=current.weekends;
  });
  live.number(grid,"calendar-lines","常规显示条数",d=>read(d).lines,
    (d,n)=>Number.isInteger(n)?{...read(d),lines:n}:undefined,1,6,true);
  const colors=propertySection(form,"日历颜色");
  colors.classList.add("appearance-fields");
  for(const [key,label] of [["accent","日程强调色"],["background","背景色"],["color","文字颜色"]] as const){
    liveColor(live,()=>editor.doc,colors,"calendar-"+key,label,d=>read(d)[key],
      (d,value)=>/^#[0-9a-f]{6}$/i.test(value)?{...read(d),[key]:value}:undefined,{placeholder:"自动"});
  }
  const reset=propertyWidget(colors,{kind:"action",label:"恢复默认颜色",run:()=>live.write(reset,"恢复日历颜色",d=>{
    const {color,background,...current}=read(d);
    return {...current,accent:"#ff6000"};
  },false)},form);
  return live;
}

/** Keep the native multiline editor at screen scale. Only confirmed text enters history. */
export function calendarEditor(editor:EditorSession,panel:HTMLElement,canvas:HTMLCanvasElement,signal:AbortSignal,
  changed:()=>void,refresh:()=>void){
  const find=<T extends HTMLElement=HTMLElement>(selector:string)=>panel.querySelector<T>(selector)!;
  const input=find<HTMLTextAreaElement>("textarea"),heading=find("#calendar-edit-day"),hint=find("output");
  const holiday=find<HTMLInputElement>("#calendar-holiday"),resetHoliday=find<HTMLButtonElement>("[data-reset-holiday]");
  const prev=find<HTMLButtonElement>("[data-prev]"),next=find<HTMLButtonElement>("[data-next]");
  const jump=find(".day-jump"),date=find<HTMLInputElement>(".day-jump input");
  const list=find(".day-list"),transfer=find(".day-transfer"),target=find<HTMLInputElement>(".day-transfer input");
  const search=find(".day-search"),keyword=find<HTMLInputElement>(".day-search input"),results=find(".day-results");
  const modes=[...panel.querySelectorAll<HTMLButtonElement>("[data-mode]")];
  const selected=new Map<string,string>();
  type Mode="write"|"list"|"search"|"transfer";
  type Draft={id:string;day:string;before:string;beforeHoliday:string;generation:symbol;x:number;y:number};
  let draft:Draft|undefined,mode:Mode="write",moving=-1,composing=false;
  let accepted="",name="",start=0,end=0;
  function place(){
    if(!draft)return;
    const view=window.visualViewport,w=view?.width??innerWidth,h=view?.height??innerHeight;
    const left=view?.offsetLeft??0,top=view?.offsetTop??0;
    panel.style.maxHeight=Math.max(110,h-16)+"px";
    const x=draft.x+18+panel.offsetWidth<left+w?draft.x+18:draft.x-18-panel.offsetWidth;
    panel.style.left=Math.max(left+8,Math.min(left+w-panel.offsetWidth-8,x))+"px";
    panel.style.top=Math.max(top+8,Math.min(top+h-panel.offsetHeight-8,draft.y-36))+"px";
  }
  function message(text=""){
    hint.textContent=text;hint.hidden=!text;
    place();
  }
  function current(){
    if(!draft||draft.generation!==editor.generation)return;
    const item=editor.doc.objects[draft.id];
    if(item?.kind==="calendar"&&!editor.isLocked(item.id)&&!editor.isHidden(item.id))return item;
  }
  function recoverable():TextDraft|undefined{
    if(!draft||draft.before===accepted&&draft.beforeHoliday===name)return;
    const {id,day,before,beforeHoliday}=draft;
    return {target:{kind:"calendar",id,day,before,...(name!==beforeHoliday?{beforeHoliday,holiday:name}:{})},value:accepted,
      start:composing?start:input.selectionStart,end:composing?end:input.selectionEnd};
  }
  function counts(){
    const total=noteLines(accepted).length;
    find('[data-mode="list"]').textContent="清单"+(total?" · "+total:"");
    find(".day-footer span").textContent=mode==="write"?"每行一条 · "+accepted.length+"/"+MAX_DAY_TEXT:
      mode==="search"?"点击结果前往":"切换日期自动保存";
  }
  // Oversized replacements (including IME commits) are rejected as a whole. Never
  // truncate the suffix, even when the inserted run matches the existing text.
  function remember(){start=input.selectionStart;end=input.selectionEnd;}
  function accept(){
    if(!draft||composing)return;
    if(input.value.length>MAX_DAY_TEXT){
      input.value=accepted;input.setSelectionRange(start,end);
      message("本次输入超过 4000 字，已保留原文。请分到其他日期。");return;
    }
    if(input.value===accepted)return;
    accepted=input.value;remember();counts();message();changed();
  }
  input.addEventListener("beforeinput",()=>{if(!composing)remember();},{signal});
  input.addEventListener("compositionstart",()=>{remember();composing=true;},{signal});
  input.addEventListener("compositionend",()=>{composing=false;accept();},{signal});
  input.addEventListener("input",e=>{if(!(e as InputEvent).isComposing)accept();},{signal});
  function acceptHoliday(){
    if(!draft||composing)return;
    const next=holiday.value.trim();
    if(!validHolidayName(next)){
      holiday.value=name;message("节日名称限 "+MAX_HOLIDAY_NAME+" 字且须为单行，已保留原文。");return;
    }
    if(name===next)return;
    name=next;resetHoliday.disabled=name===calendarHoliday(draft.day);message();changed();
  }
  holiday.addEventListener("compositionstart",()=>{composing=true;},{signal});
  holiday.addEventListener("compositionend",()=>{composing=false;acceptHoliday();},{signal});
  holiday.addEventListener("input",e=>{if(!(e as InputEvent).isComposing)acceptHoliday();},{signal});
  resetHoliday.addEventListener("click",()=>{
    if(!draft)return;
    holiday.value=calendarHoliday(draft.day);acceptHoliday();holiday.focus();
  },{signal});

  function apply(to?:string,copy?:boolean){
    if(!draft)return;
    const {day,before,beforeHoliday,generation}=draft,currentItem=current();
    if(!currentItem||(currentItem.entries[day]??"")!==before||calendarHoliday(day,currentItem)!==beforeHoliday){
      message("日程已变化或不可编辑，请复制内容后取消。");return;
    }
    if(composing){message("请先完成输入法选字。");return;}
    if(to!==undefined&&calendarDay(to)===undefined){message("请选择有效日期。");return;}
    try{
      const item=name===beforeHoliday?currentItem:editHolidays(currentItem,{[day]:name});
      const value=copy!==undefined?transferNote(item,day,accepted,moving,to!,copy):
        calendarMonth(editDay(item,day,accepted),to?.slice(0,7)??item.month);
      const label=copy!==undefined?(copy?"复制日程":"移动日程"):accepted!==before?"修改 "+day+" 日程":
        name!==beforeHoliday?"修改 "+day+" 节日名称":"切换日历月份";
      if(value!==currentItem&&!editor.commitEdit({label,patches:[{op:"putObject",value}]},generation)){
        message("未能保存，请复制内容后取消。");return;
      }
      return value;
    }catch(error){message(error instanceof Error?error.message:"未能保存日程");}
  }
  function close(){
    draft=undefined;composing=false;panel.hidden=true;input.value=accepted=keyword.value=holiday.value=name="";
    list.replaceChildren();results.replaceChildren();find(".day-transfer strong").textContent="";
  }
  function finish(save=true,focus=false){
    if(!draft)return true;
    const dirty=!!recoverable();
    if(save&&(dirty||composing)&&!apply())return false;
    close();
    if(dirty)changed();
    refresh();
    if(focus)canvas.focus({preventScroll:true});
    return true;
  }
  function go(to?:string,copy?:boolean,line?:number){
    if(!draft||to===undefined)return;
    const {x,y,day}=draft,dirty=!!recoverable();
    const item=apply(to,copy);
    if(!item)return;
    const rawIndex=line===undefined?undefined:day===to?noteLines(accepted).findIndex(row=>row.index===line):line;
    show(item,to,x,y,copy===undefined?"write":"list");
    if(dirty)changed();
    if(rawIndex!==undefined){
      const lines=accepted.split("\n");
      const offset=lines.slice(0,rawIndex).reduce((n,row)=>n+row.length+1,0);
      input.setSelectionRange(offset,offset+(lines[rawIndex]?.length??0));
      input.scrollTop=Math.max(0,rawIndex*parseFloat(getComputedStyle(input).lineHeight)-30);
    }
    if(copy!==undefined)list.scrollTop=list.scrollHeight;
  }
  function toggleJump(visible:boolean){
    jump.hidden=!visible;heading.setAttribute("aria-expanded",String(visible));
    date.value=draft?.day??"";
    place();
  }
  function button(text:string,run:()=>void){
    const b=document.createElement("button");b.type="button";b.textContent=text;b.onclick=run;return b;
  }
  function renderList(){
    const rows=noteLines(accepted);
    list.replaceChildren();
    if(!rows.length)list.append(button("暂无安排，写一条日程",()=>switchMode("write")));
    for(const {line,index} of rows){
      const row=document.createElement("div"),label=document.createElement("label");
      const check=document.createElement("input"),text=document.createElement("span"),color=document.createElement("select");
      const note=calendarNote(line);
      check.type="checkbox";check.checked=note.done;text.textContent=note.text;
      label.append(check,text);
      color.setAttribute("aria-label","标记颜色 · "+note.text);
      for(const c of noteColors)color.add(new Option(c.mark+" "+c.name,c.mark));
      color.value=note.color.mark;
      const mark=()=>{
        try{
          input.value=markNote(accepted,index,{done:check.checked,mark:color.value});accept();
        }catch(error){
          const old=calendarNote(accepted.split("\n")[index].trim());
          check.checked=old.done;color.value=old.color.mark;
          message((error as Error).message);
        }
      };
      check.onchange=color.onchange=mark;
      const edit=button("改期",()=>{
        moving=index;find(".day-transfer strong").textContent=accepted.split("\n")[index];
        target.value=offsetCalendarDate(draft!.day,1)??offsetCalendarDate(draft!.day,-1)!;
        switchMode("transfer");
      });
      edit.title="移动或复制到其他日期";
      row.append(label,color,edit);list.append(row);
    }
  }
  function renderResults(){
    const item=current();
    results.replaceChildren();
    if(!item||!draft)return;
    const matches=searchCalendar(item,keyword.value,draft.day,accepted);
    let hit=matches.next();
    function more(){
      for(let i=0;i<40&&!hit.done;i++){
        const {date,line,index}=hit.value;
        const b=button(line,()=>go(date,undefined,index)),stamp=document.createElement("small");
        stamp.textContent=date;b.prepend(stamp);results.append(b);
        hit=matches.next();
      }
      if(!results.childElementCount)results.textContent="未找到日程";
      if(hit.done)return;
      const load=button("更多结果",()=>{load.remove();more();});
      results.append(load);
    }
    more();results.scrollTop=0;
  }
  function switchMode(value:Mode){
    mode=value;
    toggleJump(false);
    for(const b of modes)b.setAttribute("aria-pressed",String(b.dataset.mode===(mode==="transfer"?"list":mode)));
    list.hidden=mode!=="list";input.hidden=mode!=="write";
    find(".day-holiday").hidden=mode!=="write";
    search.hidden=mode!=="search";transfer.hidden=mode!=="transfer";
    if(mode==="list")renderList();
    if(mode==="search")renderResults();
    counts();message();panel.scrollTop=0;
    const field=mode==="write"?input:mode==="transfer"?target:mode==="search"?keyword:find('[data-mode="list"]');
    field.focus({preventScroll:true});
  }
  function show(item:CalendarObject,day:string,x:number,y:number,view:Mode,restore?:TextDraft){
    const before=item.entries[day]??"";
    const beforeHoliday=calendarHoliday(day,item);
    draft={id:item.id,day,before,beforeHoliday,generation:editor.generation,x,y};
    holiday.value=name=restore?.target.kind==="calendar"?restore.target.holiday??beforeHoliday:beforeHoliday;
    resetHoliday.disabled=name===calendarHoliday(day);
    selected.set(item.id,day);
    const weekday=calendarDate(calendarDay(day)!).getUTCDay();
    heading.textContent=Number(day.slice(0,4))+"年"+Number(day.slice(5,7))+"月"+Number(day.slice(8))+"日 周"+"日一二三四五六"[weekday];
    heading.setAttribute("aria-label",heading.textContent+"，跳转日期");
    prev.disabled=day===MIN_CALENDAR_DATE;next.disabled=day===MAX_CALENDAR_DATE;
    composing=false;keyword.value="";input.value=accepted=restore?.value??before;
    input.setSelectionRange(restore?.start??accepted.length,restore?.end??accepted.length);
    remember();panel.hidden=false;switchMode(view);refresh();
  }
  function open(item:CalendarObject,day:string,x:number,y:number,view:"write"|"list"|"holiday"="write",restore?:TextDraft){
    if(!finish())return;
    show(item,day,x,y,view==="list"?"list":"write",restore);
    if(view==="holiday"){holiday.focus({preventScroll:true});holiday.select();}
  }
  for(const b of modes)b.addEventListener("click",()=>switchMode(b.dataset.mode as Mode),{signal});
  keyword.addEventListener("input",renderResults,{signal});
  heading.addEventListener("click",()=>toggleJump(jump.hidden),{signal});
  prev.addEventListener("click",()=>go(offsetCalendarDate(draft!.day,-1)),{signal});
  next.addEventListener("click",()=>go(offsetCalendarDate(draft!.day,1)),{signal});
  find("[data-today]").addEventListener("click",()=>go(localDay()),{signal});
  find("[data-go]").addEventListener("click",()=>go(date.value),{signal});
  find("[data-back]").addEventListener("click",()=>switchMode("list"),{signal});
  find("[data-copy]").addEventListener("click",()=>go(target.value,true),{signal});
  find("[data-move]").addEventListener("click",()=>go(target.value,false),{signal});
  find("[data-save]").addEventListener("click",()=>finish(true,true),{signal});
  find("[data-cancel]").addEventListener("click",()=>finish(false,true),{signal});
  panel.addEventListener("keydown",e=>{
    e.stopPropagation();
    if(e.isComposing||composing||e.keyCode===229)return;
    if(e.key==="Escape"||e.key==="Enter"&&(e.ctrlKey||e.metaKey)){
      e.preventDefault();finish(true,true);
    }else if(e.key==="Enter"&&e.target===holiday){
      e.preventDefault();input.focus();
    }else if(e.key==="Enter"&&e.target===date){
      e.preventDefault();go(date.value);
    }else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="f"){
      e.preventDefault();switchMode("search");keyword.select();
    }
  },{signal});
  document.addEventListener("pointerdown",e=>{
    if(draft&&!panel.contains(e.target as Node)&&!finish()){
      e.preventDefault();e.stopPropagation();input.focus();
    }
  },{capture:true,signal});
  panel.addEventListener("focusout",e=>{
    if(e.relatedTarget instanceof Node&&!panel.contains(e.relatedTarget))finish();
  },{signal});
  window.addEventListener("resize",place,{signal});
  window.visualViewport?.addEventListener("resize",place,{signal});
  return {open,finish,reset(){close();selected.clear();},
    today(id:string){selected.set(id,localDay());refresh();},
    selectedDay(item:CalendarObject){
      const day=selected.get(item.id);
      return day?.startsWith(item.month)?day:undefined;
    },
    get recoverable(){return recoverable();},get active(){return !!draft;}};
}

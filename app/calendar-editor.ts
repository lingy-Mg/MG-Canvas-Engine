import {language,optionLabel,tr} from "./i18n.ts";
import type {BoardDocument} from "../core/document.ts";
import {MAX_DAY_TEXT,MAX_HOLIDAY_NAME,type CalendarObject,validMonth,validHolidayName} from "../core/calendar.ts";
import {calendarDate,calendarDay,offsetCalendarDate,MIN_CALENDAR_DATE,MAX_CALENDAR_DATE} from "../core/calendar-date.ts";
import {calendarCell,calendarGrid,calendarMonth,editDay,localDay,shiftMonth} from "../features/calendar.ts";
import {boxBounds,worldToScreen} from "../core/geometry.ts";
import type {EditorSession} from "../session/editor.ts";
import {liveColor} from "./property-color.ts";
import {propertySection} from "./property-choices.ts";
import {liveProperties} from "./property-draft.ts";
import {propertyWidget} from "./property-view.ts";
import {calendarHoliday,editHolidays} from "../features/calendar-holidays.ts";
import {appointments,calendarNote,markNote,noteColors,noteLines,searchCalendar,transferNote,writeNote} from "../features/calendar-notes.ts";
import type {TextDraft} from "../platform/workspace-store.ts";

import type {taskInspector} from "./task-inspector.ts";

export function calendarProperties(editor:EditorSession,item:CalendarObject,enabled:()=>boolean){
  const form=document.createElement("form");form.className="transform";
  const live=liveProperties(editor,form,enabled),read=(d:BoardDocument)=>d.objects[item.id] as CalendarObject;
  const grid=propertySection(form,tr("日历设置"));
  grid.classList.add("appearance-fields");
  const month=propertyWidget(grid,{kind:"input",type:"month",name:"calendar-month",caption:tr("显示年月"),
    label:tr("显示年月"),min:"0001-01",max:"9999-12"},form).querySelector("input")!;
  month.addEventListener("change",()=>{
    if(validMonth(month.value))live.write(month,tr("切换月份"),d=>calendarMonth(read(d),month.value),false);
    else month.value=read(editor.doc).month;
  });
  const start=propertyWidget(grid,{kind:"select",caption:tr("每周开始于"),name:"calendar-week-start",
    values:[["1",tr("周一")],["0",tr("周日")]]},form).querySelector("select")!;
  start.addEventListener("change",()=>live.write(start,"修改每周起始日",d=>({...read(d),weekStart:start.value==="0"?0:1}),false));
  const weekends=propertyWidget(grid,{kind:"switch",caption:tr("周末底色"),name:"calendar-weekends"},form).querySelector("input")!;
  weekends.addEventListener("change",()=>live.write(weekends,tr("设置周末底色"),d=>({...read(d),weekends:weekends.checked}),false));
  live.watch(()=>{
    const current=read(editor.doc);
    month.value=current.month;start.value=String(current.weekStart);weekends.checked=current.weekends;
  });
  live.number(grid,"calendar-lines",tr("常规显示条数"),d=>read(d).lines,
    (d,n)=>Number.isInteger(n)?{...read(d),lines:n}:undefined,1,6,true);
  const colors=propertySection(form,tr("日历颜色"));
  colors.classList.add("appearance-fields");
  for(const [key,label] of [["accent",tr("日程强调色")],["background",tr("背景色")],["color",tr("文字颜色")]] as const){
    liveColor(live,()=>editor.doc,colors,"calendar-"+key,label,d=>read(d)[key],
      (d,value)=>/^#[0-9a-f]{6}$/i.test(value)?{...read(d),[key]:value}:undefined,{placeholder:tr("自动")});
  }
  const reset=propertyWidget(colors,{kind:"action",label:tr("恢复默认颜色"),run:()=>live.write(reset,"恢复日历颜色",d=>{
    const {color,background,...current}=read(d);
    return {...current,accent:"#ff6000"};
  },false)},form);
  return live;
}

/** Keep the native multiline editor at screen scale. Only confirmed text enters history. */
export function calendarEditor(editor:EditorSession,panel:HTMLElement,canvas:HTMLCanvasElement,signal:AbortSignal,
  changed:()=>void,refresh:()=>void,pickDay:(event:PointerEvent,id:string)=>string|undefined,links:ReturnType<typeof taskInspector>,
  dock?:()=>HTMLElement|undefined,holdDock?:(clear:()=>void)=>boolean){
  const find=<T extends HTMLElement=HTMLElement>(selector:string)=>panel.querySelector<T>(selector)!;
  const host=panel.parentElement!,home=host.parentElement!;
  const context=find(".day-context strong"),quickDone=find<HTMLInputElement>("[data-quick-done]");
  const quickColor=find<HTMLSelectElement>("[data-quick-color]");
  for(const c of noteColors)quickColor.add(new Option(c.mark+" "+optionLabel(c.name),c.mark));
  function attach(slot?:HTMLElement){
    const parent=slot??home;
    if(host.parentElement!==parent)parent.append(host);
    panel.toggleAttribute("data-docked",!!slot);
    if(slot){panel.style.removeProperty("left");panel.style.removeProperty("top");panel.style.removeProperty("width");panel.style.removeProperty("max-height");}
  }
  const input=find<HTMLTextAreaElement>("textarea"),heading=find("#calendar-edit-day"),hint=find("output");
  const holiday=find<HTMLInputElement>("#calendar-holiday"),resetHoliday=find<HTMLButtonElement>("[data-reset-holiday]");
  const prev=find<HTMLButtonElement>("[data-prev]"),next=find<HTMLButtonElement>("[data-next]");
  const jump=find(".day-jump"),date=find<HTMLInputElement>(".day-jump input");
  const list=find(".day-list"),transfer=find(".day-transfer"),target=find<HTMLInputElement>(".day-transfer input");
  const search=find(".day-search"),keyword=find<HTMLInputElement>(".day-search input"),results=find(".day-results");
  const quick=find(".day-quick"),lineField=find<HTMLInputElement>(".day-quick input"),submit=find<HTMLButtonElement>("[data-submit-note]");
  const month=find(".day-month"),receipt=find(".day-receipt"),labelToggle=find("[data-label]");
  const move=find<HTMLButtonElement>("[data-move]"),duplicate=find<HTMLButtonElement>("[data-copy]");
  const compact=matchMedia("(max-width: 720px)");
  const modes=[...panel.querySelectorAll<HTMLButtonElement>("[data-mode]")];
  const selected=new Map<string,string>();
  type Mode="write"|"list"|"search"|"transfer"|"quick";
  type Draft={id:string;day:string;before:string;beforeHoliday:string;generation:symbol};
  let draft:Draft|undefined,mode:Mode="write",moving=-1,composing=false;
  let accepted="",name="",start=0,end=0;
  let editing:number|undefined,source="",previous="",labelOpen=false;
  let lastChange:{history:EditorSession["history"];day:string}|undefined;
  function place(){
    if(!draft)return;
    if(panel.hasAttribute("data-docked"))return;
    const view=window.visualViewport,w=view?.width??innerWidth,h=view?.height??innerHeight;
    const left=view?.offsetLeft??0,top=view?.offsetTop??0;
    const bounds=canvas.getBoundingClientRect(),item=current();
    const right=Math.min(left+w,bounds.right);
    const y=Math.max(top+8,bounds.top+(compact.matches?8:12));
    panel.style.maxHeight=Math.max(110,top+h-y-10)+"px";
    let x=left+6;
    panel.style.width="";
    if(compact.matches)x=left+(w-panel.offsetWidth)/2;
    else if(item){
      const box=boxBounds(item),min=worldToScreen(box.min,editor.camera).x+bounds.left;
      const max=worldToScreen(box.max,editor.camera).x+bounds.left;
      const cell=calendarCell(item,draft.day);
      const before=min-bounds.left-16,after=right-max-16,gap=Math.floor(Math.max(before,after));
      // Fit the free margin before overlapping the board, keeping the active cell clear.
      if(gap>=232&&gap<356&&!matchMedia("(pointer:coarse)").matches)panel.style.width=gap+"px";
      const end=right-panel.offsetWidth-8;
      const atLeft=before>=panel.offsetWidth||cell&&worldToScreen(boxBounds(cell).max,editor.camera).x+bounds.left>end;
      x=max+8>end&&atLeft?bounds.left+8:end;
    }
    panel.style.left=Math.max(left+6,Math.min(left+w-panel.offsetWidth-6,x))+"px";
    panel.style.top=(compact.matches?Math.max(y,top+h-panel.offsetHeight-8):y)+"px";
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
  function recoverable(local=false):TextDraft|undefined{
    const live=local&&composing&&input.value.length<=MAX_DAY_TEXT;
    const value=live?input.value:accepted;
    const label=local&&composing&&validHolidayName(holiday.value.trim())?holiday.value.trim():name;
    if(!draft||draft.before===value&&draft.beforeHoliday===label)return;
    const {id,day,before,beforeHoliday}=draft;
    return {target:{kind:"calendar",id,day,before,...(label!==beforeHoliday?{beforeHoliday,holiday:label}:{})},value,
      start:composing&&!live?start:input.selectionStart,end:composing&&!live?end:input.selectionEnd};
  }
  function counts(){
    const tasks=draft&&current()?appointments(current()!,draft.day):[];
    const rows=noteLines(accepted),total=rows.length+tasks.length,done=rows.filter(r=>calendarNote(r.line).done).length+tasks.filter(t=>t.progress===100).length;
    find('[data-mode="list"]').textContent=tr("清单")+(total?" · "+total:"");
    find(".day-footer span").textContent=mode==="write"?tr("每行一条 · ")+accepted.length+"/"+MAX_DAY_TEXT:
      mode==="search"?tr("点击结果前往"):total?done+" / "+total+tr(" 已完成"):tr("暂无安排");
    find("[data-cancel]").hidden=!recoverable();
    find("[data-save]").textContent=recoverable()?tr("完成"):tr("关闭");
    receipt.hidden=!lastChange||lastChange.history!==editor.history||!!recoverable()||mode==="transfer"||mode==="search";
    labelToggle.textContent=name?tr("标注 · ")+name:labelOpen?tr("收起标注"):tr("＋ 日期标注");
    labelToggle.setAttribute("aria-expanded",String(labelOpen));
    find(".day-holiday").hidden=labelToggle.hidden||!labelOpen;
  }
  // Oversized replacements (including IME commits) are rejected as a whole. Never
  // truncate the suffix, even when the inserted run matches the existing text.
  function remember(){start=input.selectionStart;end=input.selectionEnd;}
  function accept(){
    if(!draft||composing)return;
    if(input.value.length>MAX_DAY_TEXT){
      input.value=accepted;input.setSelectionRange(start,end);
      message(tr("本次输入超过 4000 字，已保留原文。请分到其他日期。"));return;
    }
    if(input.value===accepted)return;
    accepted=input.value;remember();counts();message();changed();
  }
  input.addEventListener("beforeinput",()=>{if(!composing)remember();},{signal});
  input.addEventListener("compositionstart",()=>{remember();composing=true;},{signal});
  input.addEventListener("compositionend",()=>{composing=false;accept();changed();},{signal});
  input.addEventListener("input",e=>{if(composing)changed();else if(!(e as InputEvent).isComposing)accept();},{signal});
  function acceptHoliday(){
    if(!draft||composing)return;
    const next=holiday.value.trim();
    if(!validHolidayName(next)){
      holiday.value=name;message(tr("日期标注限 ")+MAX_HOLIDAY_NAME+tr(" 字且须为单行，已保留原文。"));return;
    }
    if(name===next)return;
    name=next;resetHoliday.disabled=!name;counts();message();changed();
  }
  holiday.addEventListener("compositionstart",()=>{composing=true;},{signal});
  holiday.addEventListener("compositionend",()=>{composing=false;acceptHoliday();changed();},{signal});
  holiday.addEventListener("input",e=>{if(composing)changed();else if(!(e as InputEvent).isComposing)acceptHoliday();},{signal});
  resetHoliday.addEventListener("click",()=>{
    if(!draft)return;
    holiday.value="";acceptHoliday();holiday.focus();
  },{signal});

  function apply(to?:string,copy?:boolean){
    if(!draft)return;
    const {day,before,beforeHoliday,generation}=draft,currentItem=current();
    if(!currentItem||(currentItem.entries[day]??"")!==before||calendarHoliday(day,currentItem)!==beforeHoliday){
      message(tr("日程已变化或不可编辑，请复制内容后取消。"));return;
    }
    if(composing){message(tr("请先完成输入法选字。"));return;}
    if(to!==undefined&&calendarDay(to)===undefined){message(tr("请选择有效日期。"));return;}
    try{
      const item=name===beforeHoliday?currentItem:editHolidays(currentItem,{[day]:name});
      const value=copy!==undefined?transferNote(item,day,accepted,moving,to!,copy):
        calendarMonth(editDay(item,day,accepted),to?.slice(0,7)??item.month);
      const label=copy!==undefined?(copy?tr("复制日程"):tr("移动日程")):accepted!==before?tr("修改 ")+day+tr(" 日程"):
        name!==beforeHoliday?tr("修改 ")+day+tr(" 日期标注"):"切换日历月份";
      if(value!==currentItem&&!editor.commitEdit({label,patches:[{op:"putObject",value}]},generation)){
        message(tr("未能保存，请复制内容后取消。"));return;
      }
      return value;
    }catch(error){message(error instanceof Error?error.message:tr("未能保存日程"));}
  }
  function close(){
    draft=undefined;composing=false;
    if(!panel.hasAttribute("data-docked")||!holdDock?.(clearPanel))clearPanel();
  }
  function clearPanel(){
    if(draft)return;
    panel.hidden=true;input.value=accepted=keyword.value=holiday.value=name="";
    attach();
    lastChange=undefined;source=previous=lineField.value="";month.replaceChildren();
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
    const {day}=draft,dirty=!!recoverable();
    const item=apply(to,copy);
    if(!item)return;
    const rawIndex=line===undefined?undefined:day===to?noteLines(accepted).findIndex(row=>row.index===line):line;
    show(item,to,rawIndex!==undefined||mode==="write"?"write":"list",undefined,copy===undefined?0:"last");
    if(dirty)changed();
    if(rawIndex!==undefined){
      const lines=accepted.split("\n");
      const offset=lines.slice(0,rawIndex).reduce((n,row)=>n+row.length+1,0);
      input.setSelectionRange(offset,offset+(lines[rawIndex]?.length??0));
      input.scrollTop=Math.max(0,rawIndex*parseFloat(getComputedStyle(input).lineHeight)-30);
    }
    if(copy!==undefined){
      list.scrollTop=list.scrollHeight;
      confirmChange(day,(copy?tr("已复制到 "):tr("已移至 "))+shortDate(to));
    }
  }
  const weekdays=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
  function shortDate(day:string){
    if(language()==="en")return day.slice(5);
    return Number(day.slice(5,7))+"月"+Number(day.slice(8))+"日";
  }
  function confirmChange(day:string,text:string){
    lastChange={history:editor.history,day};
    find(".day-receipt span").textContent=text;
    counts();place();
  }
  find("[data-undo-note]").addEventListener("click",()=>{
    if(!lastChange||!draft||!current()||recoverable()||editor.busy||editor.history!==lastChange.history||!editor.canUndo)return;
    const day=lastChange.day;
    editor.undo();
    const item=current();
    if(item)show(item,day,"list");
    else close();
  },{signal});
  function toggleJump(visible:boolean){
    jump.hidden=!visible;heading.setAttribute("aria-expanded",String(visible));
    date.value=draft?.day??"";
    place();
  }
  function button(text:string,run:()=>void){
    const b=document.createElement("button");b.type="button";b.textContent=text;b.onclick=run;return b;
  }
  function editLine(index?:number){
    source=accepted;editing=index;
    const entry=index===undefined?undefined:calendarNote(source.split("\n")[index].trim());
    previous=lineField.value=entry?.text??"";
    quickDone.checked=entry?.done??false;quickColor.value=entry?.color.mark??"";
    find(".day-actions").hidden=index===undefined;
    find("[data-dismiss-note]").textContent=tr("返回当天");
    find(".day-quick span").textContent=index===undefined?tr("添加日程"):tr("编辑日程");
    submit.disabled=true;submit.textContent=tr("保存");
    switchMode("quick");lineField.select();
  }
  function acceptLine(){
    if(!draft||mode!=="quick"||composing)return;
    try{
      let next=writeNote(source,editing,lineField.value);
      const entry=editing===undefined?undefined:calendarNote(source.split("\n")[editing].trim());
      if(lineField.value.trim()&&(quickDone.checked!==(entry?.done??false)||quickColor.value!==(entry?.color.mark??""))){
        const i=editing??next.split("\n").length-1;
        next=markNote(next,i,{done:quickDone.checked,mark:quickColor.value});
      }
      input.value=next;
      previous=lineField.value;
      submit.disabled=input.value===source;
      find("[data-dismiss-note]").textContent=submit.disabled?tr("返回当天"):tr("取消修改");
      submit.textContent=editing!==undefined&&!previous.trim()?tr("删除"):tr("保存");
      accept();
    }catch(error){
      lineField.value=previous;message((error as Error).message);
    }
  }
  function saveLine(again=false){
    if(!draft||composing||submit.disabled)return;
    const day=draft.day,history=editor.history;
    const item=apply();
    if(!item)return;
    const result=editing===undefined?tr("已添加日程"):previous.trim()?tr("已保存修改"):tr("已删除日程");
    const adding=editing===undefined,scroll=list.scrollTop;
    show(item,day,"list",undefined,adding?"last":pageStart);
    list.scrollTop=adding?list.scrollHeight:scroll;
    changed();
    if(again)editLine();
    if(history!==editor.history)confirmChange(day,result);
  }
  function dismissLine(){
    input.value=source;accept();switchMode("list");
  }
  quickDone.addEventListener("change",acceptLine,{signal});
  quickColor.addEventListener("change",acceptLine,{signal});
  find("[data-calendar-parent]").addEventListener("click",()=>finish(true,true),{signal});
  find("[data-quick-delete]").addEventListener("click",()=>{
    if(editing===undefined||composing)return;
    lineField.value="";acceptLine();saveLine();
  },{signal});
  function transferLine(index:number,text:string){
    if(!draft||composing)return;
    moving=index;find(".day-transfer strong").textContent=text;
    for(const b of panel.querySelectorAll<HTMLButtonElement>("[data-offset]"))
      b.disabled=!offsetCalendarDate(draft.day,Number(b.dataset.offset));
    switchMode("transfer");
    chooseTarget(offsetCalendarDate(draft.day,1)??offsetCalendarDate(draft.day,-1)!);
  }
  find("[data-quick-transfer]").addEventListener("click",()=>{
    if(editing!==undefined&&lineField.value.trim()&&previous===lineField.value)transferLine(editing,previous);
  },{signal});
  lineField.addEventListener("compositionstart",()=>{composing=true;},{signal});
  lineField.addEventListener("compositionend",()=>{composing=false;acceptLine();},{signal});
  lineField.addEventListener("input",e=>{if(!(e as InputEvent).isComposing)acceptLine();},{signal});
  find("[data-add-note]").addEventListener("click",()=>editLine(),{signal});
  find("[data-dismiss-note]").addEventListener("click",dismissLine,{signal});
  submit.addEventListener("click",()=>saveLine(),{signal});
  function chooseTarget(day:string){
    if(target.value!==day)target.value=day;
    const valid=calendarDay(day)!==undefined;
    move.disabled=duplicate.disabled=!valid||day===draft?.day;
    move.textContent=valid?tr("移至 ")+shortDate(day):tr("移至所选日期");
    message(!valid?tr("请选择有效日期"):day===draft?.day?tr("请选择其他日期"):"");
    renderMonth();place();refresh();
  }
  target.addEventListener("input",()=>chooseTarget(target.value),{signal});
  for(const b of panel.querySelectorAll<HTMLButtonElement>("[data-offset]"))b.addEventListener("click",()=>{
    const day=draft&&offsetCalendarDate(draft.day,Number(b.dataset.offset));
    if(day)chooseTarget(day);
  },{signal});
  // A screen-sized month remains usable when the board itself is zoomed out on phones.
  function renderMonth(){
    const item=current();
    month.hidden=!draft||!item||mode!=="transfer"&&!(mode==="list"&&compact.matches);
    month.replaceChildren();
    if(!item||!draft||month.hidden)return;
    const active=mode==="transfer"&&calendarDay(target.value)!==undefined?target.value:draft.day;
    const key=active.slice(0,7),grid=calendarGrid(calendarMonth(item,key)),today=localDay();
    const select=(day:string)=>mode==="transfer"?chooseTarget(day):go(day);
    const header=document.createElement("header");
    for(const delta of [-1,0,1]){
      const next=shiftMonth(key,delta);
      const title=language()==="en"?key:grid.title;
      const b=button(delta<0?"‹":delta>0?"›":title,()=>select(delta?next+"-01":today));
      b.disabled=!!delta&&next===key;
      b.setAttribute("aria-label",delta<0?tr("上个月"):delta>0?tr("下个月"):title+tr("，回到今天"));
      header.append(b);
    }
    month.append(header);
    for(let i=0;i<7;i++){
      const label=document.createElement("span");
      label.textContent=(language()==="en"?weekdays:"日一二三四五六")[(item.weekStart+i)%7];month.append(label);
    }
    for(const {number,day} of grid.cells){
      const b=button(String(number),()=>select(day));
      if(number===1)b.style.gridColumnStart=String(grid.lead+1);
      const hasItems=!!item.entries[day]||appointments(item,day).length>0;
      b.setAttribute("aria-label",shortDate(day)+(hasItems?tr("，有日程"):""));
      b.setAttribute("aria-pressed",String(active===day));
      if(day===today)b.setAttribute("aria-current","date");
      if(hasItems)b.classList.add("has-notes");
      month.append(b);
    }
  }
  const pageSize=50;
  const lastPage=(total:number)=>Math.max(0,Math.floor((total-1)/pageSize)*pageSize);
  let pageStart=0;
  function renderList(){
    const rows=noteLines(accepted);
    list.replaceChildren();
    const o=current(),day=draft!.day;
    if(!o)return;
    const tasks=appointments(o,day),total=tasks.length+rows.length;
    pageStart=Math.min(pageStart,lastPage(total));
    if(total>pageSize){
      const nav=document.createElement("nav"),range=document.createElement("span");
      nav.className="day-pagination";nav.setAttribute("aria-label","日程分页");
      const turn=(step:number)=>{pageStart+=step;renderList();list.scrollTop=0;};
      const prev=button("上一页",()=>turn(-pageSize)),next=button("下一页",()=>turn(pageSize));
      prev.disabled=!pageStart;next.disabled=pageStart+pageSize>=total;
      range.textContent=(pageStart+1)+"–"+Math.min(total,pageStart+pageSize)+" / "+total;
      nav.append(prev,range,next);list.append(nav);
    }
    for(const task of tasks.slice(pageStart,pageStart+pageSize)){
      const ref={id:o.id,key:task.key},row=document.createElement("div"),label=document.createElement("label");
      const check=document.createElement("input");
      check.type="checkbox";check.checked=task.progress===100;check.setAttribute("aria-label","完成 · "+task.text);
      label.append(check);
      check.onchange=()=>{
        const scroll=list.scrollTop,start=pageStart;
        if(!finish()){check.checked=!check.checked;return;}
        links.toggle(ref);
        const next=editor.doc.objects[o.id];
        if(next?.kind==="calendar"){
          show(next,day,"list",undefined,start);
          list.scrollTop=scroll;
        }
      };
      const name=button(task.text!,()=>{if(finish())links.overview(ref);});
      name.className="day-subject";
      const meta=document.createElement("small");
      meta.textContent=[task.owner,task.progress+"%",task.endDate?"至 "+task.endDate.slice(5):""].filter(Boolean).join(" · ");
      name.append(meta);
      const manage=button(task.group?"已绑定":"绑定",()=>{if(finish())links.overview(ref);});
      manage.className="day-link";
      const edit=button("编辑",()=>{if(finish())links.form(ref);});
      row.className="day-task";row.append(label,name,manage,edit);list.append(row);
    }
    for(const {line,index} of rows.slice(Math.max(0,pageStart-tasks.length),Math.max(0,pageStart+pageSize-tasks.length))){
      const row=document.createElement("div"),label=document.createElement("label");
      const check=document.createElement("input"),color=document.createElement("select");
      const note=calendarNote(line);
      check.type="checkbox";check.checked=note.done;check.setAttribute("aria-label",tr("完成 · ")+note.text);
      const text=button(note.text,()=>editLine(index));
      text.className="day-subject";text.setAttribute("aria-label",tr("编辑 · ")+note.text);
      const time=/^(\d{1,2}:\d{2})\s+(.+)$/.exec(note.text);
      if(time){
        const stamp=document.createElement("small");stamp.textContent=time[1];
        text.replaceChildren(stamp,time[2]);
      }
      label.append(check);
      color.setAttribute("aria-label",tr("标记颜色 · ")+note.text);
      for(const c of noteColors)color.add(new Option(c.mark+" "+c.name,c.mark));
      color.value=note.color.mark;
      const swatch=document.createElement("div");swatch.className="day-swatch";swatch.append(color);
      const tint=()=>{
        const c=noteColors[color.selectedIndex];
        swatch.style.setProperty("--note-color","ink" in c?c.ink:"var(--brand)");
        color.title=tr("标记颜色 · ")+optionLabel(c.name);
      };
      tint();
      const mark=()=>{
        try{
          input.value=markNote(accepted,index,{done:check.checked,mark:color.value});accept();
        }catch(error){
          const old=calendarNote(accepted.split("\n")[index].trim());
          check.checked=old.done;color.value=old.color.mark;
          message((error as Error).message);
        }
      };
      check.onchange=mark;color.onchange=()=>{mark();tint();};
      const edit=button(tr("改期"),()=>transferLine(index,note.text));
      edit.title=tr("移动或复制到其他日期");edit.className="day-reschedule";
      const link=button(tr("绑定"),()=>{
        // Saving strips blank lines. Convert the draft's physical line to its saved ordinal first.
        const saved=noteLines(accepted).findIndex(r=>r.index===index);
        if(saved>=0&&finish())links.calendar(o.id,day,saved);
      });
      link.setAttribute("aria-label",tr("绑定日程 · ")+note.text);link.className="day-link";
      row.className="day-note";row.append(label,text,swatch,edit,link);list.append(row);
    }
    const bind=button("＋ 绑定已有任务",()=>{if(finish())links.calendar(o.id,day);});bind.className="day-bind";list.append(bind);
  }
  function renderResults(){
    const item=current();
    results.replaceChildren();
    if(!item||!draft)return;
    const {id}=item;
    const matches=searchCalendar(item,keyword.value,draft.day,accepted);
    let hit=matches.next();
    function more(){
      for(let i=0;i<40&&!hit.done;i++){
        const {date,line,index,key}=hit.value;
        const b=button(line,key?()=>{if(finish())links.overview({id,key});}:()=>go(date,undefined,index));
        const stamp=document.createElement("small");
        stamp.textContent=date;b.prepend(stamp);results.append(b);
        hit=matches.next();
      }
      if(!results.childElementCount)results.textContent=tr("未找到日程");
      if(hit.done)return;
      const load=button(tr("更多结果"),()=>{load.remove();more();});
      results.append(load);
    }
    more();results.scrollTop=0;
  }
  function switchMode(value:Mode){
    const leavingTransfer=mode==="transfer"&&value!=="transfer";
    mode=value;
    const entry=mode==="quick"||mode==="transfer";
    context.textContent=entry?tr("日程"):tr("日期");
    panel.dataset.part=entry?"event":"date";
    toggleJump(false);
    for(const b of modes)b.setAttribute("aria-pressed",String(b.dataset.mode===(mode==="quick"?"list":mode)));
    list.hidden=mode!=="list";input.hidden=mode!=="write";
    quick.hidden=mode!=="quick";
    panel.classList.toggle("rescheduling",mode==="transfer");
    find(".day-modes").hidden=mode==="transfer"||mode==="quick";
    find(".day-footer").hidden=mode==="transfer"||mode==="quick";
    find("[data-add-note]").hidden=mode!=="list";
    labelToggle.hidden=mode!=="write"&&mode!=="list";
    prev.disabled=mode==="transfer"||draft?.day===MIN_CALENDAR_DATE;
    next.disabled=mode==="transfer"||draft?.day===MAX_CALENDAR_DATE;
    (heading as HTMLButtonElement).disabled=mode==="transfer";
    search.hidden=mode!=="search";transfer.hidden=mode!=="transfer";
    renderMonth();
    if(mode==="list")renderList();
    if(mode==="search")renderResults();
    counts();message();panel.scrollTop=0;
    const field=mode==="quick"?lineField:mode==="write"?input:mode==="transfer"?find("[data-back]"):mode==="search"?keyword:find('[data-mode="list"]');
    field.focus({preventScroll:true});
    if(leavingTransfer||panel.hasAttribute("data-docked"))refresh();
  }
  function show(item:CalendarObject,day:string,view:Mode,restore?:TextDraft,startPage:number|"last"=0){
    if(!draft&&!panel.hidden)clearPanel();
    list.scrollTop=0;
    const before=item.entries[day]??"";
    pageStart=startPage==="last"?lastPage(appointments(item,day).length+noteLines(before).length):startPage;
    const beforeHoliday=calendarHoliday(day,item);
    draft={id:item.id,day,before,beforeHoliday,generation:editor.generation};
    lastChange=undefined;
    labelOpen=restore?.target.kind==="calendar"&&restore.target.holiday!==undefined;
    holiday.value=name=restore?.target.kind==="calendar"?restore.target.holiday??beforeHoliday:beforeHoliday;
    resetHoliday.disabled=!name;
    selected.set(item.id,day);
    const weekday=calendarDate(calendarDay(day)!).getUTCDay();
    heading.textContent=language()==="en"?weekdays[weekday]+" · "+day:Number(day.slice(0,4))+"年"+Number(day.slice(5,7))+"月"+Number(day.slice(8))+"日 周"+"日一二三四五六"[weekday];
    heading.setAttribute("aria-label",heading.textContent+tr("，跳转日期"));
    composing=false;input.value=accepted=restore?.value??before;
    input.setSelectionRange(restore?.start??accepted.length,restore?.end??accepted.length);
    if(panel.hidden)attach(!compact.matches?dock?.():undefined);
    remember();panel.hidden=false;switchMode(view);refresh();
  }
  function open(item:CalendarObject,day:string,view:"write"|"list"|"holiday"|"quick"|number="list",restore?:TextDraft){
    if(!finish())return;
    show(item,day,view==="write"?"write":"list",restore);
    if(view==="holiday"){labelOpen=true;counts();place();holiday.focus({preventScroll:true});holiday.select();}
    if(typeof view==="number"||view==="quick")editLine(typeof view==="number"?view:undefined);
  }
  labelToggle.addEventListener("click",()=>{
    labelOpen=!labelOpen;counts();place();if(labelOpen)holiday.focus({preventScroll:true});
  },{signal});
  for(const b of modes)b.addEventListener("click",()=>switchMode(b.dataset.mode as Mode),{signal});
  keyword.addEventListener("input",renderResults,{signal});
  heading.addEventListener("click",()=>toggleJump(!!jump.hidden),{signal});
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
    if(mode==="transfer"&&e.key==="Escape"){
      e.preventDefault();switchMode("list");
    }else if(mode==="transfer"&&e.key==="Enter"&&e.target===target){
      e.preventDefault();if(!move.disabled)go(target.value,false);
    }else if(mode==="quick"&&e.key==="Escape"){
      e.preventDefault();dismissLine();
    }else if(e.key==="Enter"&&e.target===lineField){
      e.preventDefault();saveLine(!e.ctrlKey&&!e.metaKey);
    }else if(e.key==="Escape"||e.key==="Enter"&&(e.ctrlKey||e.metaKey)&&mode!=="transfer"){
      e.preventDefault();finish(true,true);
    }else if(e.key==="Enter"&&e.target===holiday){
      e.preventDefault();if(mode==="write")input.focus();else finish(true,true);
    }else if(e.key==="Enter"&&e.target===date){
      e.preventDefault();go(date.value);
    }else if(mode!=="transfer"&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="f"){
      e.preventDefault();switchMode("search");keyword.select();
    }
  },{signal});
  // Chromium can retarget a touch's compatibility click to the sheet opened on pointerup.
  // A fresh pointerdown, including a rapid second tap, always starts a new gesture.
  let openingTap:PointerEvent|undefined;
  function guardTap(event:PointerEvent){
    if(event.pointerType==="touch"||event.pointerType==="pen")openingTap=event;
  }
  function suppressRetargetedClick(e:MouseEvent){
    const tap=openingTap;
    if(!tap||!e.detail||e.timeStamp-tap.timeStamp>700||
      Math.hypot(tap.clientX-e.clientX,tap.clientY-e.clientY)>12||!panel.contains(e.target as Node))return;
    e.preventDefault();e.stopImmediatePropagation();
    if(e.type==="click")openingTap=undefined;
  }
  window.addEventListener("mousedown",suppressRetargetedClick,{capture:true,signal});
  window.addEventListener("click",suppressRetargetedClick,{capture:true,signal});
  document.addEventListener("pointerdown",e=>{
    openingTap=undefined;
    if(draft&&mode==="transfer"&&e.button===0&&e.target===canvas){
      const day=pickDay(e,draft.id);
      if(day){
        e.preventDefault();e.stopPropagation();guardTap(e);chooseTarget(day);return;
      }
    }
    if(draft&&!panel.contains(e.target as Node)&&!finish()){
      e.preventDefault();e.stopPropagation();
    }
  },{capture:true,signal});
  panel.addEventListener("focusout",e=>{
    if(e.relatedTarget instanceof Node&&!panel.contains(e.relatedTarget))finish();
  },{signal});
  window.addEventListener("resize",place,{signal});
  compact.addEventListener("change",()=>{if(draft){
    // A wide window may have hosted the editor in the properties panel.
    // Reparent the live editor on a breakpoint change without losing its draft.
    attach(compact.matches?undefined:dock?.());renderMonth();place();refresh();
  }},{signal});
  window.visualViewport?.addEventListener("resize",place,{signal});
  window.visualViewport?.addEventListener("scroll",place,{signal});
  function locateTask(item:CalendarObject,day:string,key:string){
    if(editor.isLocked(item.id)||editor.isHidden(item.id)||editor.groupAt(item.id)||!finish())return;
    const index=appointments(item,day).findIndex(t=>t.key===key);
    if(index<0||item!==editor.doc.objects[item.id])return;
    show(item,day,"list",undefined,Math.floor(index/pageSize)*pageSize);
    const subject=list.querySelectorAll<HTMLButtonElement>(".day-task .day-subject")[index-pageStart];
    subject.focus({preventScroll:true});
    subject.scrollIntoView({block:"center",inline:"nearest"});
  }
  return {open,finish,guardTap,locateTask,reset(){close();selected.clear();},
    drop(item:CalendarObject,day:string,index:number,to:string){
      if(!finish()||item!==editor.doc.objects[item.id])return;
      show(item,day,"list");moving=index;go(to,false);
    },
    today(id:string){selected.set(id,localDay());refresh();},
    selectedDay(item:CalendarObject){
      const day=draft?.id===item.id&&mode==="transfer"?target.value:selected.get(item.id);
      return day?.startsWith(item.month)?day:undefined;
    },
    get target(){return draft&&{id:draft.id,day:draft.day,entry:mode==="quick"||mode==="transfer",docked:panel.hasAttribute("data-docked")};},
    get recoverable(){return recoverable();},get localDraft(){return recoverable(true);},get active(){return !!draft;}};
}

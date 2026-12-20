import type {BoardDocument} from "../core/document.ts";
import {MAX_DAY_TEXT,type CalendarObject,validMonth} from "../core/calendar.ts";
import {calendarDate,calendarDay} from "../core/calendar-date.ts";
import {calendarMonth,editDay} from "../features/calendar.ts";
import type {EditorSession} from "../session/editor.ts";
import {liveColor} from "./property-color.ts";
import {propertySection} from "./property-choices.ts";
import {liveProperties} from "./property-draft.ts";
import {propertyWidget} from "./property-view.ts";
import {limitTextInput} from "./text-editor.ts";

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
  const weekends=propertyWidget(grid,{kind:"switch",caption:"突出周末",name:"calendar-weekends"},form).querySelector("input")!;
  weekends.addEventListener("change",()=>live.write(weekends,"设置周末底色",d=>({...read(d),weekends:weekends.checked}),false));
  live.watch(()=>{
    const current=read(editor.doc);
    month.value=current.month;start.value=String(current.weekStart);weekends.checked=current.weekends;
  });
  live.number(grid,"calendar-lines","每日条数",d=>read(d).lines,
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

/** Use a single native textarea at screen scale, regardless of the camera zoom. */
export function calendarEditor(editor:EditorSession,panel:HTMLElement,canvas:HTMLCanvasElement,signal:AbortSignal){
  const input=panel.querySelector("textarea")!,heading=panel.querySelector("h3")!,hint=panel.querySelector("output")!;
  const accept=panel.querySelector<HTMLButtonElement>("[data-save]")!;
  let draft:{id:string;day:string;before:string;generation:number;x:number;y:number}|undefined;
  limitTextInput(input,MAX_DAY_TEXT);
  function place(){
    if(!draft)return;
    const view=window.visualViewport,w=view?.width??innerWidth,h=view?.height??innerHeight;
    const left=view?.offsetLeft??0,top=view?.offsetTop??0;
    panel.style.maxHeight=Math.max(110,h-16)+"px";
    const x=draft.x+18+panel.offsetWidth<w?draft.x+18:draft.x-18-panel.offsetWidth;
    panel.style.left=Math.max(left+8,Math.min(left+w-panel.offsetWidth-8,x))+"px";
    panel.style.top=Math.max(top+8,Math.min(top+h-panel.offsetHeight-8,draft.y-36))+"px";
  }
  function finish(save=true,focus=false){
    if(!draft)return true;
    const {id,day,before,generation}=draft;
    if(save&&before!==input.value){
      const current=editor.doc.objects[id];
      if(current?.kind!=="calendar"||generation!==editor.generation||editor.isHidden(id)||editor.isLocked(id)||
        (current.entries[day]??"")!==before){
        hint.textContent="日程已变化或不可编辑，请复制内容后取消。";place();return false;
      }
      const value=editDay(current,day,input.value);
      if(value!==current&&!editor.commitEdit({label:"修改 "+day+" 日程",patches:[{op:"putObject",value}]},generation)){
        hint.textContent="未能保存，请复制内容后取消。";place();return false;
      }
    }
    draft=undefined;panel.hidden=true;input.value="";
    if(focus)canvas.focus({preventScroll:true});
    return true;
  }
  function open(item:CalendarObject,day:string,x:number,y:number){
    if(!finish())return;
    const before=item.entries[day]??"";
    draft={id:item.id,day,before,generation:editor.generation,x,y};
    const weekday=calendarDate(calendarDay(day)!).getUTCDay();
    heading.textContent=Number(day.slice(0,4))+"年"+Number(day.slice(5,7))+"月"+Number(day.slice(8))+"日　周"+"日一二三四五六"[weekday];
    input.value=before;hint.textContent="每行一条";panel.hidden=false;
    place();input.focus({preventScroll:true});input.setSelectionRange(before.length,before.length);
  }
  accept.addEventListener("click",()=>finish(true,true),{signal});
  panel.querySelector("[data-cancel]")!.addEventListener("click",()=>finish(false,true),{signal});
  panel.addEventListener("keydown",e=>{
    if(e.isComposing||e.keyCode===229)return;
    if(e.key==="Escape"||e.key==="Enter"&&(e.ctrlKey||e.metaKey)){
      e.preventDefault();e.stopPropagation();finish(true,true);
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
  return {open,finish,get active(){return !!draft;}};
}

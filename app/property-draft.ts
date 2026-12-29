import type {BoardDocument,BoardObject,Id} from "../core/document.ts";
import type {History} from "../core/history.ts";
import type {EditorSession} from "../session/editor.ts";
import {movePatches} from "../session/transform.ts";
import {bindPropertyForm,propertyWidget} from "./property-view.ts";

export type PropertyResult=BoardObject|ReadonlyMap<Id,BoardObject>|undefined;
type Plan=(doc:BoardDocument)=>PropertyResult;
type NumberStep=(steps:number,bypass:boolean)=>number|undefined;
type Field=HTMLElement;
type Gesture={field:Field;start:History;head:History;affected:Set<Id>};
type Panel={sync:Set<(skip?:Field)=>void>;gesture?:Gesture;publishing:boolean};
const panels=new WeakMap<EditorSession,Panel>();
const synchronizedValues=new WeakMap<Element,string>();
export const propertyInputSelector="input,textarea,select,[contenteditable=true]";
export function propertyInputValue(el:Element):string {
  if(el.tagName==="INPUT"){
    const input=el as HTMLInputElement;
    if(input.type==="checkbox"||input.type==="radio")return String(input.checked);
  }
  return "value" in el?String(el.value):el.textContent??"";
}
export function syncPropertyInputs(root:HTMLElement){
  for(const field of root.querySelectorAll(propertyInputSelector)){
    synchronizedValues.set(field,propertyInputValue(field));
  }
}
export function synchronizedPropertyValue(el:Element){return synchronizedValues.get(el);}
export function resetPropertyPanel(editor:EditorSession){
  const old=panels.get(editor);if(old){old.gesture=undefined;old.sync.clear();}
  panels.set(editor,{sync:new Set(),publishing:false});
}
export function publishingProperty(editor:EditorSession){return panels.get(editor)?.publishing===true;}
export function draftNumber(grid:HTMLElement,name:string,caption:string,value:number|undefined,min?:number,max?:number,form?:HTMLFormElement){
  return propertyWidget(grid,{kind:"number",name,caption,value,min,max},form).querySelector("input")!;
}
export function integerFields(...inputs:HTMLInputElement[]){
  for(const input of inputs){input.step="1";input.inputMode="numeric";}
}
export function numericInput(input:HTMLInputElement,integer=input.step==="1"):number|undefined{
  if(input.validity?.badInput)return NaN;
  const raw=input.value.trim();
  if(!raw)return;
  const value=/^[+-]?(?:\d+|\d*\.\d+)(?:e[+-]?\d+)?$/i.test(raw)?Number(raw):NaN;
  return integer&&!Number.isInteger(value)?NaN:value;
}

/** A field plans from the start of its own gesture. The document remains current between samples. */
export function liveProperties(editor:EditorSession,form:HTMLFormElement,enabled:()=>boolean){
  if(!panels.has(editor))resetPropertyPanel(editor);
  const panel=panels.get(editor)!,generation=editor.generation,selection=editor.selectedIds;
  const release=bindPropertyForm(editor,form);
  const watchers=new Set<(skip?:Field)=>void>();
  let active=true,composing=false;
  let wheelEnd:ReturnType<typeof setTimeout>|undefined;
  function stopWheel(){
    clearTimeout(wheelEnd);wheelEnd=undefined;
  }
  form.noValidate=true;
  const sync=(skip?:Field)=>{
    for(const watch of watchers)watch(skip);
    // A full refresh restores every field from the document and ends its draft.
    if(!skip&&!composing)syncPropertyInputs(form);
  };
  panel.sync.add(sync);
  const current=()=>active&&panels.get(editor)===panel&&editor.generation===generation&&editor.selectedIds===selection&&!editor.busy&&!editor.selectionLocked&&enabled();
  function finish(field?:Field){
    const gesture=panel.gesture;
    if(!gesture||field&&gesture.field!==field)return false;
    stopWheel();
    panel.gesture=undefined;gesture.field.setAttribute("aria-invalid","false");
    for(const update of panel.sync)update();
    return true;
  }
  function write(field:Field,label:string,plan:Plan,continuous=true){
    if(!current()||composing)return false;
    let gesture=panel.gesture;
    if(!gesture||gesture.field!==field||gesture.head!==editor.history||!continuous){
      if(gesture)gesture.field.setAttribute("aria-invalid","false");
      gesture={field,start:editor.history,head:editor.history,affected:new Set()};panel.gesture=gesture;
    }
    const base=gesture.start.doc,result=plan(base);
    const incomplete=(field as HTMLInputElement).value===""&&!(field as HTMLInputElement).validity?.badInput;
    field.setAttribute("aria-invalid",String(!result&&!incomplete));
    if(!result){
      if(!continuous)panel.gesture=undefined;
      for(const update of panel.sync)update(continuous?field:undefined);
      return false;
    }
    const objects=new Map<Id,BoardObject>("kind" in result?[[result.id,result]]:result);
    for(const id of gesture.affected)if(!objects.has(id))objects.set(id,base.objects[id]);
    panel.publishing=true;
    let committed=false;
    try{
      committed=editor.commitEdit({label,patches:movePatches(objects)},generation,undefined,undefined,gesture);
      if(committed)for(const id of objects.keys())gesture.affected.add(id);
    }finally{panel.publishing=false;}
    if(!continuous)panel.gesture=undefined;
    for(const update of panel.sync)update(continuous?field:undefined);
    return committed;
  }
  function watch(fn:(skip?:Field)=>void){watchers.add(fn);fn();}
  function input(field:HTMLInputElement|HTMLTextAreaElement,label:string,read:(doc:BoardDocument)=>string|number|undefined,plan:Plan,clear?:Plan){
    watch(skip=>{if(skip!==field){const value=String(read(editor.doc)??"");if(field.value!==value)field.value=value;}});
    const apply=()=>write(field,label,plan);
    field.addEventListener("input",apply);
    field.addEventListener("compositionstart",()=>{composing=true;});
    field.addEventListener("compositionend",()=>{composing=false;apply();});
    field.addEventListener("blur",()=>{
      if(composing)return;
      if(clear&&panel.gesture?.field===field&&!field.value.trim()&&!field.validity?.badInput)write(field,label,clear);
      finish(field);
    });
    if(field.type==="range"||field.type==="number"){
      if(field.type==="range")field.addEventListener("pointerdown",()=>finish(field));
      field.addEventListener("pointerup",()=>{if(field.value)finish(field);});
      field.addEventListener("pointercancel",()=>finish(field));
    }
  }
  function number(grid:HTMLElement,name:string,caption:string,read:(doc:BoardDocument)=>number|undefined,
    plan:(doc:BoardDocument,value:number)=>PropertyResult,min?:number,max?:number,integer=false,increment?:number|NumberStep,symbol?:string){
    const row=propertyWidget(grid,{kind:"number",name,caption,value:read(editor.doc),min,max,increment:typeof increment==="number"?increment:undefined,symbol},form);
    const field=row.querySelector("input")!;
    if(integer)integerFields(field);
    input(field,"修改"+caption,read,d=>{
      const n=numericInput(field);
      if(n===undefined||!Number.isFinite(n)||min!==undefined&&n<min||max!==undefined&&n>max)return;
      return plan(d,n);
    });
    if(increment){
      const adjust=(source:HTMLElement,direction:number,large:boolean,bypass=false)=>{
        // Repeated keys advance from the last good value but share the original undo step.
        const value=read(editor.doc);
        if(value===undefined)return;
        const steps=direction*(large?10:1);
        const next=typeof increment==="number"?Number((value+steps*increment).toFixed(6)):increment(steps,bypass);
        if(next===undefined)return;
        const bounded=Math.max(min??-Infinity,Math.min(max??Infinity,next));
        write(source,"修改"+caption,d=>plan(d,bounded),source===field);
        if(source===field){
          field.value=String(read(editor.doc)??"");
          field.setAttribute("aria-invalid","false");
        }
      };
      for(const [i,button] of Array.from(row.querySelectorAll("button")).entries()){
        const direction=i===0?-1:1;
        watch(()=>{
          const value=read(editor.doc);
          button.disabled=value===undefined||(direction===-1?value<=(min??-Infinity):value>=(max??Infinity));
        });
        button.addEventListener("click",event=>adjust(button,direction,event.shiftKey));
      }
      field.addEventListener("keydown",event=>{
        if(composing||event.isComposing||event.keyCode===229||event.ctrlKey||event.metaKey||event.altKey&&typeof increment==="number")return;
        if(event.key!=="ArrowUp"&&event.key!=="ArrowDown")return;
        event.preventDefault();event.stopPropagation();
        if(wheelEnd)finish();
        adjust(field,event.key==="ArrowUp"?1:-1,event.shiftKey,event.altKey);
      });
      field.addEventListener("keyup",event=>{
        if(event.key==="ArrowUp"||event.key==="ArrowDown")finish(field);
      });
      if(typeof increment==="function"){
        let lastDirection=0,pixels=0;
        row.addEventListener("wheel",event=>{
          if(!current()||field.disabled||composing||event.ctrlKey||event.metaKey||event.defaultPrevented)return;
          const delta=event.deltaY||(event.shiftKey?event.deltaX:0);
          if(!delta||!event.shiftKey&&Math.abs(event.deltaX)>Math.abs(delta))return;
          event.preventDefault();event.stopPropagation();
          const direction=-Math.sign(delta);
          const repeat=wheelEnd!==undefined&&panel.gesture?.field===field;
          if(!repeat)finish();
          // Keep a wheel burst in one undo step. Accumulate sub-tick trackpad
          // deltas so a smooth scroll cannot move a whole grid cell per pixel.
          const fine=repeat&&direction===lastDirection&&event.deltaMode===0;
          pixels=fine?pixels+Math.abs(delta):0;
          if(!fine||pixels>=40){
            adjust(field,direction,event.shiftKey,event.altKey);
            pixels=0;lastDirection=direction;
          }
          stopWheel();
          wheelEnd=setTimeout(()=>{wheelEnd=undefined;finish(field);},250);
        },{passive:false});
      }
    }
    return field;
  }
  form.addEventListener("submit",e=>e.preventDefault());
  form.addEventListener("keydown",event=>{
    if(!current()||composing||event.isComposing||event.keyCode===229)return;
    const key=event.key.toLowerCase();
    if((event.ctrlKey||event.metaKey)&&!event.altKey&&(key==="z"||key==="y")){
      event.preventDefault();event.stopPropagation();finish();
      const field=event.target as HTMLInputElement,root=form.closest("#inspector,#mind-quick-panel");
      const attr=field?.getAttribute("aria-label"),name=field?.name;
      const mindRadio=field.type==="radio"&&name&&form.matches(".windows-workspace #mind-quick-panel .mind-style");
      if(key==="y"||event.shiftKey)editor.redo();else editor.undo();
      // Resume arrow navigation from the restored choice. A mixed group may have no checked value.
      const restored=mindRadio&&root?.querySelector<HTMLInputElement>('.mind-style input[type=radio][name="'+CSS.escape(name)+'"]:checked');
      if(restored){restored.focus({preventScroll:true});return;}
      const controls=root?.querySelectorAll?.<HTMLInputElement|HTMLTextAreaElement>("input,textarea");
      if(controls)Array.from(controls).find(i=>i.name===name&&i.getAttribute("aria-label")===attr&&
        (field.type!=="radio"||i.value===field.value))?.focus({preventScroll:true});
    }else if((key==="enter"||key==="escape")&&(event.target instanceof HTMLInputElement||
      event.target instanceof HTMLTextAreaElement&&event.target.enterKeyHint==="done"&&(key==="escape"||!event.shiftKey))){
      if(key==="escape"&&!panel.gesture&&form.closest("#mind-quick-panel"))return;
      event.preventDefault();event.stopPropagation();finish();
    }
  });
  return {form,write,input,number,watch,sync,current,finish,reset:()=>finish(),dispose(){active=false;stopWheel();panel.sync.delete(sync);release();}};
}
export type LiveProperties=ReturnType<typeof liveProperties>;

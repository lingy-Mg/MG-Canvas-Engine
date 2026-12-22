import {tr} from "./i18n.ts";
import {completions,errorSelection} from "../features/interaction-completion.ts";
import type {Inputs} from "../features/interaction-script.ts";
import {btn,el,row} from "./interaction-ui.ts";
import type {Host} from "./interaction-ui.ts";

type Draft={source:string;parameters:string};
const sessions=new WeakMap<Host["editor"],{generation:symbol;byKey:Map<string,Draft>}>();

/** Exists only while editing a script. No global keyboard, document or timer hooks. */
export function scriptSuggestions(script:HTMLTextAreaElement,context:()=>Inputs,extended?:HTMLInputElement){
  const menu=el("div","","mi-completions");
  menu.hidden=true;menu.setAttribute("role","listbox");menu.setAttribute("aria-label",tr("脚本补全"));
  script.setAttribute("aria-autocomplete","list");
  let active=0,composing=false,model:ReturnType<typeof completions>,cached:Inputs|undefined;
  const close=()=>{menu.hidden=true;model=undefined;script.removeAttribute("aria-activedescendant");};
  function accept(i:number){
    if(!model)return;
    const {insert,extended:v2}=model.results[i];
    script.setRangeText(insert,model.start,model.end,"end");
    if(!extended){
      const placeholder=/\b(target|other)\b/.exec(insert);
      if(placeholder&&!Object.hasOwn(cached??{},placeholder[0])){
        const at=model.start+placeholder.index;
        script.setSelectionRange(at,at+placeholder[0].length);
      }
    }
    if(v2&&extended)extended.checked=true;
    close();script.focus();
    script.dispatchEvent(new Event("input",{bubbles:true}));
    close();
  }
  function highlight(){
    for(const [index,button] of Array.from(menu.children).entries())button.setAttribute("aria-selected",String(index===active));
    const selected=menu.children[active] as HTMLElement;
    script.setAttribute("aria-activedescendant",selected.id);
    if(selected.offsetTop<menu.scrollTop)menu.scrollTop=selected.offsetTop;
    if(selected.offsetTop+selected.offsetHeight>menu.scrollTop+menu.clientHeight)menu.scrollTop=selected.offsetTop+selected.offsetHeight-menu.clientHeight;
  }
  function render(manual=false){
    close();
    if(composing||script.selectionStart!==script.selectionEnd)return;
    model=completions(script.value,script.selectionStart,()=>cached??=context(),manual);
    if(!model)return;
    active=0;
    menu.replaceChildren(...model.results.map(({label,summary},i)=>{
      const option=btn(label,()=>accept(i));
      option.tabIndex=-1;option.id="mi-suggest-"+i;
      option.setAttribute("role","option");option.append(el("small",summary));
      option.onpointerdown=event=>event.preventDefault();
      return option;
    }));
    menu.hidden=false;highlight();
  }
  script.addEventListener("compositionstart",()=>{composing=true;close();});
  script.addEventListener("compositionend",()=>{composing=false;});
  script.addEventListener("blur",()=>{close();cached=undefined;});
  script.addEventListener("pointerdown",close);
  script.addEventListener("input",event=>{if(document.activeElement===script&&!(event as InputEvent).isComposing)render();});
  script.addEventListener("keydown",event=>{
    if(composing||event.isComposing||event.keyCode===229)return;
    if(event.ctrlKey&&event.code==="Space"){event.preventDefault();render(true);return;}
    if(!model)return;
    const key=event.key;
    if(key==="Escape"){event.preventDefault();event.stopPropagation();close();return;}
    if(key==="ArrowUp"||key==="ArrowDown"){
      event.preventDefault();
      active=(active+(key==="ArrowUp"?-1:1)+model.results.length)%model.results.length;
      highlight();return;
    }
    if((key==="Tab"||key==="Enter")&&!event.shiftKey&&!event.ctrlKey&&!event.altKey){
      event.preventDefault();accept(active);return;
    }
    if(key.length>1)close();
  });
  return {menu,error(error:unknown){
    const range=errorSelection(script.value,error instanceof Error?error.message:String(error));
    if(!range)return;
    close();script.focus();script.setSelectionRange(range.start,range.end);
    const line=script.value.slice(0,range.start).split("\n").length;
    script.scrollTop=Math.max(0,(line-2)*parseFloat(getComputedStyle(script).lineHeight));
  },close};
}

export function scriptEditor(host:Host,key:string,script:HTMLTextAreaElement,params:HTMLTextAreaElement,
  context:()=>Inputs,extended:HTMLInputElement,notice:(message:string)=>void){
  const {menu,error,close}=scriptSuggestions(script,context,extended);
  const e=host.editor;
  let session=sessions.get(e);
  if(!session||session.generation!==e.generation){
    session={generation:e.generation,byKey:new Map()};sessions.set(e,session);
  }
  const drafts=session.byKey;
  const restore=btn(tr("恢复草稿"),()=>{
    const draft=drafts.get(key);
    if(!draft)return;
    const prior={source:script.value,parameters:params.value};
    script.value=draft.source;params.value=draft.parameters;
    drafts.set(key,prior);script.focus();
    script.dispatchEvent(new Event("input",{bubbles:true}));close();
    notice(tr("已恢复脚本和参数。再按一次可换回，引用和授权保持不变。"));
  });
  restore.disabled=!drafts.has(key);
  const save=btn(tr("暂存草稿"),()=>{
    if(script.value.length>16384||params.value.length>16384)return notice(tr("脚本或参数过长，未暂存"));
    drafts.delete(key);drafts.set(key,{source:script.value,parameters:params.value});
    if(drafts.size>8)drafts.delete(drafts.keys().next().value!);
    restore.disabled=false;notice(tr("脚本和参数已暂存在当前画板窗口，关闭或切换工程后清除。"));
  });
  return {menu,tools:row(save,restore),error};
}

import {language,tr} from "./i18n.ts";
import {hasFont,mindFontTopics,planSelectionFont,selectionFamily,type MindFontScope} from "../features/object-font.ts";
import type {BoardDocument} from "../core/document.ts";
import type {PropertyScope} from "./desktop-properties.ts";
import type {EditorSession} from "../session/editor.ts";
import {syncPropertyInputs,type LiveProperties} from "./property-draft.ts";
import {propertyWidget} from "./property-view.ts";
import {isLocalFontName,isTextFamily,type TextFamily} from "../core/text-style.ts";
import {chosenFont,matchesDefaultFont} from "./default-font.ts";
import {defaultFont,fontChoice} from "../platform/text-metrics.ts";
import {cachedFonts,installedFamilies} from "../platform/local-fonts.ts";
import {defaultQuickFonts,quickFontName,readQuickFonts,replaceQuickFont,saveQuickFonts} from "./font-presets.ts";
import {isTauri} from "@tauri-apps/api/core";

const pickers=new WeakMap<Element,()=>void>();
export function refreshFontPickers(root:HTMLElement){
  for(const el of root.querySelectorAll(".font-picker"))pickers.get(el)?.();
}

export function fontPicker(parent:HTMLElement,initial:TextFamily,onChange:(input:HTMLElement)=>void){
  const details=propertyWidget(parent,{kind:"font",initial}) as HTMLDetailsElement;
  const summary=details.querySelector("summary")!,name=summary.querySelector("strong")!;
  const sample=details.querySelector<HTMLElement>(".font-sample")!;
  const quick=details.querySelector<HTMLElement>(".font-quick")!;
  const follow=details.querySelector<HTMLButtonElement>(".font-default")!;
  const inherited=details.querySelector<HTMLOptionElement>('option[value="system"]')!;
  const inputs=Array.from(quick.querySelectorAll("input"));
  const customize=details.querySelector<HTMLButtonElement>(".font-customize")!;
  const actions=details.querySelector<HTMLElement>(".font-preset-actions")!;
  const help=details.querySelector<HTMLElement>(".font-preset-help")!;
  const list=details.querySelector("select")!,local=list.querySelector("optgroup:last-child") as HTMLOptGroupElement;
  const load=details.querySelector<HTMLButtonElement>('[name="loadFonts"]')!,status=details.querySelector<HTMLElement>('.font-source [role="status"]')!;
  const manual=details.querySelector<HTMLElement>(".font-manual")!,field=manual.querySelector("input")!;
  let selected:TextFamily|undefined=initial,loaded=false;
  let shortcuts=readQuickFonts();
  // A draft only changes the shortcut preview. Never publish it as an object edit.
  let draft:{slot:number;fonts:readonly TextFamily[]}|undefined;
  function showChoice(){
    const family=draft?draft.fonts[draft.slot]:selected;
    const global=defaultFont(),label=quickFontName(global);
    const bound=selected==="system";
    follow.setAttribute("aria-pressed",String(bound));
    follow.querySelector("strong")!.textContent=label;
    follow.querySelector("strong")!.style.fontFamily=fontChoice(global).stack;
    follow.querySelector("small")!.textContent=bound?tr("✓ 跟随中"):tr("跟随全局");
    follow.setAttribute("aria-label",tr("默认字体，")+label+tr("，跟随全局"));
    inherited.textContent=tr("默认 · ")+label;
    inherited.style.fontFamily=fontChoice(global).stack;
    name.textContent=draft?tr("编辑常用字体"):bound?tr("默认 · ")+label:selected?
      (matchesDefaultFont(selected)?tr("独立 · "):"")+quickFontName(selected):tr("不同字体");
    name.style.fontFamily=!draft&&selected?fontChoice(selected).stack:"";
    summary.setAttribute("aria-label",summary.firstElementChild!.textContent+"，"+name.textContent);
    sample.style.fontFamily=family?fontChoice(family).stack:"";
    sample.textContent=family?tr("山高水长 Aa 123"):tr("选择后统一字体");
    inputs.forEach((input,i)=>{input.checked=draft?i===draft.slot:shortcuts[i]===family;});
    list.value=family??"";
    if(family?.startsWith("local:")&&!list.value){
      local.hidden=false;local.append(new Option(fontChoice(family).label,family));list.value=family;
    }
  }
  function renderShortcuts(){
    const fonts=draft?.fonts??shortcuts;
    details.toggleAttribute("data-customizing",!!draft);
    actions.hidden=help.hidden=!draft;
    follow.hidden=inherited.hidden=!!draft;
    quick.classList.toggle("font-three",!draft&&fonts.some(matchesDefaultFont));
    help.textContent=draft?tr("先选一个位置，再从下拉列表中选择字体。"):"";
    customize.textContent=draft?tr("取消"):tr("自定义");
    customize.title=draft?tr("取消编辑常用字体"):tr("自定义常用字体");
    list.setAttribute("aria-label",draft?tr("替换快捷字体"):tr("全部字体"));
    manual.querySelector("button")!.textContent=draft?tr("替换"):tr("应用");
    quick.classList.toggle("font-wide",fonts.some((font,i)=>{
      const units=quickFontName(font).replace(/[^\x00-\x7f]/g,"xx").length;
      return units>(i===3?8:6);
    }));
    inputs.forEach((input,i)=>{
      const font=fonts[i],label=quickFontName(font),caption=input.nextElementSibling as HTMLElement;
      input.parentElement!.hidden=!draft&&matchesDefaultFont(font);
      input.value=font;input.title=label;
      input.setAttribute("aria-label",draft?(language()==="en"?"Favorite "+(i+1)+", ":"第 "+(i+1)+" 个快捷字体，")+label:label);
      caption.textContent=label;caption.style.fontFamily=fontChoice(font).stack;
    });
    showChoice();
  }
  function set(family?:TextFamily,scope?:string){
    if(scope)summary.querySelector("span")!.textContent=scope+(language()==="en"?" font":tr("字体"));
    selected=family;
    showChoice();
  }
  function finish(){
    draft=undefined;field.value="";
    renderShortcuts();
    // Remapped radio positions are a preference, not an unfinished inspector edit.
    syncPropertyInputs(details);
    if(details.open)customize.focus({preventScroll:true});
  }
  customize.onclick=e=>{
    e.preventDefault();e.stopPropagation();
    if(draft){finish();return;}
    shortcuts=readQuickFonts();
    draft={slot:0,fonts:shortcuts};
    details.open=true;field.value="";
    renderShortcuts();
    inputs[0].focus({preventScroll:true});
  };
  actions.querySelector<HTMLButtonElement>('[name="resetFonts"]')!.onclick=()=>{
    if(!draft)return;
    draft={slot:0,fonts:defaultQuickFonts};
    renderShortcuts();
  };
  actions.querySelector<HTMLButtonElement>('[name="saveFonts"]')!.onclick=()=>{
    if(!draft)return;
    if(!saveQuickFonts(draft.fonts)){help.textContent=tr("无法保存，请检查本机存储权限。");return;}
    shortcuts=draft.fonts;finish();
  };
  details.addEventListener("keydown",event=>{
    if(!draft||event.isComposing)return;
    if(event.key==="Escape"){event.preventDefault();event.stopPropagation();finish();}
    if((event.ctrlKey||event.metaKey)&&/^[zy]$/i.test(event.key))event.stopPropagation();
  });
  function choose(el:HTMLElement,value:string){
    if(!isTextFamily(value))return;
    if(draft){
      draft.fonts=replaceQuickFont(draft.fonts,draft.slot,value);
      renderShortcuts();return;
    }
    const next=chosenFont(value);
    if(selected!==next){set(next);onChange(el);}
    else showChoice();
  }
  inputs.forEach((input,i)=>input.onchange=()=>{
    if(draft){draft.slot=i;field.value="";showChoice();}
    else choose(input,shortcuts[i]);
  });
  follow.onclick=()=>choose(follow,"system");
  list.onchange=()=>choose(list,list.value);
  function apply(){
    const value=field.value.trim();
    if(!isLocalFontName(value)){status.textContent=tr("请检查字体名称");return;}
    choose(field,"local:"+value);
  }
  manual.querySelector("button")!.onclick=apply;
  field.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing){e.preventDefault();e.stopPropagation();apply();}};
  async function populate(cache?:readonly string[]){
    if(load.disabled)return;
    load.disabled=true;status.textContent=tr("读取中…");
    try{
      const names=cache??await installedFamilies();
      if(!details.isConnected)return;
      local.replaceChildren(...names.map(f=>{
        const option=new Option(f,"local:"+f);option.style.fontFamily=fontChoice(`local:${f}`).stack;return option;
      }));
      loaded=true;local.hidden=false;manual.hidden=true;
      status.textContent=names.length+tr(" 个本机字体");load.textContent=tr("刷新列表");set(selected);
    }catch{
      status.textContent=tr("未能读取，可手动输入");manual.hidden=false;
    }finally{load.disabled=false;}
  }
  load.onclick=()=>void populate();
  details.ontoggle=()=>{
    if(!details.open){if(draft)finish();return;}
    if(!draft){shortcuts=readQuickFonts();renderShortcuts();}
    if(!loaded&&(isTauri()||cachedFonts()))void populate(cachedFonts());
  };
  pickers.set(details,renderShortcuts);
  renderShortcuts();
  return {details,get value(){return selected??initial;},set,reset(){set(initial);details.open=false;}};
}

export function selectionFont(editor:EditorSession,live:LiveProperties,topicId?:string,parent:HTMLElement=live.form,targets=editor.selectedIds){
  const ids=targets.filter(id=>hasFont(editor.doc.objects[id]));
  if(!ids.length)return;
  const mind=ids.length===1&&editor.doc.objects[ids[0]].kind==="mindmap";
  let scope:MindFontScope=topicId||editor.selectedTopics.size?"topic":"map";
  let label=mind?(scope==="map"?tr("整图"):language()==="en"?"Topic":"主题"):"";
  function topics(doc:BoardDocument){
    const item=doc.objects[ids[0]];
    return topicId&&item.kind==="mindmap"?mindFontTopics(item,topicId,scope):editor.selectedTopics;
  }
  const read=()=>selectionFamily(editor.doc,ids,topics(editor.doc));
  const picker=fontPicker(parent,read()??"system",el=>live.write(el,"修改字体",
    doc=>planSelectionFont(doc,ids,topics(doc),picker.value),false));
  live.watch(()=>picker.set(read(),label));
  return {setScope(page:PropertyScope){
    scope=page.key==="map"?"map":page.key==="structure"?"branch":"topic";
    label=page.key==="structure"?tr("分支"):page.key==="appearance"&&language()==="en"?"Topic":page.label;
    live.sync();
  }};
}

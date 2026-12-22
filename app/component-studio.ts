import {tr} from "./i18n.ts";
import type {ComponentActions} from "./component-panel.ts";
import {componentEvent} from "../features/component-code.ts";
import {timelineScript} from "../features/interaction-animation.ts";
import {app} from "../features/app-members.ts";
import {parameterLabel} from "../features/interaction-values.ts";
import {isComponent,type Component} from "../features/components.ts";
import {btn,el,type Host} from "./interaction-ui.ts";
import {appPackageTools} from "./app-package-tools.ts";
import {codeSection,type CodeDraft} from "./component-code.ts";
import {runtimeInspector} from "./runtime-inspector.ts";
import {attachmentTools} from "./app-attachment-tools.ts";
import {openSheet} from "./runtime-sheet.ts";
import {openLibrary} from "./code-library.ts";
import {openAppTemplates} from "./my-components.ts";

type Page="script"|"debug"|"reuse";

/** Reuse the inspector's dock, focus owner and bounds. Never mount a second
 * sidebar. Compiling, resolving members and debug views are all opt-in. */
export function componentStudio(host:Host,item:Component,actions:ComponentActions,panel:HTMLElement,
  drafts:Map<string,CodeDraft>,jump:(target:Component,line:number)=>void,reveal:()=>void){
  const {id,interaction:c}=item,{editor:e}=host;
  const event=componentEvent(c.kind);
  const canDebug=!!actions.runtime&&!!timelineScript(c);
  const canReuse=canDebug&&app(c);
  const space=el("section","","mc-studio"),nav=el("nav","","mc-studio-nav");
  const js=()=>host.canvas.dispatchEvent(new CustomEvent("mg-open-program",{detail:id}));
  const current=e.doc.automation?.nodes?.[id]?.program;
  const entry=btn("",()=>current?js():open("script"),"mc-open-studio");
  const title=el("span",tr("开发工作台")),badge=el("small");
  function mark(){
    badge.textContent=current?current.language.toUpperCase():drafts.has(id)?tr("草稿"):c.definition?tr("关联组件"):c.script||c.target?tr("已设置"):"";
  }
  mark();
  entry.append(el("strong",event),badge,title,el("span","›"));
  space.hidden=true;
  space.setAttribute("aria-label",tr("开发工作台"));
  nav.setAttribute("aria-label",tr("开发工作台功能"));
  const header=el("header"),back=btn("‹",close,"mc-studio-back");
  back.setAttribute("aria-label",tr("返回组件属性"));
  back.title=tr("返回组件属性  Esc");
  const name=parameterLabel(item.label,c);
  const label=el("small",name);
  label.title=name;
  header.append(back,el("strong",tr("开发工作台")),label,btn("JS / TS",js,"mc-studio-library"),btn(tr("代码库"),()=>openLibrary(host),"mc-studio-library"));
  const tabs=el("div","","mc-studio-heading");
  tabs.append(header,nav);
  const error=el("output");error.setAttribute("role","status");
  space.append(tabs,error);
  const pages=new Map<Page,HTMLElement>(),links=new Map<Page,HTMLButtonElement>();
  let source:ReturnType<typeof codeSection>|undefined,debug:ReturnType<typeof runtimeInspector>|undefined;
  const hasDraft=()=>drafts.has(id);
  function tab(key:Page,name:string){
    const link=btn(name,()=>open(key));
    link.dataset.page=key;links.set(key,link);nav.append(link);
  }
  tab("script",tr("事件脚本"));
  if(canDebug)tab("debug",tr("调试"));
  if(canReuse)tab("reuse",tr("组件与参数"));
  if(!canReuse)nav.append(btn(tr("应用模板"),()=>openAppTemplates(host)));
  function goToLine(line:number,sourceId?:string,library?:string){
    if(library)return openLibrary(host,library,line);
    if(!sourceId||sourceId===id)return open("script",line);
    const target=e.doc.objects[sourceId];
    if(!isComponent(target)||e.isLocked(sourceId)||e.isHidden(sourceId)||host.covered(sourceId)){
      error.textContent=tr("引用的脚本已移除、隐藏或锁定");return;
    }
    jump(target,line);
  }
  function preview(){
    if(hasDraft()){error.textContent=tr("请先保存或还原事件脚本再预览");return;}
    try{openSheet(host,item);}catch(err){error.textContent=(err as Error).message;}
  }
  function create(key:Page){
    if(key==="debug"){
      const graphics=el("div","","mi-row");
      graphics.append(attachmentTools(host,item,hasDraft));
      if(host.sampleFrames)graphics.append(btn(tr("画面预览"),preview,"mc-sheet-open"));
      debug=runtimeInspector(item,actions.runtime!,goToLine,graphics);
      return debug.root;
    }
    if(key==="reuse")return appPackageTools(host,item,goToLine,hasDraft);
    return source=codeSection(host,item,actions,drafts,mark,goToLine);
  }
  let top=0;
  function open(key:Page,line?:number){
    if(!links.has(key))return;
    if(space.hidden){
      top=panel.scrollTop;
      const options=panel.querySelector<HTMLDetailsElement>(".mc-layout-options");
      if(options)options.open=false;
    }
    error.textContent="";
    space.hidden=false;
    panel.classList.add("mc-developing");
    if(!pages.has(key)){
      const content=create(key);pages.set(key,content);error.before(content);
    }
    for(const [name,node] of pages)node.hidden=name!==key;
    for(const [name,link] of links)link.setAttribute("aria-pressed",String(key===name));
    if(key==="debug")debug?.refresh();
    panel.scrollTop=0;
    links.get(key)?.focus({preventScroll:true});
    if(line!==undefined)source?.goToLine(line);
    reveal();
  }
  function dispose(){space.hidden=true;panel.classList.remove("mc-developing");}
  function close(){
    if(space.hidden)return false;
    dispose();panel.scrollTop=top;
    entry.focus({preventScroll:true});
    if(hasDraft())host.notify(tr("脚本草稿保留在本次画板会话中，重新打开开发工作台可继续编辑"));
    return true;
  }
  return {space,entry,open,close,dispose,hasDraft,canReuse,inspect(){if(!space.hidden)debug?.refresh();}};
}

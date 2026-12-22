import {optionLabel,tr} from "../i18n.ts";
import {useLayoutEffect,useRef,useState} from "react";
import {packageNames,requires,saveLatexSettings,selectPackages,texPackages,type LatexSettings} from "../latex.ts";
import {useView,useWorkspace} from "./Controls.tsx";

export function LatexEntry(){
  const ui=useWorkspace(),status=useView(ui.latexStatus);
  return <button type="button" className="latex-entry" aria-haspopup="dialog" aria-label={tr("LaTeX 公式")}
    onClick={event=>{
      const menu=event.currentTarget.closest<HTMLDetailsElement>("#diagnostics");
      if(menu){menu.open=false;menu.querySelector("summary")?.focus({preventScroll:true});}
      ui.latexDialog.set(true);
    }}>
    <svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
      <path d="M18 7V4H6l7 8-7 8h12v-3"/>
    </svg>{tr("LaTeX 公式")}<span>{{off:tr("关"),loading:tr("加载中"),ready:tr("已开启"),failed:tr("加载失败")}[status]}</span>
  </button>;
}

export function LatexDialog(){
  return useView(useWorkspace().latexDialog)?<LatexEditor/>:null;
}

function LatexEditor(){
  const ui=useWorkspace(),settings=useView(ui.latex),status=useView(ui.latexStatus);
  const {enabled,packages}=settings,dialog=useRef<HTMLDialogElement>(null);
  const [saved,markSaved]=useState(true);
  useLayoutEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    return ()=>el.close();
  },[]);
  function apply(next:LatexSettings){
    ui.latex.set(next);
    markSaved(saveLatexSettings(next));
  }
  const sections=new Set(packageNames.map(name=>texPackages[name][0]));
  return <dialog id="latex-settings" ref={dialog} className="workspace-dialog workspace-overlay"
    aria-labelledby="latex-title" onClose={()=>ui.latexDialog.set(false)} onKeyDown={e=>e.stopPropagation()}>
    <div className="overlay-heading">
      <h2 id="latex-title">{tr("LaTeX 公式")}</h2>
      <button type="button" className="icon-button overlay-close" aria-label={tr("关闭公式设置")} onClick={()=>dialog.current?.close()}>
        <svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-close"/></svg>
      </button>
    </div>
    <button type="button" id="latex-enabled" className="view-snap" role="switch" aria-checked={enabled}
      onClick={()=>apply({...settings,enabled:!enabled})}>
      <span>{tr("在 Markdown 文档中排版公式")}</span><span className="view-switch" aria-hidden="true"/>
    </button>
    <p role="status">{status==="failed"?<>{tr("公式加载失败，已保留原文。")}<button type="button" className="button" onClick={()=>apply({...settings})}>{tr("重试")}</button></>:
      status==="loading"?tr("正在加载本地公式组件…"):enabled?tr("已启用基础命令和 ")+packages.length+tr(" 个扩展包。勾选后立即生效。"):tr("默认关闭。开启后才会加载公式组件，关闭时显示 LaTeX 源文。")}</p>
    {!saved&&<p role="alert">{tr("无法保存偏好设置，此次更改仅在当前窗口生效。")}</p>}
    {enabled&&<div className="latex-packages" aria-label={tr("扩展包")} role="group">
      {Array.from(sections,section=><section key={section}>
        <h3 className="overlay-label">{optionLabel(section)}</h3>
        <div>{packageNames.filter(name=>texPackages[name][0]===section).map(name=>
          <label key={name}>
            <input type="checkbox" value={name} aria-label={name} checked={packages.includes(name)}
              onChange={event=>apply({enabled,packages:selectPackages(packages,name,event.target.checked)})}/>
            <span><strong>{name}</strong>{optionLabel(texPackages[name][1])}{requires[name]&&tr("（需 ")+requires[name]+"）"}</span>
          </label>)}</div>
        {section==="常用公式"&&packages.includes("physics")&&<p>{tr("physics 会把 \\div 改为散度。除号可用 \\divsymbol。")}</p>}
      </section>)}
    </div>}
  </dialog>;
}

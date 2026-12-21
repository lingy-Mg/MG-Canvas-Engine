import {useState} from "react";
import {dockTools,orderedTools,sameDockLayout,type DockSettings,type SavedDockLayout} from "../dock-preferences.ts";
import {HeaderGlyph} from "./GlyphLibrary.tsx";

type Props={
  settings:DockSettings;
  edit:(layout:SavedDockLayout)=>void;
  load:(layout:SavedDockLayout)=>void;
};

export function DockLayouts({settings,edit,load}:Props){
  if(!settings.layouts.length)return <div className="dock-empty">
    <HeaderGlyph name="layers"/>用「保存方案」记住当前工具、顺序和显示设置。
  </div>;
  return <div className="dock-saved" role="group" aria-label="我的方案">
    {settings.layouts.map(layout=>{
      const {name,hidden,order}=layout;
      const first=orderedTools(order).filter(tool=>!hidden.includes(tool.id)).slice(0,3);
      const count=dockTools.filter(tool=>!hidden.includes(tool.id)).length;
      const match=sameDockLayout(layout,settings);
      return <div key={name} data-current={match||undefined}>
        <button type="button" data-layout={name} aria-pressed={match} onClick={()=>load(layout)} title={name}>
          <strong>{match&&<HeaderGlyph name="check"/>}<span>{name}</span></strong>
          <small>{first.map(tool=><HeaderGlyph key={tool.id} name={tool.icon}/>)}{count} 项</small>
        </button>
        <button type="button" className="icon-button" data-edit-layout={name} aria-label={"编辑方案 "+name}
          title="改名、更新或删除" onClick={()=>edit(layout)}><HeaderGlyph name="edit"/></button>
      </div>;
    })}
  </div>;
}

export function LayoutForm({settings,original,finish}:{
  settings:DockSettings;original:SavedDockLayout|null;finish:(layouts?:readonly SavedDockLayout[])=>void;
}){
  const [value,setValue]=useState(original?.name??"");
  const [replace,setReplace]=useState(false);
  const name=value.trim(),duplicate=settings.layouts.some(layout=>layout!==original&&layout.name===name);
  const canReplace=original&&!sameDockLayout(original,settings);
  function save(){
    if(!name||duplicate)return;
    const {hidden,order}=original&&!replace?original:settings;
    const next={name,hidden,order};
    finish(original?settings.layouts.map(layout=>layout===original?next:layout):[next,...settings.layouts]);
  }
  return <form className="dock-layout-form" onSubmit={e=>{e.preventDefault();save();}}>
    <div>
      <input className="flat-input" aria-label="方案名称" placeholder="方案名称" maxLength={24} value={value}
        aria-invalid={duplicate} autoFocus onFocus={e=>e.currentTarget.select()} onChange={e=>setValue(e.target.value)}
        onKeyDown={e=>{if(e.key==="Enter"&&(e.nativeEvent.isComposing||e.keyCode===229))e.preventDefault();}}/>
      {original&&<button type="button" className="icon-button" data-delete-layout="" aria-label="删除方案" title="删除方案，可撤销"
        onClick={()=>finish(settings.layouts.filter(layout=>layout!==original))}><HeaderGlyph name="delete"/></button>}
      <button type="button" className="flat" onClick={()=>finish()}>返回</button>
      <button type="submit" className="button" disabled={!name||duplicate}>{original?"完成":"保存"}</button>
    </div>
    {duplicate?<small role="alert">已有同名方案，请换个名称。</small>:canReplace?
      <label><input type="checkbox" checked={replace} onChange={e=>setReplace(e.target.checked)}/>同时用当前预览更新这套方案</label>:
      <small>点击下方「应用」后，方案会保存到本机。</small>}
  </form>;
}

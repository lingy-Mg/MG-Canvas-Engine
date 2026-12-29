import {useId,useState} from "react";
import {tr} from "../i18n.ts";
import type {Setting,SettingsGroup,SettingsSurface} from "../settings-catalog.ts";
import {useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";
import {SettingsField} from "./SettingsFields.tsx";

export function ModeSwitch({lite=false,close}:{lite?:boolean;close:()=>void}){
  const ui=useWorkspace();
  return <div className="settings-mode" role="group" aria-label={tr("工作台模式")}>
    {[true,false].map(isLite=>{
      const current=isLite===lite,label=isLite?tr("轻量模式"):tr("专业模式");
      const action=isLite?tr("切换到轻量模式"):tr("切换到专业模式");
      return <button key={label} type="button" id={current?undefined:"switch-workspace-mode"}
        aria-pressed={current} aria-label={current?label:action} title={current?label:action} disabled={current}
        onClick={event=>{close();ui.dispatch("switch-workspace-mode","click",event.nativeEvent);}}>
        {label}
      </button>;
    })}
  </div>;
}

type Props={
  group:SettingsGroup;surface:SettingsSurface;items?:Set<Setting["id"]>;compact?:boolean;
  origin?:string;onReveal?:(id:Setting["id"])=>void;
};

export function SettingsSection({group,surface,items,compact,origin,onReveal}:Props){
  const id=useId(),[expanded,setExpanded]=useState(false);
  const first=group.items[0].id;
  const match=group.items.find(item=>!items||items.has(item.id));
  const folded=(!!group.fold||compact&&first==="background")&&!origin;
  const scope=first==="drawingTheme"?tr("随画板保存"):first==="background"?tr("保存在本机"):undefined;
  return <div className="settings-group" data-group={first} hidden={!match}>
    {folded?<button type="button" className="settings-disclosure" aria-expanded={expanded} aria-controls={id}
      onClick={()=>setExpanded(!expanded)}>
      <HeaderGlyph name={first==="background"?"image":"window-restore"}/><span>{group.title}<small>{group.fold}</small></span><HeaderGlyph name="chevron"/>
    </button>:!compact&&<h3>
      {origin&&<button type="button" title={tr("查看所在分类")}
        onClick={()=>{if(match){setExpanded(true);onReveal?.(match.id);}}}>{origin}<HeaderGlyph name="chevron"/></button>}
      {group.title}
      {scope&&<small>{scope}</small>}
    </h3>}
    <div className="settings-fields" id={id} hidden={folded&&!expanded}>
      {group.items.map(item=><SettingsField key={item.id} item={item} surface={surface} compact={compact}
        visible={(!folded||expanded)&&(!items||items.has(item.id))} searching={!!origin}/>)}
    </div>
  </div>;
}

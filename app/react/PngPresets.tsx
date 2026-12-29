import {useState,type Ref} from "react";
import {BOARD_PNG_SCALES,PNG_LONG_EDGES,type PngResolution} from "../../features/png-layout.ts";
import {tr} from "../i18n.ts";
import {maxPresets,readPngPresets,savePngPresets,type PngPreset,type PngSettings} from "../png-presets.ts";

export function PngPresets({scale,settings,choose,apply,valid,report}:{
  scale:Ref<HTMLSelectElement>;settings:PngSettings;choose:(size:PngResolution|"custom")=>void;
  apply:(preset:PngPreset)=>void;valid:boolean;report:(error:string)=>void;
}){
  const [list,setList]=useState(readPngPresets);
  const [name,setName]=useState<string>();
  const {size,kind,color,grid,texture,padding}=settings;
  const matched=list.findIndex(p=>JSON.stringify(p.size)===JSON.stringify(size)&&p.padding===padding&&
    p.kind===kind&&(kind!=="solid"||p.color===color)&&(kind!=="current"||p.grid===grid&&(p.texture??true)===(texture??true)));
  const long=typeof size!=="number"&&"long" in size?size.long:undefined;
  const value=matched>=0?"preset-"+matched:long?"long-"+long:typeof size==="number"?size:"custom";
  const update=(next:PngPreset[])=>{
    if(!savePngPresets(next)){report(tr("无法写入本机预设，请检查存储空间。"));return;}
    setList(next);setName(undefined);report("");
  };
  const trimmed=name?.trim()??"";
  const existing=list.find(p=>p.name===trimmed);
  const save=()=>{
    if(!trimmed||!valid)return;
    if(!existing&&list.length>=maxPresets){report(tr("最多保存 24 个预设，请先删除一个。"));return;}
    update([{name:trimmed,...settings},...list.filter(p=>p!==existing)]);
  };
  return <>
    <div className="png-preset-label">
      <label htmlFor="png-export-scale">{tr("尺寸预设")}</label>
      <button type="button" aria-expanded={name!==undefined} onClick={()=>setName(name===undefined?list[matched]?.name??"":undefined)}>
        {name!==undefined?tr("取消"):matched>=0?tr("管理预设"):tr("保存预设")}</button>
    </div>
    <select id="png-export-scale" ref={scale} aria-label={tr("尺寸预设")+" / "+tr("导出倍率")} aria-describedby="png-export-size" value={value}
      onChange={e=>{
        const v=e.target.value;
        setName(undefined);
        if(v.startsWith("preset-"))apply(list[Number(v.slice(7))]);
        else if(v.startsWith("long-"))choose({long:Number(v.slice(5))});
        else choose(v==="custom"?v:Number(v));
      }}>
      {!!list.length&&<optgroup label={tr("本机预设")}>
        {list.map((p,index)=><option key={index} value={"preset-"+index}>{p.name}</option>)}
      </optgroup>}
      <optgroup label={tr("导出倍率")}>
        {BOARD_PNG_SCALES.map(n=><option key={n} value={n}>{n*100}%（{n}×）</option>)}
      </optgroup>
      <optgroup label={tr("按长边等比缩放")}>
        {[...PNG_LONG_EDGES,...(long&&!PNG_LONG_EDGES.some(n=>n===long)?[long]:[])].map(n=>
          <option key={n} value={"long-"+n}>{tr("长边 ")}{n} px</option>)}
      </optgroup>
      <option value="custom">{tr("自定尺寸")}</option>
    </select>
    {name!==undefined&&<div className="png-save-preset">
      <input autoFocus id="png-preset-name" type="text" aria-label={tr("预设名称")} placeholder={tr("预设名称")}
        value={name} maxLength={32} onChange={e=>setName(e.target.value)}
        onKeyDown={e=>{if(e.key==="Enter"&&!e.nativeEvent.isComposing){e.preventDefault();save();}}}/>
      {existing&&<button type="button" onClick={()=>update(list.filter(p=>p!==existing))}>{tr("删除")}</button>}
      <button type="button" disabled={!valid||!trimmed} onClick={save}>{existing?tr("更新预设"):tr("保存")}</button>
      <small>{tr("将尺寸、背景和留白保存到本机。")}</small>
    </div>}
  </>;
}

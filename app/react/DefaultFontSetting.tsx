import {tr} from "../i18n.ts";
import {useEffect,useState,useSyncExternalStore} from "react";
import {isTauri} from "@tauri-apps/api/core";
import {isLocalFontName,isTextFamily,textFamilies} from "../../core/text-style.ts";
import {defaultFont,fontChoice} from "../../platform/text-metrics.ts";
import {cachedFonts,installedFamilies} from "../../platform/local-fonts.ts";
import {saveDefaultFont,subscribeDefaultFont} from "../default-font.ts";
import {quickFontName} from "../font-presets.ts";
import {HeaderGlyph} from "./GlyphLibrary.tsx";

export function DefaultFontSetting({label}:{label:string}){
  const family=useSyncExternalStore(subscribeDefaultFont,defaultFont);
  const [installed,setInstalled]=useState(cachedFonts);
  const [loading,setLoading]=useState(false),[manual,setManual]=useState(false);
  const [notice,setNotice]=useState("");
  async function load(){
    setLoading(true);
    try{setInstalled(await installedFamilies());setManual(false);}
    catch{setManual(true);}
    finally{setLoading(false);}
  }
  useEffect(()=>{if(isTauri()&&!cachedFonts())void load();},[]);
  function choose(value:string){
    if(!isTextFamily(value)||value==="system")return;
    setNotice(saveDefaultFont(value)?"":tr("无法保存到本机，设置仅在当前窗口有效。"));
  }
  return <div className="default-font-setting">
    <label className="settings-row">
      <span>{label}</span>
      <span className="settings-select">
        <select id="global-default-font" aria-label={label} value={family} onChange={e=>choose(e.currentTarget.value)}>
          <optgroup label={tr("内置字体")}>
            {textFamilies.filter(f=>f!=="system").map(f=>
              <option key={f} value={f} style={{fontFamily:fontChoice(f).stack}}>{quickFontName(f)}</option>)}
          </optgroup>
          <optgroup label={tr("本机字体")}>
            {family.startsWith("local:")&&!installed?.includes(family.slice(6))&&
              <option value={family}>{quickFontName(family)}</option>}
            {installed?.map(name=><option key={name} value={"local:"+name}>{name}</option>)}
          </optgroup>
        </select>
        <HeaderGlyph name="chevron"/>
      </span>
    </label>
    <div className="default-font-preview">
      <span aria-hidden="true" style={{fontFamily:fontChoice(family).stack}}>{tr("山高水长 Aa 123")}</span>
      <button type="button" disabled={loading} onClick={load}>{loading?tr("读取中…"):installed?tr("刷新列表"):tr("读取本机字体")}</button>
    </div>
    {manual&&<form onSubmit={event=>{
      event.preventDefault();
      const name=String(new FormData(event.currentTarget).get("family")).trim();
      if(isLocalFontName(name))choose("local:"+name);
      else setNotice(tr("请检查字体名称"));
    }}>
      <input name="family" aria-label={tr("本机字体名称")} maxLength={128} placeholder={tr("输入已安装的字体名称")}/>
      <button type="submit">{tr("应用")}</button>
    </form>}
    <p>{tr("新建对象和已选「默认」的文字会跟随此设置。单独指定的字体保持不变。")}</p>
    {notice&&<p role="status">{notice}</p>}
  </div>;
}

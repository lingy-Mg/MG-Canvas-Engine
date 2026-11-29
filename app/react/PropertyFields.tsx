import React,{memo,useLayoutEffect,useRef} from "react";
import type {CSSProperties} from "react";
import type {PropertyWidget} from "../property-view.ts";
import {isStructuredMindLayout} from "../../core/document.ts";
import type {StructuredMindLayout} from "../../core/document.ts";
import {textFamilies} from "../../core/text-style.ts";
import {fontChoices} from "../../platform/text-metrics.ts";
import {mindPalette} from "../../scene/mindmap-palette.ts";

const layoutGlyphs:Record<StructuredMindLayout,{branches:string;topics:string}>={
  tree:{branches:"M8 5v11h12 M8 10h6",topics:"M5 4h11 M14 10h11 M20 16h11"},
  logic:{branches:"M10 10h5 M15 4v12 M15 4h5 M15 16h5 M27 4h3 M27 16h3",topics:"M3 10h7 M20 4h7 M20 16h7 M30 4h5 M30 16h5"},
  org:{branches:"M19 4v6 M8 14v-4h22v4 M19 10v4",topics:"M14 4h10 M4 15h8 M15 15h8 M26 15h8"},
  bracket:{branches:"M22 2c-3 0-4 1-4 4v1c0 2-1 3-3 3 2 0 3 1 3 3v1c0 3 1 4 4 4",topics:"M3 10h8 M25 5h10 M25 10h8 M25 15h11"},
  "tree-table":{branches:"M4 2h30v16H4z M15 2v16 M4 7h30 M4 13h30 M7 4v11h4 M7 10h4",topics:"M19 4.5h9 M19 10h11 M19 15.5h8"},
  grid:{branches:"M5 5h11v4H5z M22 5h11v4H22z M5 13h11v4H5z M22 13h11v4H22z",topics:"M8 7h5 M25 7h5 M8 15h5 M25 15h5"},
  fishbone:{branches:"M4 10h24 M8 4l6 6 M15 16l6-6 M21 4l6 6",topics:"M4 4h4 M11 16h4 M17 4h4 M28 10h7"},
  timeline:{branches:"M3 10h32 M10 10v-6 M19 10v6 M28 10v-6",topics:"M7 4h6 M16 16h6 M25 4h6"},
  matrix:{branches:"M4 2h30v16H4z M13 2v16 M24 2v16 M4 8h30 M4 13h30",topics:"M16 5h5 M27 5h4 M7 10.5h3 M7 15.5h3"},
};
function MindLayoutGlyph({layout}:{layout:string}){
  if(!isStructuredMindLayout(layout))return <span className="mind-layout-icon" data-layout={layout} aria-hidden="true"><i/></span>;
  const {branches,topics}=layoutGlyphs[layout];
  return <svg width="38" height="20" viewBox="0 0 38 20" aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path d={branches}/><path d={topics} strokeWidth="3"/>
  </svg>;
}

function MindSwatches({theme}:{theme:string}){
  const light=mindPalette(theme).branches,dark=mindPalette(theme,"dark").branches;
  return <span className="mind-swatches" aria-hidden="true">{light.map((branch,i)=><span key={i}
    style={{"--swatch-light":branch.line,"--swatch-dark":dark[i].line} as CSSProperties}/>)}</span>;
}

function Disclosure({field}:{field:Extract<PropertyWidget,{kind:"disclosure"}>}){
  const content=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{content.current!.append(...field.parts);},[field]);
  return <details className={field.className}><summary>{field.label}</summary><div ref={content} style={{display:"contents"}}/></details>;
}

/** Uncontrolled field values are synchronized by the current document transaction or the native IME. */
export const PropertyField=memo(function PropertyField({field:f}:{field:PropertyWidget}){
  switch(f.kind){
    case "number":return <label><span>{f.caption}</span><input name={f.name} type="number" step="any" required aria-label={f.caption}
      min={f.min} max={f.max} defaultValue={f.value}/></label>;
    case "radio":return <fieldset className="property-choice"><legend>{f.caption}</legend><div className="choice-strip">
      {f.values.map(([value,title])=><label key={value}><input type="radio" name={f.name} value={value} defaultChecked={value===f.initial}
        onChange={e=>f.change(e.currentTarget)}/><span>{title}</span></label>)}</div></fieldset>;
    case "color":return <div className="appearance-paint"><label><span>{f.caption}</span><input type="text" name={f.name} spellCheck={false}
      autoComplete="off" placeholder={f.placeholder??"#RRGGBB"} title={f.allowTransparent?"输入六位十六进制颜色或 transparent，或使用选色器":"输入六位十六进制颜色，或使用选色器"}
      aria-label={f.caption}/></label><label className="paint-choice" title={"选择"+f.caption}><span className="paint-chip" aria-hidden="true"/>
        <input type="color" name={f.name+"Picker"} aria-label={"选择"+f.caption}/></label></div>;
    case "stroke-presets":return <div className="format-stroke-presets" role="group" aria-label="常用描边颜色">
      {f.colors.map(([label,color])=><button type="button" key={color} className="format-swatch" style={{"--swatch":color} as CSSProperties}
        data-shape-stroke={color} title={"边框"+label} aria-label={"边框"+label}/>)}
    </div>;
    case "font":return <details className="font-picker"><summary><span>字体</span><strong>{fontChoices[f.initial].label}</strong>
      <span className="font-sample" style={{fontFamily:fontChoices[f.initial].stack}}>中文 Ag 09</span></summary><div className="font-options">
        {[false,true].map(serif=><fieldset key={String(serif)}><legend>{serif?"衬线":"无衬线"}</legend>
          {textFamilies.filter(f=>fontChoices[f].serif===serif).map(family=><label key={family}>
            <input type="radio" name="textFamily" value={family} defaultChecked={family===f.initial}/><span>{fontChoices[family].label}</span>
            <span aria-hidden="true" style={{fontFamily:fontChoices[family].stack}}>中文 Ag 09</span></label>)}</fieldset>)}</div></details>;
    case "image-options":return <div className="ratio-options"><label className="format-toggle"><span>锁定比例</span>
      <input type="checkbox" name="imageAspectLock" aria-label="锁定图片宽高比"/></label>
      <button type="button" className="button">恢复原始比例</button>
      <label className="format-toggle"><span>阴影</span><input type="checkbox" name="imageShadow" aria-label="图片阴影"/></label></div>;
    case "switch":return <label className="property-switch"><span>{f.caption}</span><input type="checkbox" name={f.name} aria-label={f.caption}/></label>;
    case "input":{
      const input=<input type={f.type??"text"} name={f.name} aria-label={f.label} placeholder={f.placeholder} className={f.className}
        min={f.min} max={f.max} step={f.type==="range"?1:undefined} inputMode={f.inputMode}/>;
      return f.caption?<label><span>{f.caption}</span>{input}</label>:input;
    }
    case "select":return <label><span>{f.caption}</span><select name={f.name} aria-label={f.caption}>
      {f.values.map(([value,label])=><option value={value} key={value}>{label}</option>)}
    </select></label>;
    case "textarea":return <label className="mind-cell-input"><span>{f.caption}</span>
      <textarea name={f.name} maxLength={f.maxLength} aria-label={f.caption} rows={2}/></label>;
    case "routes":return <div className="connector-routes" role="group" aria-label="连线走线">
      <button type="button" data-route="curve">曲线</button><button type="button" data-route="orthogonal">折线</button><span className="format-caption">当前为直线</span></div>;
    case "stepper":return <div className="mind-number"><label htmlFor={"field-"+f.name}>{f.caption}</label><div className="mind-stepper">
      <button type="button" aria-label={"减小"+f.caption}>−</button><input id={"field-"+f.name} name={f.name} type="number" required aria-label={f.caption}
        min={f.min} max={f.max} step="1" inputMode="numeric"/><button type="button" aria-label={"增大"+f.caption}>+</button></div></div>;
    case "mind-choice":return <fieldset className="mind-choice"><legend>{f.caption}</legend><div className="mind-choice-grid">
      {Object.entries(f.values).map(([v,title])=><label key={v}><input type="radio" name={f.name} value={v}/><span className="mind-choice-card">
        {f.setting==="theme"?<MindSwatches theme={v}/>:f.setting==="layout"?<MindLayoutGlyph layout={v}/>:
          <span className="mind-skin-icon" data-skin={v} aria-hidden="true"/>}<span>{title}</span></span></label>)}</div></fieldset>;
    case "disclosure":return <Disclosure field={f}/>;
    case "action":return <button type="button" className={f.className??"button"} disabled={f.disabled} title={f.title} aria-label={f.title} onClick={f.run}>{f.label}</button>;
  }
});

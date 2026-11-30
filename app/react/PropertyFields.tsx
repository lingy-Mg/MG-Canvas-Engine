import React,{memo,useLayoutEffect,useRef} from "react";
import type {CSSProperties} from "react";
import type {PropertyWidget} from "../property-view.ts";
import {isMindLayout,type MindLayout} from "../../core/document.ts";
import {textFamilies} from "../../core/text-style.ts";
import {fontChoices} from "../../platform/text-metrics.ts";
import {mindPalette} from "../../scene/mindmap-palette.ts";

// All twelve previews use the same drawing area and inherit the button state color.
const layoutGlyphs:Record<MindLayout,string>={
  left:"M25 7h8v6h-8z M25 10h-5q-3 0-4-3t-5-3H5 M20 10q-3 0-4 3t-5 3H5",
  balanced:"M15 7h8v6h-8z M15 10c-5 0-4-6-10-6 M15 10c-5 0-4 6-10 6 M23 10c5 0 4-6 10-6 M23 10c5 0 4 6 10 6",
  right:"M5 7h8v6H5z M13 10h5q3 0 4-3t5-3h6 M18 10q3 0 4 3t5 3h6",
  tree:"M5 3h11 M8 6v9h9 M8 9h9 M20 9h12 M20 15h12",
  logic:"M5 8h7v4H5z M12 10h6 M18 4v12 M18 4h5m3 0h7 M18 10h5m3 0h7 M18 16h5m3 0h7",
  org:"M15 2h8v4h-8z M19 6v7 M8 13V9h22v4 M5 14h6v3H5z M16 14h6v3h-6z M27 14h6v3h-6z",
  bracket:"M5 10h8 M21 2q-3 0-3 4t-4 4q4 0 4 4t3 4 M24 4h9 M24 10h7 M24 16h9",
  "tree-table":"M5 2h28v16H5z M17 2v16 M17 7h16 M17 12h16 M8 5v9h5 M8 9h5",
  grid:"M5 3h12v5H5z M21 3h12v5H21z M5 12h12v5H5z M21 12h12v5H21z",
  fishbone:"M5 10h22 M10 3l6 7 M12 17l6-7 M20 3l6 7 M27 7h6v6h-6z",
  timeline:"M5 10h28 M10 10V4h5 M19 10v6h5 M28 10V4h5",
  matrix:"M5 2h28v16H5z M13 2v16 M23 2v16 M5 7h28 M5 12h28 M7.5 4.5h3",
};
function MindLayoutGlyph({layout}:{layout:string}){
  if(!isMindLayout(layout))return null;
  return <svg width="38" height="20" viewBox="0 0 38 20" aria-hidden="true" fill="none"
    stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
    <path d={layoutGlyphs[layout]}/>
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

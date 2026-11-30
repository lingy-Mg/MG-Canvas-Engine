import React,{memo,useLayoutEffect,useRef} from "react";
import type {CSSProperties} from "react";
import type {PropertyWidget} from "../property-view.ts";
import {isMindLayout,type MindLayout} from "../../core/document.ts";
import {textFamilies} from "../../core/text-style.ts";
import {fontChoices} from "../../platform/text-metrics.ts";
import {mindPalette} from "../../scene/mindmap-palette.ts";

type GlyphTopic=[x:number,y:number,width:number,height:number];

const layoutGlyphs:Record<MindLayout,{structure?:string;topics:GlyphTopic[]}>={
  left:{
    structure:"M25 10h-5q-3 0-4-3t-5-3h-1 M20 10q-3 0-4 3t-5 3h-1",
    topics:[[25,7,8,6],[5,2.5,6,3],[5,14.5,6,3]],
  },
  balanced:{
    structure:"M15 10c-4 0-4-6-7-6 M15 10c-4 0-4 6-7 6 M23 10c4 0 4-6 7-6 M23 10c4 0 4 6 7 6",
    topics:[[15,7,8,6],[5,2.5,5,3],[5,14.5,5,3],[28,2.5,5,3],[28,14.5,5,3]],
  },
  right:{
    structure:"M13 10h5q3 0 4-3t5-3h1 M18 10q3 0 4 3t5 3h1",
    topics:[[5,7,8,6],[27,2.5,6,3],[27,14.5,6,3]],
  },
  tree:{
    structure:"M8 3v12h9 M8 9h9",
    topics:[[5,1.5,11,3],[16,7.5,16,3],[16,13.5,16,3]],
  },
  logic:{
    structure:"M12 10h6 M18 4v12 M18 4h7 M18 10h7 M18 16h7",
    topics:[[5,7.5,7,5],[24,2.5,9,3],[24,8.5,9,3],[24,14.5,9,3]],
  },
  org:{
    structure:"M19 6v8 M8 14V9h22v5",
    topics:[[15,2,8,4],[5,13.5,6,4],[16,13.5,6,4],[27,13.5,6,4]],
  },
  bracket:{
    structure:"M21 2q-3 0-3 4t-4 4q4 0 4 4t3 4",
    topics:[[5,8.5,8,3],[24,2.5,9,3],[24,8.5,7,3],[24,14.5,9,3]],
  },
  "tree-table":{
    structure:"M8.5 7v9h4.5 M8.5 11.5H13 M17.5 4.5v13",
    topics:[[5,2,28,2.5],[7,6,4,2.5],[12,10.25,3.5,2.5],[12,14.75,3.5,2.5],
      [20.5,6,12.5,2.5],[20.5,10.25,12.5,2.5],[20.5,14.75,12.5,2.5]],
  },
  grid:{
    topics:[[5,3,12,5],[21,3,12,5],[5,12,12,5],[21,12,12,5]],
  },
  fishbone:{
    structure:"M5 10h22 M10 3l6 7 M12 17l6-7 M20 3l6 7",
    topics:[[27,7,6,6]],
  },
  timeline:{
    structure:"M5 10h28 M10 10V4 M19 10v6 M28 10V4",
    topics:[[10,2.5,5,3],[19,14.5,5,3],[28,2.5,5,3]],
  },
  matrix:{
    topics:[[5,2,8,4],[15,2,8,4],[25,2,8,4],
      [5,8,8,4],[15,8,8,4],[25,8,8,4],
      [5,14,8,4],[15,14,8,4],[25,14,8,4]],
  },
};
function MindLayoutGlyph({layout}:{layout:string}){
  if(!isMindLayout(layout))return null;
  const {structure,topics}=layoutGlyphs[layout];
  return <svg className="mind-layout-glyph" width="46" height="24" viewBox="0 0 38 20" aria-hidden="true">
    {structure&&<path d={structure} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>}
    <g fill="currentColor">
      {topics.map(([x,y,width,height])=><rect key={x+":"+y} x={x} y={y} width={width} height={height} rx="0.8"/>)}
    </g>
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

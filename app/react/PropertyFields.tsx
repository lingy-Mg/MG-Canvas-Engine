import {optionLabel,tr} from "../i18n.ts";
import React,{memo} from "react";
import type {CSSProperties} from "react";
import type {PropertyWidget} from "../property-view.ts";
import {ConnectorSample} from "./ConnectorTools.tsx";
import {HeaderGlyph} from "./HeaderCanvasActions.tsx";
import {isMindLayout,type MindLayout} from "../../core/document.ts";
import {textFamilies} from "../../core/text-style.ts";
import {defaultQuickFonts,quickFontName} from "../font-presets.ts";
import {fontChoices} from "../../platform/text-metrics.ts";
import {mindPalette} from "../../scene/mindmap-palette.ts";
import {sectionColors} from "../../scene/section-layout.ts";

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
  return <i className="mind-swatches" aria-hidden="true">{light.map((branch,i)=><i key={i}
    style={{"--swatch-light":branch.line,"--swatch-dark":dark[i].line} as CSSProperties}/>)}</i>;
}

function MindReset(){
  return <button type="button" className="mind-reset"><HeaderGlyph name="reset"/></button>;
}

/** Uncontrolled field values are synchronized by the current document transaction or the native IME. */
export const PropertyField=memo(function PropertyField({field:f}:{field:PropertyWidget}){
  switch(f.kind){
    case "number":{
      const input=<input name={f.name} id={f.increment&&!f.symbol?"field-"+f.name:undefined} type="number" step="any" required aria-label={f.caption}
        min={f.min} max={f.max} defaultValue={f.value}/>;
      if(f.symbol)return <label className="geometry-value" title={f.caption}><span>{f.symbol}</span>{input}</label>;
      if(!f.increment)return <label><span>{f.caption}</span>{input}</label>;
      return <div className="property-number"><label htmlFor={"field-"+f.name}>{f.caption}</label>
        <div className="number-controls">
          <button className="number-adjust" type="button" aria-label={tr("减小")+f.caption}><HeaderGlyph name="minus"/></button>
          {input}
          <button className="number-adjust" type="button" aria-label={tr("增大")+f.caption}><HeaderGlyph name="plus"/></button>
        </div></div>;
    }
    case "faces":return <div className="property-faces" role="group" aria-label={tr("字形")}>
      {([["Bold",tr("粗体"),"B"],["Italic",tr("斜体"),"I"],["Underline",tr("下划线"),"U"],["Strike",tr("删除线"),"S"]] as const)
        .map(([key,label,letter])=><label key={key} title={label}>
          <input type="checkbox" name={"content"+key} aria-label={label}/><span aria-hidden="true">{letter}</span>
        </label>)}
    </div>;
    case "radio":return <fieldset className="property-choice"><legend>{f.caption}</legend><div className="choice-strip">
      {f.values.map(([value,title])=><label key={value}><input type="radio" name={f.name} value={value} defaultChecked={value===f.initial}
        onChange={e=>f.change(e.currentTarget)}/><span>
          {f.name.startsWith("connector")&&<ConnectorSample value={value}/>}
          {["textAlign","topicAlign","contentAlign","nodeAlign"].includes(f.name)&&<HeaderGlyph name={"topic-align-"+value}/>}
          {f.name==="nodeVerticalAlign"&&<HeaderGlyph name={value}/>}
          {f.name==="section-color"&&<SectionColor color={value as keyof typeof sectionColors}/>}
          {f.name==="mindSkin"&&<i className="mind-skin-icon" data-skin={value} aria-hidden="true"/>}
          {f.name==="mindPalette"&&<MindSwatches theme={value}/>}
          {title}</span></label>)}</div></fieldset>;
    case "color":return <div className="appearance-paint"><label><span>{f.caption}</span><input type="text" name={f.name} spellCheck={false}
      autoComplete="off" placeholder={f.placeholder??"#RRGGBB"} title={f.allowTransparent?tr("输入六位十六进制颜色或 transparent，或使用选色器"):tr("输入六位十六进制颜色，或使用选色器")}
      aria-label={f.caption}/></label><label className="paint-choice" title={tr("选择")+f.caption}><span className="paint-chip" aria-hidden="true"/>
        <input type="color" name={f.name+"Picker"} aria-label={tr("选择")+f.caption}/></label></div>;
    case "paint-presets":return <div className="format-stroke-presets" role="group" aria-label={f.caption+tr("预设")}>
      {f.colors.map(([label,color])=><button type="button" key={color} className="format-swatch" style={{"--swatch":color} as CSSProperties}
        data-shape-stroke={f.paint==="stroke"?color:undefined} data-paint-value={f.paint==="fill"?color:undefined}
        data-text-color={f.paint==="text"?color:undefined}
        title={f.prefix+label} aria-label={f.prefix+label}/>)}
    </div>;
    case "font":return <details className="font-picker" data-custom="family">
      <summary><span>{tr("字体")}</span><strong>{quickFontName(f.initial)}</strong>
        <button type="button" className="font-customize" title={tr("自定义常用字体")}>{tr("自定义")}</button>
      </summary>
      <div className="font-options">
        <div className="font-preset-help" role="status" hidden/>
        <div className="font-favorites" role="group" aria-label={tr("常用字体")}>
          <button type="button" className="font-default" value="system" title={tr("跟随全局默认字体")}>
            <span>{tr("默认")}</span><strong/><small/>
          </button>
          <div className="font-quick">
            {defaultQuickFonts.map(family=>
              <label key={family}><input type="radio" name="textFamily"/>
                <span style={{fontFamily:fontChoices[family].stack}}>{quickFontName(family)}</span></label>)}
          </div>
        </div>
        <div className="font-sample" aria-hidden="true">{tr("山高水长 Aa 123")}</div>
        <select name="fontList" aria-label={tr("全部字体")} defaultValue={f.initial}>
          <option value="" disabled>{tr("选择字体")}</option>
          {[false,true].map(serif=><optgroup key={String(serif)} label={serif?tr("衬线"):tr("无衬线")}>
            {textFamilies.filter(f=>fontChoices[f].serif===serif).map(f=>
              <option key={f} value={f} style={{fontFamily:fontChoices[f].stack}}>{optionLabel(fontChoices[f].label)}</option>)}
          </optgroup>)}
          <optgroup label={tr("本机字体")} hidden/>
        </select>
        <div className="font-source"><button type="button" name="loadFonts">{tr("读取本机字体")}</button>
          <span role="status"/></div>
        <div className="font-manual" hidden><input name="localName" aria-label={tr("本机字体名称")} maxLength={128} placeholder={tr("输入已安装的字体名称")}/>
          <button type="button">{tr("应用")}</button></div>
        <div className="font-preset-actions" hidden>
          <button type="button" name="resetFonts">{tr("恢复默认")}</button>
          <button type="button" name="saveFonts">{tr("保存预设")}</button>
        </div>
      </div>
    </details>;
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
    case "mind-adjustment":return <div className="mind-adjustment">
      <label htmlFor={"field-"+f.name}>{f.caption}</label>
      <input className="mind-track" type="range" name={f.name+"Slider"} min={f.min} max={f.max} step="1" aria-label={f.slider}/>
      <label className="mind-value">
        <input id={"field-"+f.name} name={f.name} type="number" required aria-label={f.caption} min={f.min} max={f.max} step="1" inputMode="numeric"/>
        {f.percent&&<span aria-hidden="true">%</span>}
      </label>
      <MindReset/>
    </div>;
    case "topic-measure":return <div className="mind-adjustment topic-measure">
      <label htmlFor={"field-"+f.name}>{f.caption}</label>
      <div className="topic-presets" role="group" aria-label={f.caption+tr("预设")}>
        {f.presets.map(n=><button key={n} type="button" value={n} title={f.caption+" "+n} aria-label={f.caption+" "+n}>
          {f.stroke?<i aria-hidden="true" style={{height:n}}/>:n}
        </button>)}
      </div>
      <div className="mind-value">
        <input id={"field-"+f.name} name={f.name} type="number" aria-label={f.caption} min={f.min} max={f.max}
          step={f.stroke?"any":1} inputMode={f.stroke?"decimal":"numeric"}/>
      </div>
      <MindReset/>
    </div>;
    case "mind-choice":return <fieldset className="mind-choice"><legend>{f.caption}</legend><div className="mind-choice-grid">
      {Object.entries(f.values).map(([v,title])=><label key={v}><input type="radio" name={f.name} value={v}/><span className="mind-choice-card">
        <MindLayoutGlyph layout={v}/><span>{title}</span></span></label>)}</div></fieldset>;
    case "actions":return <>{f.actions.map(action=><button key={action.label} type="button" className="button"
      data-action={action.destructive?"delete":undefined} disabled={action.disabled} onClick={action.run}>{action.label}</button>)}</>;
    case "action":return <button type="button" className={f.className??"button"} disabled={f.disabled} title={f.title} aria-label={f.title} onClick={f.run}>
      {f.glyph&&<HeaderGlyph name={f.glyph}/>}{f.label}
    </button>;
  }
});

function SectionColor({color}:{color:keyof typeof sectionColors}){
  const [light,dark]=sectionColors[color];
  return <i className="section-color" aria-hidden="true" style={{"--swatch-light":light,"--swatch-dark":dark} as CSSProperties}/>;
}

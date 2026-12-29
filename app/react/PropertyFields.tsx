import {optionLabel,tr} from "../i18n.ts";
import React,{memo} from "react";
import type {CSSProperties} from "react";
import type {PropertyWidget} from "../property-view.ts";
import {ConnectorSample} from "./ConnectorTools.tsx";
import {HeaderGlyph} from "./HeaderCanvasActions.tsx";
import {MindLayoutGlyph} from "./MindLayoutPreview.tsx";
import {textFamilies} from "../../core/text-style.ts";
import {defaultQuickFonts,quickFontName} from "../font-presets.ts";
import {fontChoices} from "../../platform/text-metrics.ts";
import {mindPalette} from "../../scene/mindmap-palette.ts";
import {sectionColors} from "../../scene/section-layout.ts";

function MindSwatches({theme}:{theme:string}){
  return <svg className="mind-swatches" width="40" height="16" viewBox="0 0 40 16" aria-hidden="true">
    <g transform="translate(3 0) skewX(-10)">
      {mindPalette(theme).branches.map((branch,i)=>
        <rect key={i} x={i*6} width="7" height="16" rx="2.7" fill={branch.primary.fill}/>)}
    </g>
  </svg>;
}

// The option's caption remains its accessible name and tooltip in the visual inspector.
function mindSymbol(field:string,value:string){
  const key=field.replace(/^branch-/,"");
  if(key==="mindSkin")return <i className="mind-skin-icon" data-skin={value} aria-hidden="true"/>;
  if(key==="mindPalette")return <MindSwatches theme={value}/>;
  if(key==="topicAlign")return <HeaderGlyph name={"topic-align-"+value}/>;
  const icon=(paths:React.ReactNode,flip=false)=><svg className="mi-symbol" aria-hidden="true"
    width="30" height="18" viewBox="0 0 30 18" fill="none" stroke="currentColor" strokeWidth="1.6"
    strokeLinecap="round" strokeLinejoin="round"><g transform={flip?"translate(30 0) scale(-1 1)":undefined}>{paths}</g></svg>;
  switch(key){
    case "mindDensity":{
      const gap=value==="compact"?3.5:value==="default"?5.5:7.5;
      return icon(<path d={`M5 ${9-gap}h20 M5 9h20 M5 ${9+gap}h20`}/>);
    }
    case "topicSide":return icon(value==="auto"?
      <path d="M2 9h26 M6 5l-4 4 4 4 M24 5l4 4-4 4 M12 6h6v6h-6z" fill="currentColor"/>:
      <path d="M5 6h6v6H5z M11 9h14m-4-4 4 4-4 4" fill="currentColor"/>,value==="left");
    case "gridAlignment":return icon(<path d={value==="center"?"M4 3h22 M9 9h12 M6 15h18":"M4 3h22 M4 9h12 M4 15h18"}/>,value==="right");
    case "treeDirection":return icon(<path d="M4 3h9 M6 3v10q0 2 2 2h17 M6 9h16"/>,value==="left");
    case "logicDirection":return icon(<path d="M3 9h21 M14 3v12 M14 3h11 M14 15h11"/>,value==="left");
    case "bracketDirection":return icon(<path d="M3 9h6 M16 2c-4 0 0 7-5 7 5 0 1 7 5 7 M19 3h8 M19 9h6 M19 15h8"/>,value==="left");
    case "orgDirection":return icon(<path transform={value==="up"?"translate(0 18) scale(1 -1)":undefined}
      d="M11 2h8 M15 2v12 M5 14V8h20v6 M2 15h6 M12 15h6 M22 15h6"/>);
    case "fishboneDirection":return icon(<path d="M3 9h18 M7 3l5 6-5 6 M14 3l5 6-5 6 M22 6h5v6h-5z"/>,value==="right");
    case "fishboneFlow":return icon(<path d={value==="paired"?"M2 9h26 M5 2l6 7-6 7 M15 2l6 7-6 7":
      value==="above"?"M2 14h26 M5 4l7 10 M15 4l7 10":"M2 4h26 M5 14l7-10 M15 14l7-10"}/>);
    case "timelineFlow":return icon(<path d={value==="vertical"?"M15 1v16 M15 3h9 M6 9h9 M15 15h9":
      value==="horizontal"?"M2 14h26 M5 14V4 M15 14V4 M25 14V4":"M2 9h26 M5 9V2 M15 9v7 M25 9V2"}/>);
    case "timelineScale":return icon(<>
      <path d="M3 9h24" strokeWidth="1.3"/>
      {(value==="calendar"?[3,8,14,27]:[3,11,19,27]).map(x=>
        <circle key={x} cx={x} cy="9" r="2.2" stroke="none" fill="currentColor"/>)}
    </>);
  }
}

function WrapWidthSample({index}:{index:number}){
  const inset=7-index*2;
  return <svg className="mi-wrap-width" width="24" height="18" viewBox="0 0 24 18" aria-hidden="true"
    fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
    <path d={`M${inset} 2v14 M${24-inset} 2v14`} opacity=".66"/>
    <path d={`M${inset+3} 5H${21-inset} M${inset+3} 9H${21-inset} M${inset+3} 13H${18-inset}`}/>
  </svg>;
}

function MindReset(){
  return <button type="button" className="mind-reset"><HeaderGlyph name="reset"/></button>;
}

/** Uncontrolled field values are synchronized by the current document transaction or the native IME. */
function PropertyNumber({field:f}:{field:Extract<PropertyWidget,{kind:"number"}>}){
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

export const PropertyField=memo(function PropertyField({field:f}:{field:PropertyWidget}){
  switch(f.kind){
    case "number":return <PropertyNumber field={f}/>;
    case "faces":return <div className="property-faces" role="group" aria-label={tr("字形")}>
      {([["Bold",tr("粗体"),"B"],["Italic",tr("斜体"),"I"],["Underline",tr("下划线"),"U"],["Strike",tr("删除线"),"S"]] as const)
        .map(([key,label,letter])=><label key={key} title={label}>
          <input type="checkbox" name={"content"+key} aria-label={label}/><span aria-hidden="true">{letter}</span>
        </label>)}
    </div>;
    case "radio":return <fieldset className="property-choice"><legend>{f.caption}</legend><div className="choice-strip">
      {f.values.map(([value,title])=>{
        const symbol=mindSymbol(f.name,value),caption=symbol?title:undefined;
        return <label key={value} title={caption}><input type="radio" name={f.name} value={value} defaultChecked={value===f.initial}
        title={caption} aria-label={caption}
        onChange={e=>f.change(e.currentTarget)}/><span>
          {f.name.startsWith("connector")&&<ConnectorSample value={value}/>}
          {["textAlign","contentAlign","nodeAlign"].includes(f.name)&&<HeaderGlyph name={"topic-align-"+value}/>}
          {f.name==="nodeVerticalAlign"&&<HeaderGlyph name={value}/>}
          {f.name==="section-color"&&<SectionColor color={value as keyof typeof sectionColors}/>}
          {symbol?<>{symbol}<span className="mi-option-name">{title}</span></>:title}</span></label>;
      })}</div></fieldset>;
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
        {f.presets.map((n,i)=><button key={n} type="button" value={n} title={f.caption+" "+n} aria-label={f.caption+" "+n}>
          {f.sample==="stroke"?<i aria-hidden="true" style={{height:n}}/>:f.sample==="width"?<WrapWidthSample index={i}/>:n}
        </button>)}
      </div>
      <div className="mind-value">
        <input id={"field-"+f.name} name={f.name} type="number" aria-label={f.caption} min={f.min} max={f.max}
          step={f.sample==="stroke"?"any":1} inputMode={f.sample==="stroke"?"decimal":"numeric"}/>
      </div>
      <MindReset/>
    </div>;
    case "mind-glyph":return <MindLayoutGlyph layout={f.layout} preview/>;
    case "mind-choice":return <fieldset className="mind-choice"><legend>{f.caption}</legend><div className="mind-choice-grid">
      {Object.entries(f.values).map(([v,title])=><label key={v} title={title}><input type="radio" name={f.name} value={v} aria-label={title}/><span className="mind-choice-card">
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

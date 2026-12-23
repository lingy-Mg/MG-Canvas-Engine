import {localized,optionLabel,tr} from "../i18n.ts";
import React,{useLayoutEffect,useRef,useState,useSyncExternalStore} from "react";
import type {ButtonHTMLAttributes,CSSProperties,HTMLAttributes,ReactNode} from "react";
import {isLocalFontName,textFamilies} from "../../core/text-style.ts";
import type {TextFamily} from "../../core/text-style.ts";
import {isHexPaint} from "../../core/document.ts";
import {defaultMarkdownFill,defaultStickyFill} from "../../features/card-content.ts";
import type {MarkdownBlock} from "../../features/markdown-format.ts";
import {cachedFonts,installedFamilies} from "../../platform/local-fonts.ts";
import {chosenFont,subscribeDefaultFont} from "../default-font.ts";
import {defaultFont,fontChoice,fontChoices} from "../../platform/text-metrics.ts";
import {quickPaperColors} from "../text-placement.ts";
import {toggleFace,type FormatGesture} from "../text-format-bar.ts";
import type {ToolbarModel} from "../object-editing-view.ts";
import {useShortcut,useView,useWorkspace} from "./Controls.tsx";

type ModelProps={model:ToolbarModel};
const quickSizes={sticky:[16,20,24],text:[16,24,32],markdown:[14,16,20],table:[14,18,24]};
const allSizes=[10,12,14,16,18,20,24,28,32,36,48,64];
const colors=["#243854","#ffffff","#64748b","#be384c","#b7601b","#967316","#14785a","#3567bd","#8054b4"];
const inkPresets=localized(()=>([[tr("自动"),"auto"],[tr("蓝色"),"#3567bd"],[tr("红色"),"#be384c"]] as const));
const faceNames=localized(()=>({bold:tr("粗体"),italic:tr("斜体"),underline:tr("下划线"),strike:tr("删除线")}));
const faceText={bold:"B",italic:"I",underline:"U",strike:"S"};
const faces=Object.keys(faceNames) as (keyof typeof faceNames)[];
const blocks:Record<MarkdownBlock,string>=localized(()=>({paragraph:tr("正文"),h1:tr("一级标题"),h2:tr("二级标题"),h3:tr("三级标题"),h4:tr("四级标题"),h5:tr("五级标题"),h6:tr("六级标题"),quote:tr("引用"),bullet:tr("项目符号"),number:tr("编号列表")}));
const swatch=(paint:string)=>({"--swatch":paint} as CSSProperties);

function Group({name,label,caption,children,...props}:HTMLAttributes<HTMLDivElement>&{name:string;label:string;caption?:string}){
  return <div className="format-group" data-format-group={name} role="group" aria-label={label} {...props}>
    {caption&&<span className="format-caption" title={props["aria-description"]}>{caption}</span>}{children}
  </div>;
}
function Choice({label,pressed,command,children,...props}:ButtonHTMLAttributes<HTMLButtonElement>&{label:string;pressed?:boolean;command?:string}){
  const binding=useShortcut("format-"+command,!!command);
  return <button type="button" title={binding?label+"（"+binding.label+"）":label} aria-keyshortcuts={binding?.keys}
    aria-label={label} aria-pressed={pressed} {...props}>{children}</button>;
}
function Menu({model,name,label,fields=false,...props}:ModelProps&ButtonHTMLAttributes<HTMLButtonElement>&{name:string;label:string;fields?:boolean}){
  return <Choice label={label} className="format-opener" data-menu={name} aria-controls={fields?"inspector":"format-options"}
    aria-expanded={model.open===name&&model.fieldsOpen===fields} {...props}
    onClick={e=>model.menu(e.currentTarget,name,fields,e.detail===0)}/>;
}
function LiveValue({model,value,label,numeric,write,current}:ModelProps&{value:string;label:string;numeric?:boolean;
  write:(value:string,gesture:FormatGesture)=>boolean;current?:boolean}){
  const ref=useRef<HTMLInputElement>(null),gesture=useRef<FormatGesture>({}),composing=useRef(false),latest=useRef(value);
  latest.current=value;
  useLayoutEffect(()=>{const el=ref.current;if(el&&document.activeElement!==el&&el.value!==value)el.value=value;},[value]);
  const input=(el:HTMLInputElement)=>{
    if(composing.current||model.target?.composing)return;
    const text=el.value.trim();el.setAttribute("aria-invalid",String(Boolean(text)&&!write(text,gesture.current)));
  };
  return <input ref={ref} type={numeric?"number":"text"} title={label} aria-label={label} defaultValue={value} data-current={current}
    min={numeric?6:undefined} max={numeric?160:undefined} step={numeric?"any":undefined} spellCheck={false}
    placeholder={numeric?undefined:"#RRGGBB"} onFocus={()=>{gesture.current={};}}
    onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={e=>{composing.current=false;input(e.currentTarget);}}
    onInput={e=>{if(!(e.nativeEvent as InputEvent).isComposing)input(e.currentTarget);}}
    onBlur={e=>{const el=e.currentTarget;queueMicrotask(()=>{if(el.isConnected&&document.activeElement!==el){el.value=latest.current;el.removeAttribute("aria-invalid");}});}}
    onKeyDown={e=>{if(composing.current||e.nativeEvent.isComposing||model.target?.composing||e.altKey||!(e.ctrlKey||e.metaKey))return;
      const key=e.key.toLowerCase();if((key==="z"||key==="y")&&model.history(key==="y"||e.shiftKey)){
        e.preventDefault();e.stopPropagation();gesture.current={};e.currentTarget.value=latest.current;
      }} }/>;
}
function ExactSize({model,current}:ModelProps&{current?:boolean}){
  return <LiveValue model={model} numeric label={tr("自定义字号")} value={String(model.target!.values.fontSize)} current={current}
    write={(value,g)=>{const size=Number(value);if(!Number.isFinite(size)||size<6||size>160)return false;model.apply({fontSize:size},g);return true;}}/>;
}
function Sizes({model}:ModelProps){
  const {layout,values}=model.target!,sizes=layout?quickSizes[layout]:allSizes,size=values.fontSize;
  return <Group name="size" label={layout==="markdown"?tr("整篇文档字号"):tr("字号")} caption={layout?undefined:tr("字号")}>
    {!layout&&<ExactSize model={model} current={!sizes.includes(size)}/>}
    {sizes.map(n=><Choice key={n} label={n+tr(" 像素")} pressed={n===size} onClick={()=>model.apply({fontSize:n})}>{n}</Choice>)}
    {layout==="table"?<Menu model={model} name="size" label={tr("更多字号")} title={tr("更多字号（当前 ")+size+tr(" 像素）")}>⋯</Menu>:
      layout&&<ExactSize model={model} current={!sizes.includes(size)}/>}
  </Group>;
}
function Faces({model,keys}:ModelProps&{keys:readonly (keyof typeof faceNames)[]}){
  const t=model.target!;
  return <Group name="face" label={tr("字形")}>{keys.map(key=>{
    const on=key==="bold"?t.values.fontWeight>=600:Boolean(t.values[key]);
    return <Choice key={key} command={t.markdown&&key!=="underline"?undefined:key} label={faceNames[key]} pressed={on} data-format={key}
      onClick={()=>model.apply(toggleFace(t,key))}>{faceText[key]}</Choice>;
  })}</Group>;
}
function Align({model}:ModelProps){
  return <Group name="align" label={tr("对齐")}>{([["left",tr("居左")],["center",tr("居中")],["right",tr("居右")]] as const).map(([value,label])=>
    <Choice key={value} command={value} label={label} pressed={model.target!.values.align===value} data-align={value} onClick={()=>model.apply({align:value})}/>)}</Group>;
}
function paint(model:ToolbarModel,ink:boolean,value:string,gesture?:FormatGesture){
  model.apply(ink?(value==="auto"?{colorMode:"auto"}:{colorMode:"custom",color:value}):{background:value},gesture);
}
function PaintOptions({model,ink}:ModelProps&{ink:boolean}){
  const {values,backgroundColors}=model.target!,color=ink?values.color:values.background??"transparent";
  const selected=ink&&values.autoInk?"auto":color.toLowerCase(),mode=ink?"auto":"transparent",label=ink?tr("自动字色"):model.target!.layout==="sticky"?tr("无底色"):tr("透明背景");
  const gesture=useRef<FormatGesture>({});
  return <><Choice label={label} pressed={selected===mode} onClick={()=>paint(model,ink,mode)}>{label}</Choice>
    {(ink?colors:backgroundColors??colors).map(value=><Choice label={value} key={value} className="format-swatch" style={swatch(value)}
      pressed={selected===value} onClick={()=>paint(model,ink,value)}/>)}
    <input type="color" aria-label={ink?tr("选择自定义字色"):tr("选择自定义背景色")} value={isHexPaint(color)?color:"#ffffff"} readOnly
      onPointerDown={()=>{gesture.current={};}} onInput={e=>{if(!model.target?.composing)paint(model,ink,e.currentTarget.value,gesture.current);}}/>
    <LiveValue model={model} label={ink?tr("自定义字色"):tr("自定义背景色")} value={color}
      write={(v,g)=>{if(!isHexPaint(v))return false;paint(model,ink,v,g);return true;}}/></>;
}
function QuickColors({name,scope,caption,presets,value,selected=value.toLowerCase(),choose,children}:{
  name:"ink"|"background";scope:string;caption:string;presets:readonly (readonly [string,string])[];
  value:string;selected?:string;choose:(value:string)=>void;children?:ReactNode;
}){
  const preset=presets.find(([,v])=>v===selected),description=scope+" · "+(preset?.[0]??value);
  return <Group name={name} label={scope} caption={caption} data-quick-paint={name}
    data-current-paint={value} data-custom={String(!preset)} aria-description={description} style={{"--current-paint":value} as CSSProperties}>
    {presets.map(([title,v])=><Choice key={v} className="quick-swatch" style={swatch(v)} label={v==="auto"?tr("自动字色"):scope+" · "+title}
      pressed={selected===v} data-paint-value={v} onClick={()=>choose(v)}>{v==="auto"?"A":""}</Choice>)}{children}
  </Group>;
}
function QuickPaint({model,ink,children}:ModelProps&{ink:boolean;children?:ReactNode}){
  const {layout,values}=model.target!,sticky=layout==="sticky",doc=layout==="markdown";
  const caption=ink?tr("字色"):sticky?tr("纸色"):tr("底色"),scope=ink?(doc?tr("整篇字色"):tr("字色")):sticky?tr("便签纸色"):doc?tr("页面背景"):tr("文字背景");
  const presets=ink?inkPresets:sticky?quickPaperColors:[[doc?tr("纸白"):tr("透明"),doc?defaultMarkdownFill:"transparent"],[tr("浅黄"),defaultStickyFill]] as const;
  return <QuickColors name={ink?"ink":"background"} scope={scope} caption={caption} presets={presets}
    value={ink?values.color:values.background??"transparent"} selected={ink&&values.autoInk?"auto":undefined}
    choose={value=>paint(model,ink,value)}>{children}</QuickColors>;
}
/** The compact toolbar is also used when the desktop inspector is hidden. */
function FontList({model,documentMode=false}:ModelProps&{documentMode?:boolean}){
  const [installed,setInstalled]=useState(cachedFonts);
  const [manual,setManual]=useState(false);
  const family=model.target!.values.fontFamily;
  const local=family.startsWith("local:");
  const value=documentMode||local?family:"";
  function choose(option:string){
    if(option==="load"){
      installedFamilies().then(setInstalled,()=>setManual(true));
    }else if(option)model.apply({fontFamily:chosenFont(option as TextFamily)});
  }
  return <div className="toolbar-font-list">
    <select aria-label={documentMode?tr("整篇字体"):tr("本机字体")} value={value} onChange={e=>choose(e.currentTarget.value)}>
      {!documentMode&&<option value="" disabled>{installed?tr("选择本机字体"):tr("本机字体")}</option>}
      {documentMode&&textFamilies.map(f=><option key={f} value={f} style={{fontFamily:fontChoices[f].stack}}>{optionLabel(fontChoices[f].label)}</option>)}
      {local&&!installed?.includes(family.slice(6))&&<option value={family}>{fontChoice(family).label}</option>}
      <option value="load">{installed?tr("刷新本机字体"):tr("读取本机字体…")}</option>
      {installed?.map(name=><option key={name} value={"local:"+name}>{name}</option>)}
    </select>
    {manual&&<input aria-label={tr("手动输入本机字体")} placeholder={tr("输入字体名称，按回车应用")} onKeyDown={e=>{
      if(e.key!=="Enter"||e.nativeEvent.isComposing)return;
      e.preventDefault();e.stopPropagation();
      const name=e.currentTarget.value.trim();
      if(isLocalFontName(name))choose("local:"+name);
    }}/>}
  </div>;
}
function Fonts({model}:ModelProps){
  return <>{[false,true].map(serif=><Group key={String(serif)} name={serif?"serif":"sans"} label={serif?tr("衬线"):tr("无衬线")} caption={serif?tr("衬线"):tr("无衬线")}>
    {textFamilies.filter(f=>fontChoices[f].serif===serif).map(f=>{
      const face=fontChoices[f];return <Choice key={f} label={optionLabel(face.label)} style={{fontFamily:face.stack}}
        pressed={model.target!.values.fontFamily===f} onClick={()=>model.apply({fontFamily:chosenFont(f)})}>{optionLabel(face.label)}<small>{tr("中文 Ag 09")}</small></Choice>;})}</Group>)}
    <FontList model={model}/>
    <Group name="weights" label={tr("字重")} caption={tr("字重")}>{([[400,tr("常规")],[500,tr("中等")],[600,tr("半粗")],[700,tr("粗体")]] as const).map(([w,label])=>
      <Choice key={w} label={label+tr("字重")} pressed={model.target!.values.fontWeight===w} onClick={()=>model.apply({fontWeight:w})}>{label}</Choice>)}</Group></>;
}
function LinkForm({model}:ModelProps){
  const md=model.target!.markdown;
  return <form onSubmit={e=>{e.preventDefault();const field=e.currentTarget.elements.namedItem("url") as HTMLInputElement,value=field.value.trim();
    if(/^(https?:\/\/|mailto:)[^\s()]+$/i.test(value)){if(md)model.markdown({link:value});else model.apply({link:value});field.value="";}
    else{field.setCustomValidity(tr("请输入网页或邮件地址"));field.reportValidity();}}}>
    <input type="url" name="url" required aria-label={tr("链接地址")} placeholder="https://" defaultValue={md?.link??""} onInput={e=>e.currentTarget.setCustomValidity("")}/>
    <Choice type="submit" label={md?tr("应用链接"):tr("插入链接")}>{tr("插入")}</Choice>
    {model.open==="link"&&<Choice label={tr("取消编辑链接")} onClick={model.cancelMenu}>{tr("取消")}</Choice>}</form>;
}
function MarkdownControls({model}:ModelProps){
  const md=model.target!.markdown!,label=md.block==="mixed"?tr("混合段落"):md.block==="code"?tr("代码块"):blocks[md.block];
  return <><Group name="block" label={tr("段落")}><Menu model={model} name="block" label={tr("段落样式")} disabled={!md.canBlock}>{label}</Menu>
    {(["h1","h2"] as const).map(k=><Choice key={k} command={k} label={tr("当前段落设为")+blocks[k]} disabled={!md.canBlock} pressed={md.block===k}
      onClick={()=>model.markdown({block:md.block===k?"paragraph":k})}>{k.toUpperCase()}</Choice>)}</Group>
    <Group name="inline" label={tr("所选文字")}>{(["bold","italic","strike"] as const).map(mark=><Choice key={mark} command={mark} label={tr("所选文字")+faceNames[mark]}
      data-format={mark} disabled={!md.canMark} pressed={md[mark]} onClick={()=>model.markdown({mark})}>{faceText[mark]}</Choice>)}</Group>
    <Group name="list" label={tr("段落列表")}>{(["bullet","number"] as const).map(k=><Choice key={k} command={k} label={blocks[k]} data-list={k} pressed={md.block===k}
      disabled={!md.canBlock} onClick={()=>model.markdown({block:md.block===k?"paragraph":k})}>{k==="bullet"?"•":"1."}</Choice>)}</Group>
    <Group name="link" label={tr("链接")}><Menu model={model} name="link" label={tr("插入或编辑链接")} disabled={!md.canLink}>{tr("链接")}</Menu></Group>
    {!model.inspectorOpen&&<><Sizes model={model}/><QuickPaint model={model} ink/><QuickPaint model={model} ink={false}/>
      <Group name="paper" label={tr("整篇外观")}><Menu model={model} name="paper" label={tr("整篇文档外观")}>{tr("外观")}</Menu></Group></>}</>;
}
export function FormatControls({model}:ModelProps){
  useSyncExternalStore(subscribeDefaultFont,defaultFont);
  const lite=useView(useWorkspace().mode)==="lite";
  const t=model.target;if(!t)return null;
  const {layout,capabilities:caps}=t;
  if(lite){
    const sizes=quickSizes[layout??"text"],labels=[tr("小"),tr("中"),tr("大")];
    return <>
      {layout==="sticky"?<QuickPaint model={model} ink={false}/>:caps.includes("ink")&&<QuickPaint model={model} ink/>}
      {caps.includes("size")&&<Group name="size" label={tr("字号")}>
        {sizes.map((n,i)=><Choice key={n} label={labels[i]} pressed={t.values.fontSize===n}
          onClick={()=>model.apply({fontSize:n})}>{labels[i]}</Choice>)}
      </Group>}
      {caps.includes("bold")&&<Faces model={model} keys={["bold"]}/>}
    </>;
  }
  if(layout==="markdown"&&t.markdown)return <MarkdownControls model={model}/>;
  if(!layout)return <>{caps.includes("size")&&<Sizes model={model}/>}<Faces model={model} keys={faces.filter(f=>caps.includes(f))}/>
    {caps.includes("align")&&<Align model={model}/>}
    {(["background","ink"] as const).filter(k=>caps.includes(k)).map(k=><Group name={k} label={k==="ink"?tr("字色"):tr("背景")} key={k} caption={k==="ink"?tr("字色"):tr("背景")}><PaintOptions model={model} ink={k==="ink"}/></Group>)}
    {caps.includes("family")&&<Group name="family" label={tr("字体")} caption={tr("字体")}><Fonts model={model}/></Group>}
    {caps.includes("list")&&<Group name="list" label={tr("列表")} caption={tr("列表")}>{([["bullet",tr("项目符号")],["number",tr("编号列表")],["plain",tr("普通段落")]] as const).map(([list,label])=>
      <Choice key={list} label={label} onClick={()=>model.apply({list})}>{label}</Choice>)}</Group>}{caps.includes("link")&&<Group name="link" label={tr("链接")}><LinkForm model={model}/></Group>}</>;
  const font=fontChoice(t.values.fontFamily),sticky=layout==="sticky",table=layout==="table";
  return <>{caps.includes("family")&&<Group name="family" label={tr("字体")}><Menu model={model} name="family" label={tr("选择字体")} style={{fontFamily:font.stack}}>{t.values.fontFamily?.startsWith("local:")?font.label:optionLabel(font.label)}</Menu></Group>}
    <Faces model={model} keys={faces.filter(key=>caps.includes(key))}/><Align model={model}/><Sizes model={model}/>
    {caps.includes("ink")&&<QuickPaint model={model} ink>{(table||sticky)&&<Menu model={model} name="ink" label={tr("更多字色")}>⋯</Menu>}</QuickPaint>}
    {!table&&<QuickPaint model={model} ink={false}>{sticky?<Menu model={model} name="background" label={tr("更多纸色")}>⋯</Menu>:
      <Menu model={model} name="colors" label={tr("更多颜色")}>⋯</Menu>}</QuickPaint>}</>;
}
export function FormatOptions({model}:ModelProps){
  useSyncExternalStore(subscribeDefaultFont,defaultFont);
  switch(model.open){
    case "size":return <ExactSize model={model}/>;
    case "family":return <Fonts model={model}/>;
    case "ink":case "background":return <PaintOptions model={model} ink={model.open==="ink"}/>;
    case "block":return <>{Object.entries(blocks).map(([key,label])=><Choice key={key} command={key} label={label} pressed={model.target!.markdown!.block===key}
      onClick={()=>model.markdown({block:key as MarkdownBlock})}>{label}</Choice>)}</>;
    case "link":return <LinkForm model={model}/>;
    case "paper":case "colors":{
      const doc=model.open==="paper";return <>{doc&&<><Faces model={model} keys={faces}/><Align model={model}/>
        <Group name="family" label={tr("字体")} caption={tr("字体")}><FontList model={model} documentMode/></Group></>}
        {[true,false].map(ink=>{const label=ink?(doc?tr("整篇字色"):tr("文字颜色")):doc?tr("页面背景"):tr("文字背景");return <Group key={label} name={ink?"ink":"background"} label={label} caption={label}><PaintOptions model={model} ink={ink}/></Group>;})}</>;
    }
    default:return null;
  }
}
// Object property forms own these groups of portalled React controls.
function NativeAction({action}:{action:HTMLElement}){
  const host=useRef<HTMLSpanElement>(null);
  useLayoutEffect(()=>{host.current!.append(action);return ()=>{action.remove();};},[action]);
  return <span ref={host} style={{display:"contents"}}/>;
}
export function PropertyActions({model}:ModelProps){
  return model.actions.map((action,index)=><NativeAction key={index} action={action}/>);
}
export function PropertySections({model}:ModelProps){
  return model.sections.map(s=><div className="format-group" key={s.key} hidden={s.parts.every(p=>p.hidden)}>
    <Menu model={model} name={s.key} label={s.label} fields>{s.label}</Menu>
  </div>);
}

import {localized,tr} from "./i18n.ts";
import {propertyWidget} from "./property-view.ts";
import type {BoardDocument} from "../core/document.ts";
import type {LiveProperties,PropertyResult} from "./property-draft.ts";
import {isHexPaint} from "../core/document.ts";

export const strokePresets=localized(()=>([[tr("墨灰"),"#35445c"],[tr("蓝色"),"#457ada"],[tr("绿色"),"#23836c"],[tr("橙色"),"#b96826"],[tr("红色"),"#bd4054"],[tr("紫色"),"#8158ad"]] as const));
export const fillPresets=localized(()=>([[tr("无填充"),"transparent"],[tr("白色"),"#ffffff"],[tr("浅蓝"),"#dbeafe"],[tr("薄荷绿"),"#cceee1"],[tr("浅黄"),"#ffedb8"],[tr("淡紫"),"#e6dcff"],[tr("浅红"),"#ffd8d8"]] as const));
const textPresets=localized(()=>([[tr("墨蓝"),"#243854"],[tr("白色"),"#ffffff"],[tr("蓝色"),"#3567bd"],[tr("绿色"),"#14785a"],[tr("橙色"),"#b7601b"],[tr("红色"),"#be384c"],[tr("紫色"),"#8054b4"]] as const));

/** A preset and its custom color field use the same transaction and selection. */
export function liveSwatches(live:LiveProperties,grid:HTMLElement,paint:"fill"|"stroke"|"text",caption:string,
  colors:readonly (readonly [string,string])[],read:()=>string|undefined,plan:(d:BoardDocument,color:string)=>PropertyResult,prefix=caption+" · "){
  const group=propertyWidget(grid,{kind:"paint-presets",paint,colors,caption,prefix});
  const buttons=Array.from(group.querySelectorAll("button"));
  for(const [i,button] of buttons.entries()){
    const color=colors[i][1];
    button.addEventListener("click",()=>live.write(button,"修改"+caption,d=>plan(d,color),false));
  }
  live.watch(()=>{
    const value=read()?.toLowerCase();
    for(const [i,button] of buttons.entries()){
      const pressed=String(value===colors[i][1].toLowerCase());
      if(button.getAttribute("aria-pressed")!==pressed)button.setAttribute("aria-pressed",pressed);
    }
  });
  return group;
}

const shortHex=/^#[0-9a-f]{3}$/i;
function literalHex(token:string):string|undefined{
  if(shortHex.test(token))return "#"+[...token.slice(1)].map(d=>d.toLowerCase().repeat(2)).join("");
  if(isHexPaint(token))return token.toLowerCase();
}
const surfaces=new WeakMap<Document,CanvasRenderingContext2D|null>();
/** Derive only the seed for the opaque native picker. Keep the stored token separate. */
export function opaquePickerColor(token:string,doc:Document):string|undefined{
  const direct=literalHex(token);
  if(direct||!token||token.trim().toLowerCase()==="transparent")return direct;
  try{
    if(!surfaces.has(doc)){
      const canvas=doc.createElement("canvas");canvas.width=canvas.height=1;
      surfaces.set(doc,canvas.getContext("2d",{willReadFrequently:true}));
    }
    const ctx=surfaces.get(doc);if(!ctx)return;
    // Invalid assignments are ignored. Two sentinels also admit either sentinel as a legitimate color.
    ctx.fillStyle="#010203";ctx.fillStyle=token;
    if(ctx.fillStyle==="#010203"){ctx.fillStyle="#040506";ctx.fillStyle=token;if(ctx.fillStyle==="#040506")return;}
    const resolved=literalHex(String(ctx.fillStyle));if(resolved)return resolved;
    ctx.clearRect(0,0,1,1);ctx.fillRect(0,0,1,1);
    const pixel=ctx.getImageData(0,0,1,1)?.data;
    if(pixel?.length===4&&pixel[3]===255)return "#"+[pixel[0],pixel[1],pixel[2]].map(v=>v.toString(16).padStart(2,"0")).join("");
  }catch{/* The text field and original token are independent of Canvas availability. */}
}

type ColorOptions=Readonly<{effective?:string;placeholder?:string;emptyUnchanged?:boolean;allowTransparent?:boolean;onInput?:(value:string|undefined,source:HTMLInputElement)=>void}>;
/** The text value owns the edit. Picker activation, blur and unchanged native values are passive. */
export function propertyColor(grid:HTMLElement,name:string,caption:string,stored:string|undefined,options:ColorOptions={}){
  const root=propertyWidget(grid,{kind:"color",name,caption,placeholder:options.placeholder,allowTransparent:options.allowTransparent});
  const [input,picker]=Array.from(root.querySelectorAll("input")),chip=root.querySelector<HTMLElement>(".paint-chip")!;
  return bindPropertyColor(input,picker,chip,stored,options);
}
export function bindPropertyColor(input:HTMLInputElement,picker:HTMLInputElement,chip:HTMLElement,stored:string|undefined,options:ColorOptions={}){
  let initial=stored??"";
  let effective=stored??options.effective??"";
  let originalHex=isHexPaint(initial)?initial.toLowerCase():undefined;
  let resolved=opaquePickerColor(effective,document),seed=resolved??"#000000";
  input.value=initial;let shownInitial=input.value;
  let lastPicker=seed;
  function read(){
    const raw=input.value.trim();
    if(input.value===shownInitial||raw===""&&options.emptyUnchanged||isHexPaint(raw)&&raw.toLowerCase()===originalHex)return;
    return raw;
  }
  function show(value:string|undefined){
    const valid=isHexPaint(value);
    const transparent=options.allowTransparent&&value==="transparent";
    chip.style.backgroundColor=valid||transparent?value!:effective||"transparent";
    chip.closest?.(".appearance-paint")?.toggleAttribute("data-transparent",(value??effective)==="transparent");
    lastPicker=valid?value.toLowerCase():seed;picker.value=lastPicker;
    input.setCustomValidity?.(value===undefined||valid||transparent?"":tr("请输入六位十六进制颜色，例如 #000000。"));
  }
  function update(source:HTMLInputElement){const value=read();show(value);options.onInput?.(value,source);}
  function reset(){input.value=shownInitial;show(undefined);}
  function fromPicker(){
    const next=picker.value.toLowerCase();
    if(!isHexPaint(next)||next===lastPicker)return;
    input.value=next===resolved?shownInitial:next;
    update(picker);
  }
  let composing=false;
  input.addEventListener("compositionstart",()=>{composing=true;});
  input.addEventListener("compositionend",()=>{composing=false;update(input);});
  input.addEventListener("input",event=>{if(!composing&&!event.isComposing)update(input);});
  picker.addEventListener("input",fromPicker);picker.addEventListener("change",fromPicker);
  reset();
  function setEffective(color:string){
    if(stored!==undefined||color===effective)return;
    effective=color;resolved=opaquePickerColor(color,document);seed=resolved??"#000000";show(read());
  }
  function display(value:string){input.value=value;show(read());}
  function sync(value:string|undefined,ink=value??""){
    if(value===stored&&ink===effective){reset();return;}
    stored=value;initial=value??"";originalHex=isHexPaint(initial)?initial.toLowerCase():undefined;
    effective=ink;resolved=opaquePickerColor(ink,document);seed=resolved??"#000000";
    input.value=initial;shownInitial=input.value;reset();
  }
  return {input,picker,read,reset,setEffective,display,sync};
}

export function liveColor(live:LiveProperties,doc:()=>BoardDocument,grid:HTMLElement,name:string,caption:string,
  read:(d:BoardDocument)=>string|undefined,plan:(d:BoardDocument,value:string)=>PropertyResult,
  options:ColorOptions={},effective?:(d:BoardDocument)=>string){
  const color=propertyColor(grid,name,caption,read(doc()),{...options,effective:effective?.(doc()),onInput:(changed,source)=>{
    const value=color.input.value.trim();
    // Returning the picker to its seed also restores an inherited or legacy named color.
    const restore=changed===undefined&&(source===color.picker||!isHexPaint(value));
    live.write(source,"修改"+caption,d=>restore?new Map():plan(d,value));
  }});
  live.watch(skip=>{if(skip!==color.input&&skip!==color.picker)color.sync(read(doc()),effective?.(doc()));});
  for(const source of [color.input,color.picker])source.addEventListener("blur",()=>live.finish(source));
  color.picker.addEventListener("change",()=>live.finish(color.picker));
  return color;
}

/** Presets, custom color and the automatic ink button edit the same text range. */
export function textPaintControls(live:LiveProperties,doc:()=>BoardDocument,grid:HTMLElement,name:string,
  read:(d:BoardDocument)=>string|undefined,automatic:(d:BoardDocument)=>boolean,
  apply:(d:BoardDocument,color?:string)=>PropertyResult){
  const row=document.createElement("div");row.className="text-ink-row";grid.append(row);
  const color=liveColor(live,doc,row,name,tr("字色"),read,(d,v)=>isHexPaint(v)?apply(d,v):undefined,{placeholder:tr("不同值")});
  const auto=propertyWidget(row,{kind:"action",label:tr("自动"),title:tr("自动字色"),
    run:()=>live.write(auto,tr("恢复自动字色"),d=>apply(d),false)});
  live.watch(()=>auto.setAttribute("aria-pressed",String(automatic(doc()))));
  liveSwatches(live,grid,"text",tr("字色"),textPresets,()=>automatic(doc())?undefined:read(doc()),apply);
  return color;
}

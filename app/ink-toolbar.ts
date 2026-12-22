import {localized,optionLabel,tr} from "./i18n.ts";
import type {WorkspaceUI} from "./react/workspace-ui.ts";
import {HIGHLIGHTER_BRUSH_VERSION} from "../features/ink.ts";
import type {InkBrush} from "../features/ink.ts";
import type {CreationStyles} from "../features/creation-styles.ts";

type Tool="pen"|"highlighter"|"eraser";
const tools=localized(()=>({pen:{name:tr("普通笔"),icon:"glyph-ink-pen",weights:[4,8]},highlighter:{name:tr("荧光笔"),icon:"glyph-marker",weights:[8,16]},
  eraser:{name:tr("笔迹橡皮"),icon:"glyph-ink-eraser",weights:[8,18]}} as const));
import {defaultPenColor,defaultHighlighterColor,inkColors as palette} from "../features/ink-palette.ts";
export {defaultPenColor,defaultHighlighterColor};
export const inkColors=localized(()=>palette.map(([name,hex])=>[optionLabel(name),hex] as const));

export function inkToolbar(ui:WorkspaceUI,onToolChange:(focusCanvas:boolean)=>void){
  const settings={pen:{color:defaultPenColor,width:4},highlighter:{color:defaultHighlighterColor,width:16},eraser:{color:"",width:18}};
  let selected:Tool="pen",brushTool:Exclude<Tool,"eraser">="pen",shown:Tool="pen",previousDisplay="",cursor="crosshair";
  for(const tool of Object.keys(tools) as Tool[])ui.on("ink-"+tool,"click",event=>{
    selected=tool;if(tool!=="eraser")brushTool=tool;onToolChange(event.detail>0);
  });
  for(const [index,id] of ["ink-thin","ink-thick"].entries())ui.on(id,"click",event=>{
    settings[shown].width=tools[shown].weights[index];onToolChange(event.detail>0);
  });
  for(const [,hex] of inkColors)ui.on("ink-swatch-"+hex.slice(1),"click",event=>{
    settings[shown].color=hex;onToolChange(event.detail>0);
  });
  for(const event of ["input","change"] as const){
    ui.on("ink-color",event,e=>{settings[shown].color=(e.target as HTMLInputElement).value;onToolChange(false);});
    ui.on("ink-width",event,e=>{settings[shown].width=Number((e.target as HTMLInputElement).value);onToolChange(false);});
  }
  function sync(temporaryEraser=false){
    shown=temporaryEraser?"eraser":selected;
    const erasing=shown==="eraser",diameter=settings[shown].width,hex=(erasing?settings.pen:settings[shown]).color;
    const display=[shown,diameter,hex].join("/");if(display===previousDisplay)return;previousDisplay=display;
    const config=tools[shown];
    for(const tool of Object.keys(tools) as Tool[])ui.patch("ink-"+tool,{"aria-pressed":tool===shown});
    config.weights.forEach((size,i)=>ui.patch(i?"ink-thick":"ink-thin",{"aria-pressed":size===diameter,title:(i?tr("粗"):tr("细"))+" · "+size}));
    ui.patch("ink-main-icon",{href:"#"+config.icon});
    ui.patch("ink-main-label",{caption:shown==="pen"?tr("手写"):config.name});
    ui.patch("tool-ink",{title:config.name});
    ui.patch("ink-main-color",{hidden:erasing,style:{backgroundColor:hex}});
    ui.patch("ink-width-value",{caption:String(diameter)});
    ui.patch("ink-width",{"aria-label":erasing?tr("橡皮直径"):tr("笔触粗细"),value:String(diameter)});
    ui.patch("ink-color",{disabled:erasing,value:hex});
    for(const [,swatch] of inkColors)ui.patch("ink-swatch-"+swatch.slice(1),{disabled:erasing,"aria-pressed":!erasing&&swatch===hex});
    const custom=!erasing&&!inkColors.some(([,c])=>c===hex);
    ui.patch("ink-custom",{"data-selected":String(custom)});
    ui.patch("ink-custom-chip",{style:{background:custom?hex:""}});
    if(erasing){
      const size=diameter+4,center=size/2;
      const circle='<circle cx="'+center+'" cy="'+center+'" r="'+diameter/2+'" fill="none"';
      const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+size+'" height="'+size+'">'+circle+' stroke="white" stroke-width="3"/>'+circle+' stroke="#475569"/></svg>';
      cursor='url("data:image/svg+xml,'+encodeURIComponent(svg)+'") '+Math.floor(center)+' '+Math.floor(center)+', crosshair';
    }else cursor="crosshair";
  }
  sync();
  return {get eraser(){return selected==="eraser";},get cursor(){return cursor;},
    refreshLabels(){previousDisplay="";},
    setDefaults(next:CreationStyles,previous:CreationStyles){
      for(const key of ["pen","highlighter"] as const){
        const value=next[key],before=previous[key];
        if(value?.color===before?.color&&value?.baseWidth===before?.baseWidth)continue;
        settings[key]=value?{color:value.color,width:value.baseWidth}:key==="pen"?
          {color:defaultPenColor,width:4}:{color:defaultHighlighterColor,width:16};
      }
      sync();
    },
    get eraserDiameter(){return settings.eraser.width;},
    brush():InkBrush{return {color:settings[brushTool].color,baseWidth:settings[brushTool].width,...(brushTool==="highlighter"?{brushVersion:HIGHLIGHTER_BRUSH_VERSION}:{})};},sync};
}

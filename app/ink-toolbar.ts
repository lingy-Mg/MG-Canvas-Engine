import {localized,optionLabel,tr} from "./i18n.ts";
import type {WorkspaceUI} from "./react/workspace-ui.ts";
import {inkTools,inkVersions,type InkBrush,type InkTool} from "../features/ink.ts";
import type {CreationStyles} from "../features/creation-styles.ts";
import {defaultPenColor,defaultHighlighterColor,inkColors as palette} from "../features/ink-palette.ts";
export {defaultPenColor,defaultHighlighterColor};
export const inkColors=localized(()=>palette.map(([name,hex])=>[optionLabel(name),hex] as const));

type Tool=InkTool|"eraser"|"laser";
export const inkButtons:Tool[]=[...inkTools,"eraser","laser"];
const hints=localized(()=>({
  pencil:tr("铅笔线身等宽，重写颜色更深"),
  fountain:tr("钢笔随方向变宽窄，重按稍加粗"),
  brush:tr("画笔轻触出细线，重按铺开，提笔收尖"),
  marker:tr("马克笔转向可切换宽窄面，叠画加深"),
  highlighter:tr("斜头荧光笔横划较宽，竖划较窄")
}));
export const inkOptions=localized(()=>({
  pen:{name:tr("普通笔"),icon:"glyph-ink-pen",weights:[4,8]},
  pencil:{name:tr("铅笔"),icon:"glyph-ink-pencil",weights:[2,6]},
  fountain:{name:tr("钢笔"),icon:"glyph-ink-fountain",weights:[3,7]},
  brush:{name:tr("画笔"),icon:"glyph-ink-brush",weights:[6,16]},
  marker:{name:tr("马克笔"),icon:"glyph-ink-marker",weights:[8,20]},
  highlighter:{name:tr("荧光笔"),icon:"glyph-marker",weights:[8,16]},
  eraser:{name:tr("笔迹橡皮"),icon:"glyph-ink-eraser",weights:[12,192]},
  laser:{name:tr("激光笔"),icon:"glyph-ink-laser",weights:[]}
} as const));
function initialSettings():Record<Exclude<Tool,"laser">,{color:string;width:number}>{
  return {
    pen:{color:defaultPenColor,width:4},pencil:{color:"#223344",width:3},fountain:{color:"#223344",width:5},
    brush:{color:"#223344",width:16},marker:{color:"#38aee0",width:20},highlighter:{color:defaultHighlighterColor,width:16},
    eraser:{color:"",width:48}
  };
}

export function inkToolbar(ui:WorkspaceUI,onToolChange:(focusCanvas:boolean)=>void){
  const settings=initialSettings();
  let selected:Tool="pen",brushTool:InkTool="pen",shown:Tool="pen",previousDisplay="";
  for(const tool of inkButtons)ui.on("ink-"+tool,"click",event=>{
    selected=tool;if(tool!=="eraser"&&tool!=="laser")brushTool=tool;onToolChange(event.detail>0);
  });
  for(const [index,id] of ["ink-thin","ink-thick"].entries())ui.on(id,"click",event=>{
    if(shown==="laser")return;
    settings[shown].width=inkOptions[shown].weights[index];onToolChange(event.detail>0);
  });
  for(const [,hex] of inkColors)ui.on("ink-swatch-"+hex.slice(1),"click",event=>{
    if(shown==="laser"||shown==="eraser")return;
    settings[shown].color=hex;onToolChange(event.detail>0);
  });
  for(const event of ["input","change"] as const){
    ui.on("ink-color",event,e=>{if(shown!=="laser"&&shown!=="eraser")settings[shown].color=(e.target as HTMLInputElement).value;onToolChange(false);});
    ui.on("ink-width",event,e=>{if(shown!=="laser")settings[shown].width=Number((e.target as HTMLInputElement).value);onToolChange(false);});
  }
  function sync(temporaryEraser=false){
    shown=temporaryEraser?"eraser":selected;
    const erasing=shown==="eraser",laser=shown==="laser",drawing=!laser&&!erasing;
    const diameter=shown==="laser"?0:settings[shown].width,hex=settings[brushTool].color;
    const display=[shown,diameter,hex].join("/");if(display===previousDisplay)return;previousDisplay=display;
    const config=inkOptions[shown];
    ui.patch("ink-tools",{"data-erasing":erasing?"true":undefined,"data-laser":laser?"true":undefined});
    for(const tool of inkButtons)ui.patch("ink-"+tool,{"aria-pressed":tool===shown});
    config.weights.forEach((size,i)=>{
      const label=erasing?tr("橡皮直径")+" "+size+" px":(i?tr("粗笔触"):tr("细笔触"))+" · "+size;
      ui.patch(i?"ink-thick":"ink-thin",{"aria-pressed":size===diameter,title:label,"aria-label":label});
    });
    ui.patch("ink-main-icon",{href:"#"+config.icon});
    ui.patch("ink-main-label",{caption:shown==="pen"?tr("手写"):config.name});
    ui.patch("tool-ink",{title:config.name});
    ui.patch("ink-main-color",{hidden:!drawing,style:{backgroundColor:hex}});
    const size=diameter+(erasing?" px":"");
    ui.patch("ink-width-value",{caption:size});
    const max=erasing?512:shown==="brush"||shown==="marker"?64:32;
    ui.patch("ink-width",{"aria-label":erasing?tr("橡皮直径"):tr("笔触粗细"),"aria-valuetext":size,
      max:String(Math.max(max,Math.ceil(diameter))),disabled:laser,value:String(diameter)});
    ui.patch("ink-color",{disabled:!drawing,value:hex});
    for(const [,swatch] of inkColors)ui.patch("ink-swatch-"+swatch.slice(1),{disabled:!drawing,"aria-pressed":drawing&&swatch===hex});
    const custom=drawing&&!inkColors.some(([,c])=>c===hex);
    ui.patch("ink-custom",{"data-selected":String(custom)});
    ui.patch("ink-custom-chip",{style:{background:custom?hex:""}});
  }
  sync();
  return {get eraser(){return selected==="eraser";},get laser(){return selected==="laser";},
    get tipHint(){return brushTool==="pen"?undefined:hints[brushTool];},
    refreshLabels(){previousDisplay="";},
    setDefaults(next:CreationStyles,previous:CreationStyles){
      for(const key of inkTools){
        const value=next[key],before=previous[key];
        if(value?.color===before?.color&&value?.baseWidth===before?.baseWidth)continue;
        settings[key]=value?{color:value.color,width:value.baseWidth}:initialSettings()[key];
      }
      sync();
    },
    get eraserDiameter(){return settings.eraser.width;},
    brush():InkBrush{return {color:settings[brushTool].color,baseWidth:settings[brushTool].width,brushVersion:inkVersions[brushTool]};},sync};
}

import {cardHints} from "./chrome-text.ts";
import {language,localized,tr} from "./i18n.ts";
import type {WorkspaceUI} from "./react/workspace-ui.ts";
import {flowLabelDefaults,type MindMap} from "../core/document.ts";
import {DEFAULT_SECTION_TITLE} from "../core/section.ts";
import {gridPoint,screenToWorld,worldToScreen} from "../core/geometry.ts";
import type {Camera,Point} from "../core/geometry.ts";
import {cardPadding,defaultMarkdownFill,defaultStickyFill,initialCardFontSizes,initialPlainStickyBox,initialStickyBox} from "../features/card-content.ts";
import {prototypeGlyph} from "./prototype-glyph.ts";
import {prototypeRadius,type PrototypeShape} from "../features/prototype-shapes.ts";
import {flowPresets,isFlowPreset,placementStyle} from "../features/flow.ts";
import {nibScale,type InkBrush} from "../features/ink.ts";
import type {CreationStyles} from "../features/creation-styles.ts";
import {measureMindRoot,mindPlacement,placementBox} from "../features/placement.ts";
import {previewExample} from "./mind-placement.ts";
import type {PlacementTool} from "../features/placement.ts";
import {SECTION_HEADER_HEIGHT} from "../features/sections.ts";
import {mindPalette} from "../scene/mindmap-palette.ts";
import {gridTarget,type CanvasGrid} from "../scene/canvas-grid.ts";
import {canvasThemes,type WorkspaceTheme} from "../platform/theme.ts";
import {darkFlowPaint} from "../scene/flow-palette.ts";
export {placementBox} from "../features/placement.ts";
export type {PlacementTool} from "../features/placement.ts";
export const paperColors=localized(()=>([
  [tr("纸白"),"#ffffff"],[tr("雾灰"),"#e4e5ee"],[tr("珊瑚红"),"#f5b9ad"],[tr("杏橙"),"#ffceaa"],[tr("浅黄"),defaultStickyFill],
  [tr("草绿"),"#bfe5b9"],[tr("薄荷"),"#c2ebd9"],[tr("天蓝"),"#cde5fd"],[tr("淡紫"),"#ded5fa"],[tr("粉红"),"#fac9d8"],
] as const));
export const paperSwatches=localized(()=>([[tr("无底色"),"transparent"],...paperColors] as const));
export const paperControlId=(color:string)=>"paper-"+color.replace(/^#/,"");
export const quickPaperColors=localized(()=>(paperSwatches.filter(([name])=>[tr("无底色"),tr("浅黄"),tr("薄荷"),tr("天蓝"),tr("粉红")].includes(name))));
export const stickyColors=[...paperColors.map(([,color])=>color),"#14785a","#34445c"];
export const placementLevels=localized(()=>([
  {value:"soft",label:tr("浅淡"),opacity:.44},
  {value:"standard",label:tr("标准"),opacity:.68},
  {value:"strong",label:tr("清晰"),opacity:.86},
  {value:"off",label:language()==="en"?"Off":"关闭",opacity:0},
] as const));
const standardLevel=placementLevels[1];
const levelKey="mg-canvas:workspace-placement-preview";
type PreviewTool=PlacementTool|"connector"|"path"|"ink";

function frameContent(tool:PlacementTool,styles:CreationStyles,plain:boolean){
  if(tool==="mind")return mindPlacement();
  if(isFlowPreset(tool)){
    const style=placementStyle(tool,styles),{size,weight}=flowLabelDefaults.shape;
    return {label:style.label,radius:style.cornerRadius,fontSize:style.labelFontSize??size,weight:style.labelFontWeight??weight};
  }
  if(tool==="sticky"||tool==="markdown"){
    const style=styles[tool==="sticky"&&plain?"text":tool];
    return {label:cardHints[tool],radius:style?.cornerRadius??(tool==="sticky"?3:5),
      fontSize:style?.content.fontSize??initialCardFontSizes[tool],weight:style?.content.fontWeight??400};
  }
  if(tool==="calculator")return {label:tr("计算卡片"),radius:7,fontSize:22,weight:600};
  if(tool==="tier")return {label:tr("从夯到拉"),radius:14,fontSize:20,weight:650};
  if(tool==="todo")return {label:tr("待办清单"),radius:10,fontSize:16,weight:600};
  if(tool==="timer")return {label:tr("计时器"),radius:16,fontSize:20,weight:600};
  if(tool==="calendar")return {label:tr("日历"),radius:12,fontSize:19,weight:600};
  if(tool==="task-gantt")return {label:tr("插入甘特图 · 全板任务"),radius:10,fontSize:17,weight:600};
  if(tool==="gantt")return {label:tr("甘特图"),radius:10,fontSize:17,weight:600};
  if(tool==="section")return {label:DEFAULT_SECTION_TITLE,radius:9,fontSize:17,weight:700};
  return {label:"",radius:0,fontSize:initialCardFontSizes.sticky,weight:400};
}

export class PlacementPreview{
  get opacity(){return this.enabled?Number(this.frame.style.opacity):0;}
  color:string=defaultStickyFill;
  private styles:CreationStyles={};
  setDefaults(styles:CreationStyles){
    const fill=this.styles.sticky?.fill??defaultStickyFill;
    this.styles=styles;
    this.dimensions=undefined;
    if(this.color===fill)this.choose(styles.sticky?.fill??defaultStickyFill);
    this.colors();
  }
  private tool?:PreviewTool;
  private prototypeShape?:PrototypeShape;
  private outline?:SVGSVGElement;
  private brush?:InkBrush;
  private mindRoot?:ReturnType<typeof measureMindRoot>;
  private example?:{map:MindMap;box:ReturnType<typeof previewExample>};
  private enabled=true;
  private dimensions?:{width:number;height:number;zoom:number};
  private theme:WorkspaceTheme="light";
  private hover?:Point;
  private frame:HTMLElement;
  private rounded:SVGRectElement|null;
  private ui:WorkspaceUI;
  constructor(frame:HTMLElement,ui:WorkspaceUI,returnFocus:()=>void){
    this.frame=frame;this.ui=ui;this.rounded=frame.querySelector("rect");
    const setLevel=(value:string|null)=>{
      const level=placementLevels.find(entry=>entry.value===value)??standardLevel;
      this.enabled=level.opacity>0;
      frame.style.opacity=String(level.opacity||standardLevel.opacity); // Keep drag sizing visible when hover is off.
      if(!level.opacity)frame.hidden=true;
      ui.patch("placement-level",{value:level.value});
    };
    let stored:string|null=null;
    if(!ui.webGuest)try{stored=window.localStorage.getItem(levelKey);}catch{/* Storage can be unavailable. */}
    setLevel(stored);
    ui.preferences.bind("placement",()=>String(ui.control("placement-level").read().value),setLevel);
    ui.on("placement-level","change",event=>{
      const value=(event.target as HTMLSelectElement).value;
      if(ui.webGuest)return;
      setLevel(value);ui.preferences.changed();
      try{window.localStorage.setItem(levelKey,value);}catch{/* Keep the setting for this session. */}
    });
    for(const [i,[,color]] of paperSwatches.entries()){
      const id=paperControlId(color);
      ui.on(id,"click",()=>{this.choose(color);returnFocus();});
      ui.on(id,"keydown",event=>{
        if(!["ArrowLeft","ArrowRight","Home","End"].includes(event.key))return;
        event.preventDefault();
        const n=paperSwatches.length,next=event.key==="Home"?0:event.key==="End"?n-1:(i+(event.key==="ArrowLeft"?-1:1)+n)%n;
        const hex=paperSwatches[next][1];this.choose(hex);
        frame.parentElement?.querySelector<HTMLElement>("#"+paperControlId(hex))?.focus({preventScroll:true});
      });
    }
    this.choose(this.color);
  }
  choose(color:string){
    this.color=color;
    const focusColor=paperSwatches.some(([,hex])=>hex===color)?color:paperSwatches[0][1];
    for(const [,hex] of paperSwatches)this.ui.patch(paperControlId(hex),{"aria-checked":hex===color,tabIndex:hex===focusColor?0:-1});
    if(this.tool==="sticky"){
      this.colors();
      if(this.dimensions){
        const box=color==="transparent"?initialPlainStickyBox:initialStickyBox;
        this.size("sticky",box.width,box.height,this.dimensions.zoom);
      }
    }
  }
  private colors(){
    const {tool,theme}=this,style=this.frame.style;
    const palette=canvasThemes[theme];
    const shape=isFlowPreset(tool)?placementStyle(tool,this.styles):undefined;
    const paint=tool==="mind"?mindPalette(this.styles.mindmap?.theme??mindPlacement().theme,theme).root:
      shape?(theme==="dark"?darkFlowPaint(shape):shape):undefined;
    style.fill=paint?.fill??"";
    style.stroke=paint?.stroke??"";
    this.frame.toggleAttribute("data-plain",tool==="sticky"&&this.color==="transparent");
    style.color=tool==="sticky"&&this.color!=="transparent"||tool==="markdown"||tool==="calculator"?canvasThemes.light.ink:palette.ink;
    style.backgroundColor=tool==="calculator"?"#ffffff":tool==="sticky"?this.color:tool==="markdown"?this.styles.markdown?.fill??defaultMarkdownFill:
      tool==="table"||tool==="calendar"||tool==="timer"||tool==="tier"||tool==="todo"||tool==="gantt"||tool==="task-gantt"?palette.table:tool==="ink"?this.brush?.color??"":"";
  }
  setTheme(theme:WorkspaceTheme){
    if(this.theme===theme)return;
    this.theme=theme;
    this.colors();
    if(this.example)this.setMindMap(this.example.map);
  }
  setMindMap(map?:MindMap){
    const canvas=this.frame.querySelector("canvas");
    this.mindRoot=map?measureMindRoot(map):undefined;
    this.example=map&&canvas&&map.topics[map.rootId].childIds.length?{map,box:previewExample(canvas,map,this.theme)}:undefined;
    this.dimensions=undefined;
    this.frame.toggleAttribute("data-example",!!this.example);
    if(canvas){
      canvas.hidden=!this.example;
      if(!this.example)canvas.width=canvas.height=1;
    }
    delete this.frame.dataset.hint;
  }
  get active(){return Boolean(this.tool);}
  setOutline(pattern?:"solid"|"dashed"){
    if(this.frame.dataset.outline===pattern)return;
    if(pattern)this.frame.dataset.outline=pattern;
    else delete this.frame.dataset.outline;
  }
  get stickyTool(){return this.color==="transparent"?"text":"sticky";}
  arm(tool?:PreviewTool,brush?:InkBrush,entry?:PrototypeShape){
    if(tool===this.tool&&entry===this.prototypeShape&&brush?.color===this.brush?.color&&brush?.baseWidth===this.brush?.baseWidth&&brush?.brushVersion===this.brush?.brushVersion)return;
    if(this.tool==="mind"&&tool!=="mind")this.setMindMap();
    this.tool=tool;this.brush=brush;this.dimensions=undefined;
    this.ui.patch("sticky-palette",{hidden:tool!=="sticky"});
    const frame=this.frame;
    frame.hidden=true;
    this.prototypeShape=entry;
    this.outline?.remove();
    this.outline=entry?prototypeGlyph(entry,true):undefined;
    if(this.outline)frame.append(this.outline);
    if(!tool)return;
    frame.dataset.kind=tool;
    delete frame.dataset.hint;
    this.colors();
  }
  track(point?:Point){this.hover=point;if(!point)this.frame.hidden=true;}

  // Only the translation changes on ordinary mouse moves. Keep strokes and dashes in CSS pixels.
  private size(tool:PlacementTool,width:number,height:number,zoom:number){
    const last=this.dimensions;
    if(last&&last.width===width&&last.height===height&&last.zoom===zoom)return;
    this.dimensions={width,height,zoom};
    const style=this.frame.style,px=(n:number)=>n*zoom+"px";
    style.width=px(width);style.height=px(height);
    const content=tool==="mind"&&this.mindRoot?this.mindRoot:frameContent(tool,this.styles,this.color==="transparent");
    if(this.prototypeShape){
      const r=prototypeRadius(this.prototypeShape,width,height),rect=this.outline?.querySelector("rect");
      rect?.setAttribute("rx",String(100*r/width));
      rect?.setAttribute("ry",String(100*r/height));
      return;
    }
    if(content.label)this.frame.dataset.hint=content.label;
    const radius=tool==="circle"||tool==="capsule"?Math.min(width,height)/2:Math.min(width/2,height/2,content.radius);
    style.borderRadius=px(radius);
    this.rounded?.setAttribute("rx",String(100*radius/width));
    this.rounded?.setAttribute("ry",String(100*radius/height));
    const font=content.fontSize;
    style.fontSize=px(font);
    style.fontWeight=String(content.weight);
    if(tool==="sticky"||tool==="markdown")style.setProperty("--paper-padding",px(cardPadding(tool,width,font)));
    if(tool==="section")style.setProperty("--section-preview-header",px(SECTION_HEADER_HEIGHT));
    this.frame.toggleAttribute("data-compact",font*zoom<7||isFlowPreset(tool)&&(width<flowPresets[tool].width*.8||height<font*2));
  }
  paint(camera:Camera,suspended=false,gesture?:{current:Point;start:Point;dragged:boolean},grid?:CanvasGrid){
    const point=gesture?.current??this.hover,tool=this.tool;
    if(!tool||!point||suspended||!this.enabled&&!gesture?.dragged){
      if(!this.frame.hidden)this.frame.hidden=true;
      return;
    }
    const style=this.frame.style;
    let x:number,y:number;
    if(tool==="path"||tool==="connector"||tool==="ink"){
      const center=tool==="ink"?point:worldToScreen(gridPoint(screenToWorld(point,camera)),camera);
      const size=this.brush?this.brush.baseWidth*nibScale(this.brush.brushVersion)*camera.zoom:tool==="path"?8:12;
      style.width=style.height=size+"px";
      style.borderRadius=tool==="path"?"1px":"50%";
      x=center.x-size/2;y=center.y-size/2;
    }else if(tool==="mind"&&this.mindRoot){
      const origin=gridTarget(screenToWorld(point,camera),grid);
      const {at,width,height}=this.example?.box??this.mindRoot.box;
      if(this.example){
        style.width=width*camera.zoom+"px";style.height=height*camera.zoom+"px";
      }else this.size(tool,width,height,camera.zoom);
      ({x,y}=worldToScreen({x:origin.x+at.x,y:origin.y+at.y},camera));
    }else{
      const box=placementBox(tool==="sticky"?this.stickyTool:tool,point,camera,gesture?.dragged?gesture.start:undefined,grid,this.prototypeShape);
      this.size(tool,box.width,box.height,camera.zoom);
      ({x,y}=worldToScreen(box.at,camera));
    }
    style.transform="translate("+x+"px,"+y+"px)";
    if(this.frame.hidden)this.frame.hidden=false;
  }
}

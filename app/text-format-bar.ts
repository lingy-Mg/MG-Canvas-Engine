import {localized,tr} from "./i18n.ts";
import type {Shortcuts} from "./shortcuts.ts";
import type {MarkdownAction,MarkdownState,MarkdownBlock} from "../features/markdown-format.ts";
import type {History} from "../core/history.ts";
import type {TextFamily,TextWeight} from "../core/text-style.ts";
import {objectEditingView} from "./object-editing-view.ts";
import type {ObjectEditingView} from "./object-editing-view.ts";
import {bindPropertyEditor} from "./property-view.ts";
import type {EditorSession} from "../session/editor.ts";

const barText=localized(()=>({
  object:tr("所选对象工具"),
  markdown:tr("Markdown 文档格式"),
  sticky:tr("便签格式"),
  table:tr("表格文字格式"),
  text:tr("文字格式"),
}));

export type FormatCapability="ink"|"background"|"family"|"size"|"bold"|"italic"|"underline"|"strike"|"align"|"list"|"link";
export const standaloneCapabilities:readonly FormatCapability[]=["ink","background","family","size","bold","italic","align"];
export type FormatValues=Readonly<{color:string;autoInk:boolean;background?:string;fontFamily:TextFamily;fontSize:number;fontWeight:TextWeight;italic:boolean;underline?:boolean;strike?:boolean;align:"left"|"center"|"right"}>;
export type FormatChange=Partial<Omit<FormatValues,"autoInk">> & {colorMode?:"auto"|"custom";list?:"bullet"|"number"|"plain";link?:string};
/** Continuous inputs share one undo step until focus or the history head changes. */
export type FormatGesture={series?:{start:History;head:History}};
export function formatSeries(gesture:FormatGesture|undefined,head:History){
  if(!gesture)return;
  if(gesture.series?.head!==head)gesture.series={start:head,head};
  return gesture.series;
}
/** The caller owns selection, its supported properties and the editing transaction. */
type FormatLayout="text"|"sticky"|"markdown"|"table";
export type FormatTarget=Readonly<{id:string;layout?:FormatLayout;markdown?:MarkdownState;command?:(action:MarkdownAction)=>void;capabilities:readonly FormatCapability[];values:FormatValues;apply:(change:FormatChange,gesture?:FormatGesture)=>void;focus:()=>void;composing?:boolean;backgroundColors?:readonly string[]}>;
export function toggleFace(target:FormatTarget,key:"bold"|"italic"|"underline"|"strike"):FormatChange{
  if(key==="bold")return {fontWeight:target.values.fontWeight<600?700:!target.layout||target.layout==="text"?500:400};
  return {[key]:!target.values[key]};
}
export type ScreenArea=Readonly<{left:number;top:number;right:number;bottom:number}>;
export type AnchoredFormatTarget=Readonly<{target:FormatTarget;anchor:ScreenArea}>;
/** Adapters return a target only while their own selection or editor is active. */
type FormatReader=()=>AnchoredFormatTarget|undefined;
const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(v,max));
const visibleControls=(scope:HTMLElement)=>Array.from(scope.querySelectorAll<HTMLElement>("button:enabled,input:enabled,select:enabled,summary"))
  .filter(control=>control.getClientRects().length);
export type ObjectSection={key:string;label:string;parts:HTMLElement[]};
type OpenOptions={key:string;trigger:HTMLButtonElement;fields:boolean;context?:undefined}|
  {key:string;trigger?:undefined;fields:true;context:{point:Point;focus:()=>void}};
type Point={x:number;y:number};
export class TextFormatBar{
  readonly root:HTMLElement;
  private view:ObjectEditingView;
  private strip:HTMLElement;
  private back:HTMLButtonElement;
  private forward:HTMLButtonElement;
  private popup:HTMLElement;
  private extras:HTMLElement;
  private fields:HTMLElement;
  private sheetClose:HTMLButtonElement;
  private contextClose:HTMLButtonElement;
  private mount:HTMLElement;
  private mindDock:HTMLElement;
  private mindTools:HTMLElement;
  private dockProperties=false;
  private sections:ObjectSection[]=[];
  private actions:HTMLElement[]=[];
  private owner="";
  private readers=new Set<FormatReader>();
  private signature="";
  private object=false;
  private open?:OpenOptions;
  propertiesEnabled=true;
  private panelOpen=false;
  get inspectorOpen(){return this.panelOpen;}
  set inspectorOpen(open:boolean){
    if(this.panelOpen===open)return;
    // A resize or Alt+F10 can remove the trigger while a quick colour or font menu is open.
    this.close();
    this.panelOpen=open;
    this.strip.scrollLeft=0;
  }
  /** Desktop commands and context menus address the same live fields in the side panel. */
  showPropertySection?:(key:string)=>boolean;
  private handles:readonly {x:number;y:number}[]=[];
  private overlapsTopic?:(area:ScreenArea)=>boolean;
  private target?:FormatTarget;
  private anchor?:ScreenArea;
  private viewport?:ScreenArea;
  occupied:readonly ScreenArea[]=[];
  docked=false;
  sheet=false;
  private history:(redo:boolean)=>boolean;
  private shortcuts:()=>Shortcuts;
  constructor(mount:HTMLElement,fields:HTMLElement,history:(redo:boolean)=>boolean,shortcuts:()=>Shortcuts){
    this.shortcuts=shortcuts;
    this.mount=mount;
    this.mindDock=mount.querySelector<HTMLElement>("#mind-tools")!;
    this.mindTools=mount.querySelector<HTMLElement>("#mind-format-tools")!;
    this.fields=fields;this.history=history;this.view=objectEditingView(mount);
    this.root=this.view.layer.querySelector<HTMLElement>("#text-format-bar")!;
    const root=this.root,strip=this.strip=root.querySelector<HTMLElement>(".format-strip")!;
    [this.back,this.forward]=Array.from(root.querySelectorAll<HTMLButtonElement>(".format-scroll"));
    this.extras=root.querySelector<HTMLElement>(".format-extras")!;
    this.popup=root.querySelector<HTMLElement>("#format-options")!;
    this.sheetClose=root.querySelector<HTMLButtonElement>(".format-sheet-close")!;
    this.contextClose=fields.querySelector<HTMLButtonElement>(".context-properties-close")!;
    const signal=this.view.signal;
    this.sheetClose.addEventListener("click",()=>{
      const trigger=this.open?.trigger;
      this.close();
      trigger?.focus({preventScroll:true});
    },{signal});
    this.contextClose.addEventListener("click",()=>{
      const op=this.open;
      this.close();if(op?.context)op.context.focus();else op?.trigger?.focus({preventScroll:true});
    },{signal});
    document.addEventListener("pointerdown",event=>{
      const target=event.target as Node;
      if(this.open&&!root.contains(target)&&!fields.contains(target)&&!this.mindTools.contains(target))this.close();
    },{capture:true,signal});
    document.addEventListener("keydown",event=>{
      if(event.key==="Escape"&&this.open&&!event.isComposing&&event.keyCode!==229&&!this.target?.composing){
        // Let a field discard its draft before dismissing the popup.
        if(event.target instanceof HTMLInputElement&&event.target.matches(".mind-value input,.topic-paint input[type=text]"))return;
        event.preventDefault();event.stopPropagation();
        if(this.open.key==="link"){
          const address=this.popup.querySelector<HTMLInputElement>('input[name="url"]');
          if(address&&address.value!==address.defaultValue){address.focus({preventScroll:true});return;}
        }
        const {trigger,context}=this.open,returnFocus=root.contains(document.activeElement)||fields.contains(document.activeElement)||
          this.mindTools.contains(document.activeElement);
        this.close();
        if(returnFocus){if(context)context.focus();else trigger?.focus({preventScroll:true});}
      }
    },{capture:true,signal});
    // Buttons leave the editor's native selection and composition in place.
    const guard=(event:MouseEvent)=>{
      if(this.target?.composing||(!(event.target instanceof HTMLInputElement)&&(event.target as HTMLElement).tagName!=="SELECT"))event.preventDefault();
    };
    root.addEventListener("pointerdown",event=>{if(event.pointerType==="mouse"||this.target?.composing)guard(event);},{signal});
    root.addEventListener("mousedown",guard,{signal});
    root.addEventListener("keydown",event=>{
      if(event.isComposing||this.target?.composing||event.keyCode===229)return;
      if(!(event.target instanceof HTMLInputElement&&event.target.type!=="checkbox")&&this.historyKey(event))return;
      if(event.key==="Escape"||event.key==="Enter"&&event.target instanceof HTMLInputElement&&event.target.type!=="url"){
        event.preventDefault();event.stopPropagation();this.close();this.target?.focus();return;
      }
      if(event.target instanceof HTMLInputElement||!["ArrowLeft","ArrowRight","Home","End"].includes(event.key))return;
      const scope=this.popup.contains(event.target as Node)?this.popup:strip;
      const controls=visibleControls(scope);
      const index=controls.indexOf(event.target as HTMLElement);if(index<0)return;
      event.preventDefault();event.stopPropagation();
      const next=event.key==="Home"?0:event.key==="End"?controls.length-1:(index+(event.key==="ArrowLeft"?-1:1)+controls.length)%controls.length;
      controls[next].focus();
    },{signal});
    strip.addEventListener("wheel",event=>{
      if(event.ctrlKey||event.metaKey||event.shiftKey||Math.abs(event.deltaX)>=Math.abs(event.deltaY))return;
      const before=strip.scrollLeft;
      strip.scrollLeft+=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?strip.clientWidth:1);
      if(strip.scrollLeft!==before)event.preventDefault();
    },{passive:false,signal});
    for(const [control,direction] of [[this.back,-1],[this.forward,1]] as const){
      control.addEventListener("click",()=>{strip.scrollLeft+=direction*Math.max(64,strip.clientWidth*.75);},{signal});
    }
    strip.addEventListener("scroll",()=>{
      this.updateScroll();
      if(!root.hidden)this.placePopup(root.offsetLeft,root.offsetTop,root.offsetHeight);
    },{signal});
    this.mindDock.addEventListener("scroll",()=>this.placeMindPopup(),{signal});
  }
  focus(){
    if(this.dockProperties&&!this.mindDock.hidden){
      const first=visibleControls(this.mindTools)[0]??visibleControls(this.mindDock)[0];
      first?.focus();return Boolean(first);
    }
    if(this.root.hidden||this.target?.composing)return false;
    const first=visibleControls(this.strip)[0];
    first?.focus();return Boolean(first);
  }
  private historyKey(event:KeyboardEvent){
    if(event.isComposing||this.target?.composing||event.keyCode===229)return false;
    const action=this.shortcuts().match(event);
    if(action!=="undo"&&action!=="redo"||!this.history(action==="redo"))return false;
    event.preventDefault();event.stopPropagation();return true;
  }
  register(read:FormatReader){this.readers.add(read);return ()=>this.readers.delete(read);}
  bindEditor(editor:EditorSession){bindPropertyEditor(editor,this.view.properties);}
  activeTarget(){for(const read of this.readers){const active=read();if(active)return active;}}
  get hasTools(){return this.actions.some(a=>!a.hidden)||this.toolbarSections.some(s=>s.parts.some(p=>!p.hidden));}
  private get toolbarSections(){return this.showPropertySection?[]:this.sections;}
  get objectSections(){return this.sections.filter(section=>section.parts.some(part=>!part.hidden));}
  close(){
    if(!this.open)return;
    this.open=undefined;this.popup.hidden=true;this.fields.hidden=true;this.renderControls();
    if(!this.root.hidden)this.place();
  }
  private openFields(key:string,label:string){
    for(const section of this.sections)for(const part of section.parts)part.dataset.contextVisible=String(section.key===key);
    this.fields.dataset.options=key;this.fields.setAttribute("aria-label",label);
    this.fields.hidden=false;this.contextClose.hidden=!this.open?.context&&!this.dockProperties;
  }
  private menu=(trigger:HTMLButtonElement,key:string,fields:boolean,keyboard:boolean)=>{
    if(this.target?.composing)return;
    const same=this.open?.trigger===trigger;
    if(same){this.close();return;}
    this.open={key,trigger,fields};this.popup.hidden=fields;this.fields.hidden=!fields;
    const host=fields?this.fields:this.popup;
    if(fields)this.openFields(key,trigger.title);
    else{host.dataset.options=key;host.setAttribute("aria-label",trigger.title);}
    this.renderControls();
    if(this.dockProperties)this.placeMindPopup();else this.place();
    if(keyboard)visibleControls(host)[0]?.focus();
  };
  private apply=(change:FormatChange,gesture?:FormatGesture)=>{
    const t=this.target;if(!t)return;
    if(!gesture&&this.open?.key!=="paper")this.close();
    t.apply(change,gesture);if(!gesture&&!t.composing)t.focus();
  };
  private markdown=(command:MarkdownAction)=>{
    const t=this.target;if(!t||t.composing)return;this.close();t.command?.(command);t.focus();
  };
  formatShortcut(action:string){
    const target=this.target,key=action.slice(7);
    if(!target||target.composing)return false;
    if(key==="bold"||key==="italic"||key==="underline"||key==="strike"){
      if(!target.capabilities.includes(key))return false;
      if(target.layout==="markdown"&&key!=="underline")this.markdown({mark:key});
      else this.apply(toggleFace(target,key));
    }else if(key==="left"||key==="center"||key==="right"){
      if(!target.capabilities.includes("align"))return false;
      this.apply({align:key});
    }else if(key==="larger"||key==="smaller"){
      if(!target.capabilities.includes("size"))return false;
      this.apply({fontSize:target.values.fontSize+(key==="larger"?1:-1)});
    }else if(target.layout==="markdown")this.markdown({block:key as MarkdownBlock});
    else return false;
    return true;
  }
  private renderControls(force=false){
    if(this.view.signal.aborted)return;
    const t=this.target;
    const signature=JSON.stringify([this.object,this.dockProperties,this.panelOpen,t?.id,t?.layout,t?.values,t?.capabilities,t?.backgroundColors,t?.markdown,t?.composing,
      this.open?.key,this.open?.fields,this.sections.map(section=>section.parts.every(part=>part.hidden)),this.actions.map(action=>action.hidden)]);
    if(!force&&this.signature===signature)return;
    this.signature=signature;
    // Keep the live target for shortcuts even when the inspector owns its appearance controls.
    this.view.toolbar({target:this.panelOpen&&!t?.markdown?undefined:t,inspectorOpen:this.panelOpen,
      sections:this.toolbarSections,actions:this.actions,mindDock:this.dockProperties,open:this.open?.key,fieldsOpen:Boolean(this.open?.fields),
      apply:this.apply,markdown:this.markdown,menu:this.menu,cancelMenu:()=>{this.close();this.target?.focus();},history:this.history});
  }
  configure(owner:string,sections:ObjectSection[],actions:HTMLElement[]=[],mindDock=false){
    const newOwner=owner!==this.owner||mindDock!==this.dockProperties;
    const resetScroll=newOwner&&this.owner!=="";
    const previous=!newOwner&&this.open?.fields?this.open:undefined;
    if(newOwner||this.open?.fields&&!previous?.context)this.close();
    this.owner=owner;this.dockProperties=mindDock;
    this.sections=sections;
    this.actions=actions;this.renderControls(true);
    if(resetScroll)this.strip.scrollLeft=0;
    if(previous?.context){
      const section=this.objectSections.find(s=>s.key===previous.key);
      if(section)this.openFields(section.key,section.label);else this.close();
    }else if(previous){
      const b=this.sectionButton(previous.key);
      if(b)this.menu(b,previous.key,true,false);
    }
  }
  private sectionButton(key:string){
    const host=this.dockProperties?this.mindTools:this.extras;
    return host.querySelector<HTMLButtonElement>(`button[data-menu="${CSS.escape(key)}"]`);
  }
  openObjectSection(key:string){
    if(this.showPropertySection)return this.showPropertySection(key);
    if(this.dockProperties?this.mindDock.hidden:this.root.hidden||!this.object)return false;
    const button=this.sectionButton(key);
    if(!button)return false;
    if(this.open?.trigger!==button)this.menu(button,key,true,false);
    visibleControls(this.fields)[0]?.focus();
    return true;
  }
  openContextSection(section:ObjectSection,point:Point,focus:()=>void){
    this.close();
    if(this.showPropertySection){this.showPropertySection(section.key);return;}
    this.open={key:section.key,fields:true,context:{point,focus}};
    this.openFields(section.key,section.label);
    this.placeContext();
    (visibleControls(this.fields).find(control=>control!==this.contextClose)??this.contextClose).focus({preventScroll:true});
  }
  showContext(viewport:ScreenArea){
    if(!this.open?.context)this.close();
    this.target=undefined;this.object=false;this.overlapsTopic=undefined;this.root.hidden=true;
    this.viewport=viewport;this.placeContext();
  }
  showMindDock(viewport:ScreenArea){
    this.root.hidden=true;this.target=undefined;this.object=false;this.viewport=viewport;
    this.placeMindPopup();
  }
  private placeMindPopup(){
    if(!this.dockProperties||!this.open?.trigger||!this.mindTools.contains(this.open.trigger)||this.mindDock.hidden)return;
    const dock=this.mindDock.getBoundingClientRect(),origin=this.mount.getBoundingClientRect();
    this.placePopup(dock.left-origin.left,dock.top-origin.top,dock.height,this.mindDock,this.mindDock);
  }
  private placeContext(){
    const context=this.open?.context,v=this.viewport;if(!context||!v)return;
    const panel=this.fields,margin=6;
    panel.toggleAttribute("data-sheet",this.sheet);
    panel.style.maxWidth=Math.max(1,v.right-v.left-margin*2)+"px";
    panel.style.width=this.sheet?"440px":"";
    const width=panel.offsetWidth;
    const left=this.sheet?(v.left+v.right-width)/2:clamp(context.point.x,v.left+margin,v.right-margin-width);
    const top=this.occupied.reduce((top,obstacle)=>left<obstacle.right+margin&&left+width>obstacle.left-margin
      ?Math.max(top,obstacle.bottom+margin):top,v.top+margin);
    const bottom=this.docked&&!this.root.hidden?Math.min(v.bottom,this.root.offsetTop):v.bottom;
    panel.style.maxHeight=Math.max(1,bottom-top-margin)+"px";
    panel.style.left=left+"px";
    panel.style.top=(this.sheet?bottom-margin-panel.offsetHeight:clamp(context.point.y,top,bottom-margin-panel.offsetHeight))+"px";
    panel.style.bottom="auto";
  }
  hide(){this.root.hidden=true;this.close();this.target=undefined;this.object=false;this.overlapsTopic=undefined;}
  showObject(anchor:ScreenArea,viewport:ScreenArea,handles:readonly {x:number;y:number}[]=[],overlapsTopic?:(area:ScreenArea)=>boolean){
    if(!this.object)this.close();this.target=undefined;this.handles=handles;this.object=true;
    this.overlapsTopic=overlapsTopic;
    this.present("object",barText.object,anchor,viewport);
  }
  show(target:FormatTarget,anchor:ScreenArea,viewport:ScreenArea){
    if(this.target?.id!==target.id||this.target?.layout!==target.layout||Boolean(this.target?.markdown)!==Boolean(target.markdown)){
      this.close();this.strip.scrollLeft=0;
    }
    this.object=false;this.target=target;this.handles=[];this.overlapsTopic=undefined;
    if(this.panelOpen&&!target.markdown){
      this.present("object",barText.object,anchor,viewport);return;
    }
    const label=target.layout==="markdown"?barText.markdown:target.layout==="sticky"?barText.sticky:target.layout==="table"?barText.table:barText.text;
    this.present(target.layout??"generic",label,anchor,viewport);
  }
  private present(layout:string,label:string,anchor:ScreenArea,viewport:ScreenArea){
    this.anchor=anchor;this.viewport=viewport;
    if(this.root.dataset.layout!==layout)this.root.dataset.layout=layout;
    if(this.strip.getAttribute("aria-label")!==label)this.strip.setAttribute("aria-label",label);
    this.root.hidden=!this.docked&&(anchor.right<viewport.left||anchor.left>viewport.right||anchor.bottom<viewport.top||anchor.top>viewport.bottom);
    if(this.root.hidden){this.placeContext();return;}
    this.extras.hidden=!this.propertiesEnabled||!this.hasTools;
    if(this.open?.fields&&this.open.trigger&&!this.open.trigger.getClientRects().length)this.close();
    if(layout==="object"&&this.extras.hidden){this.root.hidden=true;return;}
    this.renderControls();this.place();this.placeContext();
  }
  private placePopup(x:number,y:number,barHeight:number,bar=this.root,strip=this.strip){
    const op=this.open,v=this.viewport;if(!op?.trigger||!v)return;
    const panel=op.fields?this.fields:this.popup,margin=6;
    const sheet=op.fields&&this.sheet;
    panel.toggleAttribute("data-sheet",sheet);
    panel.style.maxWidth=Math.max(1,v.right-v.left-margin*2)+"px";
    // In a landscape window the Lite layout button has an empty rail to
    // its right. A sheet below that button can be shorter than one field.
    if(sheet&&op.key==="mind-density"&&bar===this.mindDock&&v.bottom-v.top<410){
      const left=x+bar.getBoundingClientRect().width+8;
      let right=v.right-margin;
      for(const r of this.occupied)if(r.left-left>=280+margin)right=Math.min(right,r.left-margin);
      if(right-left>=280){
        const width=Math.min(440,right-left);
        const top=this.occupied.reduce((edge,r)=>left<r.right+margin&&left+width>r.left-margin?
          Math.max(edge,r.bottom+margin):edge,v.top+margin);
        if(top<y+barHeight){
          panel.style.width=width+"px";panel.style.left=left+"px";
          panel.style.maxHeight=Math.max(1,v.bottom-margin-top)+"px";
          panel.style.top=top+"px";panel.style.bottom="auto";
          return;
        }
      }
    }
    panel.style.width=sheet?"440px":"";
    const width=panel.offsetWidth,trigger=op.trigger.getBoundingClientRect(),rail=strip.getBoundingClientRect();
    const origin=bar.getBoundingClientRect();
    const left=sheet?(v.left+v.right-width)/2:
      clamp(x+clamp(trigger.left,rail.left,rail.right)-origin.left,v.left+margin,v.right-margin-width);
    const ceiling=this.occupied.reduce((top,obstacle)=>left<obstacle.right+margin&&left+width>obstacle.left-margin
      ?Math.max(top,obstacle.bottom+margin):top,v.top+margin);
    panel.style.left=(op.fields?left:left-x)+"px";
    // Only the bottom format bar reserves the space above it. The mind dock
    // can sit at the top of a narrow window, below the navigation controls.
    if(sheet&&bar!==this.mindDock){
      panel.style.maxHeight=Math.max(1,y-ceiling-4)+"px";
      panel.style.top=ceiling+"px";panel.style.bottom="auto";
      return;
    }
    const belowTop=Math.max(y+barHeight+4,ceiling);
    const above=y-4-ceiling,below=v.bottom-margin-belowTop;
    const up=above>=Math.min(panel.scrollHeight,245)||above>below;
    panel.style.maxHeight=Math.max(1,up?above:below)+"px";
    panel.style.top=op.fields?(up?y-4-panel.offsetHeight:belowTop)+"px":up?"auto":belowTop-y+"px";
    panel.style.bottom=!op.fields&&up?barHeight+4+"px":"auto";
  }
  private updateScroll(){
    this.back.disabled=this.strip.scrollLeft<=1;
    this.forward.disabled=this.strip.scrollLeft+this.strip.clientWidth>=this.strip.scrollWidth-1;
  }
  private place(){
    const a=this.anchor,v=this.viewport;if(!a||!v)return;
    const margin=6,gap=12,usable=Math.max(1,v.right-v.left-2*margin);
    // Desktop tools share a CSS row with navigation. Menus still use the unobstructed canvas.
    const topBar=Boolean(this.showPropertySection);
    if(!topBar)this.root.style.maxWidth=Math.min(usable,1040)+"px";
    const sheet=Boolean(this.sheet&&this.open?.fields&&this.open.trigger);
    const docked=this.docked||sheet;
    this.root.toggleAttribute("data-sheet-open",sheet);
    this.root.toggleAttribute("data-docked",docked);
    const scrollCapacity=this.root.clientWidth-this.sheetClose.offsetWidth;
    const overflow=this.strip.scrollWidth>scrollCapacity+1;
    if(this.back.hidden===overflow)this.back.hidden=this.forward.hidden=!overflow;
    if(overflow)this.updateScroll();
    const w=this.root.offsetWidth??270,h=this.root.offsetHeight??38;
    if(topBar){
      this.placePopup(this.root.offsetLeft,this.root.offsetTop,h);return;
    }
    if(docked){
      const x=v.left+margin;
      const y=Math.max(v.top+margin,v.bottom-margin-h);
      this.root.style.left=x+"px";this.root.style.top=y+"px";
      this.placePopup(x,y,h);return;
    }
    const cx=(a.left+a.right-w)/2,cy=(a.top+a.bottom-h)/2;
    const centerX=clamp(cx,v.left+margin,v.right-margin-w),top=clamp(a.top-gap-h,v.top+margin,v.bottom-margin-h),below=clamp(a.bottom+gap,v.top+margin,v.bottom-margin-h);
    let x=centerX,y=a.top-gap-h>=v.top+margin?top:below;
    const avoidsControls=(px:number,py:number)=>!this.occupied.some(area=>px<area.right+4&&px+w>area.left-4&&py<area.bottom+4&&py+h>area.top-4);
    const clear=(px:number,py:number)=>avoidsControls(px,py)&&
      this.handles.every(p=>p.x<px-11||p.x>px+w+11||p.y<py-11||p.y>py+h+11);
    const suitable=(px:number,py:number)=>clear(px,py)&&!this.overlapsTopic?.({left:px,top:py,right:px+w,bottom:py+h});
    if(!suitable(x,y)){
      const sideY=clamp(cy,v.top+margin,v.bottom-margin-h);
      const occupiedBottom=Math.max(v.top,...this.occupied.map(area=>area.bottom));
      const positions=[[centerX,below],[centerX,top],[clamp(a.right+gap,v.left+margin,v.right-margin-w),sideY],
        [clamp(a.left-w-gap,v.left+margin,v.right-margin-w),sideY],[centerX,clamp(occupiedBottom+margin,v.top+margin,v.bottom-margin-h)],
        [v.left+margin,v.top+margin],[v.right-margin-w,v.bottom-margin-h]];
      // Keep the toolbar close to the selection when all nearby positions cover topics.
      let free=positions.slice(0,4).find(([px,py])=>suitable(px,py));
      if(!free&&!clear(x,y))free=positions.find(([px,py])=>clear(px,py))??positions.find(([px,py])=>avoidsControls(px,py));
      if(free)[x,y]=free;
    }
    this.root.style.left=x+"px";this.root.style.top=y+"px";
    this.placePopup(x,y,h);
  }
}

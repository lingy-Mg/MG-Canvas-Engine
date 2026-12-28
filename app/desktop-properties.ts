import {tr} from "./i18n.ts";
import {restoreMindGroups} from "./mind-inspector.ts";
import type {ObjectSection} from "./text-format-bar.ts";
import type {GeometryProperties} from "./geometry-properties.ts";
import {isGantt,type BoardObject} from "../core/document.ts";

const icons:Record<BoardObject["kind"],string>={
  shape:"shapes",connector:"connect",mindmap:"mind",text:"text",image:"image",attachment:"file",
  ink:"ink-stroke",path:"path",table:"table",gantt:"gantt",calendar:"calendar",timer:"timer",section:"section",
};
export function propertyIcon(item?:BoardObject){
  if(!item)return "select-all";
  if(isGantt(item))return "gantt";
  if(item.kind==="shape")return item.content?(item.content.kind==="tier"?"tier":item.content.kind==="todo"?"todo":item.content.kind==="calculator"?"calculator":item.content.kind==="sticky"?"sticky":"document"):item.shape;
  return icons[item.kind];
}

export type PropertyScope={key:string;label:string;sections:string[]};

/** Tabs cover the current target only. Selecting its parent is an explicit navigation. */
export function propertyScopes(sections:readonly Pick<ObjectSection,"key"|"label">[],mind:boolean){
  const groups:PropertyScope[]=[];
  const labels:Record<string,string>={appearance:tr("本主题"),map:tr("整图")};
  for(const section of sections){
    const key=mind&&["layout","theme"].includes(section.key)?"map":section.key;
    const previous=groups.find(group=>group.key===key);
    if(previous)previous.sections.push(section.key);
    else groups.push({key,label:mind?labels[key]??section.label:section.label,sections:[section.key]});
  }
  const order=["appearance","structure","map"];
  if(mind)groups.sort((a,b)=>order.indexOf(a.key)-order.indexOf(b.key));
  return groups;
}

/** Fields stay in their original live forms so changing scope never creates a second editing session. */
export class DesktopProperties{
  private buttons:HTMLElement;
  private fields:HTMLElement;
  private geometrySlot:HTMLElement;
  private geometry?:GeometryProperties;
  private sections:readonly ObjectSection[]=[];
  private all:readonly ObjectSection[]=[];
  private mind=false;
  private scopes:PropertyScope[]=[];
  private owner="";
  private active="";
  private onScopeChange?:(scope:PropertyScope)=>void;
  private gap="24";
  private scroll=new Map<string,number>();
  get mindScope(){return this.mind?this.active:undefined;}
  get detail(){
    if(!this.scopes.some(scope=>scope.key==="line"||scope.key==="outline"))return;
    if(this.active==="label"||this.active==="ends")return this.active;
  }
  leaveDetail(){
    if(this.detail)this.show(this.scopes[0].key);
  }
  constructor(buttons:HTMLElement,fields:HTMLElement,geometrySlot:HTMLElement){
    this.buttons=buttons;this.fields=fields;this.geometrySlot=geometrySlot;
    fields.addEventListener("input",event=>{
      const field=event.target;
      if(field instanceof HTMLInputElement&&field.name==="arrangeGap"&&field.validity.valid)this.gap=field.value;
    });
    buttons.addEventListener("keydown",event=>{
      if(event.isComposing||event.altKey||event.ctrlKey||event.metaKey)return;
      const tabs=Array.from(buttons.querySelectorAll("button")),i=tabs.indexOf(event.target as HTMLButtonElement);
      if(i<0)return;
      const index=event.key==="Home"?0:event.key==="End"?tabs.length-1:
        event.key==="ArrowLeft"?(i+tabs.length-1)%tabs.length:event.key==="ArrowRight"?(i+1)%tabs.length:-1;
      if(index<0)return;
      event.preventDefault();event.stopPropagation();
      this.show(tabs[index].dataset.scope);
      tabs[index].focus({preventScroll:true});
    });
  }
  clear(){
    this.all=[];this.sections=[];this.scopes=[];this.owner="";this.active="";
    this.onScopeChange=undefined;
    this.geometry=undefined;this.geometrySlot.replaceChildren();
    this.scroll.clear();
    this.buttons.replaceChildren();this.fields.replaceChildren();
  }
  mount(owner:string,content:HTMLElement,sections:ObjectSection[],options:{
    mind:boolean;initial?:string;onScopeChange?:(scope:PropertyScope)=>void;geometry?:GeometryProperties;
  }){
    const {mind,initial,onScopeChange,geometry}=options;
    const same=this.owner===owner;
    if(same){
      this.scroll.set(this.active,this.fields.scrollTop);
      if(mind)restoreMindGroups(this.fields,content);
      const open=new Set(Array.from(this.fields.querySelectorAll<HTMLDetailsElement>("details[data-custom][open]"),el=>el.dataset.custom));
      for(const group of content.querySelectorAll<HTMLDetailsElement>("details[data-custom]"))group.open=open.has(group.dataset.custom);
    }else this.scroll.clear();
    const gap=content.querySelector<HTMLInputElement>('[name="arrangeGap"]');
    if(gap)gap.value=this.gap;
    const selected=same?this.active:initial;
    this.active="";
    this.onScopeChange=onScopeChange;
    this.owner=owner;
    this.all=sections;this.mind=mind;
    // Remember expansion while refreshing the same whole selection.
    geometry?.setExpanded(same&&this.geometry?.position.hidden===false);
    this.geometry=geometry;
    this.geometrySlot.replaceChildren();
    this.fields.replaceChildren(content);
    if(geometry){
      this.geometrySlot.append(geometry.trigger);
      this.fields.prepend(geometry.form);
    }
    this.syncVisibility(true,selected);
  }
  syncVisibility(force=false,remembered?:string){
    const visible=this.all.filter(section=>section.parts.some(part=>!part.hidden));
    if(!force&&this.sections.length===visible.length&&visible.every((s,i)=>this.sections[i]===s))return;
    this.sections=visible;
    const next=propertyScopes(visible,this.mind);
    const changed=next.length!==this.scopes.length||next.some((s,i)=>s.key!==this.scopes[i].key||s.label!==this.scopes[i].label);
    this.scopes=next;
    if(!force)remembered=this.active;
    this.buttons.hidden=this.scopes.length<2;
    // Committing a text draft during pointerdown rebuilds the form. Keep the pressed tab alive through click.
    if(changed&&this.buttons.hidden)this.buttons.replaceChildren();
    else if(changed)this.buttons.replaceChildren(...this.scopes.map(scope=>{
      const button=document.createElement("button");
      button.type="button";button.textContent=scope.label;button.dataset.scope=scope.key;
      button.setAttribute("aria-controls",this.fields.id);
      if(this.mind&&scope.key==="structure"){
        button.title=tr("包含本主题和所有下级，包括已折叠的主题。");
        button.setAttribute("aria-description",button.title);
      }
      button.onclick=()=>this.show(scope.key);
      return button;
    }));
    if(!remembered||!this.show(remembered))this.show(this.scopes[0]?.key);
  }
  show(key?:string){
    const page=this.scopes.find(scope=>scope.key===key||key&&scope.sections.includes(key));
    if(!page)return false;
    if(this.active&&this.active!==page.key)this.scroll.set(this.active,this.fields.scrollTop);
    for(const button of this.buttons.querySelectorAll("button")){
      const selected=button.dataset.scope===page.key;
      button.setAttribute("aria-pressed",String(selected));
      button.tabIndex=selected?0:-1;
    }
    for(const section of this.sections)for(const part of section.parts)
      part.toggleAttribute("data-scope-hidden",!page.sections.includes(section.key));
    if(this.active!==page.key){
      this.active=page.key;
      if(this.geometry){
        if(this.detail){
          this.geometry.setExpanded(false);
          this.geometry.trigger.remove();this.geometry.form.remove();
        }else if(!this.geometrySlot.contains(this.geometry.trigger)){
          this.geometrySlot.append(this.geometry.trigger);this.fields.prepend(this.geometry.form);
        }
      }
      this.onScopeChange?.(page);
      this.fields.scrollTop=this.scroll.get(page.key)??0;
    }
    return true;
  }
  focus(){
    const controls=this.fields.querySelectorAll<HTMLElement>("input:enabled,select:enabled,textarea:enabled,button:enabled,summary");
    const first=Array.from(controls).find(el=>el.getClientRects().length&&!el.matches("input[type=radio]:not(:checked),.number-adjust"));
    const target=first??this.buttons.querySelector<HTMLButtonElement>('[aria-pressed="true"]')??this.fields;
    target.focus({preventScroll:true});
    target.scrollIntoView({block:"nearest"});
  }
}

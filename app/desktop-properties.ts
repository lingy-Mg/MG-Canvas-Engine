import type {ObjectSection} from "./text-format-bar.ts";

export type PropertyScope={key:string;label:string;sections:string[]};

/** Keep a topic selected while editing its parent map. Never infer scope from the translated label. */
export function propertyScopes(sections:readonly Pick<ObjectSection,"key"|"label">[],mind:boolean){
  const groups:PropertyScope[]=[];
  const labels:Record<string,string>={appearance:"主题",structure:"分支",map:"整图"};
  for(const section of sections){
    const key=mind&&["layout","theme"].includes(section.key)?"map":section.key;
    const previous=groups.find(group=>group.key===key);
    if(previous)previous.sections.push(section.key);
    else groups.push({key,label:mind?labels[key]??section.label:section.label,sections:[section.key]});
  }
  const order=["appearance","structure","map"];
  if(mind)groups.sort((a,b)=>order.indexOf(a.key)-order.indexOf(b.key));
  else groups.sort((a,b)=>Number(a.key==="geometry")-Number(b.key==="geometry"));
  return groups;
}

/** Fields stay in their original live forms so changing scope never creates a second editing session. */
export class DesktopProperties{
  private buttons:HTMLElement;
  private fields:HTMLElement;
  private sections:readonly ObjectSection[]=[];
  private all:readonly ObjectSection[]=[];
  private mind=false;
  private scopes:PropertyScope[]=[];
  private owner="";
  private active="";
  constructor(buttons:HTMLElement,fields:HTMLElement){
    this.buttons=buttons;this.fields=fields;
  }
  clear(){
    this.all=[];this.sections=[];this.scopes=[];this.owner="";this.active="";
    this.buttons.replaceChildren();this.fields.replaceChildren();
  }
  mount(owner:string,content:HTMLElement,sections:ObjectSection[],mind:boolean,initial?:string){
    const same=this.owner===owner,scroll=same?this.fields.scrollTop:0;
    this.owner=owner;
    this.all=sections;this.mind=mind;
    this.fields.replaceChildren(content);
    this.syncVisibility(true,same?this.active:initial);
    this.fields.scrollTop=scroll;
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
    if(changed)this.buttons.replaceChildren(...this.scopes.map(scope=>{
      const button=document.createElement("button");
      button.type="button";button.textContent=scope.label;button.dataset.scope=scope.key;
      button.setAttribute("aria-controls",this.fields.id);
      button.onclick=()=>this.show(scope.key);
      return button;
    }));
    if(!remembered||!this.show(remembered))this.show(this.scopes[0]?.key);
  }
  show(key?:string){
    const page=this.scopes.find(scope=>scope.key===key||key&&scope.sections.includes(key));
    if(!page)return false;
    for(const button of this.buttons.querySelectorAll("button"))
      button.setAttribute("aria-pressed",String(button.dataset.scope===page.key));
    for(const section of this.sections)for(const part of section.parts)
      part.toggleAttribute("data-scope-hidden",!page.sections.includes(section.key));
    if(this.active!==page.key)this.fields.scrollTop=0;
    this.active=page.key;
    return true;
  }
  focus(){
    const controls=this.fields.querySelectorAll<HTMLElement>("input:enabled,select:enabled,textarea:enabled,button:enabled,summary");
    const first=Array.from(controls).find(el=>el.getClientRects().length);
    (first??this.buttons.querySelector<HTMLButtonElement>('[aria-pressed="true"]'))?.focus({preventScroll:true});
  }
}

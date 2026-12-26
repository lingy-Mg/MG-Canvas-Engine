import type {Id} from "../core/document.ts";
import {boxBounds,localToWorld,worldToScreen} from "../core/geometry.ts";
import type {Camera,Rect} from "../core/geometry.ts";
import {cardInk} from "../features/card-content.ts";
import type {JsonAction} from "../features/json-document.ts";
import {jsonHeaderHeight,type JsonControls,type JsonBranch} from "../features/json-layout.ts";
import type {WorkspaceTheme} from "../platform/theme.ts";
import {hitDetail} from "../scene/board.ts";
import type {Scene} from "../scene/board.ts";
import {codeCopyButton,codeCopyInset,codeCopySize} from "./code-copy-button.ts";
import type {CopyCode} from "./code-copy-button.ts";
import {language,tr} from "./i18n.ts";

type Control={node:HTMLElement;label:string};
type ChangeView=(id:Id,label:string,bodyStart:number,action:JsonAction)=>void;
function jsonButton(title:string,run:()=>void){
  const button=document.createElement("button");
  button.type="button";button.title=title;button.setAttribute("aria-label",title);
  button.addEventListener("pointerdown",event=>{if(event.button===0)event.preventDefault();});
  button.addEventListener("click",run);
  return button;
}
function jsonViews(json:JsonControls,compact:boolean,change:(action:JsonAction)=>void){
  const group=document.createElement("div");
  group.className="json-views";group.setAttribute("role","group");group.setAttribute("aria-label",tr("JSON 视图"));
  for(const [mode,caption,icon] of [["code",tr("格式化"),"code"],["tree",tr("树形"),"mind"],["table",tr("表格"),"table"]] as const){
    if(mode==="table"&&!json.table)continue;
    const button=jsonButton(caption,()=>change(mode));
    button.dataset.view=mode;button.setAttribute("aria-pressed",String(mode===json.mode));
    if(compact){
      const svg=document.createElementNS("http://www.w3.org/2000/svg","svg"),use=document.createElementNS(svg.namespaceURI,"use");
      svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");
      use.setAttribute("href","#glyph-"+icon);svg.append(use);button.append(svg);
    }else button.textContent=caption;
    group.append(button);
  }
  return group;
}
function jsonToggle(branch:JsonBranch,change:(action:JsonAction)=>void){
  const button=jsonButton(branch.collapsed?tr("展开分支"):tr("折叠分支"),()=>change({toggle:branch.offset}));
  button.className="json-branch";button.setAttribute("aria-expanded",String(!branch.collapsed));
  return button;
}
export class CanvasCodeCopies{
  private layer=document.createElement("div");
  private controls=new Map<Id,Map<string,Control>>();
  private copy:CopyCode;
  private editable:(id:Id)=>boolean;
  private change:ChangeView;
  constructor(viewport:HTMLElement,copy:CopyCode,editable:(id:Id)=>boolean,change:ChangeView){
    this.copy=copy;this.editable=editable;this.change=change;
    this.layer.className="canvas-code-copies";
    viewport.append(this.layer);
  }
  place(groups:Scene,camera:Camera,width:number,height:number,theme:WorkspaceTheme,near:(bounds:Rect)=>Scene){
    const next=new Map<Id,Map<string,Control>>(),z=camera.zoom;
    for(const group of groups){
      if(group.table||group.topicCount)continue;
      const card=group.items.find(item=>item.kind==="cardText");
      if(!card)continue;
      const {box,layout}=card;
      const {id,label}=box;
      let ink:string|undefined;
      const place=(key:string,left:number,top:number,w:number,h:number,make:()=>HTMLElement)=>{
        const center=localToWorld({x:left+w/2,y:top+h/2},box),screen=worldToScreen(center,camera);
        const bounds=boxBounds({at:{x:center.x-w/2,y:center.y-h/2},width:w,height:h,rotation:box.rotation});
        const min=worldToScreen(bounds.min,camera),max=worldToScreen(bounds.max,camera);
        if(min.x<0||min.y<0||max.x>width||max.y>height)return;
        const nearby=near(bounds);
        if(nearby.at(-1)?.id!==group.id&&[
          center,...[0,w].flatMap(dx=>[0,h].map(dy=>localToWorld({x:left+dx,y:top+dy},box)))
        ].some(point=>hitDetail(nearby,point,0,z)?.group.id!==group.id))return;
        let control=this.controls.get(id)?.get(key);
        if(!control||control.label!==label){
          control={label,node:make()};this.layer.append(control.node);
        }
        const {node}=control;
        node.style.width=w*z+"px";node.style.height=h*z+"px";
        node.style.transform=`translate(${screen.x}px,${screen.y}px) rotate(${box.rotation}rad) translate(-50%,-50%)`;
        let row=next.get(id);
        if(!row){row=new Map();next.set(id,row);}
        row.set(key,control);return node;
      };
      for(const band of layout.bands){
        if(band.kind!=="code")continue;
        const {bodyStart,bodyEnd,json}=band,right=band.x+band.width;
        const size=Math.min(28/z,codeCopySize(Math.min(band.height,box.height-band.y),band.rightPadding));
        const top=band.y+(json?(jsonHeaderHeight-size)/2:codeCopyInset);
        if(size*z>=16){
          const copy=place(String(bodyStart),right-codeCopyInset-size,top,size,size,()=>
            codeCopyButton(()=>this.copy(label.slice(bodyStart,bodyEnd))));
          if(copy)copy.style.color=ink??=cardInk(box,theme);
        }
        if(!json||!this.editable(id)||jsonHeaderHeight*z<20)continue;
        const change=(action:JsonAction)=>this.change(id,label,bodyStart,action);
        const end=right-38,room=(end-band.x-(band.width>=300?72:6))*z;
        const compact=room<(json.table?182:136);
        const w=Math.min(room,compact?(json.table?96:64):(json.table?192:140))/z,h=Math.min(34,34/z);
        if(w*z>=56){
          const tabs=place(bodyStart+language()+compact,end-w,band.y+(jsonHeaderHeight-h)/2,w,h,()=>jsonViews(json,compact,change));
          if(tabs)tabs.style.color=ink??=cardInk(box,theme);
        }
        for(const b of json.branches){
          if(b.size*z>=12)place(bodyStart+language()+"/"+b.offset,b.x,b.y,b.size,b.size,()=>jsonToggle(b,change));
        }
      }
    }
    for(const [id,row] of this.controls)for(const [at,control] of row){
      if(next.get(id)?.get(at)!==control)control.node.remove();
    }
    this.controls=next;
  }
  clear(){
    if(!this.controls.size)return;
    this.controls.clear();this.layer.replaceChildren();
  }
  dispose(){this.clear();this.layer.remove();}
}

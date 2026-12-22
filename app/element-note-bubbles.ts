import {localized,tr} from "./i18n.ts";
import type {Shortcuts} from "./shortcuts.ts";
import {boxBounds,worldToScreen} from "../core/geometry.ts";
import type {Camera,Point,Rect} from "../core/geometry.ts";
import type {BoardDocument,BoardObject,Id,Topic} from "../core/document.ts";
import {segmentDistance} from "../core/path-geometry.ts";
import type {PathSegment} from "../core/path-geometry.ts";
import {flowLabelAnchor} from "../features/flow.ts";
import {elementNoteKey} from "../features/element-notes.ts";
import type {ElementNoteRef,ElementNoteSnapshot} from "../features/element-notes.ts";
import {graphemePrefix,textRows} from "../features/text-layout.ts";
import type {DrawGroup,Scene} from "../scene/board.ts";
import {localRect,topicPlacement} from "../scene/topic-placement.ts";
import {topicBranchProfile} from "../renderers/topic-branch.ts";
import type {ScreenArea} from "./text-format-bar.ts";
import type {NoteStyle} from "./settings-catalog.ts";

const noteText=localized(()=>({
  topic:tr("脑图主题"),
  flow:tr("流程节点"),
  connector:tr("连接线"),
  edit:tr("单击编辑 · Ctrl 或 Shift 多选"),
  view:tr("查看备注"),
  hint:tr("，查看备注"),
}));

type BubbleSize={width:number;height:number;text:string};
type BubbleTarget={ref:ElementNoteRef;name:string;note:string;area:ScreenArea};
const bubbleSides=[["right","left"],["top","bottom"],["left","right"],["bottom","top"]] as const;
// Notes prefer the space below their owner. The onboarding guide still starts at the right.
const noteSides=[bubbleSides[3],...bubbleSides.slice(0,3)];
type TailSide=typeof bubbleSides[number][1];
type BubblePlacement={area:ScreenArea;from:Point;to:Point;tail:TailSide;size:BubbleSize};
const lineHeight=20,fontSize=13;
// Keep the available text column constant when adding the card icon and padding.
const noteMetrics={
  margin:{inset:14,vertical:6,previewWidth:168},
  card:{inset:40,vertical:12,previewWidth:204},
};
const pin:BubbleSize={width:28,height:28,text:""};
const svgNS="http://www.w3.org/2000/svg";
const notedTopics=new WeakMap<Readonly<Record<Id,Topic>>,readonly Topic[]>();
const pickIndexes=new WeakMap<DrawGroup,ReadonlyMap<Id,Rect>>();
const branchStrokes=new WeakMap<DrawGroup,readonly {segments:readonly PathSegment[];radius:number;curved?:boolean}[]>();
const overlaps=(a:ScreenArea,b:ScreenArea,margin=0)=>a.left<b.right+margin&&a.right>b.left-margin&&
  a.top<b.bottom+margin&&a.bottom>b.top-margin;
const contains=(outer:ScreenArea,box:ScreenArea)=>box.left>=outer.left&&box.right<=outer.right&&box.top>=outer.top&&box.bottom<=outer.bottom;
const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(value,max));

export function noteOverlapsMindBranches(group:DrawGroup,region:Rect,curvesOnly=false):boolean{
  if(!group.topicCount)return false;
  const pose=topicPlacement(group),source=pose?.local??group;
  let strokes=branchStrokes.get(source);
  if(!strokes){
    strokes=source.items.flatMap(item=>{
      if(item.kind!=="path"||item.topicAlpha===0)return [];
      const points=item.points,[from,c1,c2,to]=points;
      let segments=item.segments;
      if(item.junction){
        const {x1,xStart,mid,xEnd,x2}=topicBranchProfile(item);
        const a={x:xStart,y:from.y},b={x:xEnd,y:to.y};
        segments=[{from:{x:x1,y:a.y},to:a},
          {from:a,to:b,controls:{c1:{x:mid,y:a.y},c2:{x:mid,y:b.y}}},{from:b,to:{x:x2,y:b.y}}];
      }else if(!segments){
        segments=item.curved&&points.length===4?[{from,to,controls:{c1,c2}}]:points.slice(1).map((to,i)=>({from:points[i],to}));
      }
      return [{segments,radius:Math.max(item.width,item.junction?.end??0)/2,curved:item.curved}];
    });
    branchStrokes.set(source,strokes);
  }
  const bounds=pose?localRect(region,pose.origin):region;
  return strokes.some(({segments,radius,curved})=>(!curvesOnly||curved)&&
    segments.some(segment=>segmentDistance(segment,bounds,radius)<=radius));
}

export function noteBubbleSize(note:string,width:number,maxLines:number,measure:(text:string)=>number,style:NoteStyle="margin"):BubbleSize{
  const {inset:textInset,vertical}=noteMetrics[style];
  const full=note.trim(),prefix=graphemePrefix(full,240);
  const rows=textRows(prefix,width-textInset,fontSize,{measure,maxLines,wordWrap:true,truncated:prefix!==full});
  return {width:Math.min(width,Math.ceil(Math.max(0,...rows.map(measure)))+textInset),
    height:vertical+rows.length*lineHeight,text:rows.join("\n")};
}

export function placeNoteBubble(anchor:ScreenArea,viewport:ScreenArea,sizes:readonly BubbleSize[],
  blocked:(area:ScreenArea,leader:ScreenArea)=>boolean,mode:"guide"|"summary"|"editor"="guide"):BubblePlacement|undefined{
  const inline=mode==="editor";
  const x=(anchor.left+anchor.right)/2,y=(anchor.top+anchor.bottom)/2;
  for(const size of sizes){
    const {width,height}=size;
    const shifts=[0,-22,22,-46,46];
    // A full editor can also tuck into the empty corner between two nodes.
    if(inline)shifts.push(-height/2,height/2,-width/2,width/2);
    for(const gap of inline?[11]:[11,25,46]){
      for(const shift of shifts){
        for(const [side,tail] of mode==="guide"?bubbleSides:noteSides){
          const vertical=side==="top"||side==="bottom";
          if(inline&&Math.abs(shift)>(vertical?width:height)/2)continue;
          const origin=inline||mode==="summary"&&size.text?anchor.left:x-width/2;
          const left=vertical?clamp(origin+shift,viewport.left,viewport.right-width):
            side==="right"?anchor.right+gap:anchor.left-gap-width;
          const top=vertical?(side==="bottom"?anchor.bottom+gap:anchor.top-gap-height):
            clamp(y-height/2+shift,viewport.top,viewport.bottom-height);
          const area={left,top,right:left+width,bottom:top+height};
          if(!contains(viewport,area))continue;
          const from={x:vertical?clamp(left+width/2,anchor.left,anchor.right):side==="right"?anchor.right:anchor.left,
            y:vertical?(side==="top"?anchor.top:anchor.bottom):clamp(top+height/2,anchor.top,anchor.bottom)};
          const to={x:vertical?clamp(from.x,left+9,area.right-9):side==="right"?left:area.right,
            y:vertical?(side==="top"?area.bottom:top):clamp(from.y,top+9,area.bottom-9)};
          // Leave room for the leader to meet its own topic before checking the space it crosses.
          const dx=to.x-from.x,dy=to.y-from.y,skip=Math.min(1,4/Math.hypot(dx,dy));
          const startX=from.x+dx*skip,startY=from.y+dy*skip;
          const leader={left:Math.min(startX,to.x),top:Math.min(startY,to.y),right:Math.max(startX,to.x),bottom:Math.max(startY,to.y)};
          if(blocked(area,leader))continue;
          return {area,from,to,tail,size};
        }
      }
    }
  }
}

function notesOnMap(item:Extract<BoardObject,{kind:"mindmap"}>){
  let notes=notedTopics.get(item.topics);
  if(!notes){notes=Object.values(item.topics).filter(topic=>topic.note);notedTopics.set(item.topics,notes);}
  return notes;
}
function screenArea(bounds:Rect,camera:Camera,origin:Point={x:0,y:0}):ScreenArea{
  const min=worldToScreen({x:bounds.min.x+origin.x,y:bounds.min.y+origin.y},camera);
  const max=worldToScreen({x:bounds.max.x+origin.x,y:bounds.max.y+origin.y},camera);
  return {left:min.x,top:min.y,right:max.x,bottom:max.y};
}
function topicPicks(group:DrawGroup){
  let picks=pickIndexes.get(group);
  if(!picks){
    const index=new Map<Id,Rect>();
    group.topicIds?.forEach((id,i)=>{
      const pick=group.picks[i];
      if("box" in pick&&!index.has(id))index.set(id,boxBounds(pick.box));
    });
    picks=index;pickIndexes.set(group,picks);
  }
  return picks;
}
function connectorArea(group:DrawGroup,camera:Camera):ScreenArea|undefined{
  const label=group.items.find(item=>item.kind==="text"),path=group.items.find(item=>item.kind==="path");
  if(label){
    const width=fontSize*graphemePrefix(label.text,100).length*camera.zoom/1.5,height=label.size*camera.zoom;
    const {x,y}=worldToScreen(label.at,camera),left=label.align==="center"?x-width/2:x;
    return {left,top:y-height,right:left+width,bottom:y+height/2};
  }
  const point=path&&flowLabelAnchor(path.points,true,0)?.point;
  if(point){
    const {x,y}=worldToScreen(point,camera);
    return {left:x-2,top:y-2,right:x+2,bottom:y+2};
  }
}
/** New notes have no summary yet. Use the same painted anchor for both states. */
export function noteAnchor(group:DrawGroup,camera:Camera,kind:BoardObject["kind"],topicId?:Id){
  if(kind==="mindmap"&&topicId!==undefined){
    const pose=topicPlacement(group),pick=topicPicks(pose?.local??group).get(topicId);
    return pick&&screenArea(pick,camera,pose?.origin);
  }
  return kind==="connector"?connectorArea(group,camera):screenArea(group.bounds,camera);
}

type NoteOrigin={anchor:ScreenArea;area:ScreenArea;tail:TailSide};

export function noteEditorPosition(anchor:ScreenArea|undefined,frame:ScreenArea,width:number,height:number,
  blocked:(area:ScreenArea)=>boolean,origin?:NoteOrigin){
  // Keep the draft accessible even when zooming past its owner or viewing a hidden layer.
  if(anchor&&overlaps(anchor,frame)){
    // Grow the chosen note in place. Track the owner's facing edge during pan and zoom.
    if(origin){
      const {area,tail,anchor:before}=origin;
      const x=tail==="right"?anchor.left-before.left+area.right-width:
        tail==="left"?anchor.right-before.right+area.left:anchor.left-before.left+area.left;
      const y=tail==="bottom"?anchor.top-before.top+area.bottom-height:
        tail==="top"?anchor.bottom-before.bottom+area.top:anchor.top-before.top+area.top;
      const left=clamp(x,frame.left,frame.right-width),top=clamp(y,frame.top,frame.bottom-height);
      const next={left,top,right:left+width,bottom:top+height};
      if(!overlaps(next,anchor)&&!blocked(next))return {left,top,tail};
    }
    const sizes=[{width,height,text:""}];
    const spot=placeNoteBubble(anchor,frame,sizes,blocked,"editor")??placeNoteBubble(anchor,frame,sizes,()=>false,"editor");
    if(spot)return {left:spot.area.left,top:spot.area.top,tail:spot.tail};
  }
  const left=clamp(anchor?anchor.right-width:frame.left,frame.left,frame.right-width);
  const top=clamp(anchor?anchor.top:frame.top,frame.top,frame.bottom-height);
  return {left,top,tail:undefined};
}

/** Keep the whole trigger under the preview so entering the card never loses hover. */
export function notePreviewPosition(area:ScreenArea,frame:ScreenArea,tail:TailSide,width:number,height:number,
  obstacles:readonly ScreenArea[]){
  const left=clamp(tail==="right"?area.right-width:area.left,frame.left,frame.right-width);
  let top=frame.top,bottom=frame.bottom;
  for(const box of obstacles){
    if(box.right<=left||box.left>=left+width)continue;
    if(box.bottom<=area.top)top=Math.max(top,Math.min(area.top,box.bottom+2));
    if(box.top>=area.bottom)bottom=Math.min(bottom,Math.max(area.bottom,box.top-2));
  }
  const maxHeight=bottom-top;
  const h=Math.min(maxHeight,height);
  return {left:left-area.left,top:clamp(tail==="bottom"?area.bottom-h:area.top,top,bottom-h)-area.top,maxHeight};
}

function targets(doc:BoardDocument,groups:Scene,camera:Camera,viewport:ScreenArea):BubbleTarget[]{
  const result:BubbleTarget[]=[];
  for(const group of groups){
    const item=doc.objects[group.id];
    if(item?.kind==="mindmap"){
      const topics=notesOnMap(item);
      if(!topics.length)continue;
      for(const {id,text,note} of topics){
        const area=noteAnchor(group,camera,item.kind,id);
        if(area&&note&&overlaps(area,viewport))result.push({ref:{objectId:group.id,topicId:id},name:text||noteText.topic,note,area});
      }
    }else if((item?.kind==="shape"||item?.kind==="connector")&&item.note){
      const area=noteAnchor(group,camera,item.kind);
      if(area&&overlaps(area,viewport))result.push({ref:{objectId:item.id},name:item.label||
        (item.kind==="shape"?noteText.flow:noteText.connector),note:item.note,area});
    }
  }
  return result;
}
const sameTarget=(ref:ElementNoteRef,selected?:ElementNoteRef)=>ref.objectId===selected?.objectId&&ref.topicId===selected.topicId;

type NoteBubbleActions={
  shortcuts:()=>Shortcuts;
  open:(ref:ElementNoteRef)=>void;
  editable:(ref:ElementNoteRef)=>boolean;
  remove:(notes:readonly ElementNoteSnapshot[])=>boolean;
  focusCanvas:()=>void;
};

type NoteControl={
  button:HTMLButtonElement;icon:SVGSVGElement;text:HTMLSpanElement;leader:SVGLineElement;target:BubbleTarget;spot:BubblePlacement;
};

export class ElementNoteBubbles{
  private style:NoteStyle="margin";
  private layer=document.createElement("div");
  private lines=document.createElementNS(svgNS,"svg");
  private controls=new Map<string,NoteControl>();
  private preview=document.createElement("span");
  private previewText=document.createElement("span");
  private frame?:ScreenArea;
  private occupied:readonly ScreenArea[]=[];
  private selected=new Map<string,ElementNoteSnapshot>();
  private measure=document.createElement("canvas").getContext("2d");
  private summaries=new Map<string,readonly BubbleSize[]>();
  private document?:BoardDocument;
  private visibleNotes=false;
  private font="";
  private actions:NoteBubbleActions;
  constructor(viewport:HTMLElement,actions:NoteBubbleActions){
    this.actions=actions;
    this.layer.className="element-note-bubbles";
    this.layer.setAttribute("role","group");
    this.refreshLabels();
    this.lines.setAttribute("aria-hidden","true");
    this.layer.append(this.lines);viewport.append(this.layer);
    this.preview.className="element-note-peek";
    this.preview.setAttribute("aria-hidden","true");
    this.previewText.dir="auto";
    this.preview.addEventListener("wheel",event=>{
      if(!event.ctrlKey&&!event.metaKey&&this.preview.scrollHeight>this.preview.clientHeight)event.stopPropagation();
    },{passive:true});
    this.layer.addEventListener("focusout",event=>{
      if(!this.owns(event.relatedTarget))this.clearSelection();
    });
  }
  refreshLabels(){this.layer.setAttribute("aria-label",tr("画布元素备注"));}
  setStyle(style:NoteStyle){
    if(this.style===style)return;
    this.style=style;this.summaries.clear();this.preview.remove();
  }
  editOrigin(ref:ElementNoteRef):NoteOrigin|undefined{
    const control=this.controls.get(elementNoteKey(ref));
    if(!control)return;
    const {spot,button,target}=control;
    const element=this.preview.parentElement===button?this.preview:button;
    const frame=this.layer.getBoundingClientRect(),box=element.getBoundingClientRect();
    const area={left:box.left-frame.left,right:box.right-frame.left,top:box.top-frame.top,bottom:box.bottom-frame.top};
    return {area,anchor:target.area,tail:spot.tail};
  }
  owns(target:EventTarget|null){return target instanceof Node&&this.layer.contains(target);}
  clearSelection(){
    if(!this.selected.size)return;
    this.selected.clear();this.markSelection();
  }
  private markSelection(){
    for(const [key,{button}] of this.controls){
      const selected=this.selected.has(key);
      button.toggleAttribute("data-selected",selected);
      if(button.hasAttribute("aria-pressed"))button.setAttribute("aria-pressed",String(selected));
    }
  }
  private select(key:string,entry:BubbleTarget,additive:boolean){
    this.preview.remove();
    if(!additive)this.selected.clear();
    if(additive&&this.selected.has(key))this.selected.delete(key);
    else this.selected.set(key,{ref:entry.ref,note:entry.note});
    this.markSelection();
  }
  private noteKeydown(event:KeyboardEvent,key:string,entry:BubbleTarget){
    if(event.isComposing||event.keyCode===229)return;
    const action=this.actions.shortcuts().match(event);
    if(event.key===" "&&!event.ctrlKey&&!event.altKey&&!event.metaKey&&this.actions.editable(entry.ref)){
      event.preventDefault();
      if(!event.repeat)this.select(key,entry,event.shiftKey);
    }else if(event.key==="Escape"){
      event.preventDefault();
      this.clearSelection();this.actions.focusCanvas();
    }else if(action==="delete"&&this.selected.size){
      event.preventDefault();
      if(!event.repeat&&this.actions.remove([...this.selected.values()])){
        this.clearSelection();this.actions.focusCanvas();
      }
    }
  }
  hasNotes(doc:BoardDocument){
    if(this.document!==doc){
      this.document=doc;
      this.visibleNotes=doc.order.some(id=>{
        const item=doc.objects[id];
        return item.kind==="mindmap"?notesOnMap(item).length>0:(item.kind==="shape"||item.kind==="connector")&&Boolean(item.note);
      });
    }
    return this.visibleNotes;
  }
  private sizes(note:string){
    let sizes=this.summaries.get(note);
    if(!sizes){
      const measure=(text:string)=>this.measure?.measureText(text).width??text.length*fontSize;
      const {inset}=noteMetrics[this.style];
      const full=noteBubbleSize(note,154+inset,1,measure,this.style),compact=noteBubbleSize(note,94+inset,1,measure,this.style);
      sizes=full.text===compact.text?[full,pin]:[full,compact,pin];
      if(this.summaries.size>=256)this.summaries.clear();
      this.summaries.set(note,sizes);
    }
    return sizes;
  }
  place(doc:BoardDocument,groups:Scene,camera:Camera,viewport:ScreenArea,occupied:readonly ScreenArea[],
    selected:ElementNoteRef|undefined,blocked:(area:ScreenArea,leader:ScreenArea)=>boolean,editing?:ElementNoteRef){
    const frame={left:viewport.left+4,top:viewport.top+4,right:viewport.right-4,bottom:viewport.bottom-4};
    this.frame=frame;this.occupied=occupied;
    const font=`400 ${fontSize}px ${getComputedStyle(this.layer).fontFamily}`;
    if(this.measure&&this.font!==font){this.font=font;this.measure.font=font;this.summaries.clear();}
    const candidates=targets(doc,groups,camera,frame);
    candidates.sort((a,b)=>Number(sameTarget(b.ref,selected))-Number(sameTarget(a.ref,selected)));
    const placed=[...occupied],next=new Set<string>();
    for(const entry of candidates){
      const {ref,area,note}=entry,highlight=sameTarget(ref,selected);
      if(sameTarget(ref,editing))continue;
      const spot=placeNoteBubble(area,frame,this.sizes(note),(box,leader)=>placed.some(other=>overlaps(box,other,3))||blocked(box,leader),"summary");
      if(!spot)continue;
      const key=elementNoteKey(ref);
      next.add(key);placed.push(spot.area);this.draw(key,entry,spot,highlight);
    }
    for(const [key,entry] of this.controls)if(!next.has(key)){
      if(this.preview.parentElement===entry.button)this.preview.remove();
      entry.button.remove();entry.leader.remove();this.controls.delete(key);
      this.selected.delete(key);
    }
  }
  private showPreview({button,icon,target,spot}:NoteControl){
    const frame=this.frame;
    if(!frame)return;
    const {preview,previewText}=this;
    if(preview.parentElement!==button){
      preview.replaceChildren(icon.cloneNode(true),previewText);
      button.append(preview);
      preview.scrollTop=0;
    }
    if(previewText.textContent!==target.note)previewText.textContent=target.note;
    preview.style.maxWidth=Math.min(noteMetrics[this.style].previewWidth,frame.right-frame.left)+"px";
    const {left,top,maxHeight}=notePreviewPosition(spot.area,frame,spot.tail,preview.offsetWidth,
      Math.min(150,preview.scrollHeight),this.occupied);
    preview.style.left=left+"px";preview.style.top=top+"px";
    preview.style.maxHeight=Math.min(150,maxHeight)+"px";
  }
  private draw(key:string,target:BubbleTarget,spot:BubblePlacement,highlight:boolean){
    const {area,from,to,tail,size}=spot;
    const {ref,name,note}=target,editable=this.actions.editable(ref);
    let entry=this.controls.get(key);
    if(!entry){
      const button=document.createElement("button"),text=document.createElement("span"),leader=document.createElementNS(svgNS,"line");
      const icon=document.createElementNS(svgNS,"svg"),use=document.createElementNS(svgNS,"use");
      icon.setAttribute("viewBox","0 0 24 24");icon.setAttribute("class","ui-icon");
      icon.setAttribute("aria-hidden","true");
      use.setAttribute("href","#glyph-note");icon.append(use);
      button.type="button";button.className="element-note-bubble";button.setAttribute("aria-controls","element-note-editor");
      const control={button,icon,text,leader,target,spot};
      const dismiss=()=>{if(this.preview.parentElement===button)this.preview.remove();};
      button.addEventListener("pointerenter",event=>{
        if(event.pointerType!=="touch"&&!event.buttons&&!event.shiftKey&&!event.ctrlKey&&!event.metaKey)this.showPreview(control);
      });
      button.addEventListener("pointerleave",dismiss);
      button.addEventListener("focus",()=>{if(button.matches(":focus-visible"))this.showPreview(control);});
      button.addEventListener("blur",dismiss);
      button.addEventListener("click",event=>{
        if((event.shiftKey||event.ctrlKey||event.metaKey)&&this.actions.editable(ref))this.select(key,control.target,true);
        else this.actions.open(ref);
      });
      button.addEventListener("keydown",event=>this.noteKeydown(event,key,control.target));
      text.dir="auto";button.append(icon,text);this.layer.append(button);this.lines.append(leader);
      entry=control;this.controls.set(key,entry);
    }
    entry.target=target;entry.spot=spot;
    const {button,text,leader}=entry;
    button.style.transform=`translate(${area.left}px,${area.top}px)`;
    button.style.width=size.width+"px";button.style.height=size.height+"px";
    button.dataset.tail=tail;
    if(!editable||this.selected.get(key)?.note!==note)this.selected.delete(key);
    const selected=this.selected.has(key);
    button.toggleAttribute("data-pin",!size.text);
    button.toggleAttribute("data-anchor-selected",highlight);button.toggleAttribute("data-selected",selected);
    if(editable)button.setAttribute("aria-pressed",String(selected));else button.removeAttribute("aria-pressed");
    button.setAttribute("aria-description",editable?noteText.edit:noteText.view);
    if(text.textContent!==size.text)text.textContent=size.text;
    button.setAttribute("aria-label",`${name}${noteText.hint} · ${note}`);
    if(this.preview.parentElement===button)this.showPreview(entry);
    leader.style.display=Math.hypot(to.x-from.x,to.y-from.y)>18?"":"none";
    leader.setAttribute("x1",String(from.x));leader.setAttribute("y1",String(from.y));
    leader.setAttribute("x2",String(to.x));leader.setAttribute("y2",String(to.y));
  }
  clear(){
    this.selected.clear();
    this.preview.remove();this.occupied=[];
    if(!this.controls.size)return;
    this.controls.clear();this.lines.replaceChildren();this.layer.replaceChildren(this.lines);
  }
  dispose(){this.clear();this.layer.remove();}
}

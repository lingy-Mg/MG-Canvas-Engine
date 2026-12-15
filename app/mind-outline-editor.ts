import {scope} from "./shortcut-commands.ts";
import type {Shortcuts} from "./shortcuts.ts";
import type {Id,MindMap} from "../core/document.ts";
import type {Point} from "../core/geometry.ts";
import {completedTopicIds,topicCompletionAction} from "../features/mindmap-completion.ts";
import {dropPlan,foldTopic,getMap,moveTopic,reorderTopic,setTopicCompletion,topSide} from "../features/mindmap.ts";
import type {TopicDraft,TopicDrop,TopicRef,TopicRelation} from "../features/mindmap.ts";
import type {EditorSession} from "../session/editor.ts";
import {TopicOutline} from "./topic-outline.ts";
import type {OutlineRow} from "./topic-outline.ts";
import type {MountedTextField} from "./object-editing-view.ts";

type OutlineActions={
  shortcuts:()=>Shortcuts;
  ready:()=>boolean; prepare:()=>void; canvas:(ref?:TopicRef)=>void;
  focused:(map:MindMap)=>TopicRef|undefined; select:(ref:TopicRef)=>boolean;
  edit:(ref:TopicRef,relation?:TopicRelation)=>void; finish:()=>void;
  history:(redo:boolean)=>void;
  menu:(source:HTMLElement,ref:TopicRef,point?:Point)=>void;
  note:(ref:TopicRef,source:HTMLElement)=>void;
};
type OutlineBody={
  map:MindMap; rows:readonly OutlineRow[]; active:Id; cursor:Id; selected?:ReadonlySet<Id>;
  completed:ReadonlySet<Id>; locked:boolean; editing?:Id; canUndo:boolean;canRedo:boolean;
};
export type MindOutlineView={commands:MindOutlineEditor;body?:OutlineBody};
type Drag={
  id:Id; pointer:number; handle:HTMLElement; source:HTMLElement; map:MindMap; start:Point; point:Point;
  started:boolean; target?:HTMLElement; drop?:TopicDrop; hit?:{id:Id;place:TopicDrop["place"]}; frame?:number;
};

/** This view keeps only focus, an inline field, and pointer feedback. EditorSession owns the tree and history. */
export class MindOutlineEditor{
  private scope?:{id:Id;generation:symbol};
  private draft?:TopicDraft;
  private index?:TopicOutline;
  private indexedMap?:MindMap;
  private view?:MindOutlineView;
  private drag?:Drag;
  constructor(private editor:EditorSession,readonly root:HTMLElement,private publish:(view:MindOutlineView|undefined)=>void,
    private actions:OutlineActions){}

  get active(){return Boolean(this.scope);}
  get dragging(){return Boolean(this.drag);}
  private selectedMap(){
    const id=this.editor.selection;
    return this.editor.selectedIds.length===1&&id&&!this.editor.isHidden(id)?getMap(this.editor,id):undefined;
  }
  private currentMap(){
    const map=this.selectedMap();
    return map&&this.scope?.id===map.id&&this.scope.generation===this.editor.generation?map:undefined;
  }
  shows(map:MindMap){return this.currentMap()===map;}
  private ref(id:Id,map=this.currentMap()):TopicRef|undefined{
    if(map&&Object.hasOwn(map.topics,id))return {mapId:map.id,topicId:id};
  }
  private ready(){
    const map=this.currentMap();
    return map&&!this.editor.isLocked(map.id)&&!this.draft&&this.actions.ready()?map:undefined;
  }
  sync(){
    const map=this.selectedMap(),current=this.currentMap();
    const lost=Boolean(this.scope&&!current),hadFocus=lost&&this.root.contains(document.activeElement);
    if(lost){
      this.cancelDrag();this.scope=undefined;this.draft=undefined;
    }
    if(!current||!map){
      this.index=undefined;this.indexedMap=undefined;
      if(map&&!this.view?.body&&this.view)return;
      this.setView(map?{commands:this}:undefined);
      if(hadFocus)this.actions.canvas();
      return;
    }
    if(this.drag&&this.drag.map!==map)this.cancelDrag();
    const shown=this.draft?.map??map,range=this.editor.selectedTopics.get(map.id);
    const active=this.draft?.topicId??this.actions.focused(map)?.topicId??range?.values().next().value??map.rootId;
    const locked=this.editor.isLocked(map.id),canUndo=this.editor.canUndo,canRedo=this.editor.canRedo;
    const prior=this.view?.body;
    if(prior?.map===shown&&prior.active===active&&prior.selected===range&&prior.locked===locked&&
      prior.editing===this.draft?.topicId&&prior.canUndo===canUndo&&prior.canRedo===canRedo)return;
    if(!this.index||this.indexedMap?.topics!==shown.topics){this.index=new TopicOutline(shown);this.indexedMap=shown;}
    // A topic located through the sidebar may be selected inside a saved fold.
    const expanded=new Map<Id,boolean>();
    for(let parent=this.index.byId.get(active)?.parent;parent;parent=this.index.byId.get(parent)?.parent)expanded.set(parent,true);
    const rows=this.index.list("",expanded);
    const focus=this.root.contains(document.activeElement)?(document.activeElement as HTMLElement|null)?.dataset.outlineTopic:undefined;
    const cursor=locked&&prior?.cursor&&rows.some(row=>row.topic.id===prior.cursor)?prior.cursor:active;
    this.setView({commands:this,body:{map:shown,rows,active,cursor,selected:range,completed:completedTopicIds(shown),
      locked,editing:this.draft?.topicId,canUndo,canRedo}});
    if(focus&&!this.row(focus))this.focus();
  }
  private setView(view:MindOutlineView|undefined){
    if(this.view!==view){this.view=view;this.publish(view);}
  }
  open(){
    const map=this.selectedMap();
    if(this.active||!map||!this.actions.ready())return;
    this.actions.prepare();
    if(this.selectedMap()!==map)return;
    this.scope={id:map.id,generation:this.editor.generation};
    this.sync();this.focus();
  }
  close(locate=false){
    if(!this.active||this.draft||!this.actions.ready())return;
    const body=this.view?.body,ref=locate&&body?this.ref(body.cursor):undefined;
    this.cancelDrag();this.scope=undefined;this.sync();this.actions.canvas(ref||undefined);
  }
  private row(id:Id){return this.root.querySelector<HTMLElement>('[data-outline-topic="'+CSS.escape(id)+'"]');}
  focus(id=this.view?.body?.cursor){
    if(!id)return;
    const row=this.row(id);
    row?.focus({preventScroll:true});row?.scrollIntoView({block:"nearest",inline:"nearest"});
  }
  note(id:Id,source:HTMLElement){
    const ref=this.ref(id);
    if(ref&&!this.draft&&this.actions.ready())this.actions.note(ref,source);
  }
  select(id:Id){
    const map=this.currentMap(),ref=this.ref(id,map),body=this.view?.body;
    if(!map||!ref||!body||!this.actions.ready())return false;
    if(body.locked){
      if(id!==body.cursor)this.setView({commands:this,body:{...body,cursor:id}});
    }else if(!this.actions.select(ref))return false;
    this.focus(id);return true;
  }
  edit(id:Id,relation?:TopicRelation){
    const map=this.ready(),ref=map&&this.ref(id,map);
    if(ref)this.actions.edit(ref,relation);
  }
  mount(draft:TopicDraft):MountedTextField{
    this.draft=draft;this.sync();
    const frame=this.row(draft.topicId)!.querySelector<HTMLElement>(".mind-outline-field")!;
    frame.scrollIntoView({block:"nearest",inline:"nearest"});
    return {frame,input:frame.querySelector("textarea")!,actions:null,close:()=>{
      if(this.draft===draft){this.draft=undefined;this.sync();}
    }};
  }
  finish(){this.actions.finish();}
  history(redo:boolean){
    if(!this.active||this.draft||!this.actions.ready())return;
    this.actions.history(redo);this.sync();this.focus();
  }
  private change(id:Id,run:(ref:TopicRef)=>boolean){
    const map=this.ready(),ref=map&&this.ref(id,map);
    if(ref&&this.select(id)&&run(ref))this.focus();
  }
  fold(id:Id){this.change(id,ref=>foldTopic(this.editor,ref));}
  complete(id:Id){
    this.change(id,ref=>{
      const map=getMap(this.editor,ref.mapId)!;
      return setTopicCompletion(this.editor,ref,topicCompletionAction(map,map.topics[id]).complete);
    });
  }
  menu(source:HTMLElement,id:Id,point?:Point){
    if(this.select(id)){
      const ref=this.ref(id);
      if(ref)this.actions.menu(source,ref,point);
    }
  }
  workbenchKey(event:KeyboardEvent):boolean{
    if(!this.active||event.defaultPrevented||event.isComposing||event.keyCode===229||event.getModifierState?.("AltGraph"))return false;
    if(this.draft||event.target instanceof HTMLTextAreaElement)return false;
    const action=this.actions.shortcuts().match(event,scope.outline);
    if(action==="undo"||action==="redo"){
      event.preventDefault();event.stopPropagation();if(!event.repeat)this.history(action==="redo");return true;
    }
    if(action==="outline-close"||action==="outline-toggle"||action==="outline-locate"){
      event.preventDefault();event.stopPropagation();if(this.drag)this.cancelDrag();else this.close(action==="outline-locate");return true;
    }
    return false;
  }
  key(event:KeyboardEvent,id:Id,source:HTMLElement){
    if(this.workbenchKey(event)||event.defaultPrevented||event.isComposing||event.keyCode===229||event.getModifierState?.("AltGraph"))return;
    const body=this.view?.body,row=this.index?.byId.get(id);
    if(!body||!row)return;
    const action=this.actions.shortcuts().match(event,scope.outline);
    if(!action)return;
    const consume=()=>{event.preventDefault();event.stopPropagation();};
    if(action==="mind-up"||action==="mind-down"){
      consume();if(!event.repeat)this.change(id,ref=>reorderTopic(this.editor,ref,action==="mind-up"?-1:1));return;
    }
    if(action==="context-menu"){consume();if(!event.repeat)this.menu(source,id);return;}
    if(action==="tool-element-notes"){consume();if(!event.repeat)this.note(id,source);return;}
    if(action==="mind-fold"){consume();if(!event.repeat)this.fold(id);return;}
    if(action==="mind-sibling"||action==="mind-edit"||action==="mind-child"||action==="outline-complete"){
      if(body.locked)return;
      consume();
      if(event.repeat)return;
      if(action==="outline-complete")this.complete(id);
      else this.edit(id,action==="mind-edit"?undefined:action==="mind-child"||id===body.map.rootId?"child":"sibling");
      return;
    }
    const key=action==="outline-first"?"Home":action==="outline-last"?"End":"Arrow"+action.slice(6);
    const i=body.rows.indexOf(row);
    let next:Id|undefined;
    if(key==="ArrowUp")next=body.rows[i-1]?.topic.id;
    else if(key==="ArrowDown")next=body.rows[i+1]?.topic.id;
    else if(key==="Home")next=body.rows[0]?.topic.id;
    else if(key==="End")next=body.rows.at(-1)?.topic.id;
    else if(key==="ArrowLeft"||key==="ArrowRight"){
      const open=body.rows[i+1]?.parent===id;
      if(!body.locked&&row.topic.childIds.length&&open===(key==="ArrowLeft")){
        consume();if(!event.repeat)this.fold(id);return;
      }
      next=key==="ArrowLeft"?row.parent:open?row.topic.childIds[0]:undefined;
    }else return;
    consume();if(next)this.select(next);
  }
  startDrag(event:PointerEvent,id:Id,handle:HTMLElement){
    const map=this.ready(),source=this.row(id);
    if(this.drag||!map||!source||id===map.rootId||!Object.hasOwn(map.topics,id)||!event.isPrimary||event.button!==0)return;
    event.preventDefault();source.focus({preventScroll:true});
    try{handle.setPointerCapture(event.pointerId);}catch{return;}
    const start={x:event.clientX,y:event.clientY};
    this.drag={id,pointer:event.pointerId,handle,source,map,start,point:start,started:false};
  }
  moveDrag(event:PointerEvent){
    const drag=this.drag;if(!drag||drag.pointer!==event.pointerId)return;
    drag.point={x:event.clientX,y:event.clientY};
    if(!drag.started){
      if(Math.hypot(drag.point.x-drag.start.x,drag.point.y-drag.start.y)<(event.pointerType==="touch"?8:5))return;
      drag.started=true;drag.source.dataset.outlineDragging="";
    }
    this.updateDrop(drag);
  }
  private updateDrop(drag:Drag){
    const {point,map}=drag;
    const scroller=this.root.querySelector<HTMLElement>(".mind-outline-scroll")!;
    const area=scroller.getBoundingClientRect(),inside=point.x>=area.left&&point.x<=area.right&&point.y>=area.top&&point.y<=area.bottom;
    const speed=inside?(point.y<area.top+28?-12:point.y>area.bottom-28?12:0):0;
    if(!speed&&drag.frame!==undefined){cancelAnimationFrame(drag.frame);drag.frame=undefined;}
    if(speed&&drag.frame===undefined){
      drag.frame=requestAnimationFrame(()=>{
        drag.frame=undefined;if(drag!==this.drag)return;
        const top=scroller.scrollTop;scroller.scrollTop+=speed;
        if(top!==scroller.scrollTop)this.updateDrop(drag);
      });
    }
    const row=inside?document.elementFromPoint(point.x,point.y)?.closest<HTMLElement>("[data-outline-topic]"):undefined;
    const id=row?.dataset.outlineTopic;
    let place:TopicDrop["place"]="child";
    if(row&&id!==map.rootId){
      const box=row.getBoundingClientRect(),fraction=(point.y-box.top)/box.height;
      if(fraction<.27)place="before";else if(fraction>.73)place="after";
    }
    if(id&&drag.hit?.id===id&&drag.hit.place===place)return;
    if(drag.target)delete drag.target.dataset.outlineDrop;
    drag.target=undefined;drag.drop=undefined;drag.hit=id?{id,place}:undefined;
    if(!row||!id)return;
    const primarySiblings=place!=="child"&&this.index?.byId.get(drag.id)?.parent===map.rootId&&this.index.byId.get(id)?.parent===map.rootId;
    const drop={target:id,place,...(primarySiblings?{side:topSide(map,drag.id)}:{})};
    if(!dropPlan(map,drag.id,drop))return;
    drag.target=row;drag.drop=drop;row.dataset.outlineDrop=place;
  }
  endDrag(event:PointerEvent){
    const drag=this.drag;if(!drag||drag.pointer!==event.pointerId)return;
    this.moveDrag(event);this.cancelDrag();
    if(drag.map===this.ready()&&drag.drop&&moveTopic(this.editor,{mapId:drag.map.id,topicId:drag.id},drag.drop))this.select(drag.id);
    else if(!drag.started)this.select(drag.id);
  }
  cancelDrag(pointer?:number){
    const drag=this.drag;if(!drag||pointer!==undefined&&pointer!==drag.pointer)return;
    this.drag=undefined;
    if(drag.frame!==undefined)cancelAnimationFrame(drag.frame);
    if(drag.handle.hasPointerCapture(drag.pointer))drag.handle.releasePointerCapture(drag.pointer);
    delete drag.source.dataset.outlineDragging;
    if(drag.target)delete drag.target.dataset.outlineDrop;
  }
}

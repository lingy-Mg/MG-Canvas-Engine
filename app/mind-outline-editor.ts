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
  menu:(source:HTMLElement,ref:TopicRef,kind:"row"|"more"|"markdown",point?:Point)=>void;
  note:(ref:TopicRef,source:HTMLElement)=>void;
};
type Search={
  text:string;matches:readonly OutlineRow[];position:number;scroll:number;
  anchor?:{block:string;offset:number};
};
export type OutlineBody={
  map:MindMap; rows:readonly OutlineRow[]; active:Id; cursor:Id; selected?:ReadonlySet<Id>;
  position:number; path:OutlineRow[]; branch?:Id; levels?:number; checks:boolean;
  search?:Search; matchContext?:string;
  completed:ReadonlySet<Id>; locked:boolean; editing?:Id; canUndo:boolean;canRedo:boolean;
};
export type MindOutlineView={commands:MindOutlineEditor;body?:OutlineBody};
type Drag={
  id:Id; pointer:number; handle:HTMLElement; source:HTMLElement; map:MindMap; start:Point; point:Point;
  started:boolean; target?:HTMLElement; drop?:TopicDrop; hit?:{id:Id;place:TopicDrop["place"]}; frame?:number;
};

/** All navigation overrides belong to this view. Only explicit document folds use history. */
export class MindOutlineEditor{
  private scope?:{id:Id;generation:symbol};
  private draft?:TopicDraft;
  private index?:TopicOutline;
  private indexedMap?:MindMap;
  private view?:MindOutlineView;
  private drag?:Drag;
  private branch?:Id;
  private levels?:number;
  private checks=true;
  private browse?:Id;
  private search?:Search;
  private overrides=new Map<Id,boolean>();
  private listing?:{root:OutlineRow;reveals:Id[];rows:readonly OutlineRow[];positions:Map<Id,number>};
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
  sync(force=false){
    const map=this.selectedMap(),current=this.currentMap();
    const lost=Boolean(this.scope&&!current),hadFocus=lost&&this.root.contains(document.activeElement);
    if(lost){
      this.cancelDrag();this.scope=undefined;this.draft=undefined;
    }
    if(!current||!map){
      this.index=undefined;this.indexedMap=undefined;
      this.search=undefined;this.branch=undefined;this.browse=undefined;this.levels=undefined;
      this.overrides.clear();this.listing=undefined;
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
    if(!force&&prior?.map===shown&&prior.active===active&&prior.selected===range&&prior.locked===locked&&
      prior.editing===this.draft?.topicId&&prior.canUndo===canUndo&&prior.canRedo===canRedo)return;
    if(!this.index||this.indexedMap?.topics!==shown.topics){
      this.index=new TopicOutline(shown);this.indexedMap=shown;
      if(this.search)this.search={...this.search,matches:this.index.find(this.search.text),position:0};
      for(const id of this.overrides.keys())if(!this.index.byId.has(id))this.overrides.delete(id);
    }
    const index=this.index,search=this.search,match=search?.matches[search.position];
    if(!locked||!this.browse||!index.byId.has(this.browse))this.browse=undefined;
    if(prior&&prior.locked!==locked){this.overrides.clear();this.listing=undefined;}
    const cursor=match?.topic.id??this.browse??(index.byId.has(active)?active:shown.rootId);
    const path=index.path(cursor);
    if(!match&&this.branch&&!path.some(row=>row.topic.id===this.branch)){
      this.branch=undefined;this.levels=undefined;this.overrides.clear();this.listing=undefined;
    }
    const root=!match&&this.branch?index.byId.get(this.branch)!:index.rows[0];
    // Reuse the visible list while moving between rows. Only hidden ancestors need overrides.
    const reveals:Id[]=[];
    for(let i=root.depth;i<path.length-1;i++){
      const row=path[i];
      if(!(this.overrides.get(row.topic.id)??(this.levels===undefined?!row.topic.collapsed:i-root.depth+1<this.levels)))
        reveals.push(row.topic.id);
    }
    const list=this.listing;
    if(!list||list.root!==root||list.reveals.length!==reveals.length||reveals.some((id,i)=>id!==list.reveals[i])){
      const expanded=new Map(this.overrides);
      for(const id of reveals)expanded.set(id,true);
      const rows=index.visible(root,expanded,this.levels);
      this.listing={root,reveals,rows,positions:new Map(rows.map((row,i)=>[row.topic.id,i]))};
    }
    const {rows,positions}=this.listing!;
    const focus=this.root.contains(document.activeElement)?(document.activeElement as HTMLElement|null)?.dataset.outlineTopic:undefined;
    this.setView({commands:this,body:{map:shown,rows,active,cursor,selected:locked||match?undefined:range,completed:completedTopicIds(shown),
      path,position:positions.get(cursor)!,branch:this.branch,levels:this.levels,checks:this.checks,search,
      matchContext:match?index.context(match,true):undefined,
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
    if(ref&&!this.draft&&this.select(id))this.actions.note(ref,this.row(id)??source);
  }
  select(id:Id){
    const map=this.currentMap(),ref=this.ref(id,map),body=this.view?.body;
    if(!map||!ref||!body||!this.actions.ready())return false;
    const searching=Boolean(this.search);
    this.search=undefined;
    if(body.locked){this.browse=id;this.sync(true);}
    else{
      if(!this.actions.select(ref))return false;
      if(searching&&this.view?.body?.search)this.sync(true);
    }
    this.focus(id);return true;
  }
  edit(id:Id,relation?:TopicRelation){
    const map=this.ready(),ref=map&&this.ref(id,map);
    if(ref){
      this.search=undefined;
      this.actions.edit(ref,relation);
    }
  }
  toggleChecks(){
    this.checks=!this.checks;this.sync(true);this.focus();
  }
  showLevels(levels?:number){
    const body=this.view?.body;
    if(!body||this.draft||!this.actions.ready())return;
    this.levels=levels;this.overrides.clear();this.listing=undefined;
    const limit=levels===undefined?undefined:body.path[body.rows[0].depth+levels-1];
    this.select(limit?.topic.id??body.cursor);this.sync(true);this.focus();
  }
  focusBranch(id?:Id){
    const body=this.view?.body;
    if(!body||this.draft||!this.actions.ready())return;
    this.branch=id;
    this.overrides.clear();this.levels=undefined;this.listing=undefined;
    if(id)this.overrides.set(id,true);
    this.select(id&&!body.path.some(row=>row.topic.id===id)?id:body.cursor);this.sync(true);this.focus();
  }
  private get scroller(){return this.root.querySelector<HTMLElement>(".mind-outline-scroll")!;}
  find(){
    if(!this.active||this.draft||!this.actions.ready())return;
    if(!this.search){
      // Navigating to a hit may measure previously unseen multiline rows above us.
      // Keep the same visible block and offset even if its absolute scrollTop changes.
      const scroller=this.scroller,top=scroller.getBoundingClientRect().top;
      const block=Array.from(scroller.querySelectorAll<HTMLElement>("[data-outline-block]"))
        .find(el=>el.getBoundingClientRect().bottom>top);
      const anchor=block&&{block:block.dataset.outlineBlock!,offset:block.getBoundingClientRect().top-top};
      this.search={text:"",matches:[],position:0,scroll:scroller.scrollTop,anchor};
      this.sync(true);
    }
    const field=this.root.querySelector<HTMLInputElement>(".mind-outline-search input")!;
    field.focus({preventScroll:true});field.select();
  }
  query(text:string){
    if(!this.search||!this.index||this.search.text===text)return;
    this.search={...this.search,text,position:0,matches:this.index.find(text)};
    this.preview();
  }
  step(delta:number){
    const s=this.search,n=s?.matches.length;
    if(!s||!n)return;
    this.search={...s,position:(s.position+delta+n)%n};
    this.preview();
  }
  private preview(){
    this.sync(true);
    const s=this.search!,hit=s.matches[s.position];
    if(hit)this.row(hit.topic.id)?.scrollIntoView({block:"nearest",inline:"nearest"});
    else this.restoreScroll(s);
  }
  private restoreScroll({anchor,scroll}:Search){
    const scroller=this.scroller;
    const block=anchor&&scroller.querySelector<HTMLElement>('[data-outline-block="'+anchor.block+'"]');
    if(block&&anchor)scroller.scrollTop+=block.getBoundingClientRect().top-scroller.getBoundingClientRect().top-anchor.offset;
    else scroller.scrollTop=scroll;
  }
  endSearch(confirm=false){
    const s=this.search;
    if(!s)return;
    if(confirm){
      const hit=s.matches[s.position];
      if(hit)this.select(hit.topic.id);
      return;
    }
    this.search=undefined;this.sync(true);
    this.restoreScroll(s);
    this.row(this.view!.body!.cursor)?.focus({preventScroll:true});
  }
  back(){
    if(this.drag)this.cancelDrag();
    else if(this.search)this.endSearch();
    else if(this.branch)this.focusBranch();
    else this.close();
  }
  mount(draft:TopicDraft):MountedTextField{
    this.draft=draft;this.sync();
    const frame=this.row(draft.topicId)!.querySelector<HTMLElement>(".mind-outline-field")!;
    frame.scrollIntoView({block:"nearest",inline:"nearest"});
    const input=frame.querySelector("textarea")!;
    if(draft.newTopic){input.placeholder=input.value;input.value="";}
    // On phones the visual viewport can shrink without changing the layout viewport.
    const scroller=this.scroller,viewport=window.visualViewport;
    const fit=()=>{
      if(this.draft!==draft||!viewport)return;
      const bottom=viewport.offsetTop+viewport.height;
      const covered=Math.max(0,scroller.getBoundingClientRect().bottom-bottom);
      scroller.style.setProperty("--keyboard-inset",covered+"px");
      const box=frame.getBoundingClientRect();
      if(box.bottom+8>bottom)scroller.scrollTop+=box.bottom+8-bottom;
    };
    viewport?.addEventListener("resize",fit);
    viewport?.addEventListener("scroll",fit);
    input.addEventListener("input",fit);
    fit();
    return {frame,input,actions:null,close:()=>{
      viewport?.removeEventListener("resize",fit);
      viewport?.removeEventListener("scroll",fit);
      input.removeEventListener("input",fit);
      scroller.style.removeProperty("--keyboard-inset");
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
  fold(id:Id){
    const body=this.view?.body,position=this.listing?.positions.get(id);
    if(!body||position===undefined||!body.map.topics[id].childIds.length)return;
    const opened=body.rows[position+1]?.parent===id;
    if(!this.select(id))return;
    if(body.locked||this.levels!==undefined||this.branch===id){
      this.overrides.set(id,!opened);this.listing=undefined;this.sync(true);
    }else if(opened!==body.map.topics[id].collapsed){
      // Selecting the parent already closes a temporary reveal. A subsequent
      // explicit open must once again be a normal undoable document change.
      foldTopic(this.editor,{mapId:body.map.id,topicId:id});
    }
    this.focus();
  }
  complete(id:Id){
    this.change(id,ref=>{
      const map=getMap(this.editor,ref.mapId)!;
      return setTopicCompletion(this.editor,ref,topicCompletionAction(map,map.topics[id]).complete);
    });
  }
  menu(source:HTMLElement,id:Id,kind:"row"|"more"|"markdown"="row",point?:Point){
    if(this.select(id)){
      const ref=this.ref(id);
      if(ref)this.actions.menu(kind==="row"?this.row(id)??source:source,ref,kind,point);
    }
  }
  workbenchKey(event:KeyboardEvent):boolean{
    if(!this.active||event.defaultPrevented||event.isComposing||event.keyCode===229||event.getModifierState?.("AltGraph"))return false;
    if(this.draft||event.target instanceof HTMLTextAreaElement)return false;
    const action=this.actions.shortcuts().match(event,scope.outline);
    if(action==="outline-find"&&(!(event.target instanceof HTMLInputElement)||event.ctrlKey||event.metaKey)){
      event.preventDefault();event.stopPropagation();this.find();return true;
    }
    if(event.target instanceof HTMLInputElement||event.target instanceof HTMLSelectElement)return false;
    if(action==="undo"||action==="redo"){
      event.preventDefault();event.stopPropagation();if(!event.repeat)this.history(action==="redo");return true;
    }
    if(action==="outline-close"||action==="outline-toggle"||action==="outline-locate"){
      event.preventDefault();event.stopPropagation();
      if(action==="outline-close")this.back();else this.close(action==="outline-locate");return true;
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
      if(body.locked||action==="outline-complete"&&!body.checks)return;
      consume();
      if(event.repeat)return;
      if(action==="outline-complete")this.complete(id);
      else this.edit(id,action==="mind-edit"?undefined:action==="mind-child"||id===body.map.rootId?"child":"sibling");
      return;
    }
    const key=action==="outline-first"?"Home":action==="outline-last"?"End":"Arrow"+action.slice(6);
    const i=this.listing!.positions.get(id)!;
    let next:Id|undefined;
    if(key==="ArrowUp")next=body.rows[i-1]?.topic.id;
    else if(key==="ArrowDown")next=body.rows[i+1]?.topic.id;
    else if(key==="Home")next=body.rows[0]?.topic.id;
    else if(key==="End")next=body.rows.at(-1)?.topic.id;
    else if(key==="ArrowLeft"||key==="ArrowRight"){
      const open=body.rows[i+1]?.parent===id;
      if(row.topic.childIds.length&&open===(key==="ArrowLeft")){
        consume();if(!event.repeat)this.fold(id);return;
      }
      next=key==="ArrowLeft"?(i?row.parent:undefined):open?row.topic.childIds[0]:undefined;
    }else return;
    consume();if(next)this.select(next);
  }
  startDrag(event:PointerEvent,id:Id,handle:HTMLElement){
    const map=this.ready(),source=this.row(id);
    if(this.drag||!map||!source||id===map.rootId||!Object.hasOwn(map.topics,id)||!event.isPrimary||event.button!==0)return;
    event.preventDefault();if(!this.select(id)||!handle.isConnected)return;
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

import {tr} from "./i18n.ts";
import {scope} from "./shortcut-commands.ts";
import type {Shortcuts} from "./shortcuts.ts";
import type {Id,MindMap} from "../core/document.ts";
import type {Point} from "../core/geometry.ts";
import {completedTopicIds,topicProgress,withBranchesCompleted} from "../features/mindmap-completion.ts";
import {foldTopic,getMap,parentIndex} from "../features/mindmap.ts";
import {branchKeyDrop,branchMove,branchRoots,branchSelection,prepareBranchDeletion} from "../features/mindmap-branches.ts";
import type {BranchOrder} from "../features/mindmap-branches.ts";
import type {ClipboardContents} from "../platform/canvas-clipboard.ts";
import type {TopicDraft,TopicDrop,TopicRef,TopicRelation} from "../features/mindmap.ts";
import type {EditorSession} from "../session/editor.ts";
import {TopicOutline} from "./topic-outline.ts";
import type {OutlineRow} from "./topic-outline.ts";
import type {MountedTextField} from "./object-editing-view.ts";

type OutlineActions={
  shortcuts:()=>Shortcuts;
  nativeClipboard:boolean;
  ready:()=>boolean; prepare:()=>void; canvas:(ref?:TopicRef)=>void;
  focused:(map:MindMap)=>TopicRef|undefined; select:(ref:TopicRef)=>boolean;
  edit:(ref:TopicRef,relation?:TopicRelation)=>void; finish:()=>void;
  history:(redo:boolean)=>void;
  menu:(source:HTMLElement,ref:TopicRef,kind:"row"|"more"|"markdown",point?:Point)=>void;
  note:(ref:TopicRef,source:HTMLElement)=>void;
  picture:(ref:TopicRef)=>void;
  write:(map:MindMap,ids:ReadonlySet<Id>,cut:boolean)=>Promise<void>;
  read:()=>Promise<ClipboardContents>;
  paste:(ref:TopicRef,contents:ClipboardContents)=>void;
  notice:(message:string)=>void;
};
type Removal=NonNullable<ReturnType<typeof prepareBranchDeletion>>;
type Search={
  text:string;matches:readonly OutlineRow[];position:number;scroll:number;
  anchor?:{block:string;offset:number};
};
export type OutlineBody={
  map:MindMap; rows:readonly OutlineRow[]; active:Id; cursor:Id; selected?:ReadonlySet<Id>;
  position:number; path:OutlineRow[]; branch?:Id; levels?:number; checks:boolean;
  unfinished:boolean; multi:boolean; removal?:Removal; progress:ReturnType<typeof topicProgress>;
  search?:Search; matchContext?:string;
  completed:ReadonlySet<Id>; locked:boolean; editing?:Id; canUndo:boolean;canRedo:boolean;
};
export type MindOutlineView={commands:MindOutlineEditor;body?:OutlineBody};
type Drag={
  pointer:number; roots:Id[]; map:MindMap; start:Point; point:Point;
  expanded:Set<Id>; timer?:ReturnType<typeof setTimeout>;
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
  private filteredFolds?:Map<Id,boolean>;
  private get unfinished(){return !!this.filteredFolds;}
  private picked?:ReadonlySet<Id>;
  private anchor?:Id;
  private multi=false;
  private removal?:Removal;
  private browse?:Id;
  private search?:Search;
  private overrides=new Map<Id,boolean>();
  private listing?:{root:OutlineRow;reveals:Id[];filter:boolean;rows:readonly OutlineRow[];positions:Map<Id,number>};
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
  private resetFolds(){
    this.overrides.clear();this.filteredFolds?.clear();this.listing=undefined;
  }
  private updateIndex(shown:MindMap){
    if(!this.index||this.indexedMap?.topics!==shown.topics){
      this.index=new TopicOutline(shown);this.indexedMap=shown;
      if(this.picked&&[...this.picked].some(id=>!this.index!.byId.has(id)))this.resetSelection();
      if(this.search)this.search={...this.search,matches:this.index.find(this.search.text),position:0};
      for(const folds of [this.overrides,this.filteredFolds])if(folds)
        for(const id of folds.keys())if(!this.index.byId.has(id))folds.delete(id);
    }
    return this.index;
  }
  private locateCursor(index:TopicOutline,shown:MindMap,active:Id,match?:OutlineRow){
    const completed=completedTopicIds(shown),filter=this.unfinished&&!match&&!this.draft;
    let cursor=match?.topic.id??this.browse??(index.byId.has(active)?active:shown.rootId);
    const path=index.path(cursor);
    if(!match&&this.branch&&!path.some(row=>row.topic.id===this.branch)){
      this.branch=undefined;this.levels=undefined;this.resetFolds();
    }
    const root=!match&&this.branch?index.byId.get(this.branch)!:index.rows[0];
    while(filter&&cursor!==root.topic.id&&completed.has(cursor)){
      path.pop();cursor=path.at(-1)!.topic.id;
    }
    return {completed,filter,cursor,path,root};
  }
  private visibleRows(index:TopicOutline,root:OutlineRow,path:OutlineRow[],filter:boolean,completed:ReadonlySet<Id>,match?:OutlineRow){
    // Reuse the visible list while moving between rows. Only hidden ancestors need overrides.
    const reveals:Id[]=[],folds=filter?this.filteredFolds!:this.overrides;
    const reveal=({topic,depth}:OutlineRow)=>{
      if(!(folds.get(topic.id)??(this.levels===undefined?!topic.collapsed:depth-root.depth+1<this.levels)))
        reveals.push(topic.id);
    };
    for(let i=root.depth;i<path.length-1;i++)reveal(path[i]);
    // Keep previously revealed rows visible when a range extends past a folded branch.
    if(!match&&this.picked?.size){
      const seen=new Set(path.slice(0,-1).map(row=>row.topic.id));
      for(const id of this.picked){
        let row=index.byId.get(id);
        while(row?.parent&&row.depth>root.depth&&!seen.has(row.parent)){
          seen.add(row.parent);
          row=index.byId.get(row.parent)!;reveal(row);
        }
      }
    }
    const list=this.listing;
    if(!list||list.root!==root||list.filter!==filter||list.reveals.length!==reveals.length||reveals.some((id,i)=>id!==list.reveals[i])){
      const expanded=new Map(folds);
      for(const id of reveals)expanded.set(id,true);
      for(const id of this.drag?.expanded??[])expanded.set(id,true);
      const visible=index.visible(root,expanded,this.levels);
      const rows=filter?visible.filter(row=>row===root||!completed.has(row.topic.id)):visible;
      this.listing={root,reveals,filter,rows,positions:new Map(rows.map((row,i)=>[row.topic.id,i]))};
    }
    return this.listing!;
  }
  private clearOutline(map:MindMap|undefined,hadFocus:boolean){
    this.index=undefined;this.indexedMap=undefined;
    this.search=undefined;this.branch=undefined;this.browse=undefined;this.levels=undefined;
    this.resetFolds();this.filteredFolds=undefined;
    this.resetSelection();this.removal=undefined;
    if(map&&!this.view?.body&&this.view)return;
    this.setView(map?{commands:this}:undefined);
    if(hadFocus)this.actions.canvas();
  }
  sync(force=false){
    const map=this.selectedMap(),current=this.currentMap();
    const lost=Boolean(this.scope&&!current),hadFocus=lost&&this.root.contains(document.activeElement);
    if(lost){
      this.cancelDrag(undefined,false);this.scope=undefined;this.draft=undefined;
    }
    if(!current||!map)return this.clearOutline(map,hadFocus);
    if(this.drag&&(this.drag.map!==map||this.editor.isLocked(map.id)))this.cancelDrag(undefined,false);
    const shown=this.draft?.map??map,range=this.editor.selectedTopics.get(map.id);
    const active=this.draft?.topicId??this.actions.focused(map)?.topicId??range?.values().next().value??map.rootId;
    const locked=this.editor.isLocked(map.id),canUndo=this.editor.canUndo,canRedo=this.editor.canRedo;
    const prior=this.view?.body;
    if(!force&&prior?.map===shown&&prior.active===active&&prior.selected===(this.picked??range)&&prior.locked===locked&&
      prior.editing===this.draft?.topicId&&prior.canUndo===canUndo&&prior.canRedo===canRedo)return;
    const index=this.updateIndex(shown),search=this.search,match=search?.matches[search.position];
    const resetStaleState=()=>{
      if(!locked||!this.browse||!index.byId.has(this.browse))this.browse=undefined;
      if(prior&&prior.locked!==locked){this.resetFolds();this.resetSelection();}
      if(prior&&(prior.map!==shown||prior.locked!==locked||prior.active!==active))this.removal=undefined;
    };
    resetStaleState();
    const {completed,filter,cursor,path,root}=this.locateCursor(index,shown,active,match);
    const renderRows=()=>{
      const {rows,positions}=this.visibleRows(index,root,path,filter,completed,match);
      const focus=this.root.contains(document.activeElement)?(document.activeElement as HTMLElement|null)?.dataset.outlineTopic:undefined;
      if(!match&&this.picked&&[...this.picked].some(id=>!positions.has(id)))this.resetSelection();
      this.setView({commands:this,body:{map:shown,rows,active,cursor,selected:match?undefined:this.picked??(locked||filter?undefined:range),completed,
        unfinished:this.unfinished,multi:this.multi,progress:topicProgress(shown),removal:this.removal,
        path,position:positions.get(cursor)!,branch:this.branch,levels:this.levels,checks:this.checks,search,
        matchContext:match?index.context(match,true):undefined,
        locked,editing:this.draft?.topicId,canUndo,canRedo}});
      if(focus&&!this.row(focus))this.focus();
    };
    renderRows();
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
  picture(id:Id){
    const ref=this.ref(id);
    if(ref&&!this.draft)this.actions.picture(ref);
  }
  private resetSelection(){
    this.picked=undefined;this.anchor=undefined;this.multi=false;
  }
  private targets(body:OutlineBody){
    return body.selected?.size?body.selected:new Set([body.cursor]);
  }
  pick(id:Id,extend=false,toggle=false){
    const body=this.view?.body;
    if(!body||this.draft||!this.actions.ready())return;
    if(this.search||!extend&&!toggle&&!this.multi){this.select(id);return;}
    const ids=new Set(this.targets(body));
    let current=id;
    if(extend){
      const positions=this.listing!.positions;
      const a=positions.get(this.anchor??body.cursor)??body.position,b=positions.get(id);
      if(b===undefined)return;
      this.anchor=body.rows[a].topic.id;
      if(!toggle)ids.clear();
      for(let i=Math.min(a,b);i<=Math.max(a,b);i++)ids.add(body.rows[i].topic.id);
    }else{
      if(ids.has(id)&&ids.size>1){
        ids.delete(id);current=ids.has(body.cursor)?body.cursor:[...ids].at(-1)!;
      }else ids.add(id);
      this.anchor=current;
    }
    this.picked=ids;
    this.select(current,true);
  }
  toggleMulti(){
    const body=this.view?.body;
    if(!body)return;
    if(this.multi||body.selected&&body.selected.size>1)this.select(body.cursor);
    else{
      this.multi=true;this.anchor=body.cursor;this.picked=new Set([body.cursor]);
      this.sync(true);this.focus();
    }
  }
  select(id:Id,preserve=false){
    const map=this.currentMap(),ref=this.ref(id,map),body=this.view?.body;
    if(!map||!ref||!body||!this.actions.ready())return false;
    if(!preserve)this.resetSelection();
    else this.picked??=body.selected;
    if(this.search&&body.completed.has(id))this.filteredFolds=undefined;
    this.search=undefined;
    if(body.locked){this.browse=id;this.sync(true);}
    else{
      if(!this.actions.select(ref))return false;
      if(this.view?.body===body&&(body.search||body.selected!==this.picked||body.multi!==this.multi))this.sync(true);
    }
    this.focus();return true;
  }
  edit(id:Id,relation?:TopicRelation){
    const map=this.ready(),ref=map&&this.ref(id,map);
    if(ref){
      this.resetSelection();this.search=undefined;
      this.actions.edit(ref,relation);
    }
  }
  toggleChecks(){
    this.checks=!this.checks;this.sync(true);this.focus();
  }
  toggleUnfinished(){
    if(this.drag||this.draft||this.search)return;
    // A fold made while filtering must not mask a subsequent document fold.
    this.filteredFolds=this.unfinished?undefined:new Map(this.overrides);
    this.resetSelection();
    this.sync(true);
    const body=this.view?.body;
    if(body)this.select(body.cursor);
  }
  showLevels(levels?:number){
    const body=this.view?.body;
    if(!body||this.draft||!this.actions.ready())return;
    this.levels=levels;this.resetFolds();
    const limit=levels===undefined?undefined:body.path[body.rows[0].depth+levels-1];
    this.select(limit?.topic.id??body.cursor);this.sync(true);this.focus();
  }
  focusBranch(id?:Id){
    const body=this.view?.body;
    if(!body||this.draft||!this.actions.ready())return;
    this.branch=id;
    this.resetFolds();this.levels=undefined;
    if(id){this.overrides.set(id,true);this.filteredFolds?.set(id,true);}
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
    else if(this.multi||(this.view?.body?.selected?.size??0)>1)this.toggleMulti();
    else if(this.branch)this.focusBranch();
    else if(this.unfinished)this.toggleUnfinished();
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
  private roots(body:OutlineBody){
    return branchRoots(body.map,this.targets(body));
  }
  private commit(map:MindMap,next:MindMap|undefined,label:string){
    if(!next||next===map||map!==this.ready())return false;
    try{
      return this.editor.commitEdit({label,patches:[{op:"putObject",value:next}]},this.editor.generation,[map.id]);
    }catch(error){
      this.actions.notice(error instanceof Error?error.message:tr("无法更改所选分支"));return false;
    }
  }
  destination(order:BranchOrder){
    const body=this.view?.body;
    if(!body||body.locked||body.unfinished||body.search||this.draft)return;
    const roots=this.roots(body);
    if(!roots||this.branch&&roots.includes(this.branch))return;
    const drop=branchKeyDrop(body.map,roots,order);
    if(drop&&!(order==="outdent"&&this.branch===drop.target))return {drop,roots};
  }
  order(order:BranchOrder){
    const map=this.ready(),dest=this.destination(order);
    if(!map||!dest)return;
    this.move(map,dest.roots,dest.drop);
  }
  private move(map:MindMap,roots:Id[],drop:TopicDrop){
    const id=this.view?.body?.cursor;
    if(this.commit(map,branchMove(map,roots,drop),"调整脑图层级或顺序")&&id)this.select(id,true);
    else this.focus();
  }
  remove(){
    const body=this.view?.body,map=this.ready();
    if(!body||!map||body.search||this.removal)return;
    const plan=prepareBranchDeletion(this.editor,map,this.targets(body));
    if(!plan)return;
    if(plan.all.size===1)this.applyRemoval(plan);
    else{this.removal=plan;this.sync(true);}
  }
  confirmRemoval(accept:boolean){
    const plan=this.removal;
    this.removal=undefined;
    if(accept&&plan&&this.ready())this.applyRemoval(plan);
    else{this.sync(true);this.focus();}
  }
  private applyRemoval(plan:Removal){
    const body=this.view!.body!,{rows,position,map}=body;
    const adjacent=rows.slice(position+1).find(row=>!plan.all.has(row.topic.id))??
      rows.slice(0,position).reverse().find(row=>!plan.all.has(row.topic.id));
    const next=adjacent?.topic.id??parentIndex(map).get(plan.roots[0])??map.rootId;
    if(plan.commit()){this.select(next);return true;}
    this.sync(true);this.focus();this.actions.notice(tr("画板或锁定状态已变化，未删除主题。"));return false;
  }
  async clipboard(action:"cut"|"copy"|"paste",contents?:ClipboardContents){
    const body=this.view?.body,map=this.currentMap();
    if(!map||!body||this.search||this.removal||this.draft||!this.actions.ready()||action!=="copy"&&body.locked)return;
    const current=()=>this.view?.body===body&&this.shows(map)&&this.actions.ready();
    try{
      if(action==="paste"){
        if(this.targets(body).size!==1)return;
        const source=contents??await this.actions.read();
        if(current())this.actions.paste({mapId:map.id,topicId:body.cursor},source);
        return;
      }
      const cut=action==="cut";
      const plan=cut?prepareBranchDeletion(this.editor,map,this.targets(body),"cut"):undefined;
      const group=cut?plan:branchSelection(map,this.targets(body));
      if(!group)return;
      await this.actions.write(map,group.all,cut);
      if(!current()){
        if(cut&&this.shows(map))this.actions.notice(tr("选区已变化，保留原分支。"));
        return;
      }
      if(plan&&!this.applyRemoval(plan))return;
      this.actions.notice((cut?tr("已剪切"):tr("已复制"))+" "+group.all.size+tr(" 个主题"));
    }catch(error){
      if(current())this.actions.notice((action==="cut"?tr("剪切失败，保留原分支。"):action==="copy"?tr("复制失败。"):tr("粘贴失败。"))+
        (error instanceof Error?error.message:""));
    }
  }
  fold(id:Id){
    const body=this.view?.body,position=this.listing?.positions.get(id);
    if(!body||position===undefined||!body.map.topics[id].childIds.length)return;
    const opened=body.rows[position+1]?.parent===id;
    if(!this.select(id))return;
    if(body.locked||this.levels!==undefined||this.branch===id||this.unfinished){
      (this.filteredFolds??this.overrides).set(id,!opened);this.listing=undefined;this.sync(true);
    }else if(opened!==body.map.topics[id].collapsed){
      // Selecting the parent already closes a temporary reveal. A subsequent
      // explicit open must once again be a normal undoable document change.
      foldTopic(this.editor,{mapId:body.map.id,topicId:id});
    }
    this.focus();
  }
  complete(id:Id,batch=false){
    if(!batch&&!this.select(id))return;
    const body=this.view?.body,map=this.ready();
    if(!body||!map)return;
    const roots=batch?this.roots(body):[id];
    if(!roots)return;
    const complete=roots.some(root=>!body.completed.has(root));
    const changed=withBranchesCompleted(map,roots,complete);
    if(this.commit(map,changed,complete?tr("完成脑图任务"):tr("重开脑图任务"))&&this.unfinished){
      const next=this.view!.body!;
      this.select(next.rows[Math.min(body.position,next.rows.length-1)].topic.id);
    }else this.focus();
  }
  menu(source:HTMLElement,id:Id,kind:"row"|"more"|"markdown"="row",point?:Point){
    if(this.select(id,!!this.view?.body?.selected?.has(id))){
      const ref=this.ref(id);
      if(ref)this.actions.menu(kind==="row"?this.row(id)??source:source,ref,kind,point);
    }
  }
  workbenchKey(event:KeyboardEvent):boolean{
    if(!this.active||event.defaultPrevented||event.isComposing||event.keyCode===229||event.getModifierState?.("AltGraph"))return false;
    if(this.draft||this.removal||event.target instanceof HTMLTextAreaElement)return false;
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
  private navigate(action:string,id:Id,body:OutlineBody,row:OutlineRow,event:KeyboardEvent,consume:()=>void){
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
        consume();if(!event.repeat)this.fold(id);return true;
      }
      next=key==="ArrowLeft"?(i?row.parent:undefined):open?body.rows[i+1].topic.id:undefined;
    }else return;
    consume();if(next)this.select(next);
  }
  private editKey(action:string,id:Id,body:OutlineBody,source:HTMLElement,event:KeyboardEvent,consume:()=>void){
    if(action==="copy"||action==="cut"||action==="paste"||action==="delete"){
      consume();if(event.repeat)return true;
      if(action==="delete")this.remove();else void this.clipboard(action);
      return true;
    }
    if(action==="context-menu"){consume();if(!event.repeat)this.menu(source,id);return true;}
    if(action==="tool-element-notes"){consume();if(!event.repeat)this.note(id,source);return true;}
    if(action==="mind-fold"){consume();if(!event.repeat)this.fold(id);return true;}
    if(action==="mind-sibling"||action==="mind-edit"||action==="mind-child"||action==="outline-complete"){
      if(body.locked||action==="outline-complete"&&!body.checks)return true;
      consume();
      if(event.repeat)return true;
      if(action==="outline-complete")this.complete(id,true);
      else if((body.selected?.size??0)>1)return true;
      else this.edit(id,action==="mind-edit"?undefined:action==="mind-child"||id===body.map.rootId?"child":"sibling");
      return true;
    }
    return false;
  }
  private browserPaste(event:KeyboardEvent,action:string|undefined){
    // Browser paste events carry both formats without requesting clipboard read permission.
    // Menu commands, remapped shortcuts and native adapters still need an explicit read.
    if((event.ctrlKey||event.metaKey)&&!event.shiftKey&&!event.altKey&&event.key.toLowerCase()==="v"){
      if(action!=="paste"||event.repeat)event.preventDefault();
      else if(!this.actions.nativeClipboard)return true;
    }
    return false;
  }
  key(event:KeyboardEvent,id:Id,source:HTMLElement){
    if(this.workbenchKey(event)||event.defaultPrevented||event.isComposing||event.keyCode===229||event.getModifierState?.("AltGraph"))return;
    const body=this.view?.body,row=this.index?.byId.get(id);
    if(!body||!row)return;
    const action=this.actions.shortcuts().match(event,scope.outline);
    if(this.browserPaste(event,action))return;
    if(!action)return;
    const consume=()=>{event.preventDefault();event.stopPropagation();};
    if(action==="mind-up"||action==="mind-down"||action==="outline-indent"||action==="outline-outdent"){
      consume();if(!event.repeat)this.order(action==="mind-up"?"up":action==="mind-down"?"down":action==="outline-indent"?"indent":"outdent");return;
    }
    if(action==="outline-extend-up"||action==="outline-extend-down"){
      consume();
      const next=body.rows[body.position+(action==="outline-extend-down"?1:-1)];
      if(next)this.pick(next.topic.id,true);
      return;
    }
    if(this.editKey(action,id,body,source,event,consume))return;
    this.navigate(action,id,body,row,event,consume);
  }
  startDrag(event:PointerEvent,id:Id){
    const map=this.ready(),body=this.view?.body;
    if(this.drag||!body||this.unfinished||this.search||!map||id===map.rootId||!event.isPrimary||event.button!==0)return;
    event.preventDefault();if(!this.select(id,!!body.selected?.has(id)))return;
    const roots=this.roots(this.view!.body!);
    if(!roots||roots.includes(map.rootId)||this.branch&&roots.includes(this.branch))return;
    // The originating row can change blocks when a folded target above it is revealed.
    try{this.root.setPointerCapture(event.pointerId);}catch{return;}
    const start={x:event.clientX,y:event.clientY};
    this.drag={roots,pointer:event.pointerId,map,start,point:start,started:false,expanded:new Set()};
  }
  moveDrag(event:PointerEvent){
    const drag=this.drag;if(!drag||drag.pointer!==event.pointerId)return;
    drag.point={x:event.clientX,y:event.clientY};
    if(!drag.started){
      if(Math.hypot(drag.point.x-drag.start.x,drag.point.y-drag.start.y)<(event.pointerType==="touch"?8:5))return;
      drag.started=true;this.root.dataset.outlineDragging="";
    }
    this.updateDrop(drag);
  }
  private scrollForDrop(drag:Drag){
    const {point}=drag;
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
    return inside;
  }
  private updateDrop(drag:Drag){
    const {point,map}=drag;
    const inside=this.scrollForDrop(drag);
    const row=inside?document.elementFromPoint(point.x,point.y)?.closest<HTMLElement>("[data-outline-topic]"):undefined;
    const id=row?.dataset.outlineTopic;
    let place:TopicDrop["place"]="child";
    if(row&&id!==map.rootId&&id!==this.branch){
      const box=row.getBoundingClientRect(),fraction=(point.y-box.top)/box.height;
      if(fraction<.27)place="before";else if(fraction>.73)place="after";
    }
    if(id&&drag.hit?.id===id&&drag.hit.place===place&&drag.target===row)return;
    clearTimeout(drag.timer);
    if(drag.target){delete drag.target.dataset.outlineDrop;delete drag.target.dataset.dropLabel;}
    drag.target=undefined;drag.drop=undefined;drag.hit=id?{id,place}:undefined;
    if(!row||!id)return;
    const drop={target:id,place};
    if(!branchMove(map,drag.roots,drop))return;
    drag.target=row;drag.drop=drop;row.dataset.outlineDrop=place;
    row.dataset.dropLabel=place==="before"?tr("放到上方"):place==="after"?tr("放到下方"):tr("移入「")+this.index!.byId.get(id)!.caption+"」";
    if(place==="child"&&row.getAttribute("aria-expanded")==="false"){
      drag.timer=setTimeout(()=>{
        if(this.drag!==drag||drag.target!==row||!row.isConnected)return;
        drag.expanded.add(id);this.listing=undefined;this.sync(true);
        this.updateDrop(drag);
      },550);
    }
  }
  endDrag(event:PointerEvent){
    const drag=this.drag;if(!drag||drag.pointer!==event.pointerId)return;
    this.moveDrag(event);this.cancelDrag();
    if(drag.map===this.ready()&&drag.drop)this.move(drag.map,drag.roots,drag.drop);
  }
  cancelDrag(pointer?:number,refresh=true){
    const drag=this.drag;if(!drag||pointer!==undefined&&pointer!==drag.pointer)return;
    this.drag=undefined;
    if(drag.frame!==undefined)cancelAnimationFrame(drag.frame);
    clearTimeout(drag.timer);
    if(this.root.hasPointerCapture(drag.pointer))this.root.releasePointerCapture(drag.pointer);
    delete this.root.dataset.outlineDragging;
    if(drag.target){delete drag.target.dataset.outlineDrop;delete drag.target.dataset.dropLabel;}
    if(drag.expanded.size){this.listing=undefined;if(refresh)this.sync(true);}
  }
}

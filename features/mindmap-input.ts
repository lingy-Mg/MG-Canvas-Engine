import { pointDistance, screenToWorld } from "../core/geometry.ts";
import {gridTarget} from "../scene/canvas-grid.ts";
import {isDirectionalMindLayout} from "../core/document.ts";
import type { Box,Point } from "../core/geometry.ts";
import type { Id,MindMap } from "../core/document.ts";
import type { EditorSession } from "../session/editor.ts";
import { finishTimelineDraft,getMap,newMindDraft,parentIndex,planPrimaryDrop,planTopicMoves,revealTopicPath,selectedBranchRoots,timelineDraft,visibleTopic } from "./mindmap.ts";
import {allowsTimelineDrop,MindNavigation,siblingOrder} from "./mindmap-navigation.ts";
import type { TopicDraft,TopicDrop,TopicRef } from "./mindmap.ts";
import {beginTimelineDrag,previewTimelineDrag,type TimelineDrag,type TimelineGrip,type TimelinePreview} from "./timeline-drag.ts";
import type {TopicDates} from "./mindmap-schedule.ts";
import { layoutIndex,layoutMap,mapLocalPoint,topicAt,topicBox,topicStructureView } from "./mindmap-layout.ts";
import {mindSpacing} from "./mindmap-density.ts";
import type {LocalTopic} from "./mindmap-layout.ts";

type TimelinePress={drag:TimelineDrag;start:Point;preview:TimelinePreview;review:(dates?:TopicDates)=>void};
export type BranchSource=Readonly<{map:MindMap;rows:readonly LocalTopic[];ids:ReadonlySet<Id>;roots:readonly Id[]}>;
export type BranchDrag=Readonly<{source:BranchSource;offset:Point;screen:Point}>;
type Pointer={id:number;type:string;start:Point;current:Point;generation:symbol;ref?:TopicRef;map?:MindMap;branches?:readonly Id[];moving:boolean;additive?:boolean;timeline?:TimelinePress;
  rows?:readonly LocalTopic[];drag?:BranchDrag};
type DropAxis="x"|"y";
type DropPreview=Readonly<{box:Box;drop:TopicDrop;axis:DropAxis;reverse?:boolean;valid:boolean;unchanged?:boolean;slot?:boolean}>;
export type MindDecor=Readonly<{selected?:Box;range?:readonly Box[];drop?:DropPreview;drag?:BranchDrag;dropFocus?:number}>;
type TopQuery=(screen:Point,touch?:boolean)=>Id|undefined;

function branchSource(map:MindMap,rows:readonly LocalTopic[],branches:readonly Id[]):BranchSource{
  // A press can be on a descendant of a selected root. Include each visible topic just once.
  const index=layoutIndex(rows),ids=new Set<Id>(),pending=[...branches];
  while(pending.length){
    const id=pending.pop()!,row=index.get(id);
    if(!row||ids.has(id))continue;
    ids.add(id);
    if(!row.topic.collapsed)for(const child of row.topic.childIds)pending.push(child);
  }
  return {map,rows,ids,roots:branches};
}
function rowOrder(map:MindMap,row:LocalTopic){
  const scope=row.outerDepth!==undefined&&row.parent?topicStructureView(map,row.parent):
    row.scopeRoot&&row.scopeRoot!==map.rootId?topicStructureView(map,row.scopeRoot):map;
  return siblingOrder(scope,row.outerDepth??row.depth,row.outerBranch??row.branch);
}

function topicDropAt(map:MindMap,rows:readonly LocalTopic[],id:Id,branches:readonly Id[],world:Point,zoom:number,primary?:Id):TopicDrop|undefined{
  const index=layoutIndex(rows),{x,y}=mapLocalPoint(map,world);
  zoom*=map.boardTransform?.scale??1;
  const source=index.get(id);
  if(!source)return;
  const hit=topicAt(map,world,0,rows);
  if(hit?.topicId===id)return;
  const root=index.get(primary??map.rootId);
  if(!root)return;
  const center=root.box.at.x+root.box.width/2,dx=x-center;
  const side=Math.abs(dx)<6/zoom?source.outerSide??source.side:dx<0?"left":"right";
  if(hit&&hit.topicId!==primary)return onTopic(hit.topicId,source);
  if(primary)return besideRoot(primary,root);
  // The gutter between siblings is also a drop target. Distant empty canvas cancels the drop.
  let best=Math.max(10/zoom,mindSpacing(map)*(map.scale??1)/2),drop:TopicDrop|undefined;
  for(const row of rows){
    const {axis,reverse}=rowOrder(map,row),cross=axis==="x"?"y":"x";
    const along=axis==="x"?x:y,across=axis==="x"?y:x;
    const b=row.box,span=axis==="x"?b.height:b.width,extent=axis==="x"?b.width:b.height;
    if(branches.includes(row.topic.id)||!(row.outerDepth??row.depth)||across<b.at[cross]-6/zoom||across>b.at[cross]+span+6/zoom)continue;
    const before=along<b.at[axis],gap=before?b.at[axis]-along:along-b.at[axis]-extent;
    if(gap>=0&&gap<=best){best=gap;drop={target:row.topic.id,place:before!==reverse?"before":"after"};}
  }
  return drop;

  function onTopic(topicId:Id,source:LocalTopic):TopicDrop{
    const target=index.get(topicId)!;
    const {axis,reverse}=rowOrder(map,target);
    const local=target.box,size=axis==="x"?local.width:local.height,offset=(axis==="x"?x:y)-local.at[axis],band=Math.min(size*.25,12/zoom);
    let place:TopicDrop["place"]="child";
    if(topicId!==map.rootId){
      if(offset<=band)place=reverse?"after":"before";
      else if(offset>=size-band)place=reverse?"before":"after";
      else if(source.gridRow!==undefined&&target?.gridRow!==undefined&&source.gridRow!==target.gridRow&&
        source.parent===target.parent&&branches.every(branch=>index.get(branch)?.parent===source.parent)){
        // Removing the source shifts the target slot only when moving down the grid.
        place=source.gridRow<target.gridRow?"after":"before";
      }
    }
    const targetSide=primary&&place!=="child"&&target.parent===primary?target.outerSide??target.side:
      place==="child"&&(topicId===map.rootId?map.layout:target.topic.branchStructure?.layout)==="balanced"?
        x<local.at.x+local.width/2?"left":"right":undefined;
    return {target:topicId,place,...(targetSide?{side:targetSide}:{})};
  }

  function besideRoot(primary:Id,root:LocalTopic):TopicDrop|undefined{
    const excluded=new Set(branches);
    // A side change is meaningful beside this root, not in unrelated empty
    // canvas. Include the mirrored side even when it has no children yet.
    let reach=root.box.width/2,top=root.box.at.y,bottom=top+root.box.height;
    const children=map.topics[primary].childIds;
    for(const child of children){
      const box=index.get(child)?.box;
      if(!box)continue;
      reach=Math.max(reach,Math.abs(box.at.x-center),Math.abs(box.at.x+box.width-center));
      top=Math.min(top,box.at.y);bottom=Math.max(bottom,box.at.y+box.height);
    }
    const margin=Math.max(52/zoom,64*(map.scale??1));
    if(Math.abs(dx)>reach+margin||y<top-margin||y>bottom+margin)return;
    let previous:Id|undefined;
    for(const peerId of children){
      const peer=index.get(peerId);
      if(excluded.has(peerId)||!peer||(peer.outerSide??peer.side)!==side)continue;
      if(y<peer.box.at.y+peer.box.height/2)return {target:peerId,place:"before",side};
      previous=peerId;
    }
    return previous?{target:previous,place:"after",side}:{target:primary,place:"child",side};
  }
}

export class MindMapInput {
  armed=false;
  selected:TopicRef|undefined;
  pointer:Pointer|undefined;
  private target?:DropPreview;
  private proposed?:MindMap;
  private release?:BranchDrag;
  get releasing(){return this.release;}
  onReturn?:(drag:BranchDrag)=>void;
  private exact=false;
  private source?:MindMap;
  private navigation=new MindNavigation();
  private displayed=new WeakMap<MindMap,{id:Id;map:MindMap}>();
  displayMap(map:MindMap,id=this.selected?.topicId):MindMap{
    if(!this.exact||this.selected?.mapId!==map.id||!id)return map;
    const cached=this.displayed.get(map);if(cached?.id===id)return cached.map;
    const shown=revealTopicPath(map,id);this.displayed.set(map,{id,map:shown});return shown;
  }
  get revealed():MindMap|undefined{
    if(!this.exact||!this.source)return;
    const shown=this.displayMap(this.source);return shown===this.source?undefined:shown;
  }
  private editor:EditorSession;
  private hit:TopQuery;
  private draft:(value:TopicDraft)=>void;
  private appearance?:(map:MindMap)=>MindMap|undefined;
  private displayedRows?:(id:Id)=>readonly LocalTopic[]|undefined;
  constructor(editor:EditorSession,hit:TopQuery,draft:(value:TopicDraft)=>void,appearance?:(map:MindMap)=>MindMap|undefined,displayedRows?:(id:Id)=>readonly LocalTopic[]|undefined){
    this.editor=editor;this.hit=hit;this.draft=draft;this.appearance=appearance;this.displayedRows=displayedRows;
  }
  private paintedMap(map:MindMap){return this.appearance?.(map)??this.displayMap(map);}
  get active():boolean{return Boolean(this.selected);}
  armCreate(active:boolean){
    this.reset();this.armed=active;
  }
  private clearDrop(){this.target=undefined;this.proposed=undefined;}
  private currentMap(pointer:Pointer,map:MindMap){
    return pointer.generation===this.editor.generation&&getMap(this.editor,map.id)===map&&
      !this.editor.isLocked(map.id)&&!this.editor.isHidden(map.id)&&this.editor.isInEditingScope(map.id)&&!this.editor.groupAt(map.id);
  }
  get drag(){
    const p=this.pointer,drag=p?.drag;
    return p?.map&&drag&&(drag.offset.x||drag.offset.y)&&this.currentMap(p,p.map)?drag:undefined;
  }
  cancelPointer(animate=false){
    const drag=animate&&this.drag;
    this.pointer=undefined;this.clearDrop();
    if(drag)this.onReturn?.(drag);
  }
  reset(){this.cancelPointer();this.selected=undefined;this.source=undefined;this.navigation.reset();this.exact=false;this.armed=false;}
  focus(mapId:Id,topicId?:Id,fromTree=false):boolean{
    const map=getMap(this.editor,mapId);
    if(!map||!this.editor.isInEditingScope(map.id)||this.editor.groupAt(mapId)||this.editor.isHidden(mapId)||this.editor.isLocked(mapId))return false;
    const id=topicId??map.rootId;
    if(fromTree&&!Object.hasOwn(map.topics,id))return false;
    this.navigation.reset();
    this.selectTopic(map,id,fromTree);
    return true;
  }
  private selectTopic(map:MindMap,id:Id,fromTree=false){
    const mapId=map.id;
    this.exact=fromTree||this.exact&&this.selected?.mapId===mapId;
    this.armed=false;this.source=map;
    this.selected={mapId,topicId:this.exact&&Object.hasOwn(map.topics,id)?id:visibleTopic(map,id)};
    this.editor.select(mapId);
  }
  navigate(key:string,focused=this.selected):Box|undefined{
    const map=focused&&getMap(this.editor,focused.mapId);
    if(!focused||!map||this.editor.isLocked(map.id)||this.editor.isHidden(map.id))return;
    const shown=this.displayMap(map);
    const next=this.navigation.next(shown,layoutMap(shown),focused.topicId,key);
    if(next){
      this.selectTopic(map,next);
      return topicBox(this.displayMap(map),next)?.box;
    }
  }
  sync(){
    const selected=this.selected;
    if(!selected)return;
    const map=getMap(this.editor,selected.mapId);
    if(!map||this.editor.isHidden(selected.mapId)||this.editor.isLocked(selected.mapId)||this.editor.selectedIds.length!==1||this.editor.selection!==selected.mapId){
      this.reset();return;
    }
    if(map===this.source)return;
    this.navigation.reset();
    let id=selected.topicId;
    if(!Object.hasOwn(map.topics,id)){
      const parents=this.source&&parentIndex(this.source);
      while(!Object.hasOwn(map.topics,id)&&parents?.has(id))id=parents.get(id)!;
      if(!Object.hasOwn(map.topics,id))id=map.rootId;
    }
    this.source=map;
    const visible=this.exact?id:visibleTopic(map,id);
    if(visible!==selected.topicId)this.selected={mapId:map.id,topicId:visible};
  }
  at(screen:Point,touch=false):TopicRef|undefined{
    const match=this.hit(screen,touch),map=match&&getMap(this.editor,match);
    if(!map||!this.editor.isInEditingScope(map.id)||this.editor.groupAt(map.id)||this.editor.isHidden(map.id)||this.editor.isLocked(map.id))return;
    const hit=topicAt(this.paintedMap(map),screenToWorld(screen,this.editor.camera),0,this.displayedRows?.(map.id));
    if(hit)return {mapId:map.id,topicId:hit.topicId};
  }
  downTimeline(id:number,type:string,screen:Point,ref:TopicRef,grip:TimelineGrip,addDate:string|undefined,review:TimelinePress["review"]):boolean{
    const map=getMap(this.editor,ref.mapId);
    if(!map||!Object.hasOwn(map.topics,ref.topicId)||this.pointer||this.armed||this.editor.busy||
      this.editor.groupAt(map.id)||this.editor.isLocked(map.id)||this.editor.isHidden(map.id))return false;
    const start=mapLocalPoint(map,screenToWorld(screen,this.editor.camera));
    const drag=beginTimelineDrag(grip,map.topics[ref.topicId],start,addDate);
    if(!drag)return false;
    this.pointer={id,type,start:screen,current:screen,generation:this.editor.generation,ref,map,moving:false,
      timeline:{drag,start,preview:previewTimelineDrag(drag,0),review}};
    return true;
  }
  down(id:number,type:string,screen:Point,additive=false):boolean{
    if(this.pointer)return false;
    const generation=this.editor.generation;
    if(this.armed){
      this.pointer={id,type,start:screen,current:screen,generation,moving:false};return true;
    }
    const ref=this.at(screen,type==="touch");
    if(!ref)return false;
    const map=getMap(this.editor,ref.mapId);
    if(!map)return false;
    const range=this.editor.selectedIds.length===1?this.editor.selectedTopics.get(map.id):undefined;
    const branches=range?.has(ref.topicId)?selectedBranchRoots(map,range):[ref.topicId];
    this.pointer={id,type,start:screen,current:screen,generation,ref,map,branches,moving:false,additive,rows:this.displayedRows?.(map.id)};
    return true;
  }
  move(id:number,screen:Point):boolean{
    const pointer=this.pointer;
    if(!pointer||pointer.id!==id)return false;
    pointer.current=screen;
    if(!pointer.moving&&pointDistance(pointer.start,screen)<(pointer.type==="touch"?10:5))return true;
    pointer.moving=true;
    if(pointer.timeline&&pointer.map){
      const {drag,start}=pointer.timeline,along=drag.grip.along;
      const here=mapLocalPoint(pointer.map,screenToWorld(screen,this.editor.camera));
      pointer.timeline.preview=previewTimelineDrag(drag,here[along]-start[along],here[along==="x"?"y":"x"]);
      return true;
    }
    if(!pointer.ref||!pointer.map||!pointer.branches?.length||pointer.ref.topicId===pointer.map.rootId)return true;
    return this.moveBranches(pointer,screen,pointer.map,pointer.ref.topicId,pointer.branches);
  }

  private moveBranches(pointer:Pointer,screen:Point,map:MindMap,topicId:Id,branches:readonly Id[]){
    const zoom=this.editor.camera.zoom, world=screenToWorld(screen,this.editor.camera);
    if(!this.currentMap(pointer,map)){this.clearDrop();return true;}
    const shown=this.displayMap(map);
    const source=pointer.drag?.source??branchSource(shown,pointer.rows??layoutMap(shown),branches);
    // Keep the pickup pose and grab point even when a previous layout animation is still running.
    const start=mapLocalPoint(shown,screenToWorld(pointer.start,this.editor.camera)),here=mapLocalPoint(shown,world);
    pointer.drag={source,offset:{x:here.x-start.x,y:here.y-start.y},screen};
    const under=this.hit(screen,pointer.type==="touch");
    if(under&&under!==map.id){this.clearDrop();return true;}
    const parents=parentIndex(map);
    const parent=parents.get(branches[0]);
    const primary=parent&&isDirectionalMindLayout(parent===map.rootId?map.layout:map.topics[parent].branchStructure?.layout)&&
      branches.every(id=>parents.get(id)===parent)?parent:undefined;
    const rows=source.rows;
    const drop=topicDropAt(shown,rows,topicId,branches,world,zoom,primary);
    if(!drop){this.clearDrop();return true;}
    const last=this.target?.drop;
    const same=last?.target===drop.target&&last.place===drop.place&&last.side===drop.side;
    if(!same){
      const beside=primary&&drop.side&&(drop.target===primary||parents.get(drop.target)===primary&&drop.place!=="child");
      this.proposed=!allowsTimelineDrop(map,branches,drop)?undefined:
        beside&&!branches.includes(drop.target)?planPrimaryDrop(map,branches,drop,primary)??map:planTopicMoves(map,branches,drop);
    }
    // Keep the hit layout fixed until release. Show the new box on an empty side.
    const emptySide=primary&&drop.target===primary&&this.proposed!==map&&this.proposed;
    const target=topicBox(shown,drop.target,rows)!;
    const box=emptySide?topicBox(this.displayMap(emptySide),branches[0])?.box??target.box:target.box;
    this.target={box,drop,...rowOrder(shown,target),valid:!!this.proposed&&this.proposed!==map,unchanged:this.proposed===map,slot:!!emptySide};
    return true;
  }
  up(id:number,screen:Point):boolean{
    const p=this.pointer;
    if(!p||p.id!==id)return false;
    this.move(id,screen);
    const next=this.target?.valid?this.proposed:undefined,drag=this.drag;
    this.cancelPointer(!next);
    if(p.generation!==this.editor.generation)return true;
    if(p.timeline&&p.ref&&p.map){
      const {drag,preview,review}=p.timeline,map=p.map;
      if(this.editor.busy||getMap(this.editor,map.id)!==map||this.editor.groupAt(map.id)||
        this.editor.isHidden(map.id)||this.editor.isLocked(map.id))return true;
      if(!p.moving)review();
      else if(drag.grip.mode==="create")review({date:preview.date,endDate:preview.endDate});
      else if(preview.delta||preview.assign){
        const draft=timelineDraft(this.editor,p.ref);
        if(draft&&finishTimelineDraft(this.editor,draft,preview.date,"",preview.endDate))this.focus(map.id,p.ref.topicId);
      }
      return true;
    }
    if(!p.ref){
      if(!p.moving){
        this.armed=false;
        const draft=newMindDraft(this.editor,gridTarget(screenToWorld(screen,this.editor.camera),this.editor.activeGrid));
        this.draft({...draft,map:{...draft.map,...this.editor.creationStyles.mindmap}});
      }
    }else if(!p.moving){
      if(p.additive){
        const focused=this.selected;this.reset();this.editor.toggleTopic(p.ref.mapId,p.ref.topicId,focused);
      }else this.focus(p.ref.mapId,p.ref.topicId);
    }else if(next&&getMap(this.editor,p.ref.mapId)===p.map){
      const range=this.editor.selectedTopics.get(next.id)?.has(p.ref.topicId);
      // Only the synchronous history notification for this edit may consume the release pose.
      this.release=drag;
      let done:boolean;
      try{done=this.editor.commitEdit({label:"调整脑图分支位置",patches:[{op:"putObject",value:next}]},p.generation,range?undefined:[next.id]);}
      finally{this.release=undefined;}
      if(done&&!range)this.focus(next.id,p.ref.topicId);
    }
    return true;
  }
  decor(previewTopics?:ReadonlyMap<Id,ReadonlySet<Id>>):MindDecor{
    const drag=this.drag;
    if(drag)return {drag,drop:this.target};
    const selected=previewTopics?undefined:this.selected;
    const map=selected&&getMap(this.editor,selected.mapId);
    const range:Box[]=[];
    for(const [id,topics] of previewTopics??this.editor.selectedTopics){
      const current=getMap(this.editor,id);if(!current||this.editor.isHidden(id))continue;
      const shown=this.paintedMap(current),rows=this.displayedRows?.(id)??layoutMap(shown);
      for(const topicId of topics){const row=topicBox(shown,topicId,rows);if(row)range.push(row.box);}
    }
    const shown=map&&this.paintedMap(map);
    return {selected:shown&&selected?topicBox(shown,selected.topicId,this.displayedRows?.(shown.id))?.box:undefined,range};
  }
}

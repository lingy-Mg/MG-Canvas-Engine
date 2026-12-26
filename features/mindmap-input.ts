import { screenToWorld } from "../core/geometry.ts";
import {gridTarget} from "../scene/canvas-grid.ts";
import {isDirectionalMindLayout} from "../core/document.ts";
import type { Box,Point } from "../core/geometry.ts";
import type { Id,MindMap } from "../core/document.ts";
import type { EditorSession } from "../session/editor.ts";
import { finishTimelineDraft,getMap,newMindDraft,parentIndex,planPrimaryDrop,planTopicMoves,revealTopicPath,selectedBranchRoots,topicDraft,visibleTopic } from "./mindmap.ts";
import type { TopicDraft,TopicDrop,TopicRef } from "./mindmap.ts";
import {beginTimelineDrag,previewTimelineDrag,type TimelineDrag,type TimelineGrip,type TimelinePreview} from "./timeline-drag.ts";
import type {TopicDates} from "./mindmap-schedule.ts";
import { layoutIndex,layoutMap,mapLocalPoint,topicAt,topicBox,topicStructureView } from "./mindmap-layout.ts";
import {mindSpacing} from "./mindmap-density.ts";
import type {LocalTopic} from "./mindmap-layout.ts";

type TimelinePress={drag:TimelineDrag;start:Point;preview:TimelinePreview;review:(dates?:TopicDates)=>void};
type Pointer={id:number;type:string;start:Point;current:Point;generation:symbol;ref?:TopicRef;map?:MindMap;branches?:readonly Id[];moving:boolean;additive?:boolean;timeline?:TimelinePress};
type DropAxis="x"|"y";
type DropPreview=Readonly<{box:Box;drop:TopicDrop;axis:DropAxis;valid:boolean}>;
export type MindDecor=Readonly<{selected?:Box;range?:readonly Box[];drop?:DropPreview}>;
type TopQuery=(screen:Point,touch?:boolean)=>Id|undefined;
type Side=LocalTopic["side"];
type BranchNavigation={coordinate:number;lastChild:Record<Side,Map<Id,Id>>};
const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
const centerX=(row:LocalTopic)=>row.box.at.x+row.box.width/2;
const centerY=(row:LocalTopic)=>row.box.at.y+row.box.height/2;

function branchTopic(from:LocalTopic,side:Side,rows:ReadonlyMap<Id,LocalTopic>,navigation:BranchNavigation,coordinate:typeof centerY):LocalTopic|undefined{
  if(from.parent&&from.scopeRoot!==from.topic.id&&from.side!==side){
    navigation.lastChild[from.side].set(from.parent,from.topic.id);
    return rows.get(from.parent);
  }
  // Keep the starting row across the root and retrace the same branch when reversing direction.
  const previous=navigation.lastChild[side].get(from.topic.id);
  let nearest:LocalTopic|undefined,best=Infinity;
  for(const id of from.topic.childIds){
    const row=rows.get(id);
    if(!row||(row.scopeRoot!==from.scopeRoot?row.outerSide:row.side)!==side)continue;
    if(id===previous)return row;
    const gap=Math.abs(coordinate(row)-navigation.coordinate);
    if(gap<best){best=gap;nearest=row;}
  }
  return nearest;
}

function peerTopic(from:LocalTopic,rows:readonly LocalTopic[],direction:-1|1,coordinate:typeof centerY,rootUsesBranches:boolean):LocalTopic|undefined{
  const here=coordinate(from),depth=!from.depth&&rootUsesBranches?1:from.depth;
  let nearest:LocalTopic|undefined,best=Infinity;
  for(const row of rows){
    const outer=row.scopeRoot!==from.scopeRoot;
    if((outer?row.outerDepth:row.depth)!==depth||from.depth&&(outer?row.outerSide:row.side)!==from.side)continue;
    const gap=(coordinate(row)-here)*direction;
    // Opposite branches can now share a row exactly before fractional map scaling.
    // Break numerical ties in the same visible order as the unscaled map.
    if(gap>1e-8&&gap<best-1e-8){best=gap;nearest=row;}
  }
  return nearest;
}

function matrixTopic(from:LocalTopic,rows:readonly LocalTopic[],vertical:boolean,direction:-1|1):LocalTopic|undefined{
  const {column,row}=from.matrixAddress!,y=centerY(from);
  let nearest:LocalTopic|undefined,best=Infinity,alignment=Infinity;
  for(const candidate of rows){
    const cell=candidate.scopeRoot===from.scopeRoot?candidate.matrixAddress:candidate.outerMatrixAddress;
    if(!cell||(vertical?cell.column!==column:cell.row!==row))continue;
    const offset=centerY(candidate)-y,gap=(vertical?offset:cell.column-column)*direction;
    if(gap<=0||gap>best||gap===best&&Math.abs(offset)>=alignment)continue;
    best=gap;alignment=Math.abs(offset);nearest=candidate;
  }
  return nearest;
}

function topicDropAxis(map:MindMap,depth?:number):DropAxis{
  const {layout,structureOptions}=map;
  return layout==="org"||layout==="grid"||layout==="timeline"&&structureOptions?.timelineFlow!=="vertical"||layout==="matrix"&&depth===1?"x":"y";
}

function rowDropAxis(map:MindMap,row:LocalTopic|undefined):DropAxis{
  if(row?.outerDepth!==undefined&&row.parent)return topicDropAxis(topicStructureView(map,row.parent),row.outerDepth);
  const scope=row?.scopeRoot&&row.scopeRoot!==map.rootId?topicStructureView(map,row.scopeRoot):map;
  return topicDropAxis(scope,row?.depth);
}

function topicDropAt(map:MindMap,rows:readonly LocalTopic[],id:Id,branches:readonly Id[],world:Point,zoom:number,primary:boolean):TopicDrop|undefined{
  const index=layoutIndex(rows),{x,y}=mapLocalPoint(map,world);
  zoom*=map.boardTransform?.scale??1;
  const source=index.get(id);
  if(!source)return;
  const hit=topicAt(map,world,0,rows);
  if(hit?.topicId===id)return;
  const side=Math.abs(x)<6/zoom?source.side:x<0?"left":"right";
  if(hit&&!(primary&&hit.topicId===map.rootId)){
    const target=index.get(hit.topicId),axis=rowDropAxis(map,target);
    const local=target?.box??hit.box,size=axis==="x"?local.width:local.height,offset=(axis==="x"?x:y)-local.at[axis],band=Math.min(size*.25,12/zoom);
    let place:TopicDrop["place"]="child";
    if(hit.topicId!==map.rootId){
      if(offset<=band)place="before";
      else if(offset>=size-band)place="after";
      else if(source.gridRow!==undefined&&target?.gridRow!==undefined&&source.gridRow!==target.gridRow&&
        source.parent===target.parent&&branches.every(branch=>index.get(branch)?.parent===source.parent)){
        // Removing the source shifts the target slot only when moving down the grid.
        place=source.gridRow<target.gridRow?"after":"before";
      }
    }
    const targetSide=primary&&place!=="child"&&(target?.outerDepth??target?.depth)===1?target?.outerSide??target?.side:
      hit.topicId===map.rootId&&map.layout==="balanced"?side:undefined;
    return {target:hit.topicId,place,...(targetSide?{side:targetSide}:{})};
  }
  if(primary){
    const excluded=new Set(branches);
    let previous:Id|undefined;
    for(const peerId of map.topics[map.rootId].childIds){
      const peer=index.get(peerId);
      if(excluded.has(peerId)||!peer||(peer.outerSide??peer.side)!==side)continue;
      if(y<peer.box.at.y+peer.box.height/2)return {target:peerId,place:"before",side};
      previous=peerId;
    }
    return previous?{target:previous,place:"after",side}:{target:map.rootId,place:"child",side};
  }
  // The gutter between siblings is also a drop target. Distant empty canvas cancels the drop.
  let best=Math.max(10/zoom,mindSpacing(map)*(map.scale??1)/2),drop:TopicDrop|undefined;
  for(const row of rows){
    const axis=rowDropAxis(map,row),cross=axis==="x"?"y":"x";
    const along=axis==="x"?x:y,across=axis==="x"?y:x;
    const b=row.box,span=axis==="x"?b.height:b.width,extent=axis==="x"?b.width:b.height;
    if(branches.includes(row.topic.id)||!(row.outerDepth??row.depth)||across<b.at[cross]-6/zoom||across>b.at[cross]+span+6/zoom)continue;
    const before=along<b.at[axis],gap=before?b.at[axis]-along:along-b.at[axis]-extent;
    if(gap>=0&&gap<=best){best=gap;drop={target:row.topic.id,place:before?"before":"after"};}
  }
  return drop;
}

export class MindMapInput {
  armed=false;
  selected:TopicRef|undefined;
  pointer:Pointer|undefined;
  private target?:DropPreview;
  private proposed?:MindMap;
  private exact=false;
  private source?:MindMap;
  private branchNavigation?:BranchNavigation;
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
  cancelPointer(){this.pointer=undefined;this.clearDrop();}
  reset(){this.cancelPointer();this.selected=undefined;this.source=undefined;this.branchNavigation=undefined;this.exact=false;this.armed=false;}
  focus(mapId:Id,topicId?:Id,fromTree=false):boolean{
    const map=getMap(this.editor,mapId);
    if(!map||!this.editor.isInEditingScope(map.id)||this.editor.groupAt(mapId)||this.editor.isHidden(mapId)||this.editor.isLocked(mapId))return false;
    const id=topicId??map.rootId;
    if(fromTree&&!Object.hasOwn(map.topics,id))return false;
    this.branchNavigation=undefined;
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
    const rows=layoutMap(this.displayMap(map)),index=layoutIndex(rows),from=index.get(focused.topicId);
    if(!from)return;
    const scope=from.scopeRoot&&from.scopeRoot!==map.rootId?topicStructureView(map,from.scopeRoot):map;
    const scoped=from.scopeRoot?rows.filter(row=>row.scopeRoot===from.scopeRoot||row.outerSide&&row.parent&&index.get(row.parent)?.scopeRoot===from.scopeRoot):rows;
    const vertical=key==="arrowup"||key==="arrowdown",grid=scope.layout==="grid";
    const timeline=scope.layout==="timeline",verticalBranches=scope.layout==="org"||grid||timeline&&scope.structureOptions?.timelineFlow!=="vertical";
    if(!vertical&&key!=="arrowleft"&&key!=="arrowright")return;
    const direction=key==="arrowup"||key==="arrowleft"?-1:1,coordinate=verticalBranches?centerX:centerY;
    let next:LocalTopic|undefined;
    if(from.matrixAddress){
      this.branchNavigation=undefined;
      next=matrixTopic(from,scoped,vertical,direction);
    }else if(vertical===verticalBranches){
      this.branchNavigation??={coordinate:coordinate(from),lastChild:{left:new Map(),right:new Map()}};
      next=branchTopic(from,direction<0?"left":"right",index,this.branchNavigation,coordinate);
    }else{
      this.branchNavigation=undefined;
      if(scope.layout==="tree"||scope.layout==="tree-table"||timeline)next=scoped[scoped.indexOf(from)+direction];
      else if(grid||scope.layout==="bracket"||scope.layout==="fishbone"&&from.parent){
        if(from.parent&&from.scopeRoot!==from.topic.id){
          const siblings=map.topics[from.parent].childIds;
          next=index.get(siblings[siblings.indexOf(from.topic.id)+direction]);
        }
      }else next=peerTopic(from,scoped,direction,coordinate,!verticalBranches);
    }
    if(!next&&from.scopeRoot===from.topic.id&&from.parent)next=index.get(from.parent);
    if(next){
      if(next.scopeRoot!==from.scopeRoot)this.branchNavigation=undefined;
      this.selectTopic(map,next.topic.id);
      return topicBox(this.displayMap(map),next.topic.id)?.box;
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
    this.branchNavigation=undefined;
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
  at(screen:Point,touch=false):(TopicRef&{columnId?:Id})|undefined{
    const match=this.hit(screen,touch),map=match&&getMap(this.editor,match);
    if(!map||!this.editor.isInEditingScope(map.id)||this.editor.groupAt(map.id)||this.editor.isHidden(map.id)||this.editor.isLocked(map.id))return;
    const hit=topicAt(this.paintedMap(map),screenToWorld(screen,this.editor.camera),0,this.displayedRows?.(map.id));
    if(hit)return {mapId:map.id,topicId:hit.topicId,...(hit.columnId?{columnId:hit.columnId}:{})};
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
    this.pointer={id,type,start:screen,current:screen,generation,ref,map,branches,moving:false,additive};
    return true;
  }
  move(id:number,screen:Point):boolean{
    const pointer=this.pointer;
    if(!pointer||pointer.id!==id)return false;
    pointer.current=screen;
    if(!pointer.moving&&distance(pointer.start,screen)<(pointer.type==="touch"?10:5))return true;
    pointer.moving=true;
    if(pointer.timeline&&pointer.map){
      const {drag,start}=pointer.timeline,along=drag.grip.along;
      const here=mapLocalPoint(pointer.map,screenToWorld(screen,this.editor.camera));
      pointer.timeline.preview=previewTimelineDrag(drag,here[along]-start[along]);
      return true;
    }
    if(!pointer.ref||!pointer.map||!pointer.branches?.length||pointer.ref.topicId===pointer.map.rootId)return true;
    const map=pointer.map, zoom=this.editor.camera.zoom, world=screenToWorld(screen,this.editor.camera);
    const under=this.hit(screen,pointer.type==="touch");
    if((under&&under!==map.id)||getMap(this.editor,map.id)!==map||pointer.generation!==this.editor.generation||
      this.editor.isLocked(map.id)||this.editor.isHidden(map.id)){this.clearDrop();return true;}
    const shown=this.displayMap(map),topicId=pointer.ref.topicId,parents=parentIndex(map);
    const primary=isDirectionalMindLayout(map.layout)&&pointer.branches.every(id=>parents.get(id)===map.rootId);
    const rows=this.displayedRows?.(map.id)??layoutMap(shown);
    const drop=topicDropAt(shown,rows,topicId,pointer.branches,world,zoom,primary);
    if(!drop){this.clearDrop();return true;}
    const last=this.target?.drop;
    if(last?.target!==drop.target||last.place!==drop.place||last.side!==drop.side){
      const next=primary&&drop.side?planPrimaryDrop(map,pointer.branches,drop):planTopicMoves(map,pointer.branches,drop);
      this.proposed=next!==map?next:undefined;
    }
    // Keep the hit layout fixed until release. Show the new box on an empty side.
    const emptySide=primary&&drop.target===map.rootId&&this.proposed;
    const target=topicBox(shown,drop.target,rows)!;
    const box=emptySide?topicBox(emptySide,topicId)!.box:target.box;
    this.target={box,drop,axis:rowDropAxis(shown,target),valid:Boolean(this.proposed)};
    return true;
  }
  up(id:number,screen:Point):boolean{
    const p=this.pointer;
    if(!p||p.id!==id)return false;
    this.move(id,screen);
    const next=this.proposed;
    this.cancelPointer();
    if(p.generation!==this.editor.generation)return true;
    if(p.timeline&&p.ref&&p.map){
      const {drag,preview,review}=p.timeline,map=p.map;
      if(this.editor.busy||getMap(this.editor,map.id)!==map||this.editor.groupAt(map.id)||
        this.editor.isHidden(map.id)||this.editor.isLocked(map.id))return true;
      if(!p.moving)review();
      else if(drag.grip.mode==="create")review({date:preview.date,endDate:preview.endDate});
      else if(preview.delta){
        const draft=topicDraft(this.editor,p.ref);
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
      const done=this.editor.commitEdit({label:"调整脑图分支位置",patches:[{op:"putObject",value:next}]},p.generation,range?undefined:[next.id]);
      if(done&&!range)this.focus(next.id,p.ref.topicId);
    }
    return true;
  }
  decor(previewTopics?:ReadonlyMap<Id,ReadonlySet<Id>>):MindDecor{
    const selected=previewTopics?undefined:this.selected;
    const map=selected&&getMap(this.editor,selected.mapId);
    const range:Box[]=[];
    for(const [id,topics] of previewTopics??this.editor.selectedTopics){
      const current=getMap(this.editor,id);if(!current||this.editor.isHidden(id))continue;
      const shown=this.paintedMap(current),rows=this.displayedRows?.(id)??layoutMap(shown);
      for(const topicId of topics){const row=topicBox(shown,topicId,rows);if(row)range.push(row.box);}
    }
    const shown=map&&this.paintedMap(map);
    return {selected:shown&&selected?topicBox(shown,selected.topicId,this.displayedRows?.(shown.id))?.box:undefined,range,drop:this.target};
  }
}

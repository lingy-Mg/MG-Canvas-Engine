import type {Id,MindMap} from "../core/document.ts";
import {layoutGroups,layoutIndex,parentIndex,topicStructureView,type LocalTopic} from "./mindmap-layout.ts";
import {fishboneLane} from "./mindmap-structures.ts";
import type {MindLayoutGroup} from "./mindmap-mixed.ts";
import type {TopicDrop} from "./mindmap.ts";

type Side=LocalTopic["side"];
type Coordinate=(row:LocalTopic)=>number;
const centerX:Coordinate=row=>row.box.at.x+row.box.width/2;
const centerY:Coordinate=row=>row.box.at.y+row.box.height/2;

const verticalBranches=({layout,structureOptions}:MindMap)=>layout==="org"||layout==="grid"||
  layout==="timeline"&&structureOptions?.timelineFlow!=="vertical";

/** Structural ordering shared by arrows, insert buttons and drop indicators. */
export function siblingOrder(scope:MindMap,depth:number,branch:number){
  const horizontal=verticalBranches(scope);
  return {axis:horizontal?"x" as const:"y" as const,
    reverse:scope.layout==="fishbone"&&depth===2&&fishboneLane(scope.structureOptions?.fishboneFlow,branch)===1};
}

/** A nested root is ordered by its parent layout, even if selected through a folded outline. */
export function canvasOrder(map:MindMap,id:Id){
  const parents=parentIndex(map),parent=parents.get(id);
  if(!parent)return siblingOrder(map,0,-1);
  const scope=topicStructureView(map,parent),root=scope.rootId;
  const depth=parent===root?1:parents.get(parent)===root?2:3;
  const branch=depth===2&&scope.layout==="fishbone"?map.topics[root].childIds.indexOf(parent):-1;
  return siblingOrder(scope,depth,branch);
}

/** The ruler sorts by start day, then by outline order. Undated children
 * follow the nearest dated ancestor below the timeline's own root. */
export function timelineSiblings(map:MindMap,id:Id){
  const parents=parentIndex(map),parent=parents.get(id);
  if(!parent)return;
  const scope=topicStructureView(map,parent);
  if(scope.layout!=="timeline")return;
  let inherited:string|undefined;
  for(let p:Id|undefined=parent;p&&p!==scope.rootId;p=parents.get(p)){
    inherited=map.topics[p].date;
    if(inherited)break;
  }
  const day=map.topics[id].date??inherited;
  return map.topics[parent].childIds.filter(peer=>(map.topics[peer].date??inherited)===day);
}

/** An actual reparent is still useful on a timeline. Reject pure reorders
 * that cross date groups or leave the visible cards in exactly the same order. */
export function allowsTimelineDrop(map:MindMap,ids:readonly Id[],drop:TopicDrop){
  const parents=parentIndex(map),parent=drop.place==="child"?drop.target:parents.get(drop.target);
  if(!parent||!ids.length||ids.some(id=>parents.get(id)!==parent))return true;
  const peers=timelineSiblings(map,ids[0]);
  if(!peers)return true;
  const moved=new Set(ids),rest=peers.filter(peer=>!moved.has(peer));
  if(peers.length-rest.length!==ids.length)return false;
  let slot=rest.length;
  if(drop.place!=="child"){
    slot=rest.indexOf(drop.target);
    if(slot<0)return false;
    if(drop.place==="after")slot++;
  }
  return ids.some((id,i)=>peers[slot+i]!==id);
}

function closestPeer(from:LocalTopic,rows:readonly LocalTopic[],direction:number,coordinate:Coordinate,rootUsesBranches:boolean){
  const here=coordinate(from),depth=!from.depth&&rootUsesBranches?1:from.depth;
  let nearest:LocalTopic|undefined,best=Infinity;
  for(const row of rows){
    if(row.depth!==depth||from.depth&&row.side!==from.side)continue;
    const gap=(coordinate(row)-here)*direction;
    // Opposite branches can share a row. Break numerical ties in visible order.
    if(gap>1e-8&&gap<best-1e-8){best=gap;nearest=row;}
  }
  return nearest;
}

/** The measured row numbers account for auto columns, wrapped final rows and
 * independent grids at each depth. Stick to the column even with wide cards. */
function gridPeer(index:ReadonlyMap<Id,LocalTopic>,from:LocalTopic,direction:number){
  if(!from.parent||from.gridRow===undefined||from.gridRow===0&&direction<0)return;
  const siblings=index.get(from.parent)!.topic.childIds;
  const columns=siblings.findIndex(id=>index.get(id)?.gridRow===1);
  if(columns<=0||(from.gridRow+direction)*columns>=siblings.length)return;
  const slot=siblings.indexOf(from.topic.id)+direction*columns;
  return index.get(siblings[Math.min(slot,siblings.length-1)]);
}

type NavigationPath={coordinate:number;lastChild:Record<Side,Map<Id,Id>>;gridAbove?:Map<Id,Id>};
function nextGridPeer(index:ReadonlyMap<Id,LocalTopic>,from:LocalTopic,direction:number,path:NavigationPath){
  const id=from.topic.id;
  if(direction<0){
    const above=path.gridAbove?.get(id);
    return above?index.get(above):gridPeer(index,from,-1);
  }else if(from.topic.collapsed||!from.topic.childIds.length){
    // Enter expanded children first. At the bottom of their column,
    // continue to the next row of the enclosing grid.
    for(let cursor:LocalTopic|undefined=from;cursor?.parent;cursor=index.get(cursor.parent)){
      const peer=gridPeer(index,cursor,1);
      if(!peer)continue;
      (path.gridAbove??=new Map()).set(peer.topic.id,id);
      return peer;
    }
  }
}

/** In a mixed map the same topic is both a child in one layout and the root
 * in another. Unrelated groups never participate in the nearest-neighbor search. */
export class MindNavigation{
  private paths=new Map<Id,NavigationPath>();
  reset(){this.paths.clear();}
  next(map:MindMap,rows:readonly LocalTopic[],id:Id,key:string):Id|undefined{
    const index=layoutIndex(rows),from=index.get(id);
    const vertical=key==="arrowup"||key==="arrowdown";
    if(!from||!vertical&&key!=="arrowleft"&&key!=="arrowright")return;
    const direction=key==="arrowup"||key==="arrowleft"?-1:1;
    const groups=layoutGroups(map,rows);
    const inner=groups.find(group=>group.view.rootId===(from.scopeRoot??map.rootId));
    if(!inner)return;
    if(from.scopeRoot===id&&from.parent){
      const outer=groups.find(group=>group.view.rootId===index.get(from.parent!)?.scopeRoot);
      if(outer)return this.atBoundary(inner,outer,from,vertical,direction)?.topic.id;
    }
    return this.inGroup(inner,id,vertical,direction)?.topic.id;
  }
  private atBoundary(inner:MindLayoutGroup,outer:MindLayoutGroup,from:LocalTopic,vertical:boolean,direction:number){
    const id=from.topic.id,along=verticalBranches(outer.view),outward=from.outerSide==="left"?-1:1;
    const enter={vertical:along,direction:outward},leave={vertical:along,direction:-outward};
    const lateral=[{vertical:!along,direction:-1},{vertical:!along,direction:1}];
    const keys=[enter,leave,...lateral],probe=new MindNavigation();
    type Arrow=typeof enter;
    const routes=new Map<Arrow,{group:MindLayoutGroup;key:Arrow}>();
    const available=(group:MindLayoutGroup,key:Arrow)=>probe.inGroup(group,id,key.vertical,key.direction);
    // Keep both outer neighbors reachable even when the inner root offers
    // several shortcuts to the same set of children.
    for(const key of lateral){
      const peer=available(outer,key);
      if(peer&&peer.topic.id!==from.parent)routes.set(key,{group:outer,key});
    }
    const innerAxis=verticalBranches(inner.view),forward=lateral[1];
    if(inner.view.layout==="timeline"&&innerAxis===along&&routes.size===1&&routes.has(forward)&&available(inner,forward)){
      // At the leading edge of a timeline keep the forward reading key for
      // its earliest entry. The spare outward key reaches the only peer.
      routes.set(enter,{group:outer,key:forward});
      routes.set(forward,{group:inner,key:forward});
    }else{
      const children=keys.filter(key=>key.vertical===innerAxis&&available(inner,key));
      for(const key of children)if(!routes.has(key))routes.set(key,{group:inner,key});
      // When the axes differ, continue through the root to enter a branch
      // whose natural arrow is already used by a peer.
      for(const key of children)if(routes.get(key)?.group!==inner){
        const free=keys.find(slot=>!routes.has(slot));
        if(free)routes.set(free,{group:inner,key});
      }
    }
    const back=[leave,enter,...lateral].find(key=>!routes.has(key));
    if(back)routes.set(back,{group:outer,key:leave});
    const pressed=keys.find(key=>key.vertical===vertical&&key.direction===direction)!;
    const route=routes.get(pressed);
    // Only the chosen route may update the remembered branch for a return trip.
    if(route)return this.inGroup(route.group,id,route.key.vertical,route.key.direction);
    return this.inGroup(inner,id,vertical,direction)??this.inGroup(outer,id,vertical,direction);
  }
  private inGroup({rows,view,attachments}:MindLayoutGroup,id:Id,vertical:boolean,direction:number){
    const index=layoutIndex(rows),from=index.get(id);
    if(!from)return;
    const {layout,rootId}=view,alongY=verticalBranches(view);
    const center=alongY?centerX:centerY;
    const coordinate:Coordinate=attachments?.size?row=>{
      const root=attachments.get(row.topic.id)?.root;
      return root?center({...row,box:root}):center(row);
    }:center;
    if(vertical===alongY){
      // Crossing a nested root changes coordinate systems. Remember the
      // route in each system so reversing the same arrows returns to the leaf.
      let path=this.paths.get(rootId);
      if(!path){
        path={coordinate:coordinate(from),lastChild:{left:new Map(),right:new Map()}};
        this.paths.set(rootId,path);
      }
      if(layout==="grid"&&from.parent&&!attachments?.has(id)){
        const peer=nextGridPeer(index,from,direction,path);
        if(peer)return peer;
      }
      const side=direction<0?"left":"right";
      if(from.parent&&from.side!==side){
        path.lastChild[from.side].set(from.parent,id);
        return index.get(from.parent);
      }
      // Remember the initial coordinate across the center and retrace the
      // selected child when the user reverses direction.
      const previous=path.lastChild[side].get(id);
      let nearest:LocalTopic|undefined,best=Infinity;
      for(const child of from.topic.childIds){
        const candidate=index.get(child);
        if(!candidate||candidate.side!==side)continue;
        if(child===previous)return candidate;
        if(layout==="grid"&&candidate.gridRow)continue;
        const gap=Math.abs(coordinate(candidate)-path.coordinate);
        if(gap<best){best=gap;nearest=candidate;}
      }
      return nearest;
    }
    let peer:LocalTopic|undefined;
    if(layout==="tree"||layout==="timeline")peer=rows[rows.indexOf(from)+direction];
    else if(layout==="grid"||layout==="bracket"||layout==="fishbone"&&from.parent){
      if(!from.parent)return;
      const siblings=view.topics[from.parent].childIds;
      const {reverse}=siblingOrder(view,from.depth,from.branch);
      peer=index.get(siblings[siblings.indexOf(id)+(reverse?-direction:direction)]);
    }else peer=closestPeer(from,rows,direction,coordinate,!alongY);
    if(peer)this.reset();
    return peer;
  }
}

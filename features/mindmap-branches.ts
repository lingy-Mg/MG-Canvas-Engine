import type {Id,MindMap} from "../core/document.ts";
import type {EditorSession} from "../session/editor.ts";
import {removedTopicEndpointPatches} from "./flow-ports.ts";
import {getMap,parentIndex,planTopicMoves,selectedBranchRoots,withoutSelectedTopics} from "./mindmap.ts";
import type {TopicDrop} from "./mindmap.ts";

export type BranchOrder="up"|"down"|"indent"|"outdent";

/** Validate every selected ID before merging overlapping subtrees in document order. */
export function branchRoots(map:MindMap,selection:ReadonlySet<Id>){
  if(!selection.size)return;
  for(const id of selection)if(!Object.hasOwn(map.topics,id))return;
  if(selection.size===1)return [...selection];
  return selection.has(map.rootId)?[map.rootId]:selectedBranchRoots(map,selection);
}

/** Copy and delete need the full set. Moving and completing only need the roots. */
export function branchSelection(map:MindMap,selection:ReadonlySet<Id>){
  const roots=branchRoots(map,selection);
  if(!roots)return;
  const all=new Set<Id>(),pending=[...roots].reverse();
  while(pending.length){
    const id=pending.pop()!,children=map.topics[id].childIds;
    all.add(id);
    for(let i=children.length-1;i>=0;i--)pending.push(children[i]);
  }
  return {roots,all};
}

/** Keyboard moves keep an adjacent run together. A drag has an explicit destination and can gather distant rows. */
export function branchKeyDrop(map:MindMap,roots:readonly Id[],order:BranchOrder):TopicDrop|undefined{
  const parents=parentIndex(map),parent=parents.get(roots[0]);
  if(!parent)return;
  const siblings=map.topics[parent].childIds,first=siblings.indexOf(roots[0]);
  if(first<0||!roots.every((id,i)=>siblings[first+i]===id))return;
  if(order==="outdent")return parent===map.rootId?undefined:{target:parent,place:"after"};
  if(order==="down"){
    const next=siblings[first+roots.length];
    return next?{target:next,place:"after"}:undefined;
  }
  if(first)return {target:siblings[first-1],place:order==="up"?"before":"child"};
}

export function branchMove(map:MindMap,roots:readonly Id[],drop:TopicDrop):MindMap|undefined{
  const next=planTopicMoves(map,roots,drop,true);
  return next===map?undefined:next;
}

export function prepareBranchDeletion(editor:EditorSession,map:MindMap,selected:ReadonlySet<Id>,action:"delete"|"cut"="delete"){
  if(getMap(editor,map.id)!==map||editor.isLocked(map.id)||editor.isHidden(map.id)||editor.busy)return;
  if(selected.has(map.rootId))return;
  const group=branchSelection(map,selected);
  if(!group)return;
  const next=withoutSelectedTopics(map,group.all);
  if(!next||next===map)return;
  // A cut must not discard external connectors that are absent from the clipboard.
  const follow=action==="delete"&&editor.deleteConnectedLines;
  const lines=removedTopicEndpointPatches(editor.doc,next,follow);
  const tx={label:action==="cut"?"剪切脑图分支":"删除脑图分支",patches:[{op:"putObject" as const,value:next},...lines]};
  if(!editor.permitsEdit(tx))return;
  const {generation,history,lockRevision,visibilityRevision}=editor;
  const removedLines=lines.filter(patch=>patch.op==="removeObject").length;
  return {...group,removedLines,commit:()=>editor.history===history&&lockRevision===editor.lockRevision&&visibilityRevision===editor.visibilityRevision&&
    (action==="cut"||editor.deleteConnectedLines===follow)&&
    editor.commitEdit(tx,generation,[map.id])};
}

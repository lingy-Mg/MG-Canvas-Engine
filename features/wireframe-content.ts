import type {BoardDocument,BoardObject,Id} from "../core/document.ts";
import type {Box} from "../core/geometry.ts";
import {wireframeInfo,type WireframeInfo} from "./wireframes.ts";

const frames=new WeakMap<BoardDocument,readonly WireframeInfo[]>();
const clips=new WeakMap<BoardDocument,ReadonlyMap<Id,Box>>();

export function wireframeList(doc:BoardDocument):readonly WireframeInfo[]{
  const cached=frames.get(doc);
  if(cached)return cached;
  const list:WireframeInfo[]=[];
  for(const group in doc.flowGroups?.members){
    const info=wireframeInfo(doc,group);
    if(info)list.push(info);
  }
  frames.set(doc,list);
  return list;
}

/** Contents stay independent of the group. Only translating or copying the
 * whole frame should expand its selection. */
export function withWireframeContents(doc:BoardDocument,selected:readonly Id[],hidden?:ReadonlySet<Id>):readonly Id[]{
  if(!doc.flowGroups||selected.length<8)return selected;
  let ids:Set<Id>|undefined;
  for(const frame of wireframeList(doc)){
    const contents=frame.outline.wireframe?.contents;
    if(!contents?.length)continue;
    ids??=new Set(selected);
    if(frame.ids.every(id=>ids!.has(id)))for(const id of contents)if(!hidden?.has(id))ids.add(id);
  }
  return ids&&ids.size!==selected.length?[...ids]:selected;
}

/** A child dragged on its own must be visible even outside the viewport.
 * Reuse stationary boxes so incremental projection can skip unchanged clips. */
export function wireframeClips(doc:BoardDocument,preview?:ReadonlyMap<Id,BoardObject>):ReadonlyMap<Id,Box>{
  const cached=clips.get(doc);
  if(cached&&(!preview?.size||!cached.size))return cached;
  const result=new Map<Id,Box>();
  for(const frame of wireframeList(doc)){
    const settings=frame.outline.wireframe;
    if(!settings?.clip)continue;
    const moving=preview?.has(frame.outline.id);
    const box=moving?wireframeInfo(doc,frame.group,preview)?.content:frame.content;
    if(box)for(const id of settings.contents)if(moving||!preview?.has(id))result.set(id,box);
  }
  if(!preview?.size)clips.set(doc,result);
  return result;
}

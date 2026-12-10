import template from "./book-swap.json" with {type:"json"};
import type {BoardDocument} from "../core/document.ts";
import {allocateId} from "../core/id.ts";
import {decodeProject} from "../platform/project.ts";
import type {TopicRef} from "../features/mindmap.ts";

export const practiceParent={mapId:"prep",topicId:"people"} as const;
export type PracticeStep="select"|"add"|"write"|"save"|"done"|"missing";
export const welcomeSeenKey="mg-canvas:book-swap-welcome-v1";
export const welcomeHiddenKey="mg-canvas:hide-practice-welcome";
export function welcomeSeen(){
  try{return localStorage.getItem(welcomeHiddenKey)==="1"||Boolean(localStorage.getItem(welcomeSeenKey));}
  catch{return false;}
}

export function createBookSwapPractice(){
  const source=decodeProject(JSON.stringify(template));
  const document={...source.document,id:allocateId("board")};
  const map=document.objects[practiceParent.mapId];
  if(map.kind!=="mindmap"||!map.topics[practiceParent.topicId])throw new Error("入门练习缺少「人手」主题。");
  const originalTopics=new Set(Object.keys(map.topics));
  return {
    document,visible:true,savedDocument:undefined as BoardDocument|undefined,
    step(doc:BoardDocument,selected:TopicRef|undefined,writing:boolean):PracticeStep{
      const current=doc.objects[practiceParent.mapId];
      const parent=current?.kind==="mindmap"&&current.topics[practiceParent.topicId];
      if(!parent)return "missing";
      const named=parent.childIds.some(id=>{
        const text=current.topics[id]?.text.trim();
        return !originalTopics.has(id)&&text&&text!=="新主题";
      });
      if(named)return this.savedDocument===doc?"done":"save";
      if(writing)return "write";
      return selected?.mapId===practiceParent.mapId&&selected.topicId===practiceParent.topicId?"add":"select";
    },
  };
}

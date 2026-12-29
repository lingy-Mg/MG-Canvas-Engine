// Stable keys distinguish a phrase from the plain illustration it shares.
export const stickerSets={
  faces:["thumb","star","smile","heart","cat","cloud","tear","check","book","flower","cup","bulb"],
  office:["letter","confirm","sand","done","revise","block","alarm","thanks"],
  study:["marker","question","idea","memo","mistake","flashcards","again","graduate"],
} as const;
export type StickerSet=keyof typeof stickerSets;
export type PresetId=typeof stickerSets[StickerSet][number];
export const presetIds=Object.values(stickerSets).flat();
export type UploadedSticker={id:string;name:string;preview:Blob;hash:string;size:number};
export type StickerGroup={id:string;name:string;items:string[]};
export type NewStickerGroup=Pick<StickerGroup,"id"|"name">;
export type StickerLibrary={
  uploads:UploadedSticker[];groups:StickerGroup[];favorites:string[];recent:string[];
};
export const emptyStickers=():StickerLibrary=>({uploads:[],groups:[],favorites:[],recent:[]});
export const stickerName=(name:string)=>Array.from(name.trim()).slice(0,48).join("");
export function ungroupedStickers(library:StickerLibrary){
  const grouped=new Set(library.groups.flatMap(g=>g.items));
  return library.uploads.filter(item=>!grouped.has(item.id)).map(item=>item.id);
}

export type StickerEdit=
  |{kind:"addGroup"|"nameGroup";id:string;name:string}
  |{kind:"deleteGroup";id:string}
  |{kind:"sortGroup";id:string;before?:string}
  |{kind:"sort";group:string;id:string;before?:string}
  |{kind:"join";ids:string[];group:string;from?:string;newGroup?:string}
  |{kind:"remove";ids:string[];group:string}
  |{kind:"favorite";ids:string[];on:boolean}
  |{kind:"used";id:string}
  |{kind:"upload";items:UploadedSticker[];group?:string;newGroup?:string}
  |{kind:"replace";item:UploadedSticker}
  |{kind:"rename";id:string;name:string}
  |{kind:"delete";ids:string[]};

export class StickerEditError extends Error {
  constructor(code:"duplicate-group"|"duplicate-image"|"missing"|"name"){super(code);}
}
function named(input:string){
  const name=stickerName(input);
  if(!name)throw new StickerEditError("name");
  return name;
}
function requireItem<T>(value:T|undefined):T{
  if(value===undefined)throw new StickerEditError("missing");
  return value;
}
function sorted(ids:string[],id:string,before?:string){
  if(id===before)return ids;
  const result=ids.filter(key=>key!==id);
  if(ids.length===result.length)throw new StickerEditError("missing");
  const index=before===undefined?result.length:result.indexOf(before);
  if(index<0)throw new StickerEditError("missing");
  result.splice(index,0,id);
  return result;
}
const unique=(ids:string[])=>[...new Set(ids)];
const without=(ids:string[],removed:Set<string>)=>ids.filter(id=>!removed.has(id));

/** Applied to the latest snapshot inside one storage transaction. Album membership
 * never owns file bytes. Deleting a group cannot delete an upload or a placed image. */
export function editStickers(library:StickerLibrary,change:StickerEdit):StickerLibrary{
  const {uploads,groups,favorites,recent}=library;
  const group=(id:string)=>requireItem(groups.find(g=>g.id===id));
  const photo=(id:string)=>requireItem(uploads.find(f=>f.id===id));
  const members=(target:StickerGroup,items:string[])=>groups.map(g=>g===target?{...g,items}:g);
  const exists=(id:string)=>presetIds.some(key=>key===id)||uploads.some(f=>f.id===id);
  function upload(change:Extract<StickerEdit,{kind:"upload"}>){
    const next=[...uploads],ids:string[]=[];
    for(const item of change.items){
      const found=next.find(f=>f.hash===item.hash);
      if(!found){
        if(next.some(f=>f.id===item.id)||exists(item.id))throw new StickerEditError("duplicate-image");
        next.unshift({...item,name:named(item.name)});
      }
      ids.push(found?.id??item.id);
    }
    const updated={...library,uploads:next};
    return change.group?editStickers(updated,{kind:"join",ids,group:change.group,newGroup:change.newGroup}):updated;
  }
  switch(change.kind){
    case "addGroup":case "nameGroup":{
      const name=named(change.name);
      if(groups.some(g=>g.name===name&&g.id!==change.id))throw new StickerEditError("duplicate-group");
      if(change.kind==="addGroup"){
        if(groups.some(g=>g.id===change.id))throw new StickerEditError("duplicate-group");
        return {...library,groups:[...groups,{id:change.id,name,items:[]}]};
      }
      const target=group(change.id);
      return {...library,groups:groups.map(g=>g===target?{...g,name}:g)};
    }
    case "deleteGroup":return {...library,groups:groups.filter(g=>g.id!==change.id)};
    case "sortGroup":return {...library,groups:sorted(groups.map(g=>g.id),change.id,change.before).map(group)};
    case "sort":{
      const target=group(change.group);
      return {...library,groups:members(target,sorted(target.items,change.id,change.before))};
    }
    case "join":{
      if(change.newGroup!==undefined){
        const next=editStickers(library,{kind:"addGroup",id:change.group,name:change.newGroup});
        return editStickers(next,{...change,newGroup:undefined});
      }
      const target=group(change.group),from=change.from&&group(change.from);
      if(from===target)return library;
      if(!change.ids.every(exists))throw new StickerEditError("missing");
      const ids=new Set(change.ids);
      return {...library,groups:groups.map(g=>g===target?{...g,items:unique([...g.items,...ids])}:
        g===from?{...g,items:without(g.items,ids)}:g)};
    }
    case "remove":{
      const target=group(change.group);
      return {...library,groups:members(target,without(target.items,new Set(change.ids)))};
    }
    case "favorite":{
      if(change.on&&!change.ids.every(exists))throw new StickerEditError("missing");
      return {...library,favorites:change.on?unique([...change.ids,...favorites]):without(favorites,new Set(change.ids))};
    }
    case "used":return recent[0]!==change.id&&exists(change.id)?{...library,recent:unique([change.id,...recent]).slice(0,24)}:library;
    case "upload":return upload(change);
    case "rename":case "replace":{
      const old=photo(change.kind==="rename"?change.id:change.item.id);
      const updated=change.kind==="rename"?{...old,name:named(change.name)}:{...change.item,name:old.name};
      if(uploads.some(f=>f!==old&&f.hash===updated.hash))throw new StickerEditError("duplicate-image");
      return {...library,uploads:uploads.map(f=>f===old?updated:f)};
    }
    case "delete":{
      const removed=new Set(change.ids.filter(id=>uploads.some(f=>f.id===id)));
      return {uploads:uploads.filter(f=>!removed.has(f.id)),recent:without(recent,removed),favorites:without(favorites,removed),
        groups:groups.map(g=>({...g,items:without(g.items,removed)}))};
    }
  }
}

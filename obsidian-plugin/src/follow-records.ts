import type {App} from "obsidian";
import {isId} from "../../core/id.ts";
import type {BoardAnswer,ExcerptCard} from "../../platform/obsidian/protocol.ts";
import {noteTarget} from "./notes-model.ts";
import {bodyTargetLimit} from "./note-body.ts";

export type FollowMode="excerpt"|"body"|"full";
type Source={path:string;subpath:string};
export type Permission=Source&{id:string;documentId:string;mode:FollowMode;digest:string;targets?:Source[]};
type Local=Pick<App,"loadLocalStorage"|"saveLocalStorage">;
const key=(path:string)=>"map-it-out:follow:"+path;

// An imported board or a link pasted by someone else never grants access to a
// note. Only this vault's local host stores these records, without note text.
export async function fingerprint(card:ExcerptCard){
  const bytes=new TextEncoder().encode(card.label);
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),n=>n.toString(16).padStart(2,"0")).join("");
}
function validSource(row:Source){
  return row&&typeof row.path==="string"&&
    row.path.endsWith(".md")&&!row.path.includes("#")&&typeof row.subpath==="string"&&
    (!row.subpath||row.subpath.startsWith("#")&&row.subpath.length>1)&&noteTarget(row.path+row.subpath)===row.path+row.subpath;
}
export function checkedPermissions(data:unknown):Permission[]{
  if(!Array.isArray(data))return [];
  return data.filter(row=>validSource(row)&&isId(row.id)&&isId(row.documentId)&&
    (row.mode==="body"?Array.isArray(row.targets)&&row.targets.length<=bodyTargetLimit&&
      row.targets.every((t:Source)=>validSource(t)&&t.path!==row.path):
      (row.mode==="full"||row.mode==="excerpt")&&row.targets===undefined)&&
    typeof row.digest==="string"&&/^[0-9a-f]{64}$/.test(row.digest));
}
export async function matchesPermission(entry:Permission,documentId:string|undefined,card:ExcerptCard){
  return documentId===entry.documentId&&card.id===entry.id&&card.link===entry.path+entry.subpath&&
    await fingerprint(card)===entry.digest;
}

// Cap the worst-case response at 16 full-size card labels. Entries and
// responses must match by ID because a deleted card leaves no placeholder.
export async function restorePermissions(entries:Permission[],query:(ids:string[])=>Promise<BoardAnswer>,
    active:()=>boolean,accept:(entry:Permission,card?:ExcerptCard)=>void){
  for(let i=0;i<entries.length&&active();i+=16){
    const batch=entries.slice(i,i+16);
    const {cards,documentId}=await query(batch.map(row=>row.id));
    if(!active())return;
    const byId=new Map(cards?.map(card=>[card.id,card]));
    const verified=await Promise.all(batch.map(async entry=>{
      const card=byId.get(entry.id);
      return card&&await matchesPermission(entry,documentId,card)?card:undefined;
    }));
    if(!active())return;
    batch.forEach((entry,index)=>accept(entry,verified[index]));
  }
}
export class FollowRecords {
  private readonly app:Local;
  private path:string;
  constructor(app:Local,path:string){this.app=app;this.path=path;}
  read(){return checkedPermissions(this.app.loadLocalStorage(key(this.path)));}
  discard(ids:ReadonlySet<string>){
    if(!ids.size)return;
    const entries=this.read().filter(row=>!ids.has(row.id));
    this.app.saveLocalStorage(key(this.path),entries.length?entries:null);
  }
  change(id:string,value?:Permission){
    const records=this.read().filter(row=>row.id!==id);
    if(value)records.push(value);
    this.app.saveLocalStorage(key(this.path),records.length?records:null);
  }
  rename(path:string){
    if(this.path===path)return;
    const previous=this.path,entries=this.read();
    this.path=path;
    if(!entries.length)return;
    this.app.saveLocalStorage(key(path),entries);
    this.app.saveLocalStorage(key(previous),null);
  }
}

import type {BoardDocument} from "../core/document.ts";
import type {AssetVault} from "../features/image-assets.ts";
import {LocalDocumentStore,SaveCoordinator,openIndexedStore,previousKey} from "./store.ts";
import {decodeProject} from "./project.ts";
import type {SaveSnapshot} from "./store.ts";

const legacyKey="mg-canvas-engine:m1:board";
const keys={
  references:legacyKey+":protected-references-v16",
  summaries:legacyKey+":protected-summaries-v15",
  timer:legacyKey+":protected-timer-v14",
  gantt:legacyKey+":protected-gantt-v13",
  holidays:legacyKey+":protected-holidays-v12",
  calendar:legacyKey+":protected-calendar-v11",
  scripted:legacyKey+":protected-commands-v10",
  interactions:legacyKey+":protected-interactions-v9",
  objects:legacyKey+":protected-objects-v8",
  section:legacyKey+":protected-section-v7",
  table:legacyKey+":protected-table-v6",
  group:legacyKey+":protected-group-v5",
  curve:legacyKey+":protected-curve-v4",
  path:legacyKey+":protected-path-v3",
  ink:legacyKey+":protected-ink-v2",
  protected:legacyKey+":protected-v1",
  indexed:legacyKey,
  fallback:legacyKey,
};
const legacySlots=["indexed","fallback"] as const;
const versionedSlots=[[16,"references"],[15,"summaries"],[14,"timer"],[13,"gantt"],[12,"holidays"],[11,"calendar"],[10,"scripted"],[9,"interactions"],[8,"objects"],[7,"section"],[6,"table"],[5,"group"],[4,"curve"],[3,"path"],[2,"ink"]] as const;
const protectedSlots=["references","summaries","timer","gantt","holidays","calendar","scripted","interactions","objects","section","table","group","curve","path","ink","protected"] as const;
const copyOrder=[...protectedSlots,...legacySlots];
export type CopySlot=keyof typeof keys;
export type ProtectedSlot=typeof protectedSlots[number];
type SaveSlot=ProtectedSlot|"fallback";
type CopyProbe=Readonly<{kind:"unavailable"|"failed"|"empty"|"listed"}|{kind:"present";bytes:string}>;
export type Copies=Readonly<Record<CopySlot,CopyProbe>>;
export const copyVersion=(slot:CopySlot|undefined)=>versionedSlots.find(([,candidate])=>candidate===slot)?.[0];

export function isSaveSlot(slot:CopySlot):slot is SaveSlot{
  return slot!=="indexed";
}

/** Manual Save/Reopen retains the historical keys and uses exact bytes as the CAS baseline. */
export function openLocalBoardCopies(host:Pick<Window,"localStorage"|"indexedDB">&{navigator:{locks?:LockManager}},signal:AbortSignal){
  let indexedStore:Awaited<ReturnType<typeof openIndexedStore>>|undefined;
  let fallbackStore:LocalDocumentStore|undefined;
  let indexed:SaveCoordinator|undefined, fallback:SaveCoordinator|undefined;
  const locks=host.navigator.locks;
  const expected:Partial<Record<SaveSlot,string>>={};
  const probes:Partial<Record<ProtectedSlot,CopyProbe["kind"]>>={};
  const writes=new Set<Promise<unknown>>();
  try{
    const storage=host.localStorage;
    if(storage){
      fallbackStore=new LocalDocumentStore(storage,locks);
      fallback=new SaveCoordinator(fallbackStore);
    }
  }catch{/* Access to browser storage may be denied. */}
  const ready=Promise.resolve().then(()=>openIndexedStore(host.indexedDB)).then(store=>{
    if(signal.aborted){store.close();return;}
    indexedStore=store;
    indexed=new SaveCoordinator(store);
  },()=>{});
  signal.addEventListener("abort",()=>{
    const store=indexedStore;
    if(!store)return;
    // Already accepted saves keep their ordered writes, even if the viewport leaves.
    void Promise.allSettled(writes).then(()=>store.close());
  },{once:true});

  async function probe(slot:CopySlot):Promise<CopyProbe>{
    const store=slot==="fallback"?fallback:indexed;
    if(!store)return {kind:"unavailable"};
    try{
      const bytes=await store.readEncoded(keys[slot]);
      if(bytes!==undefined)return {kind:"present",bytes};
      return {kind:await store.readEncoded(previousKey(keys[slot]))===undefined?"empty":"failed"};
    }catch{return {kind:"failed"};}
  }
  async function list(slot:CopySlot):Promise<CopyProbe>{
    if(slot==="fallback"){
      if(!fallbackStore)return {kind:"unavailable"};
      try{return {kind:fallbackStore.has(keys[slot])||fallbackStore.has(previousKey(keys[slot]))?"listed":"empty"};}
      catch{return {kind:"failed"};}
    }
    if(!indexedStore)return {kind:"unavailable"};
    try{return {kind:await indexedStore.has(keys[slot])||await indexedStore.has(previousKey(keys[slot]))?"listed":"empty"};}
    catch{return {kind:"failed"};}
  }
  async function readCopy(slot:CopySlot,copy:CopyProbe){
    if(copy.kind==="present"){
      try{return {project:decodeProject(copy.bytes),bytes:copy.bytes,recovered:false};}
      catch{/* Try the previous committed bytes, without adopting a write baseline. */}
    }else if(copy.kind==="empty")return;
    const store=slot==="fallback"?fallback:indexed;
    const bytes=await store?.readEncoded(previousKey(keys[slot]));
    signal.throwIfAborted();
    if(bytes===undefined)throw new Error("无法读取本地画板。");
    return {project:decodeProject(bytes),bytes,recovered:true};
  }
  async function startupProbes(){
    const protectedCopies=await Promise.all(protectedSlots.map(list));
    let chosen=false;
    for(const [index,slot] of protectedSlots.entries()){
      if(protectedCopies[index].kind!=="listed")continue;
      protectedCopies[index]=await probe(slot);
      if(protectedCopies[index].kind==="present"){chosen=true;break;}
    }
    // Legacy copies can be duplicates or require an explicit choice.
    const legacy=await Promise.all(legacySlots.map(chosen?list:probe));
    return [...protectedCopies,...legacy];
  }
  async function inspect(startup=false){
    await ready;
    signal.throwIfAborted();
    const results=await (startup?startupProbes():Promise.all(copyOrder.map(probe)));
    signal.throwIfAborted();
    const copies=Object.fromEntries(copyOrder.map((slot,i)=>[slot,results[i]])) as Copies;
    for(const slot of protectedSlots)probes[slot]=copies[slot].kind;
    const failed=copyOrder.filter(slot=>copies[slot].kind==="failed");
    const unique=new Set<string>();
    const readable=copyOrder.filter(slot=>{
      const copy=copies[slot];
      if(copy.kind==="listed")return true;
      if(copy.kind!=="present"||unique.has(copy.bytes))return false;
      unique.add(copy.bytes);
      return true;
    });
    const unreadable=failed.length>0;
    const firstEmpty=(["protected",...legacySlots] as const).find(slot=>copies[slot].kind==="empty");
    return {
      copies,
      choices:[...readable,...failed],
      available:copyOrder.some(slot=>copies[slot].kind!=="unavailable"),
      unreadable,
      requireChoice:!protectedSlots.some(slot=>copies[slot].kind==="present")&&readable.length>0&&(readable.length>1||unreadable),
      defaultCopy:readable.find(slot=>copies[slot].kind==="present")??failed[0]??firstEmpty,
    };
  }
  function target(version:BoardDocument["schemaVersion"],lineage:BoardDocument["schemaVersion"]|undefined,active:CopySlot|undefined):SaveSlot|undefined{
    const owned=lineage===undefined?active:versionedSlots.find(([version])=>version===lineage)?.[1];
    // A migrated copy keeps its versioned destination until it needs a newer one.
    const slot=versionedSlots.find(([candidate,slot])=>version===candidate||owned===slot)?.[1];
    if(!indexedStore)return !slot&&fallback&&locks?"fallback":undefined;
    return slot??"protected";
  }
  async function save(slot:SaveSlot,snapshot:SaveSnapshot,vault:AssetVault){
    signal.throwIfAborted();
    const coordinator=slot==="fallback"?fallback:indexed;
    const store=slot==="fallback"?fallbackStore:indexedStore;
    const write=coordinator!.saveProtectedProject(keys[slot],snapshot,vault,()=>expected[slot],bytes=>{
      expected[slot]=bytes;
      if(slot!=="fallback")probes[slot]="present";
    },store!);
    writes.add(write);
    try{return await write;}finally{writes.delete(write);}
  }
  return {
    inspect,target,save,readCopy,
    hasIndexed:()=>Boolean(indexedStore),
    fallbackReadOnly:()=>!indexedStore&&Boolean(fallbackStore)&&!locks,
    vacant:(slot:ProtectedSlot)=>probes[slot]==="empty",
    baseline:(slot:SaveSlot)=>expected[slot],
    adoptBaseline:(slot:SaveSlot,bytes:string|undefined)=>{expected[slot]=bytes;},
  };
}

import {editStickers,emptyStickers,type StickerEdit,type StickerLibrary} from "../features/sticker-library.ts";

// List reads only load small thumbnails. Originals stay in the same atomic
// transaction as the catalogue, and never leave this browser profile.
const database="mg-canvas.stickers",store="stickers",index="catalogue";
function open(){
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open(database,1);
    request.onupgradeneeded=()=>request.result.createObjectStore(store);
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}
async function access<T>(key:string,mode:IDBTransactionMode,run:(value:T|undefined,store:IDBObjectStore)=>T){
  const db=await open();
  try{
    return await new Promise<T>((resolve,reject)=>{
      const tx=db.transaction(store,mode),items=tx.objectStore(store),read=items.get(key);
      let result:T;
      tx.oncomplete=()=>resolve(result);
      tx.onabort=()=>reject(tx.error);
      read.onsuccess=()=>{
        try{result=run(read.result,items);}
        catch(error){tx.abort();reject(error);}
      };
    });
  }finally{db.close();}
}
export const loadStickers=()=>access<StickerLibrary>(index,"readonly",value=>value??emptyStickers());
export const readSticker=async(id:string,hash:string)=>{
  const record=await access<{file:Blob;hash:string}|undefined>("file:"+id,"readonly",value=>value);
  if(!record||record.hash!==hash)throw new Error("missing");
  return new Uint8Array(await record.file.arrayBuffer());
};
export function saveStickers(edit:StickerEdit,files?:ReadonlyMap<string,Blob>){
  return access<StickerLibrary>(index,"readwrite",(value,items)=>{
    const before:StickerLibrary=value??emptyStickers(),next=editStickers(before,edit);
    if(next===before)return before;
    if(edit.kind==="upload"||edit.kind==="replace"){
      const hashes=new Map(before.uploads.map(f=>[f.id,f.hash]));
      for(const {id,hash} of next.uploads){
        if(hashes.get(id)===hash)continue;
        const file=files?.get(id);
        if(!file)throw new Error("missing");
        items.put({file,hash},"file:"+id);
      }
    }
    if(edit.kind==="delete"){
      const retained=new Set(next.uploads.map(f=>f.id));
      for(const {id} of before.uploads)if(!retained.has(id))items.delete("file:"+id);
    }
    items.put(next,index);
    return next;
  });
}

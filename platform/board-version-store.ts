import {MAX_PROJECT_ARCHIVE_BYTES} from "./project-format.ts";

export type VersionSource=Readonly<{key:string;title:string}>;
export type BoardVersion=VersionSource&Readonly<{id:string;time:number;size:number;hash:string}>;
type StoreOptions={
  enabled:()=>boolean;
  scope?:string;
  // Return false for a ZIP that can only open via an embedded fallback.
  decode:(data:Blob)=>Promise<boolean>;
};
type Row=BoardVersion&{data:Blob};
const dbName="mg-canvas-board-versions";
const limit=10;
const invalid=()=>new Error("画板历史版本不完整或已损坏。");
const hex=(input:Uint8Array)=>Array.from(input,b=>b.toString(16).padStart(2,"0")).join("");
const queues=new WeakMap<IDBFactory,Promise<void>>();

function metadata({id,key,title,time,size,hash}:Row):BoardVersion{
  return {id,key,title,time,size,hash};
}
function valid(row:Row|undefined):row is Row{
  return !!row&&typeof row.id==="string"&&typeof row.key==="string"&&typeof row.title==="string"&&
    Number.isSafeInteger(row.time)&&Number.isSafeInteger(row.size)&&typeof row.hash==="string"&&
    row.data instanceof Blob;
}
async function digest(data:Blob){
  if(!data.size||data.size>MAX_PROJECT_ARCHIVE_BYTES)throw invalid();
  if(!globalThis.crypto?.subtle)throw new Error("当前环境无法校验画板历史版本。");
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256",await data.arrayBuffer())));
}
const matches=async(row:Row)=>row.size===row.data.size&&await digest(row.data)===row.hash;
// At most two 5 MiB blobs in flight. Large media and all first-time
// decodes stay serial, including small ZIPs with large compressed boards.
const prefetchLimit=5*1024*1024;

function open(factory:IDBFactory,name:string){
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const request=factory.open(name,1);
    let blocked=false;
    request.onupgradeneeded=()=>{
      const versions=request.result.createObjectStore("versions",{keyPath:"id"});
      versions.createIndex("key","key");
    };
    request.onblocked=()=>{blocked=true;reject(new Error("画板历史记录被占用。"));};
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>{
      const db=request.result;
      if(blocked){db.close();return;}
      db.onversionchange=()=>db.close();
      resolve(db);
    };
  });
}

function run<T>(db:IDBDatabase,mode:IDBTransactionMode,action:(store:IDBObjectStore,abort:(error:unknown)=>void)=>()=>T){
  return new Promise<T>((resolve,reject)=>{
    const tx=db.transaction("versions",mode,{durability:"strict"});
    tx.onabort=()=>reject(tx.error??invalid());
    try{
      const result=action(tx.objectStore("versions"),error=>{tx.abort();reject(error);});
      tx.oncomplete=()=>{try{resolve(result());}catch(error){reject(error);}};
    }catch(error){tx.abort();reject(error);}
  });
}

const get=(db:IDBDatabase,id:string)=>run<Row|undefined>(db,"readonly",store=>{
  const request=store.get(id);
  return ()=>request.result;
});
const newest=(a:Row,b:Row)=>b.time-a.time||b.id.localeCompare(a.id);
const entries=(db:IDBDatabase,key?:string)=>run<Row[]>(db,"readonly",store=>{
  // IDB returns Blob handles. Listing versions never buffers each attachment.
  const rows=key===undefined?store.getAll():store.index("key").getAll(key);
  return ()=>rows.result.filter(valid).sort(newest);
});

/** Vault hosts can run the same full validation in their existing codec
 * worker without bundling the project codec inside the host a second time. */
export function boardVersionStore(factory:IDBFactory,{enabled,scope,decode}:StoreOptions){
  const name=scope?dbName+":"+scope:dbName;
  const checked=new Set<string>();

  // During rotation, bytes already decoded by this instance need only be
  // re-hashed. A new session or a changed blob always gets a fresh decode.
  async function verified(row:Row|undefined,manual=false,rotating=false):Promise<Blob>{
    if(!valid(row))throw invalid();
    const same=await matches(row);
    if(!same&&!manual)throw invalid();
    if(!row.data.size||row.data.size>MAX_PROJECT_ARCHIVE_BYTES)throw invalid();
    if(rotating&&same&&checked.has(row.hash))return row.data;
    const intact=await decode(row.data);
    if((intact&&!same)||(!intact&&!manual))throw invalid();
    if(intact){
      if(checked.size>=128)checked.clear();
      checked.add(row.hash);
    }
    return row.data;
  }

  // Rows are immutable with random IDs. Other windows can only insert new
  // rows or retire old ones. Never issue a range delete based on a stale list.
  async function rotate(db:IDBDatabase,rows:Row[],confirmed:Row){
    const seen=new Set<string>(),retire:string[]=[];
    if(rows.length<=limit&&new Set(rows.map(row=>row.hash)).size===rows.length)return;
    let pending:Promise<boolean>|undefined;
    const cached=(row:Row)=>row.data.size<=prefetchLimit&&checked.has(row.hash);
    for(const [i,row] of rows.entries()){
      // Only this exact object from this transaction was just verified.
      // Even a second row with the same hash needs its own byte check.
      const current=pending??(row===confirmed?true:verified(row,false,true).then(()=>true,()=>false));
      const next=rows[i+1];
      pending=next&&next!==confirmed&&cached(row)&&cached(next)?matches(next).catch(()=>false):undefined;
      if(!await current)continue;
      if(seen.has(row.hash)||seen.size>=limit)retire.push(row.id);
      else seen.add(row.hash);
    }
    if(retire.length&&enabled())await run(db,"readwrite",store=>{
      for(const id of retire)store.delete(id);
      return ()=>undefined;
    });
  }

  async function append(db:IDBDatabase,source:VersionSource,data:Blob){
    if(!source.key)throw invalid();
    const hash=await digest(data);
    if(!await decode(data))throw invalid();
    // Compare the latest entry and assign a monotonic time under one lock.
    // We cannot hash a candidate inside a live IDB transaction. If a
    // metadata match turns out to have damaged bytes, insert a fresh row.
    const insert=(force:boolean)=>run(db,"readwrite",(store,abort)=>{
      let added:Row|undefined,duplicate:Row[]|undefined;
      const records=store.index("key").getAll(source.key);
      records.onsuccess=()=>{
        try{
          if(!enabled())return;
          const rows=records.result.filter(valid).sort(newest),last=rows[0];
          if(!force&&last?.hash===hash&&last.title===source.title){duplicate=rows;return;}
          const id=hex(crypto.getRandomValues(new Uint8Array(16)));
          const time=Math.max(Date.now(),(last?.time??0)+1);
          added={id,key:source.key,title:source.title,time,size:data.size,hash,data};
          store.add(added);
        }catch(error){abort(error);}
      };
      return ()=>({added,duplicate});
    });
    if(!enabled())return false;
    let {added,duplicate}=await insert(false);
    if(duplicate){
      const latest=duplicate[0];
      const match=await verified(latest).catch(()=>undefined);
      if(match){await rotate(db,duplicate,latest);return true;}
      if(!enabled())return false;
      ({added}=await insert(true));
    }
    if(!added)return false;
    // A separate, post-commit transaction reads back the saved Blob and
    // the candidates for rotation from the same durable snapshot.
    const rows=await entries(db,source.key);
    const saved=rows.find(row=>row.id===added.id);
    if(!saved||saved.hash!==hash||saved.key!==source.key||saved.title!==source.title||
        saved.time!==added.time||saved.size!==data.size)throw invalid();
    await verified(saved);
    await rotate(db,rows,saved);
    return true;
  }

  async function use<T>(action:(db:IDBDatabase)=>Promise<T>){
    const db=await open(factory,name);
    try{return await action(db);}finally{db.close();}
  }
  function enqueue(source:VersionSource,capture:()=>Promise<Blob>){
    const next=(queues.get(factory)??Promise.resolve()).then(async()=>{
      if(!enabled())return false;
      const data=await capture();
      return enabled()&&await use(db=>append(db,source,data));
    });
    const tail=next.then(()=>{},()=>{});
    queues.set(factory,tail);
    void tail.then(()=>{if(queues.get(factory)===tail)queues.delete(factory);});
    return next;
  }
  return {
    async save(source:VersionSource,input:Blob|(()=>Promise<Blob>)){
      return enabled()&&await enqueue({...source},typeof input==="function"?input:()=>Promise.resolve(input));
    },
    async list(key?:string){
      await queues.get(factory);
      return use(async db=>(await entries(db,key)).map(metadata));
    },
    async read(id:string,manual=false){
      return use(async db=>verified(await get(db,id),manual));
    },
  };
}

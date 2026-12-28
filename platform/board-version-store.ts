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
    const matches=row.data.size===row.size&&await digest(row.data)===row.hash;
    if(!matches&&!manual)throw invalid();
    if(!row.data.size||row.data.size>MAX_PROJECT_ARCHIVE_BYTES)throw invalid();
    if(rotating&&matches&&checked.has(row.hash))return row.data;
    const intact=await decode(row.data);
    if((intact&&!matches)||(!intact&&!manual))throw invalid();
    if(intact){
      if(checked.size>=128)checked.clear();
      checked.add(row.hash);
    }
    return row.data;
  }

  // Rows are immutable with random IDs. Other windows can only insert new
  // rows or retire old ones. Never issue a range delete based on a stale list.
  async function rotate(db:IDBDatabase,key:string){
    const rows=await entries(db,key);
    const seen=new Set<string>(),retire:string[]=[];
    if(rows.length<=limit&&new Set(rows.map(row=>row.hash)).size===rows.length)return;
    for(const row of rows){
      try{await verified(row,false,true);}catch{continue;}
      if(seen.has(row.hash)||seen.size>=limit)retire.push(row.id);
      else seen.add(row.hash);
    }
    if(retire.length)await run(db,"readwrite",store=>{
      for(const id of retire)store.delete(id);
      return ()=>undefined;
    });
  }

  async function append(db:IDBDatabase,source:VersionSource,data:Blob){
    if(!source.key)throw invalid();
    const hash=await digest(data);
    if(!await decode(data))throw invalid();
    const [latest]=await entries(db,source.key);
    if(latest?.hash===hash&&latest.title===source.title){
      const match=await verified(latest).catch(()=>undefined);
      if(match){await rotate(db,source.key);return true;}
    }
    if(!enabled())return false;
    const id=hex(crypto.getRandomValues(new Uint8Array(16)));
    const row:Row={id,key:source.key,title:source.title,time:Date.now(),size:data.size,hash,data};
    await run(db,"readwrite",(store,abort)=>{
      // Assign a monotonic time under the write lock, even across tabs and
      // repeated saves in the same millisecond.
      const records=store.index("key").getAll(source.key);
      records.onsuccess=()=>{
        try{
          const [last]=records.result.filter(valid).sort(newest);
          store.add({...row,time:Math.max(row.time,(last?.time??0)+1)});
        }catch(error){abort(error);}
      };
      return ()=>undefined;
    });
    // Read a new transaction after durability, before retiring any prior bytes.
    const saved=await get(db,id);
    if(saved?.hash!==hash||saved.key!==source.key||saved.size!==data.size)throw invalid();
    await verified(saved);
    await rotate(db,source.key);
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

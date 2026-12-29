import {BlobReader,Reader,Uint8ArrayReader,ZipReader,ZipWriter} from "@zip.js/zip.js/lib/zip-core-custom.js";
import type {FileEntry} from "@zip.js/zip.js";
import {isValidatedHistoryDocument,readHistoryInput} from "../core/history.ts";
import {rescueDocument,type RescueIssue} from "../core/document-rescue.ts";
import {parseDamagedJson,rescueJsonProject} from "./json-rescue.ts";
import {assertDocument,isRecord,readTransientDocument} from "../core/document.ts";
import type {BoardDocument,Id,ValidatedDocument} from "../core/document.ts";
import {assertAsset,assetByteLimit,equalBytes,MAX_BOARD_ASSET_BYTES} from "../features/image-assets.ts";
import type {AssetPayload,AssetVault} from "../features/image-assets.ts";
import {decodeBase64,decodeProject,encodeBase64,MAX_PROJECT_CHARS,readProjectNames} from "./project.ts";
import type {ProjectNames,ProjectPackage} from "./project.ts";
import {isEncryptedProject,MAX_MANIFEST_BYTES,MAX_PROJECT_ARCHIVE_BYTES} from "./project-format.ts";

const ARCHIVE_FORMAT="mg-canvas.archive";
const MANIFEST="board.json";
const STANDARD_HISTORY_BUDGET=72*1024*1024;
const HISTORY=["history/0.json","history/1.json","history/2.json"];
const olderAsset=/^history\/assets\/(0|[1-9][0-9]{0,4})\.bin$/;
const currentAsset=/^assets\/[A-Za-z0-9](?:[A-Za-z0-9_.-]|%3A){0,127}\.bin$/;
const ZIP_WIRE="MG-CANVAS-ZIP/1\n";
const MAX_ARCHIVE_ENTRIES=16_384;
const MAX_BUFFERED_ARCHIVE_BYTES=16*1024*1024;
export const PROJECT_TRANSFER_CHUNK=4*1024*1024;
export {MAX_PROJECT_ARCHIVE_BYTES};
export type ProjectInput=string|Blob|Uint8Array;
export type ValidatedProjectPackage=ProjectPackage&{document:ValidatedDocument};
export type ProjectVersion=ProjectNames&{index:number;savedAt?:number;objectCount:number;recovered?:boolean;unavailable?:boolean;historyWarning?:string};
export type ProjectArchiveBlob=Blob&{historyWarning?:string};
export type ProjectPreview=(doc:ValidatedDocument,view?:ProjectNames["view"])=>void;
const entryName=(id:Id)=>"assets/"+encodeURIComponent(id)+".bin";
export const isProjectArchive=(bytes:Uint8Array)=>bytes[0]===80&&bytes[1]===75&&bytes[2]===3&&bytes[3]===4;
export const isProjectArchiveWire=(text:string)=>text.startsWith(ZIP_WIRE);
const invalid=()=>new Error("ZIP 工程清单或资源不完整。");
class ArchiveCapacityError extends Error{}
const tooLarge=()=>new ArchiveCapacityError("ZIP 工程文件超过 288 MiB。");
const date=new Date(1980,0,1);

// The archive codec runs locally inside the project worker (or CLI).
// Its streams can read from the input snapshot without copying each chunk.
class ProjectBytesReader extends Uint8ArrayReader {
  private readonly bytes:Uint8Array;
  constructor(bytes:Uint8Array){super(bytes);this.bytes=bytes;}
  override readUint8Array(offset:number,length:number){
    return this.bytes.subarray(offset,offset+length);
  }
}

export function writeProjectManifest(doc:BoardDocument,names?:ProjectNames,signal?:AbortSignal):Promise<Blob>{
  return writeArchive(doc,undefined,names,signal);
}

export function writeProjectArchive(doc:BoardDocument,assets:ReadonlyMap<Id,Uint8Array>,names?:ProjectNames,signal?:AbortSignal,
    previous?:ProjectInput,savedAt?:number):Promise<ProjectArchiveBlob>{
  return writeArchive(doc,assets,names,signal,previous,savedAt);
}

type Snapshot={doc:BoardDocument;names:ProjectNames;assets:ReadonlyMap<Id,Uint8Array>;savedAt?:number};
type PlannedManifest={name:string;text:string;assets?:ReadonlyMap<Id,Uint8Array>};
const timestamp=(value:unknown)=>typeof value==="number"&&Number.isSafeInteger(value)&&value>0&&value<=8640000000000000?value:undefined;
const warnings=[
  undefined,"部分历史版本损坏，已保留可读取的版本。","工程容量不足，已减少内嵌的历史版本。",
  "部分历史版本损坏或超出容量，已保留可读取且能装入工程的版本。",
];
function sameData(a:unknown,b:unknown):boolean{
  if(a===b)return true;
  if(Array.isArray(a))return Array.isArray(b)&&a.length===b.length&&a.every((item,i)=>sameData(item,b[i]));
  if(!isRecord(a)||!isRecord(b))return false;
  const keys=Object.keys(a).filter(k=>a[k]!==undefined);
  return keys.length===Object.keys(b).filter(k=>b[k]!==undefined).length&&keys.every(k=>Object.hasOwn(b,k)&&sameData(a[k],b[k]));
}
function sameSnapshot(a:Snapshot,b:Snapshot){
  if(a.assets.size!==b.assets.size||!sameData(a.names,b.names)||!sameData(a.doc,b.doc))return false;
  for(const [id,bytes] of b.assets)if(!equalBytes(a.assets.get(id),bytes))return false;
  return true;
}
// A quick bucket key narrows the search. Only byte-for-byte matches share a ZIP entry.
function bucket(bytes:Uint8Array){
  let key=bytes.length;
  for(let i=0;i<bytes.length;i++)key=Math.imul(key^bytes[i],16777619);
  return key;
}
function manifestText(snapshot:Snapshot,extra?:Record<string,unknown>){
  return JSON.stringify({format:ARCHIVE_FORMAT,version:1,...snapshot.names,savedAt:snapshot.savedAt,
    document:snapshot.doc,...extra});
}

async function writeArchive(doc:BoardDocument,assets:ReadonlyMap<Id,Uint8Array>|undefined,names?:ProjectNames,signal?:AbortSignal,
    previous?:ProjectInput,savedAt?:number):Promise<ProjectArchiveBlob>{
  signal?.throwIfAborted();
  // A worker transfer or fast history path may not have checked the final tree.
  assertDocument(doc);
  const current:Snapshot={doc,names:readProjectNames(names),assets:assets??new Map(),savedAt:timestamp(savedAt)};
  if(!assets)return packArchive([], [{name:MANIFEST,text:manifestText(current)}],signal);
  const ids=Object.keys(doc.assets);
  if(ids.length!==assets.size)throw invalid();
  const originals:[string,Uint8Array][]=[];
  let total=0;
  for(const id of ids){
    const bytes=assets.get(id),meta=doc.assets[id];
    if(!bytes||bytes.length>assetByteLimit(meta)||(total+=bytes.length)>MAX_BOARD_ASSET_BYTES)throw invalid();
    assertAsset(meta,bytes);
    originals.push([entryName(id),bytes]);
  }
  const older:Snapshot[]=[];
  let warning=0;
  if(previous!==undefined){
    try{
      await visitVersions(previous,signal,(index,candidate,recovered)=>{
        if(!candidate){warning|=1;return;}
        if(recovered)warning|=1;
        const {project}=candidate;
        if(project.document.id!==doc.id)return false;
        const saved={doc:project.document,names:readProjectNames(project),savedAt:candidate.savedAt,
          assets:new Map(project.assets.map(item=>[item.meta.id,item.bytes]))};
        if(sameSnapshot(older.at(-1)??current,saved)){
          if(index===0){current.savedAt=saved.savedAt;current.doc=saved.doc;}
        }else older.push(saved);
        return older.length<2;
      });
    }catch(error){
      signal?.throwIfAborted();
      if(error instanceof EncryptedArchiveError)throw error;
      warning|=1;
    }
  }
  for(;;){
    signal?.throwIfAborted();
    const files=originals.slice(),manifests:PlannedManifest[]=[];
    // Most edits leave every resource in place. Compare a matching ID
    // directly, building the cross-ID index only on a miss. Older generations
    // can point at the same already checked entry of the previous archive.
    const matched=new Map<Uint8Array,string>();
    let paths:Map<number,[string,Uint8Array][]>|undefined;
    const remember=(pair:[string,Uint8Array])=>{
      if(!paths)return;
      const key=bucket(pair[1]),group=paths.get(key);
      if(group)group.push(pair);else paths.set(key,[pair]);
    };
    const sharedPath=(id:string,bytes:Uint8Array)=>{
      if(equalBytes(current.assets.get(id),bytes))return entryName(id);
      if(!paths){
        paths=new Map();
        for(const pair of files)remember(pair);
      }
      return paths.get(bucket(bytes))?.find(([,other])=>equalBytes(other,bytes))?.[0];
    };
    for(const [i,snapshot] of older.entries()){
      const assetEntries:Record<string,string>=Object.create(null);
      for(const [id,bytes] of snapshot.assets){
        let path=matched.get(bytes)??sharedPath(id,bytes);
        if(!path){
          path="history/assets/"+(files.length-originals.length)+".bin";
          const pair:[string,Uint8Array]=[path,bytes];
          files.push(pair);remember(pair);
        }
        matched.set(bytes,path);
        if(path!==entryName(id))assetEntries[id]=path;
      }
      manifests.push({name:HISTORY[i+1],text:manifestText(snapshot,{assetEntries}),assets:snapshot.assets});
    }
    const text=manifestText(current,{historyCount:older.length+1,historyAssets:files.length-originals.length,
      ...(warning?{historyWarning:warning}:{})});
    manifests.push({name:HISTORY[0],text,assets},{name:MANIFEST,text,assets});
    try{
      // Preserve the usual history budget until this board opts into larger files.
      const budget=older.length&&!current.names.largeAssets?STANDARD_HISTORY_BUDGET:MAX_PROJECT_ARCHIVE_BYTES;
      const blob=await packArchive(files,manifests,signal,budget);
      if(warning)blob.historyWarning=warnings[warning];
      return blob;
    }catch(error){
      signal?.throwIfAborted();
      if(!(error instanceof ArchiveCapacityError)||!older.length)throw error;
      older.pop();warning|=2;
    }
  }
}

async function packArchive(files:[string,Uint8Array][],manifests:PlannedManifest[],signal?:AbortSignal,budget=MAX_PROJECT_ARCHIVE_BYTES):Promise<ProjectArchiveBlob>{
  if(files.length+manifests.length>MAX_ARCHIVE_ENTRIES||files.reduce((n,[,bytes])=>n+bytes.length,0)>budget)
    throw tooLarge();
  // Assemble the final Blob directly from ZIP chunks instead of flattening the stream first.
  const chunks:Uint8Array<ArrayBuffer>[]=[];
  let size=0;
  const zip=new ZipWriter(new WritableStream<Uint8Array<ArrayBuffer>>({write(chunk){
    size+=chunk.byteLength;
    if(size<=budget)chunks.push(chunk);
  }}),{useWebWorkers:false});
  const options={lastModDate:date,extendedTimestamp:false,signal};
  // Stored assets keep their bytes and CRC stable across text edits. The manifest is compressed separately.
  for(const [name,bytes] of files){
    await zip.add(name,new ProjectBytesReader(bytes),{...options,level:0});
  }
  let mirror:{data:Blob;crc32:number;uncompressedSize:number}|undefined;
  for(const {name,text} of manifests){
    if(name===MANIFEST&&mirror){
      // Write an independent local header, stream and central directory
      // record. Both copies are inflated and checked from the finished ZIP.
      const {data,crc32,uncompressedSize}=mirror;
      await zip.add(name,new BlobReader(data),{...options,passThrough:true,compressionMethod:8,crc32,uncompressedSize});
      continue;
    }
    const blob=new Blob([text]);
    if(blob.size>MAX_MANIFEST_BYTES)throw new ArchiveCapacityError("项目内容过大。");
    if(name===HISTORY[0]&&blob.size>=64*1024){
      // With no trailing data descriptor, the final compressedSize bytes
      // of this entry are exactly the raw deflate stream.
      const start=chunks.length;
      const entry=await zip.add(name,new BlobReader(blob),{...options,level:6,dataDescriptor:false});
      if(size>budget)throw tooLarge();
      if(entry.compressionMethod===8&&entry.crc32!==undefined&&entry.compressedSize>0){
        const data=new Blob(chunks.slice(start)).slice(-entry.compressedSize);
        mirror={data,crc32:entry.crc32,uncompressedSize:blob.size};
      }
    }else await zip.add(name,new BlobReader(blob),{...options,level:6});
  }
  await zip.close();
  signal?.throwIfAborted();
  if(size>budget)throw tooLarge();
  const output=new Blob(chunks,{type:"application/zip"});
  // Do not give storage a successful receipt until the finalized container
  // passes the reader, including CRCs and the decoded manifest and originals.
  await withParts(output,true,signal,async parts=>{
    if(parts.size!==files.length+manifests.length)throw invalid();
    const verified=new Map<string,Uint8Array>();
    for(const manifest of manifests){
      if(manifest.name===HISTORY[0]){
        // Verify this physically independent stream, including its own CRC.
        // The main entry below must match exactly the same text and pass the
        // complete decoder and resource checks before the ZIP can be used.
        const main=manifests.at(-1);
        if(main?.name!==MANIFEST||main.text!==manifest.text||main.assets!==manifest.assets||
            await manifestContents(parts,manifest.name,signal)!==manifest.text)throw invalid();
      }else await readCandidate(parts,manifest.name,{signal,internal:true,verify:manifest,cache:verified});
    }
    if(verified.size!==files.length)throw invalid();
  });
  signal?.throwIfAborted();
  return output;
}

export function encodeProjectArchive(doc:BoardDocument,vault:AssetVault,names?:ProjectNames,previous?:ProjectInput,savedAt?:number){
  if(!isValidatedHistoryDocument(doc))assertDocument(doc);
  return writeProjectArchive(doc,vault.capture(doc),names,undefined,previous,savedAt);
}

async function entryBytes(entry:FileEntry,limit:number,signal?:AbortSignal,originalChecked=false){
  if(!Number.isSafeInteger(entry.uncompressedSize)||entry.uncompressedSize<0||entry.uncompressedSize>limit)throw invalid();
  const bytes=new Uint8Array(entry.uncompressedSize);
  let offset=0;
  await entry.getData(new WritableStream<Uint8Array>({write(chunk){
    if(offset+chunk.length>bytes.length)throw invalid();
    bytes.set(chunk,offset);offset+=chunk.length;
  }}),{checkSignature:!originalChecked||entry.compressionMethod!==0,signal});
  if(offset!==bytes.length)throw invalid();
  return bytes;
}

// A native ZIP ends with board.json, the directory and the optional thumbnail.
// Keep original offsets so the same ZIP reader verifies every entry exactly once.
class StartupReader extends Reader<Uint8Array>{
  private tail:Uint8Array;
  private prefixSize:number;
  private load:(offset:number)=>Promise<Blob|ArrayBuffer>;
  private whole?:Uint8Array;
  private chunk?:{offset:number;bytes:Promise<Uint8Array>};
  constructor(tail:Uint8Array,prefixSize:number,load:(offset:number)=>Promise<Blob|ArrayBuffer>){
    super(tail);
    this.tail=tail;this.prefixSize=prefixSize;this.size=prefixSize+tail.length;this.load=load;
  }
  private async readChunk(offset:number){
    // WebView2 can transfer the entire prefix in one message. Chunked hosts
    // yield only the requested Blob and retain the bounded read-ahead path.
    if(!this.whole){
      const data=await this.load(offset);
      if(data instanceof Blob){
        if(data.size!==Math.min(PROJECT_TRANSFER_CHUNK,this.prefixSize-offset))throw invalid();
        return new Uint8Array(await data.arrayBuffer());
      }
      if(data.byteLength!==this.prefixSize)throw invalid();
      this.whole=new Uint8Array(data);
    }
    return this.whole.subarray(offset,offset+PROJECT_TRANSFER_CHUNK);
  }
  override async readUint8Array(offset:number,length:number){
    const end=Math.min(offset+length,this.size),cut=this.prefixSize;
    if(offset>=cut)return this.tail.subarray(offset-cut,end-cut);
    let result:Uint8Array|undefined;
    // zip.js may request a local header or a stream block straddling either boundary.
    for(let start=offset;start<end&&start<cut;){
      const base=start-start%PROJECT_TRANSFER_CHUNK;
      if(this.chunk?.offset!==base)this.chunk={offset:base,bytes:this.readChunk(base)};
      const bytes=await this.chunk.bytes,part=bytes.subarray(start-base,end-base);
      if(start===offset&&part.length===end-offset)return part;
      result??=new Uint8Array(end-offset);
      result.set(part,start-offset);start+=part.length;
    }
    if(end>cut)result!.set(this.tail.subarray(0,end-cut),cut-offset);
    return result??new Uint8Array();
  }
}

/** Preview only. Never publish a project or save from it until the returned promise succeeds. */
export async function readStartupArchive(tail:Blob,prefixSize:number,load:(offset:number)=>Promise<Blob|ArrayBuffer>,
    preview:ProjectPreview,signal?:AbortSignal,originalsChecked=false,rescue=false):Promise<ValidatedProjectPackage>{
  if(!Number.isSafeInteger(prefixSize)||prefixSize<=0||prefixSize+tail.size>MAX_PROJECT_ARCHIVE_BYTES)throw invalid();
  signal?.throwIfAborted();
  const reader=new StartupReader(new Uint8Array(await tail.arrayBuffer()),prefixSize,load);
  return readArchive(reader,true,signal,preview,originalsChecked,undefined,rescue);
}

type Parts=Map<string,FileEntry>;
type Candidate<T extends ProjectPackage=ProjectPackage>={project:T;savedAt?:number;count:number};
async function withParts<T>(input:Blob|Uint8Array|StartupReader,loadResources:boolean,signal:AbortSignal|undefined,
    visit:(parts:Parts)=>Promise<T>):Promise<T>{
  signal?.throwIfAborted();
  if((input instanceof Uint8Array?input.byteLength:input.size)>MAX_PROJECT_ARCHIVE_BYTES)throw tooLarge();
  if(input instanceof Blob&&loadResources&&input.size<=MAX_BUFFERED_ARCHIVE_BYTES){
    input=new Uint8Array(await input.arrayBuffer());
    signal?.throwIfAborted();
  }
  const reader=input instanceof Blob?new BlobReader(input):input instanceof Uint8Array?new ProjectBytesReader(input):input;
  const zip=new ZipReader(reader,{useWebWorkers:false});
  try{
    const parts:Parts=new Map();
    for await(const entry of zip.getEntriesGenerator()){
      signal?.throwIfAborted();
      const name=entry.filename;
      if(entry.directory||entry.encrypted||parts.size>=MAX_ARCHIVE_ENTRIES||parts.has(name)||
        name!==MANIFEST&&!HISTORY.includes(name)&&!currentAsset.test(name)&&!olderAsset.test(name))throw invalid();
      parts.set(name,entry);
    }
    return await visit(parts);
  }finally{await zip.close();}
}

// Every candidate stands on its own. No names, asset ids or metadata from an
// unreadable generation are mixed into the one returned to the editor.
type ReadOptions={loadResources?:boolean;signal?:AbortSignal;originalsChecked?:boolean};
type OpenOptions=ReadOptions&{internal?:false;preview?:ProjectPreview;verify?:never;cache?:never};
type CheckOptions=ReadOptions&{internal:true;preview?:never;verify?:PlannedManifest;cache:Map<string,Uint8Array>};
async function manifestContents(parts:Parts,name:string,signal?:AbortSignal){
  const board=parts.get(name);
  if(!board)throw invalid();
  return new TextDecoder("utf-8",{fatal:true}).decode(await entryBytes(board,MAX_MANIFEST_BYTES,signal));
}
function manifestEntries(parts:Parts,current:boolean,document:BoardDocument,data:Record<string,unknown>){
  const metas=Object.values(document.assets);
  const paths=data.assetEntries;
  if(current){
    if(paths!==undefined)throw invalid();
    if(data.historyCount===undefined){
      if(parts.size!==metas.length+1)throw invalid();
    }else{
      if(![1,2,3].includes(Number(data.historyCount))||typeof data.historyCount!=="number"||
        typeof data.historyAssets!=="number"||!Number.isSafeInteger(data.historyAssets)||
        data.historyAssets<0||data.historyAssets>MAX_ARCHIVE_ENTRIES)throw invalid();
      let count=0;
      for(const key of parts.keys()){
        if(currentAsset.test(key))count++;
        const asset=olderAsset.exec(key);
        if(asset&&Number(asset[1])>=data.historyAssets||HISTORY.indexOf(key)>=data.historyCount)throw invalid();
      }
      if(count!==metas.length)throw invalid();
    }
  }else if(!isRecord(paths)||Object.entries(paths).some(([id,path])=>!Object.hasOwn(document.assets,id)||
      typeof path!=="string"||!currentAsset.test(path)&&!olderAsset.test(path)))throw invalid();
  let total=0;
  return metas.map(meta=>{
    const path=isRecord(paths)&&Object.hasOwn(paths,meta.id)?paths[meta.id]:entryName(meta.id);
    const part=typeof path==="string"?parts.get(path):undefined;
    if(!part)throw invalid();
    const size=part.uncompressedSize;
    if(!Number.isSafeInteger(size)||size<0||size>assetByteLimit(meta)||(total+=size)>MAX_BOARD_ASSET_BYTES)throw invalid();
    return {meta,part};
  });
}

function readCandidate(parts:Parts,name:string,options:OpenOptions):Promise<Candidate<ValidatedProjectPackage>>;
function readCandidate(parts:Parts,name:string,options:CheckOptions):Promise<Candidate>;
async function readCandidate(parts:Parts,name:string,options:OpenOptions|CheckOptions):Promise<Candidate>{
  const {loadResources=true,signal,preview,originalsChecked=false,verify,cache}=options;
  const text=await manifestContents(parts,name,signal);
  if(verify&&verify.text!==text)throw invalid();
  const data:unknown=JSON.parse(text);
  if(!isRecord(data)||data.format!==ARCHIVE_FORMAT||data.version!==1)throw new Error("不支持此 ZIP 工程版本。");
  const snapshot=options.internal?undefined:readHistoryInput(data.document);
  const document=snapshot??readTransientDocument(data.document),names=readProjectNames(data);
  if(verify&&!verify.assets){
    if(parts.size!==1)throw invalid();
    return {project:{document,assets:[],...names},count:1};
  }
  const current=name===MANIFEST||name===HISTORY[0];
  const entries=manifestEntries(parts,current,document,data);
  if(snapshot)preview?.(snapshot,names.view);
  const assets:AssetPayload[]=[];
  if(loadResources)for(const {meta,part} of entries){
    const bytes=cache?.get(part.filename)??await entryBytes(part,assetByteLimit(meta),signal,originalsChecked&&current);
    assertAsset(meta,bytes);
    if(verify){
      const original=verify.assets!.get(meta.id);
      if(!original||!equalBytes(original,bytes))throw invalid();
      // The verified source can stand in for its own ZIP entry on subsequent
      // manifests. Do not retain another copy of every large attachment.
      cache?.set(part.filename,original);
    }else{
      cache?.set(part.filename,bytes);
      assets.push({meta,bytes});
    }
  }
  const historyWarning=typeof data.historyWarning==="number"?warnings[data.historyWarning]:undefined;
  return {project:{document,assets,...names,...(historyWarning?{historyWarning}:{})},
    savedAt:timestamp(data.savedAt),count:current?Number(data.historyCount??1):1};
}

async function recoverEntries(parts:Parts,paths:unknown,document:BoardDocument,issues:RescueIssue[],signal?:AbortSignal){
  const missing=new Set<Id>(),available=new Map<Id,Uint8Array>();
  let total=0;
  const metas=Object.values(document.assets);
  if(metas.length>=MAX_ARCHIVE_ENTRIES)return;
  for(const meta of metas){
    signal?.throwIfAborted();
    const path=isRecord(paths)&&Object.hasOwn(paths,meta.id)?paths[meta.id]:entryName(meta.id);
    if(typeof path!=="string"||!currentAsset.test(path)&&!olderAsset.test(path))return;
    const part=parts.get(path);
    try{
      if(!part)throw new Error("工程内缺少资源文件。");
      const size=part.uncompressedSize;
      if(!Number.isSafeInteger(size)||size<0||size>assetByteLimit(meta)||(total+=size)>MAX_BOARD_ASSET_BYTES)
        throw new Error("资源大小超出限制。");
      const bytes=await entryBytes(part,assetByteLimit(meta),signal);
      assertAsset(meta,bytes);
      available.set(meta.id,bytes);
    }catch(error){
      signal?.throwIfAborted();
      missing.add(meta.id);
      issues.push({path,reason:error instanceof Error?error.message:"资源校验失败。"});
    }
  }
  return {missing,available};
}

// Only the interactive open path may reconstruct a copy. Never use this for
// verification, a write receipt, automatic refresh or a background backup.
async function rescueManifest(parts:Parts,name:string,signal?:AbortSignal):Promise<ValidatedProjectPackage|undefined>{
  const entry=parts.get(name);
  if(!entry)return;
  const text=new TextDecoder("utf-8",{fatal:true}).decode(await entryBytes(entry,MAX_MANIFEST_BYTES,signal));
  const parsed=parseDamagedJson(text),data=parsed?.value;
  if(!parsed||!isRecord(data)||data.format!==ARCHIVE_FORMAT||data.version!==1)return;
  const index=HISTORY.indexOf(name),paths=data.assetEntries;
  if(index>0?!isRecord(paths):paths!==undefined)return;
  let saved=rescueDocument(data.document);
  if(!saved)return;
  const issues:RescueIssue[]=[...parsed.issues];
  if(index>0)issues.push({path:name,reason:"没有完整可用的版本，已从较早版本恢复可读取的内容。"});
  const recovered=await recoverEntries(parts,paths,saved.document,issues,signal);
  if(!recovered)return;
  const {missing,available}=recovered;
  if(missing.size)saved=rescueDocument(data.document,missing);
  if(!saved)return;
  const document=readHistoryInput(saved.document),assets:AssetPayload[]=[];
  for(const meta of Object.values(document.assets)){
    const bytes=available.get(meta.id);
    if(!bytes)return;
    assertAsset(meta,bytes);
    assets.push({meta,bytes});
  }
  issues.push(...saved.issues);
  if(!issues.length)issues.push({path:name,reason:"工程清单和文件目录不一致，已重新核对正文和引用的资源。"});
  return {document,assets,...readProjectNames(data),rescueIssues:issues,...(index>0?{recoveredVersion:index}:{})};
}

async function readArchive(input:Blob|Uint8Array|StartupReader,loadResources:boolean,signal?:AbortSignal,
    preview?:ProjectPreview,originalsChecked=false,requested?:number,rescue=false):Promise<ValidatedProjectPackage>{
  return withParts(input,loadResources,signal,async parts=>{
    const order=requested===undefined?[MANIFEST,...HISTORY]:requested===0?[MANIFEST,HISTORY[0]]:[HISTORY[requested]];
    // Avoid briefly previewing a different generation during startup.
    const defer=parts.has(HISTORY[1])||parts.has(HISTORY[2]);
    let firstError:unknown,published=false,previewFailed=false;
    const present:ProjectPreview|undefined=preview&&((doc,view)=>{
      published=true;
      try{preview(doc,view);}
      catch(error){previewFailed=true;throw error;}
      signal?.throwIfAborted();
    });
    const repair=async(names:string[])=>{
      for(const path of names){
        let copy:ValidatedProjectPackage|undefined;
        try{copy=await rescueManifest(parts,path,signal);}catch{signal?.throwIfAborted();}
        if(copy){signal?.throwIfAborted();present?.(copy.document,copy.view);return copy;}
      }
    };
    for(const name of order){
      if(rescue&&name===HISTORY[1]){
        // A complete current mirror wins. Try to recover the latest edits
        // before falling back to a different generation.
        const latest=await repair([MANIFEST,HISTORY[0]]);
        if(latest)return latest;
      }
      if(!parts.has(name))continue;
      try{
        const {project}=await readCandidate(parts,name,{loadResources,signal,preview:defer?undefined:present,originalsChecked});
        signal?.throwIfAborted();
        if(defer)present?.(project.document,project.view);
        if(name===MANIFEST)return project;
        const reason=firstError instanceof Error?firstError.message.slice(0,320):"缺少主清单。";
        const source=name===HISTORY[0]?"已从当前版本镜像读取。":"已从较早版本读取。";
        return {...project,recoveredVersion:HISTORY.indexOf(name),
          ...(rescue&&{rescueIssues:[{path:MANIFEST,reason:source+reason}]})};
      }catch(error){
        signal?.throwIfAborted();
        if(previewFailed||published&&!rescue)throw error;
        firstError??=error;
      }
    }
    if(rescue){
      const earlier=await repair(HISTORY.slice(1));
      if(earlier)return earlier;
    }
    throw firstError??invalid();
  });
}

class EncryptedArchiveError extends Error{}
async function versionInput(input:ProjectInput,signal?:AbortSignal){
  signal?.throwIfAborted();
  if(typeof input==="string"&&isProjectArchiveWire(input))input=decodeBase64(input.slice(ZIP_WIRE.length),MAX_PROJECT_ARCHIVE_BYTES);
  if(typeof input!=="string"){
    const prefix=input instanceof Blob?new Uint8Array(await input.slice(0,8).arrayBuffer()):input;
    if(isEncryptedProject(prefix))throw new EncryptedArchiveError("请使用支持加密画板的 Windows 工作台打开。");
    if(isProjectArchive(prefix))return {archive:input};
  }
  return {legacy:await readValidatedProjectInput(input,signal)};
}
async function visitVersions(input:ProjectInput,signal:AbortSignal|undefined,
    visit:(index:number,candidate?:Candidate,recovered?:boolean)=>boolean|void){
  const {archive,legacy}=await versionInput(input,signal);
  if(legacy){visit(0,{project:legacy,count:1});return;}
  await withParts(archive!,true,signal,async parts=>{
    const cache=new Map<string,Uint8Array>();
    let count=parts.has(HISTORY[2])?3:parts.has(HISTORY[1])?2:1;
    for(let index=0;index<count;index++){
      let candidate:Candidate|undefined,recovered=false;
      for(const name of index===0?[MANIFEST,HISTORY[0]]:[HISTORY[index]]){
        if(!parts.has(name))continue;
        try{
          candidate=await readCandidate(parts,name,{signal,internal:true,cache});
          recovered=name===HISTORY[0];
          break;
        }catch{signal?.throwIfAborted();}
      }
      if(candidate)count=Math.max(count,candidate.count);
      if(visit(index,candidate,recovered)===false)break;
    }
  });
}

/** A previous version can still contain local paths after the last link was embedded.
 * Check manifests only, without decoding or loading any historical resources. */
export async function archiveHasReferences(input:Blob,signal?:AbortSignal):Promise<boolean>{
  try{
    const {archive,legacy}=await versionInput(input,signal);
    if(legacy)return legacy.document.schemaVersion===16;
    return await withParts(archive!,false,signal,async parts=>{
      for(const name of [MANIFEST,...HISTORY]){
        if(!parts.has(name))continue;
        const data=JSON.parse(await manifestContents(parts,name,signal));
        if(data.document.schemaVersion===16)return true;
      }
      return false;
    });
  }catch{signal?.throwIfAborted();return true;}
}

export async function listProjectVersions(input:ProjectInput,signal?:AbortSignal):Promise<ProjectVersion[]>{
  const versions:ProjectVersion[]=[];
  await visitVersions(input,signal,(index,candidate,recovered)=>{
    if(!candidate){versions.push({index,objectCount:0,unavailable:true});return;}
    const {project,savedAt}=candidate;
    versions.push({index,objectCount:project.document.order.length,...readProjectNames(project),
      ...(savedAt?{savedAt}:{}),...(recovered?{recovered}:{}),...(project.historyWarning?{historyWarning:project.historyWarning}:{})});
  });
  return versions;
}

export async function readProjectVersion(input:ProjectInput,index:number,signal?:AbortSignal):Promise<ValidatedProjectPackage>{
  if(!Number.isInteger(index)||index<0||index>=HISTORY.length)throw new Error("画板版本不存在。");
  const {archive,legacy}=await versionInput(input,signal);
  if(legacy){if(index!==0)throw new Error("画板版本不存在。");return legacy;}
  return readArchive(archive!,true,signal,undefined,false,index);
}

export function readProjectArchive(blob:Blob,signal?:AbortSignal):Promise<ValidatedProjectPackage>{
  return readArchive(blob,true,signal);
}

/** Read native ZIP structure without opening the resource entries. Never use this view to save. */
export async function readProjectStructure(bytes:Uint8Array){
  const project=isProjectArchive(bytes)
    ?await readArchive(bytes,false)
    :await readProjectInput(bytes);
  return {document:project.document,title:project.title,fileName:project.fileName,
    ...(project.recoveredVersion!==undefined&&{recoveredVersion:project.recoveredVersion})};
}

/** The native workbench's existing recovery and command envelope carries a ZIP as a single binary payload. */
export async function projectArchiveWire(blob:Blob){
  return ZIP_WIRE+encodeBase64(new Uint8Array(await blob.arrayBuffer()));
}

export function readProjectInput(input:ProjectInput,signal?:AbortSignal):Promise<ProjectPackage>{
  return readInput(input,decodeProject,signal);
}

export function readValidatedProjectInput(input:ProjectInput,signal?:AbortSignal):Promise<ValidatedProjectPackage>{
  return readInput(input,validatedJson,signal);
}
function validatedJson(text:string):ValidatedProjectPackage{
  const project=decodeProject(text);
  // Compatibility fields are applied after the original legacy document has been read.
  if(project.encoding!=="editable")assertDocument(project.document);
  return project as ValidatedProjectPackage;
}
export function readRecoverableJson(text:string):ValidatedProjectPackage{
  try{return validatedJson(text);}
  catch(error){
    if(text.length>MAX_PROJECT_CHARS)throw error;
    const copy=rescueJsonProject(text);
    if(!copy?.rescueIssues?.length)throw error;
    return {...copy,document:readHistoryInput(copy.document)};
  }
}
export function readRecoverableProjectInput(input:ProjectInput,signal?:AbortSignal):Promise<ValidatedProjectPackage>{
  return readInput(input,readRecoverableJson,signal,true);
}

async function readInput<T extends ProjectPackage>(input:ProjectInput,readLegacy:(text:string)=>T,
    signal?:AbortSignal,rescue=false):Promise<T|ValidatedProjectPackage>{
  signal?.throwIfAborted();
  if(typeof input==="string"){
    if(!isProjectArchiveWire(input))return readLegacy(input.replace(/^\uFEFF/,""));
    const bytes=decodeBase64(input.slice(ZIP_WIRE.length),MAX_PROJECT_ARCHIVE_BYTES);
    if(!isProjectArchive(bytes))throw invalid();
    return readArchive(bytes,true,signal,undefined,false,undefined,rescue);
  }
  const prefix=input instanceof Blob?new Uint8Array(await input.slice(0,8).arrayBuffer()):input;
  if(isEncryptedProject(prefix))throw new Error("请使用支持加密画板的桌面工作台打开。");
  if((input instanceof Blob?input.size:input.byteLength)>MAX_PROJECT_ARCHIVE_BYTES)throw new Error("项目文件过大。");
  if(input instanceof Blob){
    if(isProjectArchive(prefix))return readArchive(input,true,signal,undefined,false,undefined,rescue);
    input=new Uint8Array(await input.arrayBuffer());
    signal?.throwIfAborted();
  }
  if(isProjectArchive(input))return readArchive(Uint8Array.from(input),true,signal,undefined,false,undefined,rescue);
  // A replacement character would turn a torn UTF-8 sequence into a valid,
  // silently changed document which the next autosave could make permanent.
  return readLegacy(new TextDecoder("utf-8",{fatal:true}).decode(input).replace(/^\uFEFF/,""));
}

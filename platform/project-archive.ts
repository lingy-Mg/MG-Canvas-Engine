import {BlobReader,Reader,Uint8ArrayReader,ZipReader,ZipWriter} from "@zip.js/zip.js/lib/zip-core-custom.js";
import type {FileEntry} from "@zip.js/zip.js";
import {isValidatedHistoryDocument,readHistoryInput} from "../core/history.ts";
import {assertDocument,isRecord} from "../core/document.ts";
import type {BoardDocument,Id,ValidatedDocument} from "../core/document.ts";
import {assertAsset,assetByteLimit,MAX_TOTAL_ASSET_BYTES} from "../features/image-assets.ts";
import type {AssetPayload,AssetVault} from "../features/image-assets.ts";
import {decodeBase64,decodeProject,encodeBase64,MAX_PROJECT_CHARS,readProjectNames} from "./project.ts";
import type {ProjectNames,ProjectPackage} from "./project.ts";
import {isEncryptedProject,MAX_PROJECT_ARCHIVE_BYTES} from "./project-format.ts";

const ARCHIVE_FORMAT="mg-canvas.archive";
const MANIFEST="board.json";
const ZIP_WIRE="MG-CANVAS-ZIP/1\n";
const MAX_ARCHIVE_ENTRIES=16_384;
const MAX_BUFFERED_ARCHIVE_BYTES=16*1024*1024;
export const PROJECT_TRANSFER_CHUNK=4*1024*1024;
export {MAX_PROJECT_ARCHIVE_BYTES};
export type ProjectInput=string|Blob|Uint8Array;
export type ValidatedProjectPackage=ProjectPackage&{document:ValidatedDocument};
export type ProjectPreview=(doc:ValidatedDocument,view?:ProjectNames["view"])=>void;
const entryName=(id:Id)=>"assets/"+encodeURIComponent(id)+".bin";
export const isProjectArchive=(bytes:Uint8Array)=>bytes[0]===80&&bytes[1]===75&&bytes[2]===3&&bytes[3]===4;
export const isProjectArchiveWire=(text:string)=>text.startsWith(ZIP_WIRE);
const invalid=()=>new Error("ZIP 工程清单或资源不完整。");
const tooLarge=()=>new Error("ZIP 工程文件超过 72 MiB。");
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

export function writeProjectArchive(doc:BoardDocument,assets:ReadonlyMap<Id,Uint8Array>,names?:ProjectNames,signal?:AbortSignal):Promise<Blob>{
  return writeArchive(doc,assets,names,signal);
}

async function writeArchive(doc:BoardDocument,assets:ReadonlyMap<Id,Uint8Array>|undefined,names?:ProjectNames,signal?:AbortSignal):Promise<Blob>{
  signal?.throwIfAborted();
  const ids=assets?Object.keys(doc.assets):[];
  if(assets&&(ids.length>=MAX_ARCHIVE_ENTRIES||ids.length!==assets.size))throw invalid();
  const text=JSON.stringify({format:ARCHIVE_FORMAT,version:1,...readProjectNames(names),document:doc});
  const manifest=new Blob([text]);
  if(manifest.size>MAX_PROJECT_CHARS)throw new Error("项目内容过大。");
  // A worker transfer or fast history path may not have checked the final tree.
  assertDocument(doc);
  // Assemble the final Blob directly from ZIP chunks instead of flattening the stream first.
  const chunks:Uint8Array<ArrayBuffer>[]=[];
  let size=0;
  const zip=new ZipWriter(new WritableStream<Uint8Array<ArrayBuffer>>({write(chunk){
    size+=chunk.byteLength;
    if(size>MAX_PROJECT_ARCHIVE_BYTES)throw tooLarge();
    chunks.push(chunk);
  }}),{useWebWorkers:false});
  const options={lastModDate:date,extendedTimestamp:false,signal};
  // Stored assets keep their bytes and CRC stable across text edits. The manifest is compressed separately.
  let total=0;
  for(const id of ids){
    const bytes=assets?.get(id);
    const meta=doc.assets[id];
    if(!bytes||!meta||bytes.length>assetByteLimit(meta)||(total+=bytes.length)>MAX_TOTAL_ASSET_BYTES)throw invalid();
    await zip.add(entryName(id),new ProjectBytesReader(bytes),{...options,level:0});
  }
  await zip.add(MANIFEST,new BlobReader(manifest),{...options,level:6});
  await zip.close();
  signal?.throwIfAborted();
  const output=new Blob(chunks,{type:"application/zip"});
  // Do not give storage a successful receipt until the finalized container
  // passes the reader, including CRCs and the decoded manifest and originals.
  await readArchive(output,{text,assets},signal);
  signal?.throwIfAborted();
  return output;
}

export function encodeProjectArchive(doc:BoardDocument,vault:AssetVault,names?:ProjectNames){
  if(!isValidatedHistoryDocument(doc))assertDocument(doc);
  return writeProjectArchive(doc,vault.capture(doc),names);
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
    preview:ProjectPreview,signal?:AbortSignal,originalsChecked=false):Promise<ValidatedProjectPackage>{
  if(!Number.isSafeInteger(prefixSize)||prefixSize<=0||prefixSize+tail.size>MAX_PROJECT_ARCHIVE_BYTES)throw invalid();
  signal?.throwIfAborted();
  const reader=new StartupReader(new Uint8Array(await tail.arrayBuffer()),prefixSize,load);
  return readArchive(reader,true,signal,preview,originalsChecked);
}

type VerifyWrite={text:string;assets?:ReadonlyMap<Id,Uint8Array>};
async function readArchive(input:Blob|Uint8Array|StartupReader,loadResources:boolean|VerifyWrite,signal?:AbortSignal,preview?:ProjectPreview,originalsChecked=false){
  const verify=typeof loadResources==="object"?loadResources:undefined;
  signal?.throwIfAborted();
  if((input instanceof Uint8Array?input.byteLength:input.size)>MAX_PROJECT_ARCHIVE_BYTES)throw tooLarge();
  // One bounded read avoids a Blob read for every local header in projects with many small assets.
  // Keep large archives and structure-only reads on the range-based reader.
  if(input instanceof Blob&&loadResources&&input.size<=MAX_BUFFERED_ARCHIVE_BYTES){
    input=new Uint8Array(await input.arrayBuffer());
    signal?.throwIfAborted();
  }
  const reader=input instanceof Blob?new BlobReader(input):input instanceof Uint8Array?new ProjectBytesReader(input):input;
  const zip=new ZipReader(reader,{useWebWorkers:false});
  try{
    const parts=new Map<string,FileEntry>();
    for await(const entry of zip.getEntriesGenerator()){
      signal?.throwIfAborted();
      if(entry.directory||entry.encrypted||parts.size>=MAX_ARCHIVE_ENTRIES||parts.has(entry.filename))throw invalid();
      parts.set(entry.filename,entry);
    }
    const board=parts.get(MANIFEST);
    if(!board)throw invalid();
    const bytes=await entryBytes(board,MAX_PROJECT_CHARS,signal);
    const text=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
    if(verify&&verify.text!==text)throw invalid();
    const data:unknown=JSON.parse(text);
    if(!isRecord(data)||data.format!==ARCHIVE_FORMAT||data.version!==1)throw new Error("不支持此 ZIP 工程版本。");
    const document=readHistoryInput(data.document);
    // An incremental tail contains just board.json. Its originals are on disk.
    if(verify&&!verify.assets){
      if(parts.size!==1)throw invalid();
      return {document,assets:[],...readProjectNames(data)};
    }
    const metas=Object.values(document.assets);
    if(parts.size!==metas.length+1)throw invalid();
    let total=0;
    const entries=metas.map(meta=>{
      const part=parts.get(entryName(meta.id));
      if(!part)throw invalid();
      if(loadResources){
        const size=part.uncompressedSize;
        if(!Number.isSafeInteger(size)||size<0||size>assetByteLimit(meta)||(total+=size)>MAX_TOTAL_ASSET_BYTES)throw invalid();
      }
      return {meta,part};
    });
    const names=readProjectNames(data);
    preview?.(document,names.view);
    const assets:AssetPayload[]=[];
    if(loadResources)for(const {meta,part} of entries){
      // Only the native bridge can attest to CRCs on this exact stored ZIP snapshot.
      const bytes=await entryBytes(part,assetByteLimit(meta),signal,originalsChecked);
      assertAsset(meta,bytes);
      if(verify){
        // Compare and release one entry at a time rather than retaining another vault.
        const original=verify.assets!.get(meta.id);
        if(!original||original.length!==bytes.length)throw invalid();
        for(let i=0;i<bytes.length;i++)if(bytes[i]!==original[i])throw invalid();
      }else assets.push({meta,bytes});
    }
    return {document,assets,...names};
  }finally{await zip.close();}
}

export function readProjectArchive(blob:Blob,signal?:AbortSignal):Promise<ValidatedProjectPackage>{
  return readArchive(blob,true,signal);
}

/** Read native ZIP structure without opening the resource entries. Never use this view to save. */
export async function readProjectStructure(bytes:Uint8Array){
  const project=isProjectArchive(bytes)
    ?await readArchive(bytes,false)
    :await readProjectInput(bytes);
  return {document:project.document,title:project.title,fileName:project.fileName};
}

/** The native workbench's existing recovery and command envelope carries a ZIP as a single binary payload. */
export async function projectArchiveWire(blob:Blob){
  return ZIP_WIRE+encodeBase64(new Uint8Array(await blob.arrayBuffer()));
}

export function readProjectInput(input:ProjectInput,signal?:AbortSignal):Promise<ProjectPackage>{
  return readInput(input,decodeProject,signal);
}

export function readValidatedProjectInput(input:ProjectInput,signal?:AbortSignal):Promise<ValidatedProjectPackage>{
  return readInput(input,text=>{
    const project=decodeProject(text);
    // Compatibility fields are applied after the original legacy document has been read.
    // Editable files have already passed final validation without a compatibility overlay.
    if(project.encoding!=="editable")assertDocument(project.document);
    return project as ValidatedProjectPackage;
  },signal);
}

async function readInput<T extends ProjectPackage>(input:ProjectInput,readLegacy:(text:string)=>T,
    signal?:AbortSignal):Promise<T|ValidatedProjectPackage>{
  signal?.throwIfAborted();
  if(typeof input==="string"){
    if(!isProjectArchiveWire(input))return readLegacy(input.replace(/^\uFEFF/,""));
    const bytes=decodeBase64(input.slice(ZIP_WIRE.length),MAX_PROJECT_ARCHIVE_BYTES);
    if(!isProjectArchive(bytes))throw invalid();
    return readArchive(bytes,true,signal);
  }
  const prefix=input instanceof Blob?new Uint8Array(await input.slice(0,8).arrayBuffer()):input;
  if(isEncryptedProject(prefix))throw new Error("请使用支持加密画板的 Windows 工作台打开。");
  if((input instanceof Blob?input.size:input.byteLength)>MAX_PROJECT_ARCHIVE_BYTES)throw new Error("项目文件过大。");
  if(input instanceof Blob){
    if(isProjectArchive(prefix))return readProjectArchive(input,signal);
    input=new Uint8Array(await input.arrayBuffer());
    signal?.throwIfAborted();
  }
  if(isProjectArchive(input))return readArchive(Uint8Array.from(input),true,signal);
  // A replacement character would turn a torn UTF-8 sequence into a valid,
  // silently changed document which the next autosave could make permanent.
  return readLegacy(new TextDecoder("utf-8",{fatal:true}).decode(input).replace(/^\uFEFF/,""));
}

import {BlobReader,BlobWriter,TextReader,Uint8ArrayReader,ZipReader,ZipWriter} from "@zip.js/zip.js/lib/zip-core-custom.js";
import type {FileEntry} from "@zip.js/zip.js";
import {assertDocument,isRecord,readDocument} from "../core/document.ts";
import type {BoardDocument,Id} from "../core/document.ts";
import {assertAsset,assetByteLimit,MAX_TOTAL_ASSET_BYTES} from "../features/image-assets.ts";
import type {AssetPayload,AssetVault} from "../features/image-assets.ts";
import {decodeBase64,decodeProject,encodeBase64,MAX_PROJECT_CHARS,readProjectNames} from "./project.ts";
import type {ProjectNames,ProjectPackage} from "./project.ts";

const ARCHIVE_FORMAT="mg-canvas.archive";
const MANIFEST="board.json";
const ZIP_WIRE="MG-CANVAS-ZIP/1\n";
const MAX_ARCHIVE_ENTRIES=16_384;
export const MAX_PROJECT_ARCHIVE_BYTES=MAX_PROJECT_CHARS;
export type ProjectInput=string|Blob|Uint8Array;
const entryName=(id:Id)=>"assets/"+encodeURIComponent(id)+".bin";
export const isProjectArchive=(bytes:Uint8Array)=>bytes[0]===80&&bytes[1]===75&&bytes[2]===3&&bytes[3]===4;
export const isProjectArchiveWire=(text:string)=>text.startsWith(ZIP_WIRE);
const invalid=()=>new Error("ZIP 工程清单或资源不完整。");
const date=new Date(1980,0,1);

export async function writeProjectArchive(doc:BoardDocument,assets:ReadonlyMap<Id,Uint8Array>,names?:ProjectNames,signal?:AbortSignal):Promise<Blob>{
  const ids=Object.keys(doc.assets);
  if(ids.length>=MAX_ARCHIVE_ENTRIES||ids.length!==assets.size)throw invalid();
  const manifest=JSON.stringify({format:ARCHIVE_FORMAT,version:1,...readProjectNames(names),document:doc});
  if(new TextEncoder().encode(manifest).length>MAX_PROJECT_CHARS)throw new Error("项目内容过大。");
  const zip=new ZipWriter(new BlobWriter("application/zip"),{useWebWorkers:false});
  const options={lastModDate:date,extendedTimestamp:false,signal};
  // Stored assets keep their bytes and CRC stable across text edits. The manifest is compressed separately.
  for(const id of ids){
    const bytes=assets.get(id);
    if(!bytes)throw invalid();
    await zip.add(entryName(id),new Uint8ArrayReader(bytes),{...options,level:0});
  }
  await zip.add(MANIFEST,new TextReader(manifest),{...options,level:6});
  const blob=await zip.close();
  signal?.throwIfAborted();
  if(blob.size>MAX_PROJECT_ARCHIVE_BYTES)throw new Error("ZIP 工程文件超过 72 MiB。");
  return blob;
}

export function encodeProjectArchive(doc:BoardDocument,vault:AssetVault,names?:ProjectNames){
  assertDocument(doc);
  return writeProjectArchive(doc,vault.capture(doc),names);
}

async function entryBytes(entry:FileEntry,limit:number,signal?:AbortSignal){
  if(!Number.isSafeInteger(entry.uncompressedSize)||entry.uncompressedSize<0||entry.uncompressedSize>limit)throw invalid();
  const bytes=new Uint8Array(entry.uncompressedSize);
  let offset=0;
  await entry.getData(new WritableStream<Uint8Array>({write(chunk){
    if(offset+chunk.length>bytes.length)throw invalid();
    bytes.set(chunk,offset);offset+=chunk.length;
  }}),{checkSignature:true,signal});
  if(offset!==bytes.length)throw invalid();
  return bytes;
}

async function readArchive(blob:Blob,loadResources:boolean,signal?:AbortSignal){
  signal?.throwIfAborted();
  if(blob.size>MAX_PROJECT_ARCHIVE_BYTES)throw new Error("ZIP 工程文件超过 72 MiB。");
  const zip=new ZipReader(new BlobReader(blob),{useWebWorkers:false});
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
    const data:unknown=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
    if(!isRecord(data)||data.format!==ARCHIVE_FORMAT||data.version!==1)throw new Error("不支持此 ZIP 工程版本。");
    const document=readDocument(data.document);
    const metas=Object.values(document.assets);
    if(parts.size!==metas.length+1)throw invalid();
    const assets:AssetPayload[]=[];
    let total=0;
    for(const meta of metas){
      const part=parts.get(entryName(meta.id));
      if(!part)throw invalid();
      if(!loadResources)continue;
      const bytes=await entryBytes(part,Math.min(assetByteLimit(meta),MAX_TOTAL_ASSET_BYTES-total),signal);
      assertAsset(meta,bytes);total+=bytes.length;
      assets.push({meta,bytes});
    }
    return {document,assets,...readProjectNames(data)};
  }finally{await zip.close();}
}

export function readProjectArchive(blob:Blob,signal?:AbortSignal):Promise<ProjectPackage>{
  return readArchive(blob,true,signal);
}

/** Read native ZIP structure without opening the resource entries. Never use this view to save. */
export async function readProjectStructure(bytes:Uint8Array){
  const project=isProjectArchive(bytes)
    ?await readArchive(new Blob([bytes as Uint8Array<ArrayBuffer>]),false)
    :await readProjectInput(bytes);
  return {document:project.document,title:project.title,fileName:project.fileName};
}

/** The native workbench's existing recovery and command envelope carries a ZIP as a single binary payload. */
export async function projectArchiveWire(blob:Blob){
  return ZIP_WIRE+encodeBase64(new Uint8Array(await blob.arrayBuffer()));
}

export async function readProjectInput(input:ProjectInput,signal?:AbortSignal):Promise<ProjectPackage>{
  signal?.throwIfAborted();
  if(typeof input==="string"){
    if(!isProjectArchiveWire(input))return decodeProject(input.replace(/^\uFEFF/,""));
    const bytes=decodeBase64(input.slice(ZIP_WIRE.length),MAX_PROJECT_ARCHIVE_BYTES);
    if(!isProjectArchive(bytes))throw invalid();
    return readProjectArchive(new Blob([bytes as Uint8Array<ArrayBuffer>]),signal);
  }
  const blob=input instanceof Blob?input:new Blob([input as Uint8Array<ArrayBuffer>]);
  if(blob.size>MAX_PROJECT_ARCHIVE_BYTES)throw new Error("项目文件过大。");
  if(isProjectArchive(new Uint8Array(await blob.slice(0,4).arrayBuffer())))return readProjectArchive(blob,signal);
  return decodeProject((await blob.text()).replace(/^\uFEFF/,""));
}

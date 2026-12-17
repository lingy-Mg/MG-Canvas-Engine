import {BlobReader,ZipReader} from "@zip.js/zip.js/lib/zip-core-custom.js";
import type {FileEntry} from "@zip.js/zip.js";
import {decodeOutlineText,parseOutlineXml,xmlChildren} from "./outline-xml.ts";

const RELATIONSHIP_TYPES=[
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships/",
  "http://purl.oclc.org/ooxml/officeDocument/relationships/",
];
const RELATIONSHIP_NS="http://schemas.openxmlformats.org/package/2006/relationships";
const MAX_PART_BYTES=8*1024*1024;
const MAX_PARTS=10_000;

export function relationshipId(item:Element,key="id"){
  for(const prefix of RELATIONSHIP_TYPES){
    const id=item.getAttributeNS(prefix.slice(0,-1),key);
    if(id)return id;
  }
}
export function relationsPath(part:string){
  const folder=part.slice(0,part.lastIndexOf("/")+1);
  return folder+"_rels/"+part.slice(folder.length)+".rels";
}
export function relatedPart(root:Element|undefined,part:string,type:string,id?:string){
  if(!root)return;
  if(root.localName!=="Relationships"||root.namespaceURI!==RELATIONSHIP_NS)throw new Error("文件的部件关系无效。");
  const relation=xmlChildren(root,"Relationship").find(child=>
    (!id||child.getAttribute("Id")===id)&&RELATIONSHIP_TYPES.some(prefix=>child.getAttribute("Type")===prefix+type));
  if(!relation)return;
  const target=relation.getAttribute("Target");
  if(!target||relation.getAttribute("TargetMode")==="External"||/[\\?#]/.test(target))throw new Error("文件的部件路径无效。");
  const base=new URL("https://office.invalid/");
  base.pathname=part;
  const resolved=new URL(target,base);
  if(resolved.origin!==base.origin)throw new Error("文件的部件路径无效。");
  return decodeURIComponent(resolved.pathname.slice(1));
}

export type OfficeParts={
  read:(name:string)=>Promise<Element|undefined>;
  bytes:(name:string)=>Promise<Uint8Array<ArrayBuffer>|undefined>;
};

/** Read only explicitly requested local parts. Bound both advertised and actual inflation. */
export async function withOfficeParts<T>(file:Blob,use:(parts:OfficeParts)=>Promise<T>,signal?:AbortSignal,budget=5*MAX_PART_BYTES){
  const reader=new ZipReader(new BlobReader(file),{useWebWorkers:false});
  const parts=new Map<string,FileEntry>();
  let remaining=budget;
  async function bytes(name:string){
    signal?.throwIfAborted();
    const entry=parts.get(name);
    if(!entry)return;
    if(entry.encrypted)throw new Error("请先取消文件加密。");
    if(entry.uncompressedSize>MAX_PART_BYTES)throw new Error("文件中的单个部件超过 8 MiB。");
    remaining-=entry.uncompressedSize;
    if(remaining<0)throw new Error("文件内容过多。");
    const data=new Uint8Array(entry.uncompressedSize);
    let offset=0;
    try{
      await entry.getData(new WritableStream<Uint8Array>({write(chunk){data.set(chunk,offset);offset+=chunk.length;}}),{checkSignature:true,signal});
      if(offset!==data.length)throw new Error("Uncompressed size mismatch");
    }catch{throw new Error("无法读取文件中的部件。");}
    return data;
  }
  async function read(name:string){
    const data=await bytes(name);
    if(data)return parseOutlineXml(decodeOutlineText(data,true));
  }
  try{
    try{
      let entries=0;
      for await(const entry of reader.getEntriesGenerator()){
        signal?.throwIfAborted();
        if(++entries>MAX_PARTS)throw new Error("Too many entries");
        if(entry.directory)continue;
        if(parts.has(entry.filename))throw new Error("Duplicate part");
        parts.set(entry.filename,entry);
      }
    }catch{throw new Error("无法打开文件。请选择未加密的 Office 文件。");}
    return await use({read,bytes});
  }finally{await reader.close();}
}

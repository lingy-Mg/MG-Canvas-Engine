import {assertDocument} from "../core/document.ts";
import type {BoardDocument,BoardObject,Id,ValidatedDocument} from "../core/document.ts";
import type {AssetPayload} from "../features/image-assets.ts";
import {decodeProject,encodeValidatedProject} from "./project.ts";
import type {ProjectEncoding,ProjectNames,ProjectPackage} from "./project.ts";

type DocumentHeader=Omit<BoardDocument,"objects">;
type ObjectBatch=readonly (readonly [Id,BoardObject])[];
type WriteSnapshot={assets:ReadonlyMap<Id,Uint8Array>;names:ProjectNames;encoding:ProjectEncoding};
export type ProjectWork=
  | {kind:"read";encoded:string}
  | ({kind:"write";doc:ValidatedDocument}&WriteSnapshot)
  | ({kind:"write-start";header:DocumentHeader}&WriteSnapshot)
  | {kind:"objects";entries:ObjectBatch}
  | {kind:"write-end"};
export type ProjectReply=
  | {kind:"read-start";header:DocumentHeader;assets:AssetPayload[];names:ProjectNames;encoding?:ProjectPackage["encoding"]}
  | {kind:"objects";entries:ObjectBatch}
  | {kind:"read-end"}
  | {kind:"written";blob:Blob}
  | {kind:"invalid";message:string};

const PROJECT_OBJECT_BATCH=1024;
const port=self as unknown as {
  onmessage:(event:MessageEvent<ProjectWork>)=>void;
  postMessage:(reply:ProjectReply,transfer?:Transferable[])=>void;
};
let writing:Extract<ProjectWork,{kind:"write-start"}>|undefined;
const objects:Record<Id,BoardObject>=Object.create(null);

/** Only the editor's private transport supplies validated history snapshots. */
function writeProject(doc:ValidatedDocument,{assets,names,encoding}:WriteSnapshot){
  const encoded=encodeValidatedProject(doc,assets,names,encoding);
  port.postMessage({kind:"written",blob:new Blob([encoded],{type:"application/json"})});
}

port.onmessage=({data})=>{
  try{
    switch(data.kind){
      case "read":{
        const {document:doc,assets,encoding,title,fileName}=decodeProject(data.encoded.replace(/^\uFEFF/,""));
        assertDocument(doc); // Check the converted document, including legacy sidecar fields.
        const {objects,...header}=doc;
        port.postMessage({kind:"read-start",header,assets:[...assets],names:{title,fileName},encoding},
          assets.map(item=>item.bytes.buffer));
        const ids=Object.keys(objects);
        for(let start=0;start<ids.length;start+=PROJECT_OBJECT_BATCH){
          const entries=ids.slice(start,start+PROJECT_OBJECT_BATCH).map(id=>[id,objects[id]] as const);
          port.postMessage({kind:"objects",entries});
        }
        port.postMessage({kind:"read-end"});
        break;
      }
      case "write":
        writeProject(data.doc,data);break;
      case "write-start":
        writing=data;break;
      case "objects":
        for(const [id,item] of data.entries)objects[id]=item;
        break;
      case "write-end":{
        if(!writing)throw new Error("未收到工程数据。");
        writeProject({...writing.header,objects} as ValidatedDocument,writing);
        break;
      }
    }
  }catch(error){
    port.postMessage({kind:"invalid",message:error instanceof Error?error.message:String(error)});
  }
};

import type {BoardDocument,BoardObject,Id,ValidatedDocument} from "../core/document.ts";
import {objectKeys} from "../core/document.ts";
import type {AssetPayload} from "../features/image-assets.ts";
import {AssetVault} from "../features/image-assets.ts";
import {indexedWorkspace,type WorkspaceHead} from "./workspace-store.ts";
import {encodeValidatedProject} from "./project.ts";
import type {ProjectEncoding,ProjectNames,ProjectPackage} from "./project.ts";
import {readRecoverableProjectInput,readStartupArchive,readValidatedProjectInput,writeProjectArchive,writeProjectManifest} from "./project-archive.ts";
import type {ProjectInput} from "./project-archive.ts";

type DocumentHeader=Omit<BoardDocument,"objects">;
type ObjectBatch=readonly (readonly [Id,BoardObject])[];
export type ProjectFileEncoding=ProjectEncoding|"archive";
type WriteSnapshot={assets:ReadonlyMap<Id,Uint8Array>;names:ProjectNames;encoding:ProjectFileEncoding|"manifest"|"version";previous?:Blob};
export type ProjectWork=
  | {kind:"verify";data:Blob}
  | {kind:"checkpoint";entry:string;base:string;head:WorkspaceHead;header:Omit<DocumentHeader,"order">}
  | {kind:"rows";items:readonly BoardObject[]}
  | {kind:"read";encoded:ProjectInput;prefixSize?:number;originalsChecked?:boolean;rescue?:boolean}
  | {kind:"prefix";offset:number;data:Blob|ArrayBuffer}
  | ({kind:"write";doc:ValidatedDocument}&WriteSnapshot)
  | ({kind:"write-start";header:DocumentHeader}&WriteSnapshot)
  | {kind:"objects";entries:ObjectBatch}
  | {kind:"write-end"};
export type ProjectReply=
  | {kind:"verified";intact:boolean}
  | {kind:"saved";matched:boolean}
  | {kind:"manifest";header:DocumentHeader;ordered:boolean;view?:ProjectNames["view"]}
  | {kind:"prefix";offset:number}
  | {kind:"objects";entries:ObjectBatch}
  | {kind:"read-end";assets:AssetPayload[];names:ProjectNames;encoding?:ProjectPackage["encoding"];recoveredVersion?:number;historyWarning?:string;rescueIssues?:ProjectPackage["rescueIssues"]}
  | {kind:"written";blob:Blob;historyWarning?:string}
  | {kind:"invalid";message:string};

const PROJECT_OBJECT_BATCH=1024;
const port=self as unknown as {
  onmessage:(event:MessageEvent<ProjectWork>)=>void;
  postMessage:(reply:ProjectReply,transfer?:Transferable[])=>void;
};
let writing:Extract<ProjectWork,{kind:"write-start"}>|undefined;
const prefixReads=new Map<number,(data:Blob|ArrayBuffer)=>void>();
let objects:Record<Id,BoardObject>=Object.create(null);
const order:Id[]=[];

function requestPrefix(offset:number){
  return new Promise<Blob|ArrayBuffer>(resolve=>{
    prefixReads.set(offset,resolve);
    port.postMessage({kind:"prefix",offset});
  });
}
function sendManifest(doc:ValidatedDocument,view?:ProjectNames["view"]){
  const {objects,...header}=doc;
  const ids=objectKeys(doc);
  for(let start=0;start<ids.length;start+=PROJECT_OBJECT_BATCH){
    const entries=ids.slice(start,start+PROJECT_OBJECT_BATCH).map(id=>[id,objects[id]] as const);
    port.postMessage({kind:"objects",entries});
  }
  port.postMessage({kind:"manifest",header,ordered:ids===header.order,view});
}

/** Only the editor's private transport supplies validated history snapshots. */
async function writeProject(doc:ValidatedDocument,{assets,names,encoding,previous}:WriteSnapshot){
  const blob=encoding==="manifest"?await writeProjectManifest(doc,names):
    encoding==="version"?await writeProjectArchive(doc,assets,names):
    encoding==="archive"?await writeProjectArchive(doc,assets,names,undefined,previous,Date.now()):
    new Blob([encodeValidatedProject(doc,assets,names,encoding)],{type:"application/json"});
  port.postMessage({kind:"written",blob,historyWarning:(blob as Blob&{historyWarning?:string}).historyWarning});
}

port.onmessage=async ({data})=>{
  try{
    switch(data.kind){
      case "verify":{
        const project=await readValidatedProjectInput(data.data);
        port.postMessage({kind:"verified",intact:project.recoveredVersion===undefined});
        break;
      }
      case "read":{
        const {encoded,prefixSize}=data;
        const split=prefixSize!==undefined&&encoded instanceof Blob;
        const {document:doc,assets,encoding,title,fileName,view,largeAssets,recoveredVersion,historyWarning,rescueIssues}=split?
          await readStartupArchive(encoded,prefixSize,requestPrefix,sendManifest,undefined,data.originalsChecked,data.rescue):
          await (data.rescue?readRecoverableProjectInput:readValidatedProjectInput)(encoded);
        if(!split)sendManifest(doc);
        port.postMessage({kind:"read-end",assets:[...assets],names:{title,fileName,view,largeAssets},encoding,recoveredVersion,historyWarning,rescueIssues},
          assets.map(item=>item.bytes.buffer));
        break;
      }
      case "prefix":
        prefixReads.get(data.offset)?.(data.data);prefixReads.delete(data.offset);break;
      case "write":
        await writeProject(data.doc,data);break;
      case "write-start":
        writing=data;break;
      case "objects":
        for(const [id,item] of data.entries)objects[id]=item;
        break;
      case "rows":
        for(const item of data.items){objects[item.id]=item;order.push(item.id);}
        break;
      case "checkpoint":{
        const store=await indexedWorkspace(indexedDB,data.entry);
        try{
          const doc={...data.header,objects,order};
          const matched=await store.write(data.base,data.head,{doc,vault:new AssetVault(),camera:data.head.camera},
            {document:true,assets:false});
          port.postMessage({kind:"saved",matched});
        }finally{store.close?.();}
        break;
      }
      case "write-end":{
        if(!writing)throw new Error("未收到工程数据。");
        const snapshot=writing,doc={...snapshot.header,objects} as ValidatedDocument;
        writing=undefined;
        objects=Object.create(null);
        await writeProject(doc,snapshot);
        break;
      }
    }
  }catch(error){
    port.postMessage({kind:"invalid",message:error instanceof Error?error.message:String(error)});
  }
};

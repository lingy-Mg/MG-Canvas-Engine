import {readValidatedProjectInput,writeProjectArchive} from "./project-archive.ts";
import type {WorkspaceFrame} from "./workspace-store.ts";
import {boardVersionStore,type BoardVersion,type VersionSource} from "./board-version-store.ts";
export type {BoardVersion,VersionSource};

export type BoardVersions={
  save:(source:VersionSource,input:Blob|WorkspaceFrame)=>Promise<void>;
  list:(key?:string)=>Promise<BoardVersion[]>;
  read:(id:string,manual?:boolean)=>Promise<Blob>;
  prepare:(frame:WorkspaceFrame,committed?:(key:string)=>void)=>(()=>void)|undefined;
};
type Options={
  enabled?:()=>boolean;
  identify?:(frame:WorkspaceFrame)=>VersionSource|undefined;
  failed?:(error:unknown)=>void;
  encode?:(frame:WorkspaceFrame,capture:()=>ReadonlyMap<string,Uint8Array>)=>Promise<Blob>;
  decode?:(data:Blob)=>Promise<boolean>;
};

// Pin before starting the primary save. The vault can collect an old
// attachment or the editor can switch boards while that save is in flight.
function snapshot(input:Blob|WorkspaceFrame,encode?:Options["encode"]){
  if(input instanceof Blob)return ()=>Promise.resolve(input);
  const {doc,names,vault}=input,capture=vault.captureSnapshot(doc);
  if(encode){
    const frame={...input};
    return ()=>encode(frame,capture);
  }
  return ()=>writeProjectArchive(doc,capture(),names);
}

/** The host supplies both opt-in and the permitted source identity.
 * Neither permissions nor paths are derived from imported board data. */
export function boardVersions(factory:IDBFactory,options:Options={}):BoardVersions{
  const enabled=()=>options.enabled?.()===true;
  const store=boardVersionStore(factory,{
    enabled,
    decode:options.decode??(async data=>(await readValidatedProjectInput(data)).recoveredVersion===undefined),
  });
  function report(error:unknown){
    try{options.failed?.(error);}catch{/* A detached host must not affect the primary receipt. */}
  }
  return {
    ...store,
    async save(source,input){
      if(enabled())await store.save(source,snapshot(input,options.encode));
    },
    prepare(frame,committed){
      try{
        if(!enabled())return;
        const source=options.identify?.(frame);
        if(!source)return;
        const capture=snapshot(frame,options.encode);
        return ()=>{void store.save(source,capture).then(saved=>{
          if(saved&&enabled())committed?.(source.key);
        }).catch(report);};
      }catch(error){return ()=>report(error);}
    },
  };
}

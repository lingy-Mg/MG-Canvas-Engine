import {checkedHead,checkedProject,imageRows,type WorkspaceData,type WorkspaceFrame} from "./workspace-store.ts";

export type AndroidBoard=Readonly<{id:string;title:string;time:number;source?:string}>;

// Private to the app's WebView. A board from a peer may have the same document
// id as a local board, so only a locally allocated library id can select a slot.
export async function androidLibrary(factory:IDBFactory){
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
    const request=factory.open("mg-canvas-android-boards",1);
    request.onupgradeneeded=()=>{
      request.result.createObjectStore("recent");
      request.result.createObjectStore("projects");
    };
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>resolve(request.result);
  });
  db.onversionchange=()=>db.close();
  function run<T>(write:boolean,action:(tx:IDBTransaction)=>()=>T){
    return new Promise<T>((resolve,reject)=>{
      const tx=db.transaction(["recent","projects"],write?"readwrite":"readonly",{durability:"strict"});
      tx.onabort=()=>reject(tx.error);
      try{
        const result=action(tx);
        tx.oncomplete=()=>{try{resolve(result());}catch(error){reject(error);}};
      }catch(error){tx.abort();reject(error);}
    });
  }
  return {
    close:()=>db.close(),
    list:()=>run(false,tx=>{
      const recent=tx.objectStore("recent").getAll();
      return ()=>(recent.result as AndroidBoard[]).sort((a,b)=>b.time-a.time);
    }),
    save:(item:AndroidBoard,frame:WorkspaceFrame)=>run(true,tx=>{
      const {id}=item;
      const head={version:1,token:id,camera:frame.camera,names:frame.names,draft:frame.draft,androidOrigin:frame.androidOrigin};
      tx.objectStore("projects").put({head,doc:frame.doc,assets:imageRows(frame)},id);
      // Only a clean, draft-free snapshot can be reused on a fresh external open.
      const origin=frame.androidOrigin;
      const source=origin&&!origin.dirty&&!frame.draft?origin.key+":"+origin.hash:undefined;
      tx.objectStore("recent").put({...item,source},id);
      return ()=>undefined;
    }),
    read:(id:string)=>run<WorkspaceData>(false,tx=>{
      const data=tx.objectStore("projects").get(id);
      return ()=>{
        const {head,doc,assets}=data.result;
        return {head:checkedHead(head),project:checkedProject(doc,assets)};
      };
    }),
    remove:(id:string)=>run(true,tx=>{
      tx.objectStore("projects").delete(id);
      tx.objectStore("recent").delete(id);
      return ()=>undefined;
    }),
  };
}

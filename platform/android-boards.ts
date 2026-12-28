import {assertDocument} from "../core/document.ts";
import {sameAssetMetadata,type AssetPayload} from "../features/image-assets.ts";
import {checkedHead,checkedProject,imageRows,type WorkspaceData,type WorkspaceFrame} from "./workspace-store.ts";

export type AndroidBoard=Readonly<{id:string;title:string;time:number;source?:string}>;
type OpenBoard=WorkspaceData&{recovered?:boolean};

// A separate key keeps the existing database version and recent list intact.
// Compare the actual bytes so same-length attachment changes rotate as well.
const previousKey=(id:string)=>[id,"previous"];
function sameAssets(before:readonly AssetPayload[],after:readonly AssetPayload[]){
  return before.length===after.length&&before.every(({meta,bytes},index)=>{
    const next=after[index];
    if(meta.id!==next.meta.id||!sameAssetMetadata(meta,next.meta)||bytes.length!==next.bytes.length)return false;
    for(let pos=0;pos<bytes.length;pos++)if(bytes[pos]!==next.bytes[pos])return false;
    return true;
  });
}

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
    // Older versions could save a newer, dirty copy under the workspace's own
    // library id. Never hide or overwrite it if the two histories diverge.
    separate:(id:string,workspace:WorkspaceData)=>run(true,tx=>{
      const projects=tx.objectStore("projects"),recent=tx.objectStore("recent");
      const item=recent.get(id);
      let separate=false;
      item.onsuccess=()=>{
        if(!item.result)return;
        const record=projects.get(id);
        record.onsuccess=()=>{
          try{
            const row=record.result,head=checkedHead(row.head);
            const project=checkedProject(row.doc,row.assets);
            if(item.result.source)return;
            if(JSON.stringify(row.doc)===JSON.stringify(workspace.project.document)&&
              sameAssets(project.assets,workspace.project.assets)&&
              JSON.stringify(head.draft)===JSON.stringify(workspace.head.draft)&&
              JSON.stringify(head.names)===JSON.stringify(workspace.head.names)&&
              JSON.stringify(head.androidOrigin)===JSON.stringify(workspace.head.androidOrigin))return;
            separate=true;
            if(head.androidOrigin)projects.put({...row,head:{...head,androidOrigin:undefined}},id);
          }catch{tx.abort();}
        };
      };
      return ()=>separate;
    }),
    save:(item:AndroidBoard,frame:WorkspaceFrame)=>run(true,tx=>{
      const {id}=item;
      const head=checkedHead({version:1,token:id,camera:frame.camera,names:frame.names,draft:frame.draft,androidOrigin:frame.androidOrigin});
      assertDocument(frame.doc);
      const assets=imageRows(frame),projects=tx.objectStore("projects"),prior=projects.get(id);
      prior.onsuccess=()=>{
        try{
          const old=prior.result;
          if(old){
            const oldHead=checkedHead(old.head),project=checkedProject(old.doc,old.assets);
            if(!sameAssets(project.assets,assets)||JSON.stringify(old.doc)!==JSON.stringify(frame.doc)||
              JSON.stringify(oldHead.draft)!==JSON.stringify(head.draft)){
              // Keep this single predecessor self-contained even if the
              // entire primary record disappears, including all asset bytes.
              projects.put({head:{...oldHead,androidOrigin:undefined},doc:old.doc,assets:old.assets},previousKey(id));
            }
          }
          projects.put({head,doc:frame.doc,assets},id);
          // Check the structured clone inside the same transaction. A bad
          // snapshot, quota failure or interrupted write aborts both changes.
          const saved=projects.get(id);
          saved.onsuccess=()=>{
            try{
              checkedHead(saved.result.head);
              checkedProject(saved.result.doc,saved.result.assets);
            }catch{tx.abort();}
          };
        }catch{tx.abort();}
      };
      // Only a clean, draft-free snapshot can be reused on a fresh external open.
      const origin=frame.androidOrigin;
      const source=origin&&!origin.dirty&&!frame.draft?origin.key+":"+origin.hash:undefined;
      tx.objectStore("recent").put({...item,source},id);
      return ()=>undefined;
    }),
    read:(id:string)=>run<OpenBoard>(false,tx=>{
      const projects=tx.objectStore("projects"),data=projects.get(id);
      let board:OpenBoard|undefined;
      data.onsuccess=()=>{
        const row=data.result;
        try{
          const project=checkedProject(row.doc,row.assets);
          // A malformed draft or camera should not hide the newest document.
          try{board={head:checkedHead(row.head),project};}
          catch{board={head:{version:1,token:id,camera:{offset:{x:0,y:0},zoom:1}},project,recovered:true};}
        }catch{
          const prior=projects.get(previousKey(id));
          prior.onsuccess=()=>{
            try{
              const old=prior.result;
              const project=checkedProject(old.doc,old.assets);
              board={head:{...checkedHead(old.head),androidOrigin:undefined},project,recovered:true};
            }catch{tx.abort();}
          };
        }
      };
      return ()=>board!;
    }),
    remove:(id:string)=>run(true,tx=>{
      tx.objectStore("projects").delete(id);
      tx.objectStore("projects").delete(previousKey(id));
      tx.objectStore("recent").delete(id);
      return ()=>undefined;
    }),
  };
}

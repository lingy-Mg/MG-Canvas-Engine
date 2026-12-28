import {assertDocument,isId} from "../core/document.ts";
import {AssetVault,equalBytes,sameAssetMetadata,type AssetPayload} from "../features/image-assets.ts";
import {checkedHead,checkedProject,imageRows,type WorkspaceData,type WorkspaceFrame} from "./workspace-store.ts";
import type {BoardVersions} from "./board-versions.ts";

export type AndroidBoard=Readonly<{id:string;title:string;time:number;source?:string;mirror?:string;receipt?:string;checkpoint?:number}>;
type OpenBoard=WorkspaceData&{recovered?:boolean};

// A separate key keeps the existing database version and recent list intact.
// Compare the actual bytes so same-length attachment changes rotate as well.
const previousKey=(id:string)=>[id,"previous"];
const checkpointKey=(id:string)=>[id,"checkpoint"];
const checkpointDelay=15*60*1000;
const validItem=(item:AndroidBoard|undefined):item is AndroidBoard=>
  !!item&&isId(item.id)&&typeof item.title==="string"&&Number.isFinite(item.time)&&item.time>0;
function sameAssets(before:readonly AssetPayload[],after:readonly AssetPayload[]){
  return before.length===after.length&&before.every(({meta,bytes},index)=>{
    const next=after[index];
    return meta.id===next.meta.id&&sameAssetMetadata(meta,next.meta)&&equalBytes(bytes,next.bytes);
  });
}

// Private to the app's WebView. A board from a peer may have the same document
// id as a local board, so only a locally allocated library id can select a slot.
export async function androidLibrary(factory:IDBFactory,versions?:BoardVersions){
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
      // Keys only, not all of the stored attachments. Losing the index must
      // never make otherwise readable boards or their backups undiscoverable.
      const keys=tx.objectStore("projects").getAllKeys();
      return ()=>{
        const boards=new Map<string,AndroidBoard>();
        for(const item of recent.result)if(validItem(item))boards.set(item.id,item);
        for(const key of keys.result){
          const id=Array.isArray(key)?key[0]:key;
          if(isId(id)&&!boards.has(id))boards.set(id,{id,time:0,title:id.slice(-8)});
        }
        return [...boards.values()].sort((a,b)=>b.time-a.time);
      };
    }),
    // Older versions could save a newer, dirty copy under the workspace's own
    // library id. Never hide or overwrite it if the two histories diverge.
    separate:(id:string,workspace:WorkspaceData)=>run(true,tx=>{
      const projects=tx.objectStore("projects"),recent=tx.objectStore("recent");
      const item=recent.get(id);
      let separate=false;
      item.onsuccess=()=>{
        if(!validItem(item.result)){
          for(const key of [id,previousKey(id),checkpointKey(id)]){
            const check=projects.getKey(key);
            check.onsuccess=()=>{if(check.result!==undefined)separate=true;};
          }
          return;
        }
        const record=projects.get(id);
        record.onsuccess=()=>{
          try{
            const row=record.result,head=checkedHead(row.head);
            const project=checkedProject(row.doc,row.assets);
            // A confirmed mirror is a known baseline for more recent edits
            // in the workspace. An unconfirmed divergent copy must stay apart.
            if(item.result.source||item.result.receipt&&item.result.receipt===workspace.head.androidOrigin?.hash)return;
            if(JSON.stringify(head.draft)===JSON.stringify(workspace.head.draft)&&
              JSON.stringify(head.names)===JSON.stringify(workspace.head.names)&&
              (item.result.mirror||JSON.stringify(head.androidOrigin)===JSON.stringify(workspace.head.androidOrigin))&&
              JSON.stringify(row.doc)===JSON.stringify(workspace.project.document)&&
              sameAssets(project.assets,workspace.project.assets))return;
            separate=true;
            if(head.androidOrigin)projects.put({...row,head:{...head,androidOrigin:undefined}},id);
          }catch{tx.abort();}
        };
      };
      return ()=>separate;
    }),
    confirm:(id:string,mirror:string,receipt:string)=>run(true,tx=>{
      const recent=tx.objectStore("recent"),item=recent.get(id);
      item.onsuccess=()=>{
        if(item.result?.mirror===mirror)recent.put({...item.result,receipt},id);
      };
      return ()=>undefined;
    }),
    save:(item:AndroidBoard,frame:WorkspaceFrame)=>run(true,tx=>{
      const record=versions?.prepare({...frame,androidBoardId:item.id});
      const {id}=item;
      const head=checkedHead({version:1,token:id,camera:frame.camera,names:frame.names,draft:frame.draft,androidOrigin:frame.androidOrigin});
      assertDocument(frame.doc);
      const assets=imageRows(frame),projects=tx.objectStore("projects"),prior=projects.get(id);
      const origin=frame.androidOrigin;
      const source=origin&&!origin.dirty&&!frame.draft?origin.key+":"+origin.hash:undefined;
      let checkpoint:number|undefined;
      prior.onsuccess=()=>{
        try{
          const old=prior.result;
          let changed=!old;
          if(old){
            const oldHead=checkedHead(old.head),project=checkedProject(old.doc,old.assets);
            // A draft or document change already requires a full predecessor.
            // Only scan attachment bytes when they could be the sole change.
            changed=JSON.stringify(oldHead.draft)!==JSON.stringify(head.draft)||
              JSON.stringify(old.doc)!==JSON.stringify(frame.doc)||!sameAssets(project.assets,assets);
            if(changed){
              // Keep this single predecessor self-contained even if the
              // entire primary record disappears, including all asset bytes.
              projects.put({head:{...oldHead,androidOrigin:undefined},doc:old.doc,assets:old.assets},previousKey(id));
            }
          }
          // A burst of good-looking but unwanted edits can displace the
          // immediate predecessor in seconds. Keep one independent nonempty
          // checkpoint for at least 15 minutes. Never rotate it to a blank.
          checkpoint=old?.checkpoint;
          if(frame.doc.order.length&&(!checkpoint||!Number.isFinite(checkpoint)||
            changed&&item.time-checkpoint>=checkpointDelay)){
            projects.put({head:{...head,androidOrigin:undefined},doc:frame.doc,assets,time:item.time},checkpointKey(id));
            checkpoint=item.time;
          }
          projects.put({head,doc:frame.doc,assets,checkpoint},id);
          tx.objectStore("recent").put({...item,source,checkpoint},id);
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
      return ()=>{record?.();return checkpoint;};
    }),
    // Extract the exact snapshot shown in the menu into a fresh local slot.
    // Never switch the active editor, flush its provider or reuse a grant.
    restore:(id:string,time:number,copy:AndroidBoard)=>run(true,tx=>{
      const projects=tx.objectStore("projects"),source=projects.get(checkpointKey(id));
      let record:(()=>void)|undefined;
      source.onsuccess=()=>{
        try{
          const row=source.result;
          if(!row||row.time!==time||!checkedProject(row.doc,row.assets).document.order.length)throw new Error();
          const head=checkedHead({...row.head,token:copy.id,names:{title:copy.title},androidOrigin:undefined,androidBoardId:undefined});
          projects.add({head,doc:row.doc,assets:row.assets},copy.id);
          tx.objectStore("recent").add({id:copy.id,title:copy.title,time:copy.time},copy.id);
          if(versions)record=versions.prepare({doc:row.doc,vault:AssetVault.takeProjectAssets(row.assets),camera:head.camera,
            names:head.names,androidBoardId:copy.id});
        }catch{tx.abort();}
      };
      return ()=>record?.();
    }),
    read:(id:string)=>run<OpenBoard>(false,tx=>{
      const projects=tx.objectStore("projects"),item=tx.objectStore("recent").get(id);
      let board:OpenBoard|undefined;
      const keys=[id,previousKey(id),checkpointKey(id)];
      function attempt(index:number){
        if(index>=keys.length){tx.abort();return;}
        const data=projects.get(keys[index]);
        data.onerror=event=>{event.preventDefault();attempt(index+1);};
        data.onsuccess=()=>{
          const row=data.result;
          try{
            const project=checkedProject(row.doc,row.assets);
            try{
              const head=checkedHead(row.head);
              const detach=index!==0||head.token!==id||!validItem(item.result)||item.result.id!==id;
              board=detach?{head:{...head,androidOrigin:undefined},project,recovered:true}:{head,project};
            }catch{
              // A malformed draft or camera should not hide a usable board.
              board={head:{version:1,token:id,camera:{offset:{x:0,y:0},zoom:1}},project,recovered:true};
            }
          }catch{attempt(index+1);}
        };
      }
      attempt(0);
      return ()=>board!;
    }),
    remove:(id:string)=>run(true,tx=>{
      tx.objectStore("projects").delete(id);
      tx.objectStore("projects").delete(previousKey(id));
      tx.objectStore("projects").delete(checkpointKey(id));
      tx.objectStore("recent").delete(id);
      return ()=>undefined;
    }),
  };
}

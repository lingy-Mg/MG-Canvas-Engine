import {componentName} from "../core/script-library.ts";
import type {PortableComponent} from "../features/portable-component.ts";

/** Two stores keep listing/dragging lightweight. Original bytes are read only
 * when the user chooses a component. A single transaction owns both records. */
export type LocalComponentLabel={name:string;count:number;width:number;height:number;preview:string};
const catalogue="components",content="packages";

async function transaction<T>(write:boolean,run:(tx:IDBTransaction,done:(value:T)=>void)=>void):Promise<T>{
  if(typeof indexedDB==="undefined")throw new Error("当前环境无法访问本机组件，请使用项目组件");
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
    const open=indexedDB.open("mg-canvas.user-components",1);
    open.onupgradeneeded=()=>{
      open.result.createObjectStore(catalogue);
      open.result.createObjectStore(content);
    };
    open.onerror=()=>reject(open.error);
    open.onsuccess=()=>resolve(open.result);
  });
  try{
    return await new Promise<T>((resolve,reject)=>{
      const tx=db.transaction([catalogue,content],write?"readwrite":"readonly");
      let result:T;
      tx.oncomplete=()=>resolve(result);
      tx.onabort=()=>{
        const error=tx.error;
        reject(new Error(error?.name==="ConstraintError"?"本机已存在同名组件":
          error?.name==="QuotaExceededError"?"本机存储空间不足":"操作未完成，请刷新本机组件库"));
      };
      try{run(tx,value=>{result=value;});}
      catch(error){tx.abort();reject(error);}
    });
  }finally{db.close();}
}

export const localComponents=()=>transaction<LocalComponentLabel[]>(false,(tx,done)=>{
  const request=tx.objectStore(catalogue).getAll();
  request.onsuccess=()=>done(request.result);
});
export const readLocalComponent=async(name:string)=>{
  const value=await transaction<PortableComponent>(false,(tx,done)=>{
    const request=tx.objectStore(content).get(name);
    request.onsuccess=()=>done(request.result);
  });
  if(!value)throw new Error("组件已被移除，请重新打开组件库");
  return value;
};

function validateName(name:string){
  if(!componentName(name))throw new Error("请填写 1 到 48 字的组件名");
}

export function addLocalComponent(label:LocalComponentLabel,value:PortableComponent){
  validateName(label.name);
  return transaction<void>(true,tx=>{
    tx.objectStore(catalogue).add(label,label.name);
    tx.objectStore(content).add(value,label.name);
  });
}
export function renameLocalComponent(old:string,name:string){
  validateName(name);
  if(old===name)return Promise.resolve();
  return transaction<void>(true,tx=>{
    for(const store of [catalogue,content]){
      const table=tx.objectStore(store),read=table.get(old);
      read.onsuccess=()=>{
        if(!read.result){tx.abort();return;}
        table.add(store===catalogue?{...read.result,name}:read.result,name);
        table.delete(old);
      };
    }
  });
}
export function deleteLocalComponent(name:string){
  return transaction<void>(true,tx=>{
    tx.objectStore(catalogue).delete(name);
    tx.objectStore(content).delete(name);
  });
}

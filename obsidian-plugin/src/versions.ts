import {FuzzySuggestModal,Notice,type App,type TFile} from "obsidian";
import {boardVersionStore,type BoardVersion} from "../../platform/board-version-store.ts";
import {intactBoard,recoverableBoard} from "./interchange.ts";
import {recoverToRoot} from "./storage.ts";

// Obsidian shares an IndexedDB origin across vaults. Both the permission
// and its random vault namespace must stay out of synced plugin settings.
const permission="map-it-out:versions-enabled";
const namespace="map-it-out:versions-vault";
export class LocalVersions {
  private app:App;
  private store?:ReturnType<typeof boardVersionStore>;
  pending=Promise.resolve();
  constructor(app:App){this.app=app;}

  enabled(){
    try{return this.app.loadLocalStorage?.(permission)===true;}
    catch{return false;}
  }

  setEnabled(value:boolean){
    try{
      if(value)this.library(true);
      this.app.saveLocalStorage(permission,value);
      if(this.enabled()!==value)throw new Error();
    }catch{new Notice("无法保存本机历史设置，请检查 Obsidian 版本及本机存储权限。");}
    return this.enabled();
  }

  private library(create:boolean){
    if(this.store)return this.store;
    let id=this.app.loadLocalStorage?.(namespace);
    if(!id&&!create)return;
    if(!id){
      id=crypto.randomUUID();
      this.app.saveLocalStorage(namespace,id);
      if(this.app.loadLocalStorage(namespace)!==id)throw new Error("无法记录本机库标识。");
    }
    if(typeof id!=="string"||!/^[0-9a-f-]{36}$/.test(id))throw new Error("本机库标识无效。");
    this.store=boardVersionStore(window.indexedDB,{
      scope:"obsidian:"+id,enabled:()=>this.enabled(),decode:intactBoard,
    });
    return this.store;
  }

  // This runs only after a successful write and byte-for-byte readback.
  // A history quota error must not falsely report that the vault write failed.
  remember(file:TFile,data:ArrayBuffer){
    if(!this.enabled())return;
    const source={key:file.path,title:file.basename};
    const save=async()=>{await this.library(true)!.save(source,new Blob([data]));};
    this.pending=save().catch(error=>{
      new Notice("画板已保存，但本机历史写入失败 · "+String(error),10000);
    });
  }

  async recover(path?:string){
    const app=this.app;
    try{
      await this.pending;
      const store=this.library(false);
      const versions=store?await store.list(path):[];
      if(!store||!versions.length){
        new Notice("本机没有对应的历史版本，可用「从快照找回画板」检查库内快照。");
        return;
      }
      const picker=new class extends FuzzySuggestModal<BoardVersion>{
        getItems(){return versions;}
        getItemText(item:BoardVersion){return item.key+" · "+new Date(item.time).toLocaleString();}
        async onChooseItem(item:BoardVersion){
          try{
            const bytes=await recoverableBoard(await store!.read(item.id,true));
            const copy=await recoverToRoot(app.vault,item.title,bytes);
            new Notice("本机版本已另存到 "+copy.path);
            await app.workspace.getLeaf("tab").openFile(copy);
          }catch(error){new Notice("恢复本机版本失败，请尝试其他版本 · "+String(error));}
        }
      }(app);
      picker.setPlaceholder("搜索本机历史版本，另存到库根目录");
      picker.open();
    }catch(error){new Notice("读取本机历史失败 · "+String(error));}
  }
}

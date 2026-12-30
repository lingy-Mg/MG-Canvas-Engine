import {MarkdownView,Notice,type Plugin,type TFile} from "obsidian";
import {indexMarkdown} from "../index-note.ts";
import {readIndexData} from "./interchange.ts";
import {canOpenInVault,exportPath} from "./notes-model.ts";
import {resolveNote} from "./notes.ts";
import {boardStamp,readBoard} from "./storage.ts";

const key=(path:string)=>"map-it-out:index:"+path;
type IndexEntry={path:string;hash:string;documentId:string};
const hash=async(text:string)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",
  new TextEncoder().encode(text))),n=>n.toString(16).padStart(2,"0")).join("");

// Explicit per-board opt-in on this device. Do not accept an index path or
// write request from a board. No generated text is cached outside the vault.
export class IndexNotes {
  private readonly plugin:Plugin;
  private timers=new Map<TFile,ReturnType<typeof setTimeout>>();
  private pending=Promise.resolve();
  private closed=false;

  constructor(plugin:Plugin){this.plugin=plugin;}
  close(){
    this.closed=true;
    for(const timer of this.timers.values())clearTimeout(timer);
    this.timers.clear();
  }

  private entry(path:string):IndexEntry|undefined{
    const data=this.plugin.app.loadLocalStorage(key(path));
    if(data&&typeof data.path==="string"&&data.path.endsWith(".md")&&typeof data.hash==="string")return data;
  }

  stop(path:string){
    this.plugin.app.saveLocalStorage(key(path),null);
  }

  // Do not let a failure to index affect the save receipt or recovery logic.
  saved(file:TFile){
    try{
      if(this.closed||!this.entry(file.path))return;
      clearTimeout(this.timers.get(file));
      this.timers.set(file,setTimeout(()=>{
        this.timers.delete(file);
        this.run(file,false);
      },1200));
    }catch{new Notice("无法读取索引设置，画板已保存。");}
  }

  run(file:TFile,manual:boolean){
    const path=file.path;
    this.pending=this.pending.then(async()=>{
      const {workspace,vault}=this.plugin.app;
      const current=()=>!this.closed&&file.path===path&&vault.getFileByPath(path)===file;
      if(!current())return;
      const entry=this.entry(path);
      if(!entry&&!manual)return;
      const stamp=boardStamp(file);
      const data=await readIndexData(await readBoard(vault,file));
      if(entry&&data.documentId!==entry.documentId){
        this.stop(path);
        throw new Error("同一路径的画板已更换，已停止更新。请为新画板重新生成。");
      }
      const text=indexMarkdown(path,data,link=>{
        const target=resolveNote(this.plugin,file,link);
        if(target&&canOpenInVault(target.file.extension))return target.file.path+target.subpath;
      });
      const digest=await hash(text);
      const ready=()=>current()&&stamp===boardStamp(file)&&this.entry(path)?.hash===entry?.hash;
      if(!ready()){
        if(manual)new Notice("画板已变化，请重新生成索引。");
        return;
      }
      let note:TFile;
      if(entry){
        const target=vault.getFileByPath(entry.path);
        const previous=target&&await vault.read(target);
        if(!target||!previous||await hash(previous)!==entry.hash){
          this.stop(path);
          throw new Error("原索引笔记已修改、移动或删除，已停止更新。再次执行命令将新建笔记。");
        }
        if(!ready())return;
        note=target;
        if(text!==previous)await vault.process(note,source=>{
          const unsaved=workspace.getLeavesOfType("markdown").some(({view})=>
            view instanceof MarkdownView&&view.file===note&&view.getMode()==="source"&&view.editor.getValue()!==source);
          if(!ready()||note.path!==entry.path||source!==previous||unsaved)
            throw new Error("原文或索引正在变化，未写入索引笔记。");
          return text;
        });
      }else{
        const title=file.basename+" - 画板索引";
        let dest=exportPath(path,title);
        for(let i=1;vault.getAbstractFileByPath(dest);i++)dest=exportPath(path,title,i);
        note=await vault.create(dest,text);
      }
      if(this.closed||entry&&!this.entry(path))return;
      this.plugin.app.saveLocalStorage(key(path),{path:note.path,hash:digest,documentId:data.documentId});
      if(manual){
        new Notice("已生成索引笔记。在本机用插件保存这张画板时会更新索引。");
        await workspace.getLeaf("tab").openFile(note);
      }
    }).catch(error=>{if(!this.closed)new Notice("更新画板索引失败 · "+String(error),9000);});
  }
}

import {FuzzySuggestModal, Modal, Notice, type Plugin, type TFile} from "obsidian";
import {isId} from "../../core/id.ts";
import {canOpenInVault, excerptByteLimit, noteTarget} from "./notes-model.ts";
import {openNote, resolveNote, sectionReader} from "./notes.ts";
import type {BoardFrame} from "./frame.ts";
import type {ExcerptCard} from "../../platform/obsidian/protocol.ts";

export async function copyObjectLink(frame:BoardFrame,board:TFile,embed:boolean) {
  const {selection}=await frame.query({action:"selection"});
  if(!selection||selection.length!==1||!isId(selection[0]))
    throw new Error("请先选中一个画板对象。");
  if(noteTarget(board.path)!==board.path)throw new Error("画板路径包含内部链接不支持的字符。");
  await frame.iframe.ownerDocument.defaultView!.navigator.clipboard.writeText(
    (embed?"!":"")+"[["+board.path+"#^"+selection[0]+"]]");
  new Notice(embed?"已复制选中对象的嵌入语法":"已复制选中对象的内部链接");
}

// Use the current editor (including unsaved changes). The host alone resolves
// targets and checks the file type before handing a link to Obsidian.
export async function showOutgoing(plugin:Plugin,frame:BoardFrame,board:TFile) {
  const {links}=await frame.query({action:"outgoing"});
  if(!links?.length){new Notice("这张画板没有库内链接。");return;}
  const items=[...new Set(links.map(row=>row.target))].map(link=>{
    const target=resolveNote(plugin,board,link);
    const path=target&&canOpenInVault(target.file.extension)?target.file.path+target.subpath:undefined;
    return {link,path};
  });
  const picker=new class extends FuzzySuggestModal<typeof items[number]>{
    getItems(){return items;}
    getItemText({link,path}:typeof items[number]){
      return path?(link===path?link:link+" → "+path):link+" · 未找到或无法在库内打开";
    }
    renderSuggestion(match:Parameters<FuzzySuggestModal<typeof items[number]>["renderSuggestion"]>[0],el:HTMLElement){
      super.renderSuggestion(match,el);
      const {path}=match.item;
      if(path)el.onmouseover=event=>plugin.app.workspace.trigger("hover-link",{
        event,source:"map-it-out",hoverParent:this,targetEl:el,linktext:path,sourcePath:board.path,
      });
    }
    onChooseItem({link}:typeof items[number]){
      void openNote(plugin,board,link).catch(error=>new Notice(String(error)));
    }
  }(plugin.app);
  picker.setPlaceholder("搜索这张画板的出链，回车打开");
  frame.iframe.blur();
  picker.open();
}

type Binding={card:ExcerptCard;file:TFile;subpath:string;serial:number};

// A board file cannot grant itself access to note text. A user explicitly
// chooses the card and sees its resolved path before we read the first byte.
// Bindings exist only in this tab and never follow replacement TFiles.
export class LiveExcerpts {
  private readonly watches=new Map<string,Binding>();
  private readonly dispose:()=>void;
  private stopped=false;
  private dialog?:Modal;
  private readonly plugin:Plugin;
  private readonly frame:BoardFrame;

  constructor(plugin:Plugin,frame:BoardFrame){
    this.plugin=plugin;
    this.frame=frame;
    const {vault,metadataCache}=plugin.app;
    const update=(file:TFile)=>{
      for(const binding of this.watches.values())if(binding.file===file)void this.refresh(binding);
    };
    const changed=metadataCache.on("changed",update);
    const renamed=vault.on("rename",file=>{
      for(const binding of this.watches.values())if(binding.file===file)void this.refresh(binding);
    });
    const deleted=vault.on("delete",file=>{
      for(const [id,binding] of this.watches)if(binding.file===file)this.watches.delete(id);
    });
    this.dispose=()=>{
      metadataCache.offref(changed);
      vault.offref(renamed);
      vault.offref(deleted);
    };
  }

  async choose(board:TFile){
    const {cards}=await this.frame.query({action:"excerpts"});
    if(this.stopped)return;
    if(!cards||cards.length!==1)throw new Error("请选中一张由笔记生成的摘录卡片。全文和附件卡片不会跟随原文。");
    const [card]=cards;
    if(this.watches.delete(card.id)){new Notice("这张卡片已停止跟随原文。");return;}
    const target=resolveNote(this.plugin,board,card.link);
    if(!target||target.file.extension!=="md")throw new Error("未找到卡片引用的 Markdown 笔记。");
    const {file,subpath}=target;
    this.dialog?.close();
    this.frame.iframe.blur();
    const modal=this.dialog=new Modal(this.plugin.app);
    modal.setTitle("跟随笔记摘录");
    modal.contentEl.createEl("p",{text:file.path+subpath});
    modal.contentEl.createEl("p",{text:"将卡片正文替换为原文摘录，并在此标签打开期间更新。摘录随画板保存和分享。再次执行命令可停止。"});
    const buttons=modal.contentEl.createDiv({cls:"modal-button-container"});
    buttons.createEl("button",{text:"取消"}).onclick=()=>modal.close();
    buttons.createEl("button",{text:"跟随摘录",cls:"mod-cta"}).onclick=()=>{
      modal.close();
      if(this.stopped)return;
      const binding={card,file,subpath,serial:0};
      this.watches.set(card.id,binding);
      void this.refresh(binding,true);
    };
    modal.onClose=()=>{this.dialog=undefined;};
    modal.open();
  }

  private async refresh(binding:Binding,first=false){
    const {file,subpath,card}=binding,serial=++binding.serial;
    const current=()=>this.watches.get(card.id)===binding&&binding.serial===serial;
    const {vault}=this.plugin.app;
    try{
      const path=file.path;
      if(file.extension!=="md"||file.stat.size>excerptByteLimit||noteTarget(path+subpath)!==path+subpath||
          vault.getFileByPath(path)!==file)throw new Error("原文过大、路径不可用或文件已更换。");
      const text=await vault.cachedRead(file);
      if(!current()||file.path!==path||vault.getFileByPath(path)!==file)return;
      const excerpt=sectionReader(this.plugin)(file,subpath,text);
      if(!excerpt)throw new Error("没有可用的正文摘录，卡片保持原样。");
      const {refreshed}=await this.frame.query({action:"refresh",card,link:path+subpath,excerpt});
      if(!current()||!refreshed)return;
      binding.card=refreshed;
      if(first)new Notice("此标签内已开始跟随笔记摘录。");
    }catch(error){
      if(!current())return;
      this.watches.delete(card.id);
      new Notice("已停止跟随摘录 · "+String(error));
    }
  }

  close(){
    this.stopped=true;
    this.watches.clear();
    this.dialog?.close();
    this.dispose();
  }
}

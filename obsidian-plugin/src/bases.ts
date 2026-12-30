import {BasesView,Modal,Notice,NullValue,setIcon,type QueryController,type TFile} from "obsidian";
import type MapItOut from "./main.ts";
import {boardBasePageSize,boardBasePath,boardBaseRows,boardBaseTemplate,boardBaseType} from "./bases-model.ts";
import {mountPreview} from "./notes-preview.ts";
import {openBoard} from "./open-board.ts";

type Card={
  file:string; title:string; source:string; board?:string;
  fields:[string,string][];
};

/** Keep the class declaration behind the feature check. Older desktops can
 * load the rest of the plugin even when Obsidian does not export BasesView. */
export function registerBoardBases(plugin:MapItOut):boolean {
  if (typeof plugin.registerBasesView!=="function" || typeof BasesView!=="function") return false;
  const {vault,workspace,metadataCache,fileManager}=plugin.app;

  class BoardBases extends BasesView {
    readonly type=boardBaseType;
    private readonly root:HTMLElement;
    private limit=boardBasePageSize;
    private signature="";
    private preview?:{file:TFile; modal:Modal};

    constructor(controller:QueryController,parent:HTMLElement) {
      super(controller);
      this.root=parent.createDiv("mgc-bases");
      this.register(()=>{
        this.preview?.modal.close();
        this.root.remove();
      });
    }

    private showPreview(file:TFile) {
      this.preview?.modal.close();
      const modal=new Modal(plugin.app);
      this.preview={file,modal};
      modal.modalEl.addClass("mgc-base-preview");
      modal.setTitle(file.basename);
      const release=mountPreview(plugin,modal.contentEl.createSpan(),{file});
      const opened=workspace.on("file-open",target=>{if (target===file) modal.close();});
      modal.onClose=()=>{
        workspace.offref(opened);
        release();
        if (this.preview?.modal===modal) this.preview=undefined;
      };
      modal.open();
    }

    private action(path:string,action:"board"|"index"|"preview",newTab=false) {
      const file=vault.getFileByPath(path);
      if (!file || file.extension!==(action==="index"?"md":"mgcanvas")) {
        new Notice("文件已移动或删除，请刷新数据库。");
        return;
      }
      if (action==="preview") this.showPreview(file);
      else void (action==="index"?workspace.getLeaf("tab").openFile(file):openBoard(plugin.app,file,undefined,newTab))
        .catch(error=>new Notice(String(error)));
    }

    private card(parent:HTMLElement,{file,title,source,board,fields}:Card) {
      const index=file!==source;
      const card=parent.createEl("article",{cls:"mgc-base-card",attr:{"data-path":file}});
      const main=card.createEl("button",{type:"button",cls:"mgc-base-main"});
      main.title=board?"打开画板 · "+board:"打开索引笔记 · "+file;
      main.onclick=event=>this.action(board??file,board?"board":"index",event.ctrlKey||event.metaKey);
      const kind=main.createSpan("mgc-base-kind");
      setIcon(kind.createSpan(),index?"file-text":"layout-dashboard");
      kind.createSpan({text:index?"索引笔记":"画板"});
      main.createSpan({text:title,cls:"mgc-base-title"});
      main.createSpan({text:board??"未找到原画板 · "+source,cls:"mgc-base-source"});
      for (const [name,text] of fields) {
        const field=main.createSpan("mgc-base-field");
        field.createSpan({text:name});
        field.createSpan({text,attr:{title:text}});
      }
      if (!board) return;
      const actions=card.createDiv("mgc-base-actions");
      actions.createEl("button",{type:"button",text:"预览画板"}).onclick=()=>this.action(board,"preview");
      if (index) actions.createEl("button",{type:"button",text:"打开索引笔记"}).onclick=()=>this.action(file,"index");
    }

    onDataUpdated() {
      const {visible,total}=boardBaseRows(this.data.groupedData,this.config.get("mgcRows"),this.limit,
        entry=>metadataCache.getFileCache(entry.file)?.frontmatter);
      const order=this.config.getOrder().filter(key=>key!=="file.name");
      // Retain only plain display data. Bases replaces query entries whenever
      // a formula, filter or vault file changes, including unrelated files.
      const groups=visible.map(({label,count,rows})=>({label,count,cards:rows.map(({entry,path}):Card=>{
        const {file}=entry;
        const board=file.extension==="mgcanvas"?file:vault.getFileByPath(path)??
          (!path.includes("/")?metadataCache.getFirstLinkpathDest(path,file.path):null);
        const fields:[string,string][]=[];
        for (const key of order) {
          const value=entry.getValue(key);
          if (!value || value instanceof NullValue) continue;
          const text=value.toString();
          if (text) fields.push([this.config.getDisplayName(key),text]);
        }
        return {file:file.path,title:file.basename,source:path,
          board:board?.extension==="mgcanvas"?board.path:undefined,fields};
      })}));
      const current=this.preview?.file;
      if (current && (vault.getFileByPath(current.path)!==current ||
          !groups.some(group=>group.cards.some(card=>card.board===current.path)))) this.preview?.modal.close();
      const signature=JSON.stringify([groups,total]);
      if (signature===this.signature) return;
      this.signature=signature;
      const top=this.root.scrollTop;
      this.root.empty();
      if (!total) this.root.createDiv({cls:"mgc-base-empty",text:"没有匹配的画板或索引笔记。请检查筛选条件和视图中的显示范围。"});
      for (const {label,count,cards} of groups) {
        if (label) {
          const heading=this.root.createEl("h3",{cls:"mgc-base-heading",text:label});
          heading.createSpan({text:String(count)});
        }
        const grid=this.root.createDiv("mgc-base-grid");
        for (const card of cards) this.card(grid,card);
      }
      if (this.limit<total) {
        const text="显示更多 · "+this.limit+" / "+total;
        this.root.createEl("button",{type:"button",text,cls:"mgc-base-more"}).onclick=()=>{
          this.limit+=boardBasePageSize;
          this.onDataUpdated();
        };
      }
      this.root.scrollTop=top;
    }
  }

  const enabled=plugin.registerBasesView(boardBaseType,{
    name:"图个明白画板",icon:"layout-dashboard",
    factory:(controller,parent)=>new BoardBases(controller,parent),
    options:()=>[{type:"dropdown",key:"mgcRows",displayName:"显示范围",default:"all",
      options:{all:"画板和索引笔记",boards:"仅画板",indexes:"仅索引笔记"}}],
  });
  if (!enabled) return false;
  plugin.addCommand({id:"new-board-base",name:"新建画板数据库（Bases）",callback:async()=>{
    try {
      const folder=fileManager.getNewFileParent(workspace.getActiveFile()?.path??"");
      const path=boardBasePath(folder.path,p=>!!vault.getAbstractFileByPath(p));
      const file=await vault.create(path,boardBaseTemplate);
      await workspace.getLeaf("tab").openFile(file);
    } catch (error) { new Notice("无法创建或打开画板数据库 · "+String(error)); }
  }});
  return true;
}

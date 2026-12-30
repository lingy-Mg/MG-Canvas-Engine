import {Modal,Notice,Setting,TFile,resolveSubpath,type CachedMetadata,type Plugin} from "obsidian";
import {excerptLabel} from "../../platform/obsidian/note-card.ts";
import type {ExcerptCard} from "../../platform/obsidian/protocol.ts";
import {noteExcerpt,noteTarget,excerptByteLimit,visibleCenter} from "./notes-model.ts";
import {resolveNote} from "./notes.ts";
import type {BoardFrame} from "./frame.ts";
import {FollowRecords,fingerprint,restorePermissions,type FollowMode} from "./follow-records.ts";
import {FollowSources,type SourceBatch} from "./follow-sources.ts";
import {bodyTargets,readNoteBody,type BodyTarget} from "./note-body.ts";

const modeName={full:"全文",body:"正文",excerpt:"摘录"};
type Binding={
  card:ExcerptCard;file:TFile;subpath:string;documentId:string;mode:FollowMode;remember:boolean;
  targets:readonly BodyTarget[];
  timer?:ReturnType<typeof setTimeout>;running?:boolean;again?:SourceBatch;confirmed?:boolean;
};

// Two independent editors following the same note would both dirty the board
// and the second saver would get a conflict copy. Use one writer per file.
const owners=new WeakMap<TFile,LiveNotes>();

export class LiveNotes {
  private readonly watches=new Map<string,Binding>();
  private readonly dependents=new Map<TFile,Set<Binding>>();
  private readonly sources=new FollowSources<Binding>((binding,batch)=>{
    clearTimeout(binding.timer);
    void this.refresh(binding,false,batch);
  });
  private readonly dispose:()=>void;
  private readonly records:FollowRecords;
  private readonly plugin:Plugin;
  private readonly frame:BoardFrame;
  private readonly board:TFile;
  private stopped=false;
  private dialog?:Modal;

  constructor(plugin:Plugin,frame:BoardFrame,board:TFile){
    this.plugin=plugin;
    this.frame=frame;
    this.board=board;
    this.records=new FollowRecords(plugin.app,board.path);
    const {vault,metadataCache}=plugin.app;
    const update=(file:TFile,source:string,cache:CachedMetadata)=>{
      if(this.sources.rows(file))this.sources.schedule(file,file.stat.size<=excerptByteLimit?{source,cache}:undefined);
      // A child only invalidates its parents. Its Markdown and offsets must
      // never be used as the parent's index, even for mutual embeds.
      for(const binding of this.dependents.get(file)??[])this.sources.schedule(binding.file);
    };
    const changed=metadataCache.on("changed",update);
    const renamed=vault.on("rename",file=>{
      if(file===board){
        try{this.records.rename(board.path);}
        catch{new Notice("画板已改名，无法转移本机跟随设置。");}
      }
      if(file instanceof TFile){
        this.stopDependents(file);
        this.sources.schedule(file);
      }
    });
    const deleted=vault.on("delete",file=>{
      if(file instanceof TFile)this.stopDependents(file);
      const rows=file===board?this.watches.values():file instanceof TFile?this.sources.rows(file):undefined;
      if(rows){
        const ids=new Set<string>();
        for(const binding of rows)this.remove(binding,ids);
        try{this.records.discard(ids);}
        catch{new Notice("本机跟随设置未能清除，请检查存储权限。");}
      }
      if(file===board)this.close();
    });
    this.dispose=()=>{
      metadataCache.offref(changed);
      vault.offref(renamed);
      vault.offref(deleted);
    };
  }

  // Never resolve an alias or accept a new path from a board during restore.
  // A matching local record, document, object, label and exact file are required.
  async restore(){
    if(this.stopped||owners.has(this.board))return;
    try{
      const entries=this.records.read();
      if(!entries.length)return;
      owners.set(this.board,this);
      const {vault}=this.plugin.app,stale=new Set<string>();
      const paths=new Set(entries.flatMap(entry=>[entry.path,...(entry.targets??[]).map(t=>t.path)]));
      const files=new Map([...paths].map(path=>[path,vault.getFileByPath(path)]));
      const active=()=>!this.stopped&&owners.get(this.board)===this&&vault.getFileByPath(this.board.path)===this.board;
      await restorePermissions(entries,ids=>this.frame.query({action:"excerpts",ids}),active,(entry,card)=>{
        if(this.watches.has(entry.id))return;
        const file=files.get(entry.path);
        if(!file||!card||file.path!==entry.path||vault.getFileByPath(entry.path)!==file){
          stale.add(entry.id);
          return;
        }
        const targets:BodyTarget[]=[];
        for(const target of entry.targets??[]){
          const child=files.get(target.path);
          if(!child||child.path!==target.path||vault.getFileByPath(target.path)!==child){
            stale.add(entry.id);
            return;
          }
          targets.push({file:child,subpath:target.subpath});
        }
        this.watch({card,file,targets,subpath:entry.subpath,mode:entry.mode,documentId:entry.documentId,remember:true,confirmed:true});
        this.sources.schedule(file);
      });
      if(active()){
        for(const id of this.watches.keys())stale.delete(id);
        this.records.discard(stale);
      }
    }catch(error){if(!this.stopped)new Notice("无法恢复本机笔记跟随设置 · "+String(error));}
    finally{if(!this.watches.size&&owners.get(this.board)===this)owners.delete(this.board);}
  }

  private watch(binding:Binding){
    const previous=this.watches.get(binding.card.id);
    if(previous)this.unsubscribe(previous);
    this.watches.set(binding.card.id,binding);
    this.sources.add(binding);
    for(const {file} of binding.targets){
      let rows=this.dependents.get(file);
      if(!rows)this.dependents.set(file,rows=new Set());
      rows.add(binding);
    }
  }

  private unsubscribe(binding:Binding){
    clearTimeout(binding.timer);
    this.sources.remove(binding);
    for(const {file} of binding.targets){
      const rows=this.dependents.get(file);
      rows?.delete(binding);
      if(!rows?.size)this.dependents.delete(file);
    }
  }

  private stopDependents(file:TFile){
    const rows=this.dependents.get(file);
    if(!rows)return;
    const ids=new Set<string>();
    for(const row of rows)this.remove(row,ids);
    try{this.records.discard(ids);}
    catch{new Notice("本机跟随设置未能清除，请检查存储权限。");}
    new Notice("嵌入的笔记已移动或删除，相关卡片已停止跟随。请重新确认嵌入范围。");
  }

  private available(){
    if(this.stopped||this.plugin.app.vault.getFileByPath(this.board.path)!==this.board)
      throw new Error("画板已更换，请重新打开。");
    if(owners.has(this.board)&&owners.get(this.board)!==this)
      throw new Error("同一画板已在另一标签中跟随笔记，请前往原标签或关闭它后重新载入。");
  }

  followLabel(id:string){
    const binding=this.watches.get(id);
    if(!binding)return "未跟随 · 刷新或跟随选中笔记…";
    const mode=modeName[binding.mode];
    return "正在跟随"+mode+(binding.remember?"（本机）":"（仅本标签）")+" · 停止跟随";
  }

  async choose(){
    this.available();
    const {selection}=await this.frame.query({action:"selection"});
    if(selection?.length!==1)throw new Error("请选中一张笔记卡片。");
    const existing=this.watches.get(selection[0]);
    if(existing){this.remove(existing);new Notice("这张卡片已停止跟随原文。");return;}
    const {cards,documentId}=await this.frame.query({action:"excerpts",ids:selection});
    if(this.stopped)return;
    const card=cards?.[0];
    if(!card||!documentId)throw new Error("请选择笔记卡片，或单独写有 [[笔记]] 或 ![[笔记]] 的卡片。含附件的快照可使用实时阅读。");
    const target=resolveNote(this.plugin,this.board,card.link);
    if(!target||target.file.extension!=="md")throw new Error("未找到卡片引用的 Markdown 笔记。");
    this.confirm(target.file,target.subpath,{card,documentId});
  }

  confirm(file:TFile,subpath:string,previous?:{card:ExcerptCard;documentId:string}){
    if(this.stopped)return;
    this.dialog?.close();
    this.frame.iframe.blur();
    const modal=this.dialog=new Modal(this.plugin.app),path=file.path;
    const embed=previous?.card.label.trim().startsWith("!");
    let mode:FollowMode="body",remember=!previous||!!embed;
    const candidates=bodyTargets(this.plugin.app,file,subpath,resolveSubpath);
    const paths=new Map(candidates.map(t=>[t,t.file.path]));
    const selected=new Set(candidates);
    const targets=()=>mode==="body"?candidates.filter(t=>selected.has(t)):[];
    const unchanged=()=>file.path===path&&this.plugin.app.vault.getFileByPath(path)===file&&
      targets().every(t=>t.file.path===paths.get(t)&&this.plugin.app.vault.getFileByPath(t.file.path)===t.file);
    modal.setTitle(!previous?"插入实时笔记":"刷新或跟随笔记摘录、正文或全文");
    modal.contentEl.createEl("p",{text:path+subpath,cls:"mgc-follow-path"});
    modal.contentEl.createEl("p",{text:(previous?"当前未跟随。刷新或跟随会替换卡片正文。":"")+"卡片内容随画板保存和分享。开启跟随后，笔记保存并完成索引时更新。"});
    const refresh=()=>{
      button.textContent="跟随"+modeName[mode];
      details.setText(mode==="body"?"保留标题、任务和提示框，略去属性与注释。":mode==="full"?
        "包含所选范围内的属性与注释，嵌入仅保留链接。":"最多 140 字，不展开嵌入。");
      embeds.hidden=mode!=="body"||!candidates.length;
    };
    new Setting(modal.contentEl).setName("卡片内容").addDropdown(c=>c
      .addOptions({body:"正文（保留格式）",excerpt:"摘录（最多 140 字）",full:subpath?"所选范围全文":"全文（含属性与注释）"})
      .setValue(mode).onChange(value=>{mode=value==="full"?"full":value==="body"?"body":"excerpt";refresh();}));
    const details=modal.contentEl.createEl("p",{cls:"setting-item-description"});
    const embeds=modal.contentEl.createDiv({cls:"mgc-follow-embeds"});
    if(candidates.length){
      embeds.createEl("strong",{text:"一并写入画板的嵌入内容（"+candidates.length+"）"});
      embeds.createEl("p",{cls:"setting-item-description",text:"仅展开下方开启的范围，跟随正文时一起更新。其他嵌入只保留链接。"});
      for(const target of candidates)new Setting(embeds).setName(target.file.path+target.subpath)
        .addToggle(c=>c.setValue(true).onChange(on=>{if(on)selected.add(target);else selected.delete(target);}));
    }
    new Setting(modal.contentEl).setName("在本机记住跟随").setDesc("重开画板时刷新。关闭此选项仅在当前标签中跟随。")
      .addToggle(c=>c.setValue(remember).onChange(value=>{remember=value;}));
    const buttons=modal.contentEl.createDiv({cls:"modal-button-container"});
    buttons.createEl("button",{text:"取消"}).onclick=()=>modal.close();
    if(previous)buttons.createEl("button",{text:"仅刷新一次"}).onclick=()=>{
      modal.close();
      if(this.stopped)return;
      if(!unchanged()){new Notice("原文或嵌入已移动，请重新选择。");return;}
      void this.refreshOnce(file,subpath,mode,targets(),previous.card).catch(error=>{
        if(!this.stopped)new Notice("未能刷新卡片 · "+String(error));
      });
    };
    const button=buttons.createEl("button",{cls:"mod-cta"});
    refresh();
    button.onclick=()=>{
      modal.close();
      if(this.stopped)return;
      if(!unchanged()){new Notice("原文或嵌入已移动，请重新选择。");return;}
      void this.start(file,subpath,mode,targets(),remember,previous).catch(error=>{
        if(!this.stopped)new Notice("无法跟随笔记 · "+String(error));
      });
    };
    modal.onClose=()=>{this.dialog=undefined;};
    modal.open();
  }

  private async refreshOnce(file:TFile,subpath:string,mode:FollowMode,targets:BodyTarget[],card:ExcerptCard){
    const {body,link}=await this.read(file,subpath,mode,targets);
    this.available();
    if(this.watches.has(card.id))throw new Error("卡片已开始跟随。");
    const {refreshed,retry}=await this.frame.query({action:"refresh",card,link,excerpt:body});
    if(this.stopped)return;
    if(retry)throw new Error("请先完成正在进行的编辑。");
    if(!refreshed||refreshed.id!==card.id||refreshed.link!==link)throw new Error("未收到卡片更新确认。");
    new Notice((refreshed.label===card.label?"卡片已是最新内容。":"已刷新卡片。")+"未开启自动跟随。");
  }

  private async start(file:TFile,subpath:string,mode:FollowMode,targets:BodyTarget[],remember:boolean,previous?:{card:ExcerptCard;documentId:string}){
    this.available();
    if(!previous){
      const {body,link}=await this.read(file,subpath,mode,targets);
      this.available();
      const {iframe}=this.frame;
      const at=visibleCenter(iframe.getBoundingClientRect(),iframe.ownerDocument.defaultView!);
      if(!at||file.path+subpath!==link)throw new Error("请切回画板并重新选择笔记。");
      const {refreshed,documentId}=await this.frame.query({action:"insert-note",link,body,...at});
      if(!refreshed||!documentId)throw new Error("无法插入笔记。");
      previous={card:refreshed,documentId};
    }
    this.available();
    owners.set(this.board,this);
    const binding={...previous,file,subpath,mode,targets,remember};
    this.watch(binding);
    await this.refresh(binding,true);
  }

  private async read(file:TFile,subpath:string,mode:FollowMode,targets:readonly BodyTarget[],batch?:SourceBatch){
    const {vault,metadataCache}=this.plugin.app;
    const path=file.path,link=path+subpath;
    if(file.extension!=="md"||file.stat.size>excerptByteLimit||noteTarget(link)!==link||
      path.includes("#")||vault.getFileByPath(path)!==file)
      throw new Error("原文超过 512 KiB、路径不可用或文件已更换。");
    const indexed=batch?.indexed;
    if(mode==="body")return {link,body:await readNoteBody(this.plugin.app,file,subpath,targets,resolveSubpath,indexed)};
    const source=indexed?.source??await (batch?(batch.read??=vault.cachedRead(file)):vault.cachedRead(file));
    if(file.path!==path||vault.getFileByPath(path)!==file)throw new Error("原文正在移动或删除。");
    const cache=indexed?.cache??metadataCache.getFileCache(file);
    // A generated index can contain this very card. Feeding it back into
    // automatic board saves would create an unbounded copy of the index.
    if(cache?.frontmatter?.["mgcanvas-index"]===true||/^\uFEFF?---\r?\nmgcanvas-index: true\r?\n/.test(source))
      throw new Error("画板索引笔记可实时阅读，不能自动写回卡片。");
    const range=subpath&&cache?resolveSubpath(cache,subpath):undefined;
    if(subpath&&!range)throw new Error("未找到对应的标题或块，卡片保持原样。");
    const section=range?source.slice(range.start.offset,range.end?.offset):source;
    const body=mode==="full"?section.replace(/^\uFEFF/,""):noteExcerpt(section);
    if(!body?.trim()||body.includes("\0"))throw new Error("原文没有可用内容，卡片保持原样。");
    return {link,body};
  }

  // Serialize each card's replies. Coalesce rapid saves without losing the
  // label returned by an already committed refresh.
  private async refresh(binding:Binding,first=false,batch?:SourceBatch){
    const {file,subpath,card,mode}=binding;
    const current=()=>this.watches.get(card.id)===binding&&!this.stopped;
    const fresh=()=>current()&&(!batch||batch.current());
    if(!fresh())return;
    if(binding.running){binding.again=batch;return;}
    binding.running=true;
    try{
      const {body,link}=await this.read(file,subpath,mode,binding.targets,batch);
      if(!fresh()||file.path+subpath!==link)return;
      this.available();
      // A save outside the followed heading or excerpt normally changes
      // nothing. A real edit still goes through the frame's stale-label guard.
      if(binding.confirmed&&card.link===link&&card.label===excerptLabel("[["+link+"]]",body))return;
      const {refreshed,retry}=await this.frame.query({action:"refresh",card,link,excerpt:body});
      if(!current())return;
      if(retry){
        if(!binding.again&&fresh())binding.timer=setTimeout(()=>{
          binding.timer=undefined;
          void this.refresh(binding,first,batch);
        },800);
        return;
      }
      if(!refreshed||refreshed.link!==link||refreshed.id!==card.id)throw new Error("未收到卡片更新确认。");
      binding.card=refreshed;
      binding.confirmed=false;
      if(binding.remember){
        const digest=await fingerprint(refreshed);
        if(!current())return;
        this.records.change(card.id,{id:card.id,documentId:binding.documentId,
          path:link.slice(0,link.length-subpath.length),subpath,mode,digest,
          ...(mode==="body"?{targets:binding.targets.map(({file,subpath})=>({path:file.path,subpath}))}:{})});
      }
      binding.confirmed=true;
      if(first)new Notice((binding.remember?"本机":"此标签内")+"已开始跟随笔记"+modeName[mode]+"。");
    }catch(error){
      if(!current())return;
      // Keep the last good text on empty notes, temporarily missing headings
      // and locks. A later source edit can resume without overwriting edits.
      if(first||String(error).includes("卡片内容已变化"))this.remove(binding);
      new Notice((current()?"本次未更新":"已停止跟随")+" · "+String(error));
    }finally{
      binding.running=false;
      if(binding.again&&current()){
        const next=binding.again;
        binding.again=undefined;
        void this.refresh(binding,false,next);
      }
    }
  }

  private remove(binding:Binding,discard?:Set<string>){
    this.unsubscribe(binding);
    this.watches.delete(binding.card.id);
    if(!this.watches.size&&owners.get(this.board)===this)owners.delete(this.board);
    if(binding.remember){
      if(discard){discard.add(binding.card.id);return;}
      try{this.records.change(binding.card.id);}
      catch{new Notice("本机跟随设置未能清除，请检查存储权限。");}
    }
  }

  manage(){
    if(!this.watches.size){new Notice("当前标签没有正在跟随的笔记。");return;}
    this.dialog?.close();
    this.frame.iframe.blur();
    const modal=this.dialog=new Modal(this.plugin.app);
    modal.setTitle("管理实时笔记");
    for(const binding of this.watches.values()){
      const row=new Setting(modal.contentEl).setName(binding.file.path+binding.subpath)
        .setDesc(modeName[binding.mode]+(binding.remember?" · 本机重开后继续":" · 仅当前标签"))
        .addButton(c=>c.setButtonText("定位").onClick(()=>{modal.close();this.frame.focusObject(binding.card.id);}))
        .addButton(c=>c.setButtonText("停止跟随").onClick(()=>{
          this.remove(binding);row.settingEl.remove();if(!this.watches.size)modal.close();
        }));
    }
    modal.onClose=()=>{this.dialog=undefined;};
    modal.open();
  }

  close(){
    if(this.stopped)return;
    this.stopped=true;
    if(owners.get(this.board)===this)owners.delete(this.board);
    for(const binding of this.watches.values())clearTimeout(binding.timer);
    this.sources.clear();
    this.dependents.clear();
    this.watches.clear();
    this.dialog?.close();
    this.dispose();
  }
}
